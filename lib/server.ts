import { env } from "cloudflare:workers";
import { CatalogError, lookupTrack, searchCatalog } from "./catalog";
import { catalogRelay } from "./catalog-relay";
import { hashSessionToken as hash, sessionToken, sessionUser, SessionStoreError, SESSION_COOKIE } from "./session";
import { DEFAULT_ROOM, type AppNotification, type AppState, type Friend, type FriendRequest, type RoomConfig, type Track, type UserProfile } from "./types";

type UserRow = { id: string; google_sub: string; handle: string; friend_code: string; name: string; bio: string; avatar_color: string; room_json: string; tracks_json: string; featured_id: string | null; settings_json: string; version: number; created_at: string };
type RelationRow = { id: string; pair_key: string; requester_id: string; recipient_id: string; status: string; created_at: string };
type GoogleClaims = { iss: string; aud: string; exp: number; iat: number; sub: string; email_verified?: boolean; name?: string; nonce?: string };
type GoogleJwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
const COOKIE = SESSION_COOKIE;
const NONCE_COOKIE = "myroom_google_nonce";
const SESSION_SECONDS = 60 * 60 * 24 * 30;
let keysCache: { keys: GoogleJwk[]; expires: number } | null = null;

class ApiError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

function db(): D1Database {
  const binding = (env as Cloudflare.Env).DB;
  if (!binding) throw new ApiError("저장소 연결을 준비하고 있어요. 잠시 후 다시 시도해 주세요.", 503);
  return binding;
}
function clientId(): string | null {
  const id = (env as Cloudflare.Env & { GOOGLE_CLIENT_ID?: string }).GOOGLE_CLIENT_ID;
  return id && id.endsWith(".apps.googleusercontent.com") ? id : null;
}
function catalogConfig() {
  return env as Cloudflare.Env & { CATALOG_RELAY_URL?: string; CATALOG_RELAY_SECRET?: string };
}
function catalogTransport(): "browser" | "relay" {
  const config = catalogConfig();
  if (config.CATALOG_TRANSPORT === "browser") return "browser";
  return config.CATALOG_RELAY_URL && config.CATALOG_RELAY_SECRET ? "relay" : "browser";
}
function catalogOptions() {
  const config = catalogConfig();
  // The explicit browser mode also prevents stale relay settings from being used by API routes.
  if (config.CATALOG_TRANSPORT === "browser") return {};
  return { request: catalogRelay(config.CATALOG_RELAY_URL, config.CATALOG_RELAY_SECRET) };
}
function parse<T>(value: string, fallback: T): T { try { return JSON.parse(value) as T; } catch { return fallback; } }
function randomToken(bytes = 32): string { return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), b => b.toString(16).padStart(2, "0")).join(""); }
function uid(): string { return crypto.randomUUID(); }
function now(): string { return new Date().toISOString(); }
function cookieValue(request: Request, name: string): string | null {
  const value = request.headers.get("cookie")?.split(";").map(s => s.trim()).find(s => s.startsWith(`${name}=`))?.slice(name.length + 1);
  return value && /^[a-f0-9]{32,128}$/.test(value) ? value : null;
}
function cookie(request: Request, name: string, value: string, seconds: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure}`;
}
function response(body: unknown, status = 200, cookies: string[] = []): Response {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  cookies.forEach(value => headers.append("Set-Cookie", value));
  return new Response(JSON.stringify(body), { status, headers });
}
function text(value: unknown, field: string, max = 100, min = 0): string {
  if (typeof value !== "string") throw new ApiError(`${field}을 확인해 주세요.`);
  const result = value.trim();
  if (result.length < min || result.length > max) throw new ApiError(`${field}은 ${min ? `${min}~` : ""}${max}자 이내로 입력해 주세요.`);
  return result;
}
function profile(user: UserRow): UserProfile { return { id: user.id, handle: user.handle, name: user.name, bio: user.bio, avatarColor: user.avatar_color, friendCode: user.friend_code }; }
function settings(user: UserRow): AppState["settings"] { return { privateRoom: false, showOnline: false, notifyFeatured: false, preferredMusicPlatform: "apple", ...parse<Partial<AppState["settings"]>>(user.settings_json, {}) }; }
function tracks(user: UserRow): Track[] { return parse<Track[]>(user.tracks_json, []); }
function room(user: UserRow): RoomConfig { return { ...DEFAULT_ROOM, ...parse<Partial<RoomConfig>>(user.room_json, {}) }; }
function pairKey(a: string, b: string): string { return [a, b].sort().join(":"); }

async function currentUser(request: Request): Promise<UserRow | null> {
  return sessionUser<UserRow>(request, (env as Cloudflare.Env).DB);
}
async function requireUser(request: Request): Promise<UserRow> {
  const user = await currentUser(request);
  if (!user) throw new ApiError("Google 로그인 후 이용할 수 있어요.", 401);
  return user;
}
async function isBlocked(a: string, b: string): Promise<boolean> {
  return !!await db().prepare("SELECT id FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?) LIMIT 1").bind(a, b, b, a).first();
}

export async function getState(user: UserRow): Promise<AppState> {
  const relations = (await db().prepare("SELECT * FROM friendships WHERE requester_id = ? OR recipient_id = ?").bind(user.id, user.id).all<RelationRow>()).results;
  const friends: Friend[] = [];
  const requests: FriendRequest[] = [];
  for (const relation of relations) {
    const otherId = relation.requester_id === user.id ? relation.recipient_id : relation.requester_id;
    const other = await db().prepare("SELECT * FROM users WHERE id = ?").bind(otherId).first<UserRow>();
    if (!other || await isBlocked(user.id, otherId)) continue;
    if (relation.status === "pending") {
      requests.push({ id: relation.id, name: other.name, handle: other.handle, avatarColor: other.avatar_color, direction: relation.requester_id === user.id ? "outgoing" : "incoming" });
    } else if (relation.status === "accepted") {
      const hidden = !!settings(other).privateRoom;
      const activity = settings(other).showOnline ? await db().prepare("SELECT active, last_seen FROM presence WHERE user_id = ?").bind(other.id).first<{ active: number; last_seen: number }>() : null;
      const online = activity ? !!activity.active && Date.now() - activity.last_seen < 90000 : undefined;
      friends.push({ id: other.id, name: other.name, handle: other.handle, bio: hidden ? "" : other.bio, avatarColor: other.avatar_color, room: hidden ? DEFAULT_ROOM : room(other), tracks: hidden ? [] : tracks(other), featuredId: hidden ? null : other.featured_id, privateRoom: hidden, online });
    }
  }
  const events = (await db().prepare("SELECT n.*, u.name AS actor_name FROM notifications n JOIN users u ON u.id = n.actor_id WHERE n.user_id = ? AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ? AND b.blocked_id = n.actor_id) OR (b.user_id = n.actor_id AND b.blocked_id = ?)) AND (n.type != 'featured' OR (COALESCE(json_extract(u.settings_json, '$.privateRoom'), 0) = 0 AND u.featured_id IS NOT NULL AND json_extract(n.track_json, '$.id') = u.featured_id AND EXISTS (SELECT 1 FROM friendships f WHERE f.status = 'accepted' AND ((f.requester_id = n.actor_id AND f.recipient_id = n.user_id) OR (f.requester_id = n.user_id AND f.recipient_id = n.actor_id))))) ORDER BY n.created_at DESC LIMIT 100").bind(user.id, user.id, user.id).all<{ id: string; type: AppNotification["type"]; actor_id: string; actor_name: string; is_anonymous: number; track_json: string | null; is_read: number; created_at: string; request_id: string | null }>()).results;
  return {
    version: user.version, profile: profile(user), room: room(user), tracks: tracks(user), featuredId: user.featured_id, settings: settings(user), friends, requests,
    notifications: events.map(event => {
      const anonymous = event.type === "recommendation" && event.is_anonymous === 1;
      return { id: event.id, type: event.type, actorName: anonymous ? "익명의 친구" : event.actor_name, actorId: anonymous ? null : event.actor_id, anonymous, track: event.track_json ? parse<Track | undefined>(event.track_json, undefined) : undefined, read: !!event.is_read, createdAt: event.created_at, requestId: anonymous ? undefined : event.request_id ?? undefined };
    }),
  };
}

async function updateUser(user: UserRow, values: Partial<{ name: string; bio: string; avatar_color: string; room_json: string; tracks_json: string; featured_id: string | null; settings_json: string }>): Promise<UserRow> {
  const allowed = ["name", "bio", "avatar_color", "room_json", "tracks_json", "featured_id", "settings_json"];
  const entries = Object.entries(values).filter(([key]) => allowed.includes(key));
  if (!entries.length) return user;
  const result = await db().prepare(`UPDATE users SET ${entries.map(([key]) => `${key} = ?`).join(", ")}, version = version + 1 WHERE id = ? AND version = ?`).bind(...entries.map(([, value]) => value), user.id, user.version).run();
  if (!result.meta.changes) throw new ApiError("다른 화면에서 변경된 내용이 있어요. 새로고침한 뒤 다시 시도해 주세요.", 409);
  return (await db().prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first<UserRow>())!;
}
function validateRoom(value: unknown, allowedTrackIds: Set<string>): RoomConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ApiError("방 설정을 확인해 주세요.");
  const input = value as Record<string, unknown>;
  const result = { ...DEFAULT_ROOM };
  for (const key of ["wall", "floor", "rug", "chair", "poster", "head", "accessory"] as const) {
    if (input[key] !== undefined) {
      const item = text(input[key], "꾸미기 항목", 40, 1);
      if (!/^(#[a-fA-F0-9]{3,8}|[a-zA-Z0-9_-]+)$/.test(item)) throw new ApiError("사용할 수 없는 꾸미기 항목이에요.");
      result[key] = item;
    }
  }
  if (input.slotTracks !== undefined) {
    if (!Array.isArray(input.slotTracks) || input.slotTracks.length > 6 || input.slotTracks.some(id => id !== null && (typeof id !== "string" || !allowedTrackIds.has(id)))) throw new ApiError("벽에는 내 목록에 저장한 곡을 6개까지 연결할 수 있어요.");
    result.slotTracks = Array.from({ length: 6 }, (_, index) => input.slotTracks instanceof Array ? input.slotTracks[index] ?? null : null);
  }
  return result;
}
function validateTrack(value: unknown): Track {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ApiError("곡 정보를 확인해 주세요.");
  const input = value as Record<string, unknown>;
  const result: Track = { id: text(input.id, "곡 ID", 100, 1), title: text(input.title, "곡 제목", 300, 1), artist: text(input.artist, "아티스트", 300, 1), album: text(input.album ?? "", "앨범", 300), seed: typeof input.seed === "number" && Number.isFinite(input.seed) ? Math.abs(Math.floor(input.seed)) % 1000 : 0 };
  if (input.url) {
    try { const url = new URL(text(input.url, "곡 링크", 2000)); if (url.protocol !== "https:" || !["music.apple.com", "itunes.apple.com", "open.spotify.com"].includes(url.hostname)) throw new Error(); result.url = url.href; } catch { throw new ApiError("지원하지 않는 곡 링크예요."); }
  }
  if (input.artwork) {
    try { const url = new URL(text(input.artwork, "커버 링크", 2000)); if (url.protocol !== "https:" || !(url.hostname.endsWith(".mzstatic.com") || url.hostname === "i.scdn.co")) throw new Error(); result.artwork = url.href; } catch { throw new ApiError("지원하지 않는 커버 이미지예요."); }
  }
  return result;
}

function decodePart(value: string): Uint8Array<ArrayBuffer> {
  try { return Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=")), c => c.charCodeAt(0)); } catch { throw new ApiError("로그인 정보를 확인할 수 없어요.", 401); }
}
async function googleKeys(force = false): Promise<GoogleJwk[]> {
  if (!force && keysCache && keysCache.expires > Date.now()) return keysCache.keys;
  const result = await fetch("https://www.googleapis.com/oauth2/v3/certs", { signal: AbortSignal.timeout(10000) });
  if (!result.ok) throw new ApiError("Google에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.", 503);
  const payload = await result.json() as { keys?: GoogleJwk[] };
  if (!Array.isArray(payload.keys)) throw new ApiError("Google 인증키를 확인할 수 없어요.", 503);
  const ttl = Number(result.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] ?? 3600);
  keysCache = { keys: payload.keys, expires: Date.now() + Math.min(ttl, 86400) * 1000 };
  return payload.keys;
}
async function verifyGoogle(credential: string, audience: string, nonce: string): Promise<GoogleClaims> {
  const parts = credential.split(".");
  if (parts.length !== 3 || credential.length > 16000) throw new ApiError("Google 로그인 정보를 확인할 수 없어요.", 401);
  let header: { alg?: string; kid?: string }; let claims: GoogleClaims;
  try { header = JSON.parse(new TextDecoder().decode(decodePart(parts[0]))); claims = JSON.parse(new TextDecoder().decode(decodePart(parts[1]))); if (!header || typeof header !== "object" || !claims || typeof claims !== "object") throw new Error(); } catch { throw new ApiError("Google 로그인 정보가 올바르지 않아요.", 401); }
  if (header.alg !== "RS256" || !header.kid) throw new ApiError("Google 로그인 정보가 올바르지 않아요.", 401);
  let jwk = (await googleKeys()).find(key => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) jwk = (await googleKeys(true)).find(key => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) throw new ApiError("Google 인증키가 갱신되었어요. 다시 로그인해 주세요.", 401);
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, decodePart(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  const timestamp = Math.floor(Date.now() / 1000);
  if (!valid || !["accounts.google.com", "https://accounts.google.com"].includes(claims.iss) || claims.aud !== audience || typeof claims.exp !== "number" || claims.exp <= timestamp || typeof claims.iat !== "number" || claims.iat > timestamp + 60 || claims.iat < timestamp - 3600 || typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 255 || claims.email_verified !== true || claims.nonce !== nonce) throw new ApiError("로그인이 만료되었거나 확인할 수 없어요. 다시 로그인해 주세요.", 401);
  return claims;
}

async function bootstrap(request: Request): Promise<Response> {
  const user = await currentUser(request);
  const googleClientId = clientId();
  const googleNonce = !user && googleClientId ? randomToken(24) : null;
  return response({ googleClientId, googleNonce, user: user ? profile(user) : null, state: user ? await getState(user) : null }, 200, googleNonce ? [cookie(request, NONCE_COOKIE, googleNonce, 600)] : []);
}

export async function handleApi(request: Request, path: string[]): Promise<Response> {
  try {
    const route = path.join("/");
    const url = new URL(request.url);
    if (request.method === "GET") {
      if (route === "bootstrap") return await bootstrap(request);
      const user = await requireUser(request);
      if (route === "session") {
        return response({ authenticated: true, catalogTransport: catalogTransport() });
      }
      if (route === "search") return response({ tracks: await searchCatalog(url.searchParams.get("q") ?? "", catalogOptions()) });
      if (path[0] === "tracks") {
        let id = path[1];
        try { id = decodeURIComponent(id ?? ""); } catch { throw new ApiError("올바른 곡 ID를 확인해 주세요."); }
        if (path.length !== 2 || !id || !/^apple:\d{1,20}$/.test(id)) throw new ApiError("올바른 곡 ID를 확인해 주세요.");
        const track = await lookupTrack(id, catalogOptions());
        if (!track) throw new ApiError("이 곡을 찾을 수 없어요. 제공이 중단되었을 수 있어요.", 404);
        return response({ track });
      }
      if (route === "users") {
        const query = (url.searchParams.get("q") ?? "").trim().replace(/^@/, "");
        if (query.length < 2) return response({ users: [] });
        const found = (await db().prepare("SELECT id, name, handle, avatar_color FROM users u WHERE id != ? AND (handle LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\') AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ? AND b.blocked_id = u.id) OR (b.user_id = u.id AND b.blocked_id = ?)) LIMIT 20").bind(user.id, `%${query.replace(/[\\%_]/g, "\\$&")}%`, `%${query.replace(/[\\%_]/g, "\\$&")}%`, user.id, user.id).all<{ id: string; name: string; handle: string; avatar_color: string }>()).results;
        return response({ users: found.map(u => ({ id: u.id, name: u.name, handle: u.handle, avatarColor: u.avatar_color })) });
      }
      if (route === "notifications") return response({ notifications: (await getState(user)).notifications });
      if (route === "blocks") {
        const blocked = (await db().prepare("SELECT u.id, u.name, u.handle, u.avatar_color FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ? ORDER BY b.created_at DESC").bind(user.id).all<{ id: string; name: string; handle: string; avatar_color: string }>()).results;
        return response({ users: blocked.map(u => ({ id: u.id, name: u.name, handle: u.handle, avatarColor: u.avatar_color })) });
      }
      if (route === "state") return response({ state: await getState(user) });
      throw new ApiError("찾을 수 없는 요청이에요.", 404);
    }
    if (request.method !== "POST") return response({ error: "지원하지 않는 요청 방식이에요." }, 405);
    if (request.headers.get("origin") !== url.origin || !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiError("요청 출처를 확인할 수 없어요.", 403);
    const rawBody = await request.text();
    if (rawBody.length > 100000) throw new ApiError("요청 내용이 너무 커요.", 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(rawBody); if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error(); } catch { throw new ApiError("입력 내용을 확인해 주세요."); }
    if (route === "auth/google") {
      const id = clientId();
      if (!id) throw new ApiError("Google 로그인 연결을 준비하고 있어요. 잠시 후 다시 시도해 주세요.", 503);
      const nonce = cookieValue(request, NONCE_COOKIE);
      if (!nonce) throw new ApiError("로그인 화면을 새로 연 뒤 다시 시도해 주세요.", 401);
      const claims = await verifyGoogle(text(body.credential, "Google 로그인 정보", 16000, 1), id, nonce);
      let user = await db().prepare("SELECT * FROM users WHERE google_sub = ?").bind(claims.sub).first<UserRow>();
      if (!user) {
        const userId = uid();
        const handle = `room_${randomToken(5)}`;
        const friendCode = randomToken(4).toUpperCase();
        const displayName = typeof claims.name === "string" ? claims.name.trim().slice(0, 30) : "새로운 이웃";
        await db().prepare("INSERT OR IGNORE INTO users (id, google_sub, handle, friend_code, name, bio, avatar_color, room_json, tracks_json, settings_json, created_at) VALUES (?, ?, ?, ?, ?, '', ?, ?, '[]', ?, ?)").bind(userId, claims.sub, handle, friendCode, displayName || "새로운 이웃", DEFAULT_ROOM.head, JSON.stringify(DEFAULT_ROOM), JSON.stringify({ privateRoom: false, showOnline: false }), now()).run();
        user = await db().prepare("SELECT * FROM users WHERE google_sub = ?").bind(claims.sub).first<UserRow>();
      }
      if (!user) throw new ApiError("계정을 만들지 못했어요. 다시 시도해 주세요.", 500);
      const token = randomToken();
      await db().prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await hash(token), user.id, Math.floor(Date.now() / 1000) + SESSION_SECONDS).run();
      return response({ googleClientId: id, googleNonce: null, user: profile(user), state: await getState(user) }, 200, [cookie(request, COOKIE, token, SESSION_SECONDS), cookie(request, NONCE_COOKIE, "", 0)]);
    }
    if (route === "auth/logout") {
      const token = sessionToken(request);
      if (token) {
        const tokenHash = await hash(token);
        await db().batch([
          db().prepare("UPDATE presence SET active = 0, last_seen = ? WHERE user_id IN (SELECT user_id FROM sessions WHERE token_hash = ?)").bind(Date.now(), tokenHash),
          db().prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash),
        ]);
      }
      return response({ ok: true }, 200, [cookie(request, COOKIE, "", 0)]);
    }
    let user = await requireUser(request);
    if (body.expectedVersion !== undefined) {
      if (typeof body.expectedVersion !== "number" || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) throw new ApiError("저장 버전을 확인해 주세요.");
      if (body.expectedVersion !== user.version) throw new ApiError("다른 화면에서 변경된 내용이 있어요. 초안을 유지한 채 최신 내용을 불러와 다시 저장해 주세요.", 409);
    }
    if (route === "room") {
      const config = validateRoom(body.room, new Set(tracks(user).map(track => track.id)));
      user = await updateUser(user, { room_json: JSON.stringify(config), avatar_color: config.head });
    } else if (route === "profile") {
      user = await updateUser(user, { name: text(body.name, "이름", 30, 1), bio: text(body.bio ?? "", "소개", 160) });
    } else if (route === "playlist/add") {
      const track = validateTrack(body.track);
      const collection = tracks(user);
      if (!collection.some(t => t.id === track.id)) {
        if (collection.length >= 500) throw new ApiError("한 목록에는 500곡까지 담을 수 있어요.");
        user = await updateUser(user, { tracks_json: JSON.stringify([...collection, track]) });
      }
    } else if (route === "playlist/remove") {
      const id = text(body.id, "곡 ID", 100, 1);
      const config = room(user);
      if (config.slotTracks) config.slotTracks = config.slotTracks.map(trackId => trackId === id ? null : trackId);
      user = await updateUser(user, { tracks_json: JSON.stringify(tracks(user).filter(t => t.id !== id)), room_json: JSON.stringify(config), featured_id: user.featured_id === id ? null : user.featured_id });
    } else if (route === "playlist/reorder") {
      if (!Array.isArray(body.ids) || !body.ids.every(v => typeof v === "string")) throw new ApiError("곡 순서를 확인해 주세요.");
      const ids = body.ids as string[];
      const collection = tracks(user);
      if (ids.length !== collection.length || new Set(ids).size !== ids.length || ids.some(id => !collection.some(t => t.id === id))) throw new ApiError("목록이 변경되었어요. 새로고침한 뒤 다시 시도해 주세요.", 409);
      user = await updateUser(user, { tracks_json: JSON.stringify(ids.map(id => collection.find(t => t.id === id)!)) });
    } else if (route === "playlist/feature") {
      const id = body.id === null ? null : text(body.id, "곡 ID", 100, 1);
      if (id && !tracks(user).some(t => t.id === id)) throw new ApiError("내 목록에 저장한 곡만 대표곡으로 지정할 수 있어요.");
      if (user.featured_id !== id) {
        const update = db().prepare("UPDATE users SET featured_id = ?, version = version + 1 WHERE id = ? AND version = ?").bind(id, user.id, user.version);
        const track = id ? tracks(user).find(t => t.id === id)! : null;
        const notification = track
          ? db().prepare("INSERT INTO notifications (id, user_id, actor_id, type, track_json, is_read, created_at) SELECT 'featured:' || actor.id || ':' || receiver.id, receiver.id, actor.id, 'featured', ?, 0, ? FROM users actor JOIN friendships f ON (f.requester_id = actor.id OR f.recipient_id = actor.id) JOIN users receiver ON receiver.id = CASE WHEN f.requester_id = actor.id THEN f.recipient_id ELSE f.requester_id END WHERE actor.id = ? AND f.status = 'accepted' AND actor.featured_id = ? AND actor.version = ? AND changes() = 1 AND COALESCE(json_extract(actor.settings_json, '$.privateRoom'), 0) = 0 AND COALESCE(json_extract(receiver.settings_json, '$.notifyFeatured'), 0) = 1 AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = actor.id AND b.blocked_id = receiver.id) OR (b.user_id = receiver.id AND b.blocked_id = actor.id)) ON CONFLICT(id) DO UPDATE SET track_json = excluded.track_json, is_read = 0, created_at = excluded.created_at").bind(JSON.stringify(track), now(), user.id, id, user.version + 1)
          : db().prepare("DELETE FROM notifications WHERE actor_id = ? AND type = 'featured' AND changes() = 1").bind(user.id);
        const results = await db().batch([update, notification]);
        if (!results[0].meta.changes) throw new ApiError("다른 화면에서 변경된 내용이 있어요. 최신 내용을 불러와 다시 시도해 주세요.", 409);
        user = (await db().prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first<UserRow>())!;
      }
    } else if (route === "settings") {
      const next = { ...settings(user) };
      if (typeof body.privateRoom === "boolean") next.privateRoom = body.privateRoom;
      if (typeof body.showOnline === "boolean") next.showOnline = body.showOnline;
      if (typeof body.notifyFeatured === "boolean") next.notifyFeatured = body.notifyFeatured;
      if (body.preferredMusicPlatform !== undefined) {
        const platform = body.preferredMusicPlatform;
        if (typeof platform !== "string" || !["apple", "spotify", "youtube-music", "melon", "genie", "bugs"].includes(platform)) throw new ApiError("지원하는 음악 플랫폼을 선택해 주세요.");
        next.preferredMusicPlatform = platform as NonNullable<AppState["settings"]["preferredMusicPlatform"]>;
      }
      user = await updateUser(user, { settings_json: JSON.stringify(next) });
      if (!next.showOnline) await db().prepare("DELETE FROM presence WHERE user_id = ?").bind(user.id).run();
    } else if (route === "presence") {
      if (typeof body.active !== "boolean") throw new ApiError("접속 상태를 확인해 주세요.");
      if (settings(user).showOnline) {
        await db().prepare("INSERT INTO presence (user_id, last_seen, active) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET last_seen = excluded.last_seen, active = excluded.active").bind(user.id, Date.now(), body.active ? 1 : 0).run();
      } else {
        await db().prepare("DELETE FROM presence WHERE user_id = ?").bind(user.id).run();
      }
    } else if (route === "friends/request") {
      const needle = text(body.handleOrCode, "친구 아이디 또는 코드", 100, 1).replace(/^@/, "");
      const other = await db().prepare("SELECT * FROM users WHERE handle = ? COLLATE NOCASE OR friend_code = ? COLLATE NOCASE OR id = ? LIMIT 1").bind(needle, needle, needle).first<UserRow>();
      if (!other || await isBlocked(user.id, other.id)) throw new ApiError("친구를 찾을 수 없어요. 아이디나 코드를 확인해 주세요.", 404);
      if (other.id === user.id) throw new ApiError("내 계정에는 친구 요청을 보낼 수 없어요.");
      const key = pairKey(user.id, other.id);
      const previous = await db().prepare("SELECT * FROM friendships WHERE pair_key = ?").bind(key).first<RelationRow>();
      if (previous) throw new ApiError(previous.status === "accepted" ? "이미 친구인 이웃이에요." : previous.requester_id === user.id ? "이미 친구 요청을 보냈어요." : "받은 친구 요청이 있어요. 요청 목록에서 수락해 주세요.", 409);
      const pending = await db().prepare("SELECT COUNT(*) AS count FROM friendships WHERE requester_id = ? AND status = 'pending'").bind(user.id).first<{ count: number }>();
      if ((pending?.count ?? 0) >= 50) throw new ApiError("보낸 요청을 정리한 뒤 다시 요청해 주세요.", 429);
      const id = uid(); const created = now();
      await db().batch([
        db().prepare("INSERT INTO friendships (id, pair_key, requester_id, recipient_id, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)").bind(id, key, user.id, other.id, created),
        db().prepare("INSERT INTO notifications (id, user_id, actor_id, type, request_id, is_read, created_at) VALUES (?, ?, ?, 'request', ?, 0, ?)").bind(`request:${id}`, other.id, user.id, id, created),
      ]);
    } else if (route === "friends/respond") {
      const id = text(body.requestId, "친구 요청", 100, 1);
      const relation = await db().prepare("SELECT * FROM friendships WHERE id = ? AND (requester_id = ? OR recipient_id = ?)").bind(id, user.id, user.id).first<RelationRow>();
      if (!relation || relation.status !== "pending") throw new ApiError("이미 처리된 친구 요청이에요.", 409);
      if (body.accept === true) {
        if (relation.recipient_id !== user.id) throw new ApiError("받은 요청만 수락할 수 있어요.", 403);
        if (await isBlocked(user.id, relation.requester_id)) throw new ApiError("수락할 수 없는 요청이에요.", 403);
        await db().batch([
          db().prepare("UPDATE friendships SET status = 'accepted' WHERE id = ? AND recipient_id = ? AND status = 'pending'").bind(id, user.id),
          db().prepare("UPDATE notifications SET is_read = 1 WHERE request_id = ? AND user_id = ?").bind(id, user.id),
          db().prepare("INSERT OR IGNORE INTO notifications (id, user_id, actor_id, type, is_read, created_at) VALUES (?, ?, ?, 'accepted', 0, ?)").bind(`accepted:${id}`, relation.requester_id, user.id, now()),
        ]);
      } else {
        await db().batch([
          db().prepare("DELETE FROM friendships WHERE id = ? AND status = 'pending' AND (recipient_id = ? OR requester_id = ?)").bind(id, user.id, user.id),
          db().prepare("DELETE FROM notifications WHERE request_id = ?").bind(id),
        ]);
      }
    } else if (route === "friends/remove" || route === "friends/block") {
      const id = text(body.id, "친구", 100, 1);
      if (id === user.id) throw new ApiError("내 계정에는 적용할 수 없어요.");
      const statements = [db().prepare("DELETE FROM friendships WHERE pair_key = ?").bind(pairKey(user.id, id)), db().prepare("DELETE FROM notifications WHERE type = 'request' AND ((user_id = ? AND actor_id = ?) OR (user_id = ? AND actor_id = ?))").bind(user.id, id, id, user.id)];
      if (route === "friends/block") statements.push(db().prepare("INSERT OR IGNORE INTO blocks (id, user_id, blocked_id, created_at) SELECT ?, ?, id, ? FROM users WHERE id = ?").bind(uid(), user.id, now(), id));
      await db().batch(statements);
    } else if (route === "friends/unblock") {
      const id = text(body.id, "친구", 100, 1);
      await db().prepare("DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?").bind(user.id, id).run();
    } else if (route === "recommend") {
      if (body.anonymous !== undefined && typeof body.anonymous !== "boolean") throw new ApiError("익명으로 보낼지 다시 선택해 주세요.");
      const anonymous = body.anonymous === true ? 1 : 0;
      const recipient = text(body.recipientId, "받는 친구", 100, 1);
      const track = validateTrack(body.track);
      const key = text(body.idempotencyKey, "전송 요청", 100, 1);
      const relation = await db().prepare("SELECT id FROM friendships WHERE pair_key = ? AND status = 'accepted'").bind(pairKey(user.id, recipient)).first();
      if (!relation || await isBlocked(user.id, recipient)) throw new ApiError("친구에게만 음악을 추천할 수 있어요.", 403);
      const previous = await db().prepare("SELECT id FROM recommendations WHERE sender_id = ? AND request_key = ?").bind(user.id, key).first();
      if (!previous) {
        const recent = await db().prepare("SELECT COUNT(*) AS count FROM recommendations WHERE sender_id = ? AND created_at > ?").bind(user.id, new Date(Date.now() - 60000).toISOString()).first<{ count: number }>();
        if ((recent?.count ?? 0) >= 20) throw new ApiError("추천을 잠시 쉬었다가 다시 보내 주세요.", 429);
        const id = uid(); const created = now(); const trackJson = JSON.stringify(track);
        await db().batch([
          db().prepare("INSERT OR IGNORE INTO recommendations (id, sender_id, recipient_id, track_json, request_key, created_at, is_anonymous) SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM friendships WHERE pair_key = ? AND status = 'accepted') AND NOT EXISTS (SELECT 1 FROM blocks WHERE (user_id = ? AND blocked_id = ?) OR (user_id = ? AND blocked_id = ?))").bind(id, user.id, recipient, trackJson, key, created, anonymous, pairKey(user.id, recipient), user.id, recipient, recipient, user.id),
          db().prepare("INSERT OR IGNORE INTO notifications (id, user_id, actor_id, type, track_json, is_read, created_at, is_anonymous) SELECT ?, recipient_id, sender_id, 'recommendation', track_json, 0, created_at, is_anonymous FROM recommendations WHERE id = ?").bind(`recommendation:${id}`, id),
        ]);
      }
    } else if (route === "notifications/read") {
      const id = text(body.id, "알림", 100, 1);
      if (id === "all") await db().prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?").bind(user.id).run();
      else await db().prepare("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?").bind(id, user.id).run();
    } else if (route === "reports") {
      const targetId = text(body.id, "신고 대상", 100, 1);
      const reason = text(body.reason, "신고 이유", 1000, 2);
      if (targetId === user.id || !await db().prepare("SELECT id FROM users WHERE id = ?").bind(targetId).first()) throw new ApiError("신고 대상을 확인해 주세요.");
      const recent = await db().prepare("SELECT COUNT(*) AS count FROM reports WHERE reporter_id = ? AND created_at > ?").bind(user.id, new Date(Date.now() - 3600000).toISOString()).first<{ count: number }>();
      if ((recent?.count ?? 0) >= 10) throw new ApiError("잠시 후 다시 신고해 주세요.", 429);
      await db().prepare("INSERT INTO reports (id, reporter_id, target_id, reason, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)").bind(uid(), user.id, targetId, reason, now()).run();
    } else if (route === "account/delete") {
      if (body.confirm !== true) throw new ApiError("계정 삭제 확인이 필요해요.");
      await db().prepare("DELETE FROM users WHERE id = ?").bind(user.id).run();
      return response({ ok: true }, 200, [cookie(request, COOKIE, "", 0)]);
    } else throw new ApiError("찾을 수 없는 요청이에요.", 404);
    return response({ state: await getState(user) });
  } catch (error) {
    if (error instanceof ApiError) return response({ error: error.message }, error.status);
    if (error instanceof SessionStoreError) return response({ error: error.message }, 503);
    if (error instanceof CatalogError) {
      console.error("Apple catalog unavailable", { code: error.code, upstreamStatus: error.upstreamStatus, retryAfterSeconds: error.retryAfterSeconds, ...error.diagnostics });
      const result = response({ error: error.message, code: error.code, upstreamStatus: error.upstreamStatus, retryAfterSeconds: error.retryAfterSeconds }, 503);
      if (error.retryAfterSeconds) result.headers.set("Retry-After", String(error.retryAfterSeconds));
      return result;
    }
    if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) return response({ error: "이미 처리된 요청이에요. 화면을 새로고침해 주세요." }, 409);
    console.error("MY ROOM API failed", error instanceof Error ? error.message : "Unknown server error");
    return response({ error: "요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요." }, 500);
  }
}
