"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { createDemoState, DEMO_TRACKS } from "@/lib/demo";
import type { AppState, BootstrapResponse, Track, UserProfile } from "@/lib/types";

export type BasicProfile = { id: string; name: string; handle: string; avatarColor: string };
type Notice = { id: number; message: string; error: boolean };
type ApiError = Error & { status?: number };
type AppContextValue = {
  state: AppState;
  user: UserProfile | null;
  guest: boolean;
  ready: boolean;
  config: BootstrapResponse | null;
  busy: string;
  api: <T = { state?: AppState }>(path: string, body?: unknown) => Promise<T>;
  mutate: (path: string, payload: unknown, demo: (state: AppState) => AppState, message?: string) => Promise<boolean>;
  toast: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
  login: (credential: string) => Promise<boolean>;
  logout: () => Promise<boolean>;
  cacheTracks: (tracks: Track[]) => void;
  resolveTrack: (id: string) => Track | undefined;
  blockedUsers: BasicProfile[];
  loadBlocked: () => Promise<void>;
  setBlockedUsers: Dispatch<SetStateAction<BasicProfile[]>>;
};

const AppContext = createContext<AppContextValue | null>(null);
const DEMO_KEY = "my-room-preview-v1";
const TRACK_CACHE_KEY = "my-room-track-cache-v1";
const freshDemo = () => structuredClone(createDemoState());
const isTrack = (value: unknown): value is Track => {
  if (!value || typeof value !== "object") return false;
  const track = value as Partial<Track>;
  return typeof track.id === "string" && typeof track.title === "string" && typeof track.artist === "string" && typeof track.album === "string" && typeof track.seed === "number" && Number.isFinite(track.seed);
};

function readGuestSnapshot(): AppState {
  const fallback = freshDemo();
  try {
    const value = JSON.parse(localStorage.getItem(DEMO_KEY) || "null") as Partial<AppState> | null;
    if (!value || value.profile?.id !== "demo-me" || !Array.isArray(value.tracks) || !Array.isArray(value.friends)) return fallback;
    return {
      ...fallback,
      ...value,
      version: Number.isSafeInteger(value.version) && Number(value.version) >= 0 ? Number(value.version) : 0,
      profile: { ...fallback.profile, ...value.profile, id: "demo-me" },
      room: { ...fallback.room, ...value.room },
      settings: { ...fallback.settings, ...value.settings },
      tracks: value.tracks.filter(isTrack),
      friends: value.friends.filter(friend => friend && typeof friend.id === "string" && typeof friend.name === "string" && friend.room && Array.isArray(friend.tracks)),
      requests: Array.isArray(value.requests) ? value.requests : fallback.requests,
      notifications: Array.isArray(value.notifications) ? value.notifications : fallback.notifications,
    };
  } catch { return fallback; }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(freshDemo);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<BootstrapResponse | null>(null);
  const [busy, setBusy] = useState("");
  const [blockedUsers, setBlockedUsers] = useState<BasicProfile[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [cacheRevision, setCacheRevision] = useState(0);
  const stateRef = useRef(state);
  const userRef = useRef<UserProfile | null>(null);
  const guestSnapshotRef = useRef(state);
  const configRef = useRef<BootstrapResponse | null>(null);
  const readyRef = useRef(false);
  const mountedRef = useRef(false);
  const authEpochRef = useRef(0);
  const dataRevisionRef = useRef(0);
  const actionRef = useRef<symbol | null>(null);
  const refreshRef = useRef<{ epoch: number; revision: number; promise: Promise<void> } | null>(null);
  const trackCacheRef = useRef(new Map<string, Track>());
  const toastTimersRef = useRef(new Set<ReturnType<typeof setTimeout>>());

  const toast = useCallback((message: string, error = false) => {
    if (!mountedRef.current) return;
    const id = Date.now() + Math.random();
    setNotices(current => [...current.slice(-3), { id, message, error }]);
    const timer = setTimeout(() => {
      toastTimersRef.current.delete(timer);
      if (mountedRef.current) setNotices(current => current.filter(notice => notice.id !== id));
    }, 4200);
    toastTimersRef.current.add(timer);
  }, []);

  const publishConfig = useCallback((next: BootstrapResponse | null) => {
    configRef.current = next;
    if (mountedRef.current) setConfig(next);
  }, []);

  const clearTrackCache = useCallback(() => {
    trackCacheRef.current.clear();
    try { sessionStorage.removeItem(TRACK_CACHE_KEY); } catch { /* Storage may be disabled. */ }
    if (mountedRef.current) setCacheRevision(value => value + 1);
  }, []);

  const restoreTrackCache = useCallback((owner: string) => {
    trackCacheRef.current.clear();
    try {
      const saved = JSON.parse(sessionStorage.getItem(TRACK_CACHE_KEY) || "null") as { owner?: string; tracks?: unknown[] } | null;
      if (saved?.owner === owner && Array.isArray(saved.tracks)) {
        for (const track of saved.tracks.filter(isTrack).slice(-200)) trackCacheRef.current.set(track.id, track);
      } else sessionStorage.removeItem(TRACK_CACHE_KEY);
    } catch { /* A fresh lookup can restore a missing cached track. */ }
    if (mountedRef.current) setCacheRevision(value => value + 1);
  }, []);

  const publishState = useCallback((next: AppState) => {
    stateRef.current = next;
    if (mountedRef.current) setState(next);
  }, []);

  const enterGuest = useCallback((nextConfig?: BootstrapResponse | null) => {
    const wasSignedIn = userRef.current !== null;
    if (wasSignedIn) {
      authEpochRef.current += 1;
      clearTrackCache();
    }
    userRef.current = null;
    dataRevisionRef.current += 1;
    publishState(guestSnapshotRef.current);
    if (mountedRef.current) { setUser(null); setBlockedUsers([]); }
    publishConfig(nextConfig ?? (configRef.current ? { ...configRef.current, user: null, state: null, googleNonce: null } : null));
  }, [clearTrackCache, publishConfig, publishState]);

  const api = useCallback(async <T = { state?: AppState },>(path: string, body?: unknown): Promise<T> => {
    const origin = window.location.origin;
    const target = new URL(`/api/${path}`, origin);
    if (target.origin !== origin || !target.pathname.startsWith("/api/") || path.startsWith("/") || path.includes("\\")) throw new Error("지원하지 않는 요청 경로예요.");
    const epoch = authEpochRef.current;
    const response = await fetch(`${target.pathname}${target.search}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({ error: "요청을 완료하지 못했어요." })) as { error?: string };
    if (!response.ok) {
      if (response.status === 401 && epoch === authEpochRef.current && userRef.current) {
        enterGuest();
        toast("로그인이 만료됐어요. 다시 로그인해 주세요.");
      }
      throw Object.assign(new Error(result.error || "잠시 후 다시 시도해 주세요."), { status: response.status });
    }
    if (path.split("?")[0] === "account/delete" && epoch === authEpochRef.current && userRef.current) enterGuest();
    return result as T;
  }, [enterGuest, toast]);

  const applyBootstrap = useCallback((next: BootstrapResponse, epoch: number, revision: number) => {
    if (!mountedRef.current || epoch !== authEpochRef.current) return;
    publishConfig(next);
    const incoming = next.user && next.state && next.state.profile.id === next.user.id ? next : null;
    if (!incoming?.user || !incoming.state) {
      if (userRef.current) {
        enterGuest({ ...next, user: null, state: null });
        toast("로그인이 만료됐어요. 다시 로그인해 주세요.");
      } else if (!readyRef.current) restoreTrackCache("guest");
      return;
    }
    const changed = incoming.user.id !== userRef.current?.id;
    if (changed) {
      if (readyRef.current) clearTrackCache();
      else restoreTrackCache(incoming.user.id);
      authEpochRef.current += 1;
      if (mountedRef.current) setBlockedUsers([]);
    } else if (revision !== dataRevisionRef.current || incoming.state.version < stateRef.current.version) return;
    userRef.current = incoming.user;
    dataRevisionRef.current += 1;
    setUser(incoming.user);
    publishState(incoming.state);
  }, [clearTrackCache, enterGuest, publishConfig, publishState, restoreTrackCache, toast]);

  const refresh = useCallback((): Promise<void> => {
    const epoch = authEpochRef.current;
    const revision = dataRevisionRef.current;
    if (refreshRef.current?.epoch === epoch && refreshRef.current.revision === revision) return refreshRef.current.promise;
    const promise = (async () => {
      const next = await api<BootstrapResponse>("bootstrap");
      applyBootstrap(next, epoch, revision);
    })();
    refreshRef.current = { epoch, revision, promise };
    void promise.finally(() => { if (refreshRef.current?.promise === promise) refreshRef.current = null; }).catch(() => {});
    return promise;
  }, [api, applyBootstrap]);

  useEffect(() => {
    mountedRef.current = true;
    let live = true;
    const snapshot = readGuestSnapshot();
    guestSnapshotRef.current = snapshot;
    publishState(snapshot);
    void refresh().catch(() => { if (live && !userRef.current) restoreTrackCache("guest"); }).finally(() => {
      if (!live) return;
      readyRef.current = true;
      setReady(true);
    });
    return () => {
      live = false;
      mountedRef.current = false;
      for (const timer of toastTimersRef.current) clearTimeout(timer);
      toastTimersRef.current.clear();
    };
  }, [publishState, refresh, restoreTrackCache]);

  const cacheTracks = useCallback((tracks: Track[]) => {
    for (const track of tracks.filter(isTrack)) {
      trackCacheRef.current.delete(track.id);
      trackCacheRef.current.set(track.id, track);
    }
    while (trackCacheRef.current.size > 200) trackCacheRef.current.delete(trackCacheRef.current.keys().next().value!);
    try { sessionStorage.setItem(TRACK_CACHE_KEY, JSON.stringify({ owner: userRef.current?.id ?? "guest", tracks: [...trackCacheRef.current.values()] })); } catch { /* Cache is optional. */ }
    if (mountedRef.current) setCacheRevision(value => value + 1);
  }, []);

  const resolveTrack = useCallback((id: string): Track | undefined => {
    const current = stateRef.current;
    return current.tracks.find(track => track.id === id)
      ?? current.friends.flatMap(friend => friend.tracks).find(track => track.id === id)
      ?? current.notifications.find(notice => notice.track?.id === id)?.track
      ?? DEMO_TRACKS.find(track => track.id === id)
      ?? trackCacheRef.current.get(id);
  }, []);

  const mutate = useCallback(async (path: string, payload: unknown, demo: (current: AppState) => AppState, message?: string): Promise<boolean> => {
    if (!readyRef.current || actionRef.current) return false;
    const action = Symbol(path);
    actionRef.current = action;
    const epoch = authEpochRef.current;
    dataRevisionRef.current += 1;
    setBusy(path);
    try {
      const data = payload && typeof payload === "object" && !Array.isArray(payload) ? payload as Record<string, unknown> : {};
      if (!userRef.current) {
        if (data.expectedVersion !== undefined && data.expectedVersion !== stateRef.current.version) throw Object.assign(new Error("다른 화면에서 변경된 내용이 있어요. 초안을 유지한 채 최신 내용을 확인해 주세요."), { status: 409 });
        const next = demo(structuredClone(stateRef.current));
        if (next.profile.id !== "demo-me") throw new Error("체험용 방의 정보를 확인할 수 없어요.");
        next.version = Math.max(stateRef.current.version + 1, next.version);
        guestSnapshotRef.current = next;
        publishState(next);
        try { localStorage.setItem(DEMO_KEY, JSON.stringify(next)); } catch { /* The current session remains usable without persistent storage. */ }
      } else {
        const result = await api<{ state?: AppState }>(path, { expectedVersion: stateRef.current.version, ...data });
        if (!mountedRef.current || epoch !== authEpochRef.current) return false;
        if (result.state) {
          userRef.current = result.state.profile;
          setUser(result.state.profile);
          publishState(result.state);
        }
      }
      dataRevisionRef.current += 1;
      if (message) toast(message);
      return true;
    } catch (error) {
      if ((error as ApiError).status === 409 && userRef.current && epoch === authEpochRef.current) await refresh().catch(() => {});
      if (mountedRef.current && (epoch === authEpochRef.current || (error as ApiError).status === 401)) toast(error instanceof Error ? error.message : "저장하지 못했어요.", true);
      return false;
    } finally {
      if (actionRef.current === action) { actionRef.current = null; if (mountedRef.current) setBusy(""); }
    }
  }, [api, publishState, refresh, toast]);

  const login = useCallback(async (credential: string): Promise<boolean> => {
    if (!readyRef.current || actionRef.current) return false;
    const action = Symbol("login");
    actionRef.current = action;
    const epoch = authEpochRef.current;
    dataRevisionRef.current += 1;
    setBusy("login");
    let failed = false;
    try {
      const next = await api<BootstrapResponse>("auth/google", { credential });
      if (!mountedRef.current || epoch !== authEpochRef.current) return false;
      if (!next.user || !next.state || next.state.profile.id !== next.user.id) throw new Error("로그인 정보를 확인할 수 없어요.");
      clearTrackCache();
      authEpochRef.current += 1;
      dataRevisionRef.current += 1;
      userRef.current = next.user;
      setUser(next.user);
      setBlockedUsers([]);
      publishState(next.state);
      publishConfig(next);
      toast("나만의 방에 오신 걸 환영해요.");
      return true;
    } catch (error) {
      failed = true;
      toast(error instanceof Error ? error.message : "로그인하지 못했어요.", true);
      return false;
    } finally {
      if (actionRef.current === action) { actionRef.current = null; if (mountedRef.current) setBusy(""); }
      if (failed && mountedRef.current && epoch === authEpochRef.current) await refresh().catch(() => {});
    }
  }, [api, clearTrackCache, publishConfig, publishState, refresh, toast]);

  const logout = useCallback(async (): Promise<boolean> => {
    if (actionRef.current) return false;
    if (!userRef.current) return true;
    const action = Symbol("logout");
    actionRef.current = action;
    const epoch = authEpochRef.current;
    dataRevisionRef.current += 1;
    setBusy("logout");
    try {
      await api("auth/logout", {});
      if (!mountedRef.current || epoch !== authEpochRef.current) return false;
      enterGuest();
      toast("로그아웃했어요.");
      void refresh().catch(() => {});
      return true;
    } catch (error) {
      toast(error instanceof Error ? error.message : "로그아웃하지 못했어요.", true);
      return false;
    } finally {
      if (actionRef.current === action) { actionRef.current = null; if (mountedRef.current) setBusy(""); }
    }
  }, [api, enterGuest, refresh, toast]);

  const loadBlocked = useCallback(async (): Promise<void> => {
    if (!userRef.current) { if (mountedRef.current) setBlockedUsers([]); return; }
    const epoch = authEpochRef.current;
    const result = await api<{ users: BasicProfile[] }>("blocks");
    if (mountedRef.current && epoch === authEpochRef.current) setBlockedUsers(Array.isArray(result.users) ? result.users : []);
  }, [api]);

  useEffect(() => {
    if (!ready || !user?.id) return;
    const owner = user.id;
    const epoch = authEpochRef.current;
    const presence = (active: boolean) => {
      if (userRef.current?.id !== owner || epoch !== authEpochRef.current) return;
      void fetch("/api/presence", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active }), keepalive: true }).then(response => {
        if (response.status === 401 && epoch === authEpochRef.current) { enterGuest(); toast("로그인이 만료됐어요. 다시 로그인해 주세요."); }
      }).catch(() => {});
    };
    const update = () => {
      presence(document.visibilityState === "visible");
      if (document.visibilityState === "visible" && !actionRef.current) void refresh().catch(() => {});
    };
    const hide = () => presence(false);
    update();
    const interval = setInterval(update, 30000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("pagehide", hide);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("pagehide", hide);
    };
  }, [enterGuest, ready, refresh, toast, user?.id]);

  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted || !mountedRef.current) return;
      const snapshot = readGuestSnapshot();
      guestSnapshotRef.current = snapshot;
      dataRevisionRef.current += 1;
      const owner = userRef.current?.id;
      const epoch = authEpochRef.current;
      if (!owner) {
        publishState(snapshot);
        restoreTrackCache("guest");
      }
      void refresh().then(() => {
        if (owner && userRef.current?.id === owner && epoch === authEpochRef.current && document.visibilityState === "visible") {
          return api("presence", { active: true }).then(() => {});
        }
      }).catch(() => {});
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [api, publishState, refresh, restoreTrackCache]);

  const value = useMemo<AppContextValue>(() => ({ state, user, guest: !user, ready, config, busy, api, mutate, toast, refresh, login, logout, cacheTracks, resolveTrack, blockedUsers, loadBlocked, setBlockedUsers }), [state, user, ready, config, busy, api, mutate, toast, refresh, login, logout, cacheTracks, resolveTrack, blockedUsers, loadBlocked, cacheRevision]);

  return <AppContext.Provider value={value}>{children}<div className="toast-stack" role="status" aria-live="polite">{notices.map(notice => <div className={`toast${notice.error ? " error" : ""}`} key={notice.id}>{notice.message}</div>)}</div></AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error("useApp must be used inside AppProvider.");
  return context;
}
