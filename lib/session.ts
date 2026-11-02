export const SESSION_COOKIE = "myroom_session";

export class SessionStoreError extends Error {
  constructor() {
    super("로그인 상태를 확인할 수 없어요. 잠시 후 다시 시도해 주세요.");
    this.name = "SessionStoreError";
  }
}

export function sessionToken(request: Request): string | null {
  const value = request.headers.get("cookie")?.split(";").map(item => item.trim()).find(item => item.startsWith(`${SESSION_COOKIE}=`))?.slice(SESSION_COOKIE.length + 1);
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

export async function hashSessionToken(value: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function sessionUser<T>(request: Request, database?: D1Database): Promise<T | null> {
  const token = sessionToken(request);
  if (!token) return null;
  if (!database) throw new SessionStoreError();
  try {
    return await database.prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1").bind(await hashSessionToken(token), Math.floor(Date.now() / 1000)).first<T>();
  } catch {
    // Database outages must not be interpreted as an authenticated session.
    throw new SessionStoreError();
  }
}

export function isAppPage(request: Request): boolean {
  const path = new URL(request.url).pathname;
  return path !== "/api" && !path.startsWith("/api/") && !path.startsWith("/_next/") && path !== "/favicon.svg" && path !== "/favicon.ico";
}

function redirect(request: Request, path: string): Response {
  return new Response(null, { status: 307, headers: {
    Location: new URL(path, request.url).href,
    "Cache-Control": "private, no-store",
    Vary: "Cookie",
  } });
}

export async function guardPage(request: Request, database?: D1Database): Promise<Response | null> {
  if (!isAppPage(request)) return null;
  try {
    const user = await sessionUser<{ id: string }>(request, database);
    const isLogin = new URL(request.url).pathname.replace(/\/+$/, "") === "/login";
    if (!user && !isLogin) return redirect(request, "/login");
    if (user && isLogin) return redirect(request, "/home");
    return null;
  } catch {
    return new Response("로그인 상태를 확인할 수 없어요. 잠시 후 다시 시도해 주세요.", { status: 503, headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "private, no-store",
    } });
  }
}
