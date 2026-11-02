import type { Track } from "./types";

type AppleSong = { trackId?: number; trackName?: string; artistName?: string; collectionName?: string; artworkUrl100?: string; trackViewUrl?: string; kind?: string };
type Options = { signal?: AbortSignal };
const cache = new Map<string, { expires: number; tracks: Track[] }>();
const lookupCache = new Map<string, { expires: number; track: Track | null }>();
const CACHE_MS = 5 * 60_000;

export class CatalogError extends Error {
  constructor(message: string, readonly code: string, readonly upstreamStatus?: number) {
    super(message);
    this.name = "CatalogError";
  }
}

function toTrack(song: AppleSong): Track | null {
  if (!song || typeof song !== "object" || song.kind !== "song" || !Number.isSafeInteger(song.trackId) || !song.trackId || !song.trackName || !song.artistName) return null;
  return { id: `apple:${song.trackId}`, title: song.trackName, artist: song.artistName, album: song.collectionName ?? "", artwork: song.artworkUrl100, url: song.trackViewUrl, seed: song.trackId % 24 };
}

async function fetchApple(url: URL, { signal }: Options): Promise<AppleSong[]> {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 10_000);
  try {
    const response = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) throw new CatalogError("Apple 음악 검색에 잠시 연결할 수 없어요. 잠시 후 다시 시도해 주세요.", "APPLE_HTTP_ERROR", response.status);
    let data: { results?: AppleSong[] };
    try { data = await response.json(); }
    catch { throw new CatalogError("Apple 음악 검색 결과를 확인하지 못했어요. 다시 검색해 주세요.", "APPLE_INVALID_RESPONSE"); }
    if (!data || !Array.isArray(data.results)) throw new CatalogError("Apple 음악 검색 결과를 확인하지 못했어요. 다시 검색해 주세요.", "APPLE_INVALID_RESPONSE");
    return data.results;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof CatalogError) throw error;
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
      options.signal?.throwIfAborted();
      failure = error;
    }
  }
  // An unavailable catalog must not be cached or presented as an empty search.
  if (failure) throw failure;
  return [];
}

export async function searchCatalog(query: string, options: Options = {}): Promise<Track[]> {
  options.signal?.throwIfAborted();
  const term = query.trim().slice(0, 100);
  if (term.length < 2) return [];
  const key = term.toLocaleLowerCase();
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.tracks;
  const tracks = await fromStores(country => {
    const url = new URL("https://itunes.apple.com/search");
    url.search = new URLSearchParams({ term, country, media: "music", entity: "song", limit: "30", explicit: "No" }).toString();
    return url;
  }, options);
  if (cache.size >= 100) cache.delete(cache.keys().next().value!);
  cache.set(key, { expires: Date.now() + CACHE_MS, tracks });
  return tracks;
}

export async function lookupTrack(id: string, options: Options = {}): Promise<Track | null> {
  options.signal?.throwIfAborted();
  if (!/^apple:\d{1,20}$/.test(id)) throw new Error("지원하지 않는 곡 ID예요.");
  const cached = lookupCache.get(id);
  if (cached && cached.expires > Date.now()) return cached.track;
  const songs = await fromStores(country => {
    const url = new URL("https://itunes.apple.com/lookup");
    url.search = new URLSearchParams({ id: id.slice(6), country, entity: "song" }).toString();
    return url;
  }, options);
  const track = songs.find(candidate => candidate.id === id) ?? null;
  if (lookupCache.size >= 100) lookupCache.delete(lookupCache.keys().next().value!);
  lookupCache.set(id, { expires: Date.now() + CACHE_MS, track });
  return track;
}
