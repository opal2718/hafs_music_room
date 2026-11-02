import type { Track } from "./types";

type AppleSong = { trackId?: number; trackName?: string; artistName?: string; collectionName?: string; artworkUrl100?: string; trackViewUrl?: string; kind?: string };
const cache = new Map<string, { expires: number; tracks: Track[] }>();
const lookupCache = new Map<string, { expires: number; track: Track | null }>();

function toTrack(song: AppleSong): Track | null {
  if (song.kind !== "song" || !song.trackId || !song.trackName || !song.artistName) return null;
  return { id: `apple:${song.trackId}`, title: song.trackName, artist: song.artistName, album: song.collectionName ?? "", artwork: song.artworkUrl100, url: song.trackViewUrl, seed: song.trackId % 24 };
}

async function fetchApple(url: URL): Promise<AppleSong[]> {
  const response = await fetch(url.toString(), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("음악 검색 서비스에 잠시 연결할 수 없어요. 잠시 후 다시 시도해 주세요.");
  const data = await response.json() as { results?: AppleSong[] };
  if (!Array.isArray(data.results)) throw new Error("음악 검색 결과를 확인할 수 없어요. 잠시 후 다시 시도해 주세요.");
  return data.results;
}

async function searchStore(term: string, country: "kr" | "us"): Promise<AppleSong[]> {
  const url = new URL("https://itunes.apple.com/search");
  url.search = new URLSearchParams({ term, country, media: "music", entity: "song", limit: "30", explicit: "No" }).toString();
  return fetchApple(url);
}

export async function searchCatalog(query: string): Promise<Track[]> {
  const term = query.trim().slice(0, 100);
  if (term.length < 2) return [];
  const key = term.toLocaleLowerCase();
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.tracks;
  let songs = await searchStore(term, "kr");
  if (songs.length === 0) songs = await searchStore(term, "us");
  const tracks = songs.map(toTrack).filter((track): track is Track => track !== null);
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  cache.set(key, { expires: Date.now() + 60000, tracks });
  return tracks;
}

export async function lookupTrack(id: string): Promise<Track | null> {
  if (!/^apple:\d{1,20}$/.test(id)) throw new Error("지원하지 않는 곡 ID예요.");
  const cached = lookupCache.get(id);
  if (cached && cached.expires > Date.now()) return cached.track;
  const lookup = async (country: "kr" | "us") => {
    const url = new URL("https://itunes.apple.com/lookup");
    url.search = new URLSearchParams({ id: id.slice(6), country, entity: "song" }).toString();
    return fetchApple(url);
  };
  let songs = await lookup("kr");
  if (songs.length === 0) songs = await lookup("us");
  const track = songs.map(toTrack).find(candidate => candidate?.id === id) ?? null;
  if (lookupCache.size > 100) lookupCache.delete(lookupCache.keys().next().value!);
  lookupCache.set(id, { expires: Date.now() + 60000, track });
  return track;
}
