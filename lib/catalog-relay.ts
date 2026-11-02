import { CatalogError } from "./catalog";

/** Optional server-only transport. These values must never reach the browser. */
export function catalogRelay(endpoint?: string, secret?: string): ((url: URL, signal?: AbortSignal) => Promise<unknown>) | undefined {
  if (!endpoint && !secret) return undefined;
  let target: URL;
  try { target = new URL(endpoint ?? ""); }
  catch { throw new CatalogError("음악 검색 서버 설정을 확인해 주세요.", "CATALOG_RELAY_CONFIG_ERROR"); }
  if (target.protocol !== "https:" || target.username || target.password || target.search || target.hash || target.pathname !== "/api/catalog" || !secret || secret.length < 32 || secret.length > 512 || /\s/.test(secret)) {
    throw new CatalogError("음악 검색 서버 설정을 확인해 주세요.", "CATALOG_RELAY_CONFIG_ERROR");
  }
  return async (url, signal) => {
    if (url.origin !== "https://itunes.apple.com" || !["/search", "/lookup"].includes(url.pathname) || url.username || url.password || url.hash) throw new CatalogError("지원하지 않는 음악 검색 요청이에요.", "CATALOG_RELAY_INVALID_REQUEST");
    const body = url.pathname === "/search"
      ? { action: "search", term: url.searchParams.get("term"), country: url.searchParams.get("country") }
      : { action: "lookup", id: url.searchParams.get("id"), country: url.searchParams.get("country") };
    const response = await fetch(target.href, {
      // Workers supports manual/follow, but not the Fetch standard's error
      // mode. Stop redirects ourselves so the shared secret never follows one.
      method: "POST", redirect: "manual", signal,
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify(body),
    });
    if (response.status >= 300 && response.status < 400) {
      void response.body?.cancel().catch(() => {});
      throw new CatalogError("음악 검색 서버 주소가 다른 곳으로 이동했어요. 연결 설정을 확인해 주세요.", "CATALOG_RELAY_REDIRECT");
    }
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const failure = data && typeof data === "object" ? data as { upstreamStatus?: number; retryAfterSeconds?: number } : {};
      if (response.status === 429 || failure.upstreamStatus === 429) {
        const seconds = Number(response.headers.get("retry-after") ?? failure.retryAfterSeconds);
        throw new CatalogError("Apple에서 음악 검색 요청을 제한하고 있어요. 잠시 기다린 뒤 다시 검색해 주세요.", "APPLE_RATE_LIMITED", 429, Number.isFinite(seconds) && seconds > 0 ? seconds : 60);
      }
      throw new CatalogError("음악 검색 서버에 잠시 연결할 수 없어요. 잠시 후 다시 시도해 주세요.", "CATALOG_RELAY_UNAVAILABLE", failure.upstreamStatus);
    }
    return data;
  };
}
