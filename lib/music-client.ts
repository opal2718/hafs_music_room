import { lookupTrack, searchCatalog } from "./catalog";
import type { Track } from "./types";
import { fetchAppleJsonp } from "./apple-jsonp";

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException("The request was aborted.", "AbortError");
}

async function fromApp<T>(path: string, signal?: AbortSignal): Promise<{ status: number; data: T } | null> {
  checkAborted(signal);
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const response = await fetch(path, { signal: controller.signal });
    if (!response.ok) return { status: response.status, data: {} as T };
    return { status: response.status, data: await response.json() as T };
  } catch {
    checkAborted(signal);
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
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
  return searchCatalog(query, { signal, request: fetchAppleJsonp });
}

export async function lookupMusic(id: string, signal?: AbortSignal): Promise<Track | null> {
  const result = await fromApp<{ track?: Track }>(`/api/tracks/${encodeURIComponent(id)}`, signal);
  requireMusicSession(result?.status);
  if (result?.status === 404) return null;
  if (result?.status === 200 && result.data.track) return result.data.track;
  return lookupTrack(id, { signal, request: fetchAppleJsonp });
}
