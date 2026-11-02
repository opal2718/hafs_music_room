import handler from "vinext/server/fetch-handler";
import { guardPage, isAppPage } from "../lib/session";

export default {
  async fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext) {
    const guarded = await guardPage(request, env.DB);
    if (guarded) return guarded;
    const response = await handler.fetch(request, env, ctx);
    if (!isAppPage(request)) return response;
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "private, no-store");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  },
};
