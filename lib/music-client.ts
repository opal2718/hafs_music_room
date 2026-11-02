import { lookupTrack, searchCatalog } from "./catalog";
import type { Track } from "./types";
import { fetchAppleJsonp } from "./apple-jsonp";

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException("The request was aborted.", "AbortError");
}

/** Confirm the app session without sending any music query through the server. */
async function requireMusicSession(signal?: AbortSignal) {
  checkAborted(signal);
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch("/api/session", { signal: controller.signal, cache: "no-store" });
    if (response.status === 401) {
      if (typeof window !== "undefined") window.location.replace("/login");
      throw Object.assign(new Error("로그인이 만료됐어요. 다시 로그인해 주세요."), { status: 401 });
    }
    if (!response.ok) throw new Error("로그인 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || (data as { authenticated?: unknown }).authenticated !== true) throw new Error("로그인 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
    checkAborted(signal);
  } catch (error) {
    checkAborted(signal);
    if (error instanceof Error && "status" in error && error.status === 401) throw error;
    throw new Error("로그인 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

// Search and lookup go directly from the browser to Apple's documented
// callback endpoint. The app server handles session checks and saved data only.
export async function searchMusic(query: string, signal?: AbortSignal): Promise<Track[]> {
  await requireMusicSession(signal);
  return searchCatalog(query, { signal, request: fetchAppleJsonp });
}

export async function lookupMusic(id: string, signal?: AbortSignal): Promise<Track | null> {
  await requireMusicSession(signal);
  return lookupTrack(id, { signal, request: fetchAppleJsonp });
}
