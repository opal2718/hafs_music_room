import { CatalogError, lookupTrack, searchCatalog } from "./catalog";
import type { Track } from "./types";
import { fetchAppleJsonp } from "./apple-jsonp";

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException("The request was aborted.", "AbortError");
}

type Failure = { error?: string; code?: string; upstreamStatus?: number; retryAfterSeconds?: number };
type AppResult<T> = { status: number; data: T & Failure } | null;

async function fromApp<T>(path: string, signal?: AbortSignal): Promise<AppResult<T>> {
  checkAborted(signal);
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(path, { signal: controller.signal });
    const body: unknown = await response.json().catch(() => ({}));
    const data = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as T & Failure;
    return { status: response.status, data };
  } catch {
    checkAborted(signal);
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

async function fallbackWithCause<T>(result: AppResult<unknown>, signal: AbortSignal | undefined, fallback: () => Promise<T>): Promise<T> {
  try { return await fallback(); }
  catch (error) {
    checkAborted(signal);
    if (error instanceof Error && error.name === "AbortError") throw error;
    // Keep the confirmed server cause when the independent browser route also
    // fails. A generic script error must not erase Apple's rate-limit response.
    if (result?.data.code === "APPLE_RATE_LIMITED") {
      const seconds = result.data.retryAfterSeconds;
      throw new CatalogError(result.data.error ?? "Apple에서 음악 검색 요청을 제한하고 있어요. 잠시 후 다시 검색해 주세요.", "APPLE_RATE_LIMITED", 429, typeof seconds === "number" && Number.isFinite(seconds) ? Math.max(1, seconds) : 60);
    }
    throw error;
  }
}

function requireMusicSession(status: number | undefined) {
  if (status !== 401) return;
  if (typeof window !== "undefined") window.location.replace("/login");
  throw Object.assign(new Error("로그인이 만료됐어요. 다시 로그인해 주세요."), { status: 401 });
}

// Use Apple's documented cross-site callback transport when the server cannot
// reach Apple. The isolated frame does not depend on CORS response headers.
export async function searchMusic(query: string, signal?: AbortSignal): Promise<Track[]> {
  const result = await fromApp<{ tracks?: Track[] }>(`/api/search?q=${encodeURIComponent(query)}`, signal);
  requireMusicSession(result?.status);
  if (result?.status === 200 && Array.isArray(result.data.tracks)) return result.data.tracks;
  return fallbackWithCause(result, signal, () => searchCatalog(query, { signal, request: fetchAppleJsonp }));
}

export async function lookupMusic(id: string, signal?: AbortSignal): Promise<Track | null> {
  const result = await fromApp<{ track?: Track }>(`/api/tracks/${encodeURIComponent(id)}`, signal);
  requireMusicSession(result?.status);
  if (result?.status === 404) return null;
  if (result?.status === 200 && result.data.track) return result.data.track;
  return fallbackWithCause(result, signal, () => lookupTrack(id, { signal, request: fetchAppleJsonp }));
}
