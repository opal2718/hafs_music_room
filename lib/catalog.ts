import type { Track } from "./types";

type AppleSong = { trackId?: number; trackName?: string; artistName?: string; collectionName?: string; artworkUrl100?: string; trackViewUrl?: string; kind?: string };
type Options = { signal?: AbortSignal; request?: (url: URL, signal?: AbortSignal) => Promise<unknown> };
const cache = new Map<string, { expires: number; tracks: Track[] }>();
const pending = new Map<string, Promise<Track[]>>();
const CACHE_MS = 5 * 60_000;
type Diagnostics = { country: string | null; endpoint: string; contentType: string | null; hasRetryAfter: boolean };
let serverCooldown: { until: number; error: CatalogError } | undefined;

export class CatalogError extends Error {
  constructor(message: string, readonly code: string, readonly upstreamStatus?: number, readonly retryAfterSeconds?: number, readonly diagnostics?: Diagnostics) {
    super(message);
    this.name = "CatalogError";
  }
}

function retryAfter(value: string | null): number {
  const seconds = value && /^\d+$/.test(value.trim()) ? Number(value) : value ? Math.ceil((Date.parse(value) - Date.now()) / 1000) : NaN;
  return Number.isFinite(seconds) ? Math.max(1, seconds) : 60;
}

function checkServerCooldown() {
  if (!serverCooldown || serverCooldown.until <= Date.now()) return;
  const { error, until } = serverCooldown;
  throw new CatalogError(error.message, error.code, error.upstreamStatus, Math.ceil((until - Date.now()) / 1000), error.diagnostics);
}

function toTrack(song: AppleSong): Track | null {
  if (!song || typeof song !== "object" || song.kind !== "song" || !Number.isSafeInteger(song.trackId) || !song.trackId || !song.trackName || !song.artistName) return null;
  return { id: `apple:${song.trackId}`, title: song.trackName, artist: song.artistName, album: song.collectionName ?? "", artwork: song.artworkUrl100, url: song.trackViewUrl, seed: song.trackId % 24 };
}

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException("The request was aborted.", "AbortError");
}

async function fetchApple(url: URL, options: Options): Promise<AppleSong[]> {
  const { signal } = options;
  checkAborted(signal);
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 10_000);
  try {
    let data: unknown;
    if (options.request) {
      data = await options.request(url, controller.signal);
    } else {
      checkServerCooldown();
      const response = await fetch(url.toString(), {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) {
        const diagnostics = { country: url.searchParams.get("country"), endpoint: url.pathname, contentType: response.headers.get("content-type"), hasRetryAfter: response.headers.has("retry-after") };
        if (response.status === 429) {
          const seconds = retryAfter(response.headers.get("retry-after"));
          const error = new CatalogError("Apple에서 음악 검색 요청을 제한하고 있어요. 잠시 기다린 뒤 다시 검색해 주세요.", "APPLE_RATE_LIMITED", 429, seconds, diagnostics);
          serverCooldown = { until: Date.now() + seconds * 1000, error };
          throw error;
        }
        throw new CatalogError("Apple 음악 검색에 잠시 연결할 수 없어요. 잠시 후 다시 시도해 주세요.", "APPLE_HTTP_ERROR", response.status, undefined, diagnostics);
      }
      try { data = await response.json(); }
      catch { throw new CatalogError("Apple 음악 검색 결과를 확인하지 못했어요. 다시 검색해 주세요.", "APPLE_INVALID_RESPONSE"); }
    }
    if (!data || typeof data !== "object" || !Array.isArray((data as { results?: unknown }).results)) throw new CatalogError("Apple 음악 검색 결과를 확인하지 못했어요. 다시 검색해 주세요.", "APPLE_INVALID_RESPONSE");
    return (data as { results: AppleSong[] }).results;
  } catch (error) {
    checkAborted(signal);
    if (error instanceof CatalogError) throw error;
    const browserCode = error instanceof Error && "code" in error ? error.code : undefined;
    if (options.request && typeof browserCode === "string" && ["APPLE_SCRIPT_LOAD_FAILED", "APPLE_CALLBACK_MISSING", "APPLE_FRAME_ERROR", "APPLE_FRAME_SETUP_FAILED", "APPLE_TIMEOUT"].includes(browserCode)) {
      throw new CatalogError(error instanceof Error ? error.message : "Apple 직접 검색에 연결하지 못했어요.", browserCode);
    }
    throw new CatalogError(timedOut ? "음악 검색이 지연되고 있어요. 다시 검색해 주세요." : "Apple 음악 검색에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.", timedOut ? "APPLE_TIMEOUT" : "APPLE_NETWORK_ERROR");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

async function fromStores(urlFor: (country: string) => URL, options: Options): Promise<Track[]> {
  let failure: unknown;
  for (const country of ["kr", "us"]) {
    try {
      const songs = await fetchApple(urlFor(country), options);
      const tracks = songs.map(toTrack).filter((track): track is Track => track !== null);
      if (tracks.length) return tracks;
    } catch (error) {
      checkAborted(options.signal);
      // A country change cannot resolve a rate limit. Do not multiply requests.
      if (error instanceof CatalogError && error.upstreamStatus === 429) throw error;
      // Script transport cannot expose an HTTP status. Retry only a genuinely
      // empty catalog, rather than possibly repeating an invisible 429.
      if (options.request) throw error;
      failure = error;
    }
  }
  // An unavailable catalog must not be cached or presented as an empty search.
  if (failure) throw failure;
  return [];
}

async function cachedTracks(key: string, options: Options, load: () => Promise<Track[]>): Promise<Track[]> {
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.tracks;
  // Server callers share work. A browser caller's cancellation must stay local.
  const shared = !options.signal && !options.request;
  if (shared && pending.has(key)) return pending.get(key)!;
  const work = load().then(tracks => {
    checkAborted(options.signal);
    if (cache.size >= 100) cache.delete(cache.keys().next().value!);
    cache.set(key, { expires: Date.now() + CACHE_MS, tracks });
    return tracks;
  });
  if (shared) pending.set(key, work);
  try { return await work; }
  finally { if (shared && pending.get(key) === work) pending.delete(key); }
}

export async function searchCatalog(query: string, options: Options = {}): Promise<Track[]> {
  checkAborted(options.signal);
  const term = query.trim().slice(0, 100);
  if (term.length < 2) return [];
  return cachedTracks(`search:${term.toLowerCase()}`, options, () => fromStores(country => {
    const url = new URL("https://itunes.apple.com/search");
    url.search = new URLSearchParams({ term, country, media: "music", entity: "song", limit: "30", explicit: "No" }).toString();
    return url;
  }, options));
}

export async function lookupTrack(id: string, options: Options = {}): Promise<Track | null> {
  checkAborted(options.signal);
  if (!/^apple:\d{1,20}$/.test(id)) throw new Error("지원하지 않는 곡 ID예요.");
  const songs = await cachedTracks(`lookup:${id}`, options, () => fromStores(country => {
    const url = new URL("https://itunes.apple.com/lookup");
    url.search = new URLSearchParams({ id: id.slice(6), country, entity: "song" }).toString();
    return url;
  }, options));
  return songs.find(candidate => candidate.id === id) ?? null;
}
