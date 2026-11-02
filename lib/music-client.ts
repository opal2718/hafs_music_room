import { CatalogError, lookupTrack, searchCatalog } from "./catalog";
import type { Track } from "./types";
import { fetchAppleJsonp } from "./apple-jsonp";

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException("The request was aborted.", "AbortError");
}

type CatalogTransport = "browser" | "relay";
const SESSION_ERROR = "로그인 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.";
const RELAY_ERROR = "음악 검색 서버에 잠시 연결할 수 없어요. 잠시 후 다시 시도해 주세요.";
const INVALID_RESPONSE = "음악 검색 결과를 확인하지 못했어요. 다시 검색해 주세요.";

function loginRequired(): never {
  if (typeof window !== "undefined") window.location.replace("/login");
  throw Object.assign(new Error("로그인이 만료됐어요. 다시 로그인해 주세요."), { status: 401 });
}

function isLoginError(error: unknown): boolean {
  return error instanceof Error && "status" in error && error.status === 401;
}

/** The server selects the configured transport after checking the session. */
async function requireMusicSession(signal?: AbortSignal): Promise<CatalogTransport> {
  checkAborted(signal);
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch("/api/session", { signal: controller.signal, cache: "no-store" });
    if (response.status === 401) loginRequired();
    if (!response.ok) throw new Error(SESSION_ERROR);
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(SESSION_ERROR);
    const session = data as { authenticated?: unknown; catalogTransport?: unknown };
    if (session.authenticated !== true || (session.catalogTransport !== undefined && session.catalogTransport !== "browser" && session.catalogTransport !== "relay")) throw new Error(SESSION_ERROR);
    checkAborted(signal);
    return session.catalogTransport === "relay" ? "relay" : "browser";
  } catch (error) {
    checkAborted(signal);
    if (isLoginError(error)) throw error;
    throw new Error(SESSION_ERROR);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

function relayFailure(data: unknown): CatalogError {
  const body = data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {};
  const code = typeof body.code === "string" && /^[A-Z][A-Z0-9_]{0,79}$/.test(body.code) ? body.code : "CATALOG_RELAY_UNAVAILABLE";
  const upstreamStatus = typeof body.upstreamStatus === "number" && Number.isInteger(body.upstreamStatus) && body.upstreamStatus >= 100 && body.upstreamStatus <= 599 ? body.upstreamStatus : undefined;
  const retryAfterSeconds = typeof body.retryAfterSeconds === "number" && Number.isFinite(body.retryAfterSeconds) && body.retryAfterSeconds > 0 ? body.retryAfterSeconds : undefined;
  const message = code === "APPLE_RATE_LIMITED"
    ? "Apple에서 음악 검색 요청을 제한하고 있어요. 잠시 기다린 뒤 다시 검색해 주세요."
    : code === "APPLE_TIMEOUT" ? "음악 검색이 지연되고 있어요. 다시 검색해 주세요."
    : code === "APPLE_INVALID_RESPONSE" ? INVALID_RESPONSE : RELAY_ERROR;
  return new CatalogError(message, code, upstreamStatus, retryAfterSeconds);
}

type RelayResult = { missing: true } | { missing: false; data: unknown };

/** Keep relay failures on the server path, including their response body. */
async function requestRelay(path: string, signal?: AbortSignal, allowMissing = false): Promise<RelayResult> {
  checkAborted(signal);
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 12_000);
  try {
    const response = await fetch(path, { signal: controller.signal, cache: "no-store" });
    checkAborted(signal);
    if (response.status === 401) loginRequired();
    if (allowMissing && response.status === 404) return { missing: true };
    let data: unknown;
    try { data = await response.json(); }
    catch { throw new CatalogError(INVALID_RESPONSE, "CATALOG_INVALID_RESPONSE"); }
    checkAborted(signal);
    if (timedOut) throw new Error("timeout");
    if (!response.ok) throw relayFailure(data);
    return { missing: false, data };
  } catch (error) {
    checkAborted(signal);
    if (timedOut) throw new CatalogError("음악 검색이 지연되고 있어요. 다시 검색해 주세요.", "CATALOG_RELAY_TIMEOUT");
    if (isLoginError(error) || error instanceof CatalogError) throw error;
    throw new CatalogError(RELAY_ERROR, "CATALOG_RELAY_UNAVAILABLE");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

function isTrack(value: unknown): value is Track {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const track = value as Partial<Track>;
  return typeof track.id === "string" && /^apple:\d{1,20}$/.test(track.id) && typeof track.title === "string" && typeof track.artist === "string" && typeof track.album === "string" && typeof track.seed === "number" && Number.isFinite(track.seed)
    && (track.artwork === undefined || typeof track.artwork === "string") && (track.url === undefined || typeof track.url === "string");
}

export async function searchMusic(query: string, signal?: AbortSignal): Promise<Track[]> {
  const transport = await requireMusicSession(signal);
  if (transport === "relay") {
    const term = query.trim().slice(0, 100);
    if (term.length < 2) return [];
    const result = await requestRelay(`/api/search?${new URLSearchParams({ q: term })}`, signal);
    const data = !result.missing && result.data && typeof result.data === "object" && !Array.isArray(result.data) ? result.data as { tracks?: unknown } : undefined;
    if (!Array.isArray(data?.tracks) || !data.tracks.every(isTrack)) throw new CatalogError(INVALID_RESPONSE, "CATALOG_INVALID_RESPONSE");
    return data.tracks;
  }
  return searchCatalog(query, { signal, request: fetchAppleJsonp });
}

export async function lookupMusic(id: string, signal?: AbortSignal): Promise<Track | null> {
  const transport = await requireMusicSession(signal);
  if (transport === "relay") {
    if (!/^apple:\d{1,20}$/.test(id)) throw new Error("지원하지 않는 곡 ID예요.");
    const result = await requestRelay(`/api/tracks/${encodeURIComponent(id)}`, signal, true);
    if (result.missing) return null;
    const data = result.data && typeof result.data === "object" && !Array.isArray(result.data) ? result.data as { track?: unknown } : undefined;
    if (!isTrack(data?.track) || data.track.id !== id) throw new CatalogError(INVALID_RESPONSE, "CATALOG_INVALID_RESPONSE");
    return data.track;
  }
  return lookupTrack(id, { signal, request: fetchAppleJsonp });
}
