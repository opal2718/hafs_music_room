import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

// Exercise the actual shared TypeScript modules without a Worker or browser.
let instance = 0;
function sourceModule(name, imports = {}) {
  let code = ts.transpileModule(readFileSync(new URL(`../lib/${name}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const [specifier, target] of Object.entries(imports)) code = code.replaceAll(JSON.stringify(specifier), JSON.stringify(target));
  return `data:text/javascript;base64,${Buffer.from(code).toString("base64")}#${instance++}`;
}
async function modules() {
  const catalogUrl = sourceModule("catalog");
  return {
    catalog: await import(catalogUrl),
    client: await import(sourceModule("music-client", { "./catalog": catalogUrl, "./apple-jsonp": `data:text/javascript;base64,${Buffer.from('export const fetchAppleJsonp = async (url, signal) => (await fetch(url.toString(), { signal })).json();').toString("base64")}` })),
  };
}
const song = { kind: "song", trackId: 123, trackName: "A song", artistName: "An artist", collectionName: "An album", trackViewUrl: "https://music.apple.com/us/album/test/123" };
const json = value => Response.json(value);

test("Korean catalog HTTP failures fall back to real US results", async t => {
  const { catalog } = await modules();
  const countries = [];
  t.mock.method(globalThis, "fetch", async input => {
    const country = new URL(input).searchParams.get("country"); countries.push(country);
    return country === "kr" ? new Response("unavailable", { status: 403 }) : json({ results: [song] });
  });
  const result = await catalog.searchCatalog("an artist");
  assert.deepEqual(countries, ["kr", "us"]);
  assert.equal(result[0].id, "apple:123");
  assert.equal(result[0].url, song.trackViewUrl);
});

test("empty Korean catalog falls back, and repeated searches use the cache", async t => {
  const { catalog } = await modules(); let calls = 0;
  t.mock.method(globalThis, "fetch", async () => json({ results: ++calls === 1 ? [] : [song] }));
  assert.equal((await catalog.searchCatalog("Artist"))[0].artist, song.artistName);
  assert.equal((await catalog.searchCatalog(" artist "))[0].id, "apple:123");
  assert.equal(calls, 2);
});

test("rate limits stop country retries and pause uncached searches and lookups", async t => {
  const { catalog } = await modules(); let calls = 0;
  t.mock.method(Date, "now", () => 100_000);
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Response("busy", { status: 429, headers: { "Retry-After": "90" } }); });
  await assert.rejects(catalog.searchCatalog("artist"), error => error instanceof catalog.CatalogError && error.code === "APPLE_RATE_LIMITED" && error.retryAfterSeconds === 90 && error.diagnostics.country === "kr");
  await assert.rejects(catalog.searchCatalog("other artist"), catalog.CatalogError);
  await assert.rejects(catalog.lookupTrack("apple:123"), catalog.CatalogError);
  assert.equal(calls, 1);
  t.mock.method(Date, "now", () => 191_000);
  await assert.rejects(catalog.searchCatalog("artist"), catalog.CatalogError);
  assert.equal(calls, 2);
});

test("rate limits honor an HTTP-date Retry-After", async t => {
  const { catalog } = await modules();
  t.mock.method(Date, "now", () => Date.parse("2026-11-02T00:00:00Z"));
  t.mock.method(globalThis, "fetch", async () => new Response("busy", { status: 429, headers: { "Retry-After": "Mon, 02 Nov 2026 00:02:00 GMT" } }));
  await assert.rejects(catalog.searchCatalog("artist"), error => error.retryAfterSeconds === 120);
});

test("unavailable catalog responses are not cached as empty results", async t => {
  const { catalog } = await modules(); let calls = 0;
  t.mock.method(globalThis, "fetch", async () => ++calls <= 2 ? new Response("unavailable", { status: 503 }) : json({ results: [song] }));
  await assert.rejects(catalog.searchCatalog("artist"), catalog.CatalogError);
  assert.equal((await catalog.searchCatalog("artist"))[0].id, "apple:123");
  assert.equal(calls, 3);
});

test("concurrent equivalent server queries share one upstream request", async t => {
  const { catalog } = await modules(); let calls = 0; let release;
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Promise(resolve => { release = () => resolve(json({ results: [song] })); }); });
  const first = catalog.searchCatalog("Artist");
  const second = catalog.searchCatalog(" artist ");
  assert.equal(calls, 1);
  release();
  assert.deepEqual(await first, await second);
});

test("a genuine empty search remains empty", async t => {
  const { catalog } = await modules();
  t.mock.method(globalThis, "fetch", async () => json({ results: [] }));
  assert.deepEqual(await catalog.searchCatalog("missing song"), []);
});

test("malformed provider responses retry the other country", async t => {
  const { catalog } = await modules(); let calls = 0;
  t.mock.method(globalThis, "fetch", async () => ++calls === 1 ? new Response("not JSON") : json({ results: [song] }));
  assert.equal((await catalog.searchCatalog("artist"))[0].id, "apple:123");
});

test("direct transport diagnostics survive catalog error wrapping", async () => {
  const { catalog } = await modules(); let calls = 0;
  await assert.rejects(catalog.searchCatalog("artist", { request: async () => {
    calls++;
    throw Object.assign(new Error("Apple 검색 응답을 처리하지 못했어요."), { code: "APPLE_CALLBACK_MISSING" });
  } }), error => error instanceof catalog.CatalogError && error.code === "APPLE_CALLBACK_MISSING" && error.message.includes("응답"));
  assert.equal(calls, 1);
});

test("browser search checks session then calls Apple without a server catalog request", async t => {
  const { client } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    return input === "/api/session" ? json({ authenticated: true }) : json({ results: [song] });
  });
  assert.equal((await client.searchMusic("백예린"))[0].id, "apple:123");
  assert.equal(requests[0], "/api/session");
  assert.equal(new URL(requests[1]).origin, "https://itunes.apple.com");
  assert.equal(new URL(requests[1]).pathname, "/search");
  assert.equal(new URL(requests[1]).searchParams.get("term"), "백예린");
  assert.ok(requests.every(input => !input.startsWith("/api/search") && !input.startsWith("/api/tracks")));
  assert.equal(requests.length, 2);
});

test("browser track details check session then call Apple lookup directly", async t => {
  const { client } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    return input === "/api/session" ? json({ authenticated: true }) : json({ results: [song] });
  });
  assert.equal((await client.lookupMusic("apple:123")).title, song.trackName);
  assert.equal(requests[0], "/api/session");
  assert.equal(new URL(requests[1]).pathname, "/lookup");
  assert.equal(new URL(requests[1]).searchParams.get("id"), "123");
  assert.ok(requests.every(input => !input.startsWith("/api/search") && !input.startsWith("/api/tracks")));
  assert.equal(requests.length, 2);
});

test("expired login redirects and stops search and lookup before any Apple request", async t => {
  const { client } = await modules(); const requests = []; const redirects = [];
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { replace(path) { redirects.push(path); } } } });
  t.after(() => { if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow); else delete globalThis.window; });
  t.mock.method(globalThis, "fetch", async input => { requests.push(input); return new Response("sign in", { status: 401 }); });
  await assert.rejects(client.searchMusic("artist"), error => error.status === 401);
  await assert.rejects(client.lookupMusic("apple:123"), error => error.status === 401);
  assert.deepEqual(requests, ["/api/session", "/api/session"]);
  assert.deepEqual(redirects, ["/login", "/login"]);
});

test("an unavailable session service fails closed without Apple requests", async t => {
  const { client } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => { requests.push(input); return Response.json({ error: "try again" }, { status: 503 }); });
  await assert.rejects(client.searchMusic("artist"), Error);
  await assert.rejects(client.lookupMusic("apple:123"), Error);
  assert.deepEqual(requests, ["/api/session", "/api/session"]);
});

test("a session network failure never starts a direct Apple request", async t => {
  const { client } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => { requests.push(input); throw new TypeError("offline"); });
  await assert.rejects(client.searchMusic("artist"), Error);
  await assert.rejects(client.lookupMusic("apple:123"), Error);
  assert.deepEqual(requests, ["/api/session", "/api/session"]);
});

test("malformed or negative session responses never authorize Apple requests", async t => {
  const { client } = await modules(); const requests = [];
  const responses = [null, {}, { authenticated: false }, { authenticated: "true" }, [], "yes", { authenticated: true, catalogTransport: "unknown" }, { authenticated: true, catalogTransport: null }];
  let current = 0;
  t.mock.method(globalThis, "fetch", async input => { requests.push(input); return json(responses[current++]); });
  for (const value of responses) await assert.rejects(client.searchMusic("artist"), Error, JSON.stringify(value));
  assert.deepEqual(requests, Array(responses.length).fill("/api/session"));
});

test("invalid session JSON fails closed before Apple", async t => {
  const { client } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => { requests.push(input); return new Response("not JSON"); });
  await assert.rejects(client.searchMusic("artist"), Error);
  assert.deepEqual(requests, ["/api/session"]);
});

test("cancellation during session verification preserves the caller reason", async t => {
  const { client } = await modules(); const controller = new AbortController(); const reason = new Error("user canceled"); const requests = [];
  t.mock.method(globalThis, "fetch", async input => { requests.push(input); controller.abort(reason); throw reason; });
  await assert.rejects(client.searchMusic("artist", controller.signal), error => error === reason);
  assert.deepEqual(requests, ["/api/session"]);
});

test("cancellation during direct Apple lookup preserves the caller reason", async t => {
  const { client } = await modules(); const controller = new AbortController(); const reason = new Error("user canceled"); const requests = [];
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    if (input === "/api/session") return json({ authenticated: true });
    controller.abort(reason); throw reason;
  });
  await assert.rejects(client.lookupMusic("apple:123", controller.signal), error => error === reason);
  assert.equal(requests.length, 2);
  assert.equal(requests[0], "/api/session");
  assert.equal(new URL(requests[1]).pathname, "/lookup");
});

test("already-canceled searches do not perform session or Apple requests", async t => {
  const { client } = await modules(); const controller = new AbortController(); const reason = new Error("user canceled"); let calls = 0;
  controller.abort(reason);
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("must not request"); });
  await assert.rejects(client.searchMusic("artist", controller.signal), error => error === reason);
  assert.equal(calls, 0);
});

test("a failed direct browser script is attempted once without a US retry", async t => {
  const { client } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    if (input === "/api/session") return json({ authenticated: true });
    throw new TypeError("script failed");
  });
  await assert.rejects(client.searchMusic("artist"), error => error.code === "APPLE_NETWORK_ERROR");
  assert.equal(requests.length, 2);
  assert.equal(new URL(requests[1]).searchParams.get("country"), "kr");
});

test("a genuinely empty Korean browser catalog tries US once", async t => {
  const { client } = await modules(); const countries = []; const appPaths = [];
  t.mock.method(globalThis, "fetch", async input => {
    if (input.startsWith("/api/")) { appPaths.push(input); return json({ authenticated: true }); }
    const country = new URL(input).searchParams.get("country"); countries.push(country);
    return json({ results: country === "kr" ? [] : [song] });
  });
  assert.equal((await client.searchMusic("artist"))[0].id, "apple:123");
  assert.deepEqual(appPaths, ["/api/session"]);
  assert.deepEqual(countries, ["kr", "us"]);
});

test("a missing direct-lookup track returns null after valid empty catalogs", async t => {
  const { client } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    return input === "/api/session" ? json({ authenticated: true }) : json({ results: [] });
  });
  assert.equal(await client.lookupMusic("apple:123"), null);
  assert.equal(requests[0], "/api/session");
  assert.deepEqual(requests.slice(1).map(input => new URL(input).searchParams.get("country")), ["kr", "us"]);
});

test("repeated browser searches reuse Apple results but verify each session", async t => {
  const { client } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    return input === "/api/session" ? json({ authenticated: true }) : json({ results: [song] });
  });
  assert.equal((await client.searchMusic("Artist"))[0].id, "apple:123");
  assert.equal((await client.searchMusic(" artist "))[0].id, "apple:123");
  assert.equal(requests.filter(input => input === "/api/session").length, 2);
  assert.equal(requests.filter(input => input.startsWith("https://itunes.apple.com/")).length, 1);
  assert.ok(requests.every(input => !input.startsWith("/api/search") && !input.startsWith("/api/tracks")));
});

test("a stalled session check times out without trying Apple", { timeout: 1_000 }, async t => {
  const { client } = await modules(); const requests = [];
  const originalTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (callback, delay, ...args) => originalTimeout(callback, Math.min(delay, 5), ...args));
  t.mock.method(globalThis, "fetch", async (input, options) => {
    requests.push(input);
    return new Promise((resolve, reject) => options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true }));
  });
  await assert.rejects(client.searchMusic("artist"), Error);
  assert.deepEqual(requests, ["/api/session"]);
});

test("older Safari abort signals still support session-checked direct search", async t => {
  const { client } = await modules(); const controller = new AbortController();
  Object.defineProperty(controller.signal, "throwIfAborted", { value: undefined });
  t.mock.method(globalThis, "fetch", async input => input === "/api/session" ? json({ authenticated: true, catalogTransport: "browser" }) : json({ results: [song] }));
  assert.equal((await client.searchMusic("artist", controller.signal))[0].id, "apple:123");
});

const savedTrack = { id: "apple:123", title: song.trackName, artist: song.artistName, album: song.collectionName, url: song.trackViewUrl, seed: 3 };

test("relay search uses only authenticated same-origin API requests", async t => {
  const { client } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async (input, options) => {
    requests.push(input);
    assert.equal(options.cache, "no-store");
    if (input === "/api/session") return json({ authenticated: true, catalogTransport: "relay" });
    assert.equal(input, `/api/search?${new URLSearchParams({ q: "백예린 & artist" })}`);
    return json({ tracks: [savedTrack] });
  });
  assert.deepEqual(await client.searchMusic("  백예린 & artist  "), [savedTrack]);
  assert.deepEqual(requests, ["/api/session", `/api/search?${new URLSearchParams({ q: "백예린 & artist" })}`]);
});

test("relay lookup uses the app track endpoint and a missing track returns null", async t => {
  const { client } = await modules(); const requests = []; let missing = false;
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    if (input === "/api/session") return json({ authenticated: true, catalogTransport: "relay" });
    assert.equal(input, "/api/tracks/apple%3A123");
    return missing ? new Response("not found", { status: 404 }) : json({ track: savedTrack });
  });
  assert.deepEqual(await client.lookupMusic("apple:123"), savedTrack);
  missing = true;
  assert.equal(await client.lookupMusic("apple:123"), null);
  assert.deepEqual(requests, ["/api/session", "/api/tracks/apple%3A123", "/api/session", "/api/tracks/apple%3A123"]);
});

test("expired login during relay search redirects without a direct Apple fallback", async t => {
  const { client } = await modules(); const requests = []; const redirects = [];
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { replace(path) { redirects.push(path); } } } });
  t.after(() => { if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow); else delete globalThis.window; });
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    return input === "/api/session" ? json({ authenticated: true, catalogTransport: "relay" }) : new Response("sign in", { status: 401 });
  });
  await assert.rejects(client.searchMusic("artist"), error => error.status === 401);
  assert.deepEqual(requests, ["/api/session", "/api/search?q=artist"]);
  assert.deepEqual(redirects, ["/login"]);
});

test("structured relay errors preserve catalog diagnostics with safe Korean messages", async t => {
  const { client, catalog } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    if (input === "/api/session") return json({ authenticated: true, catalogTransport: "relay" });
    return Response.json({ error: "private upstream error page", code: "APPLE_RATE_LIMITED", upstreamStatus: 429, retryAfterSeconds: 83 }, { status: 503 });
  });
  await assert.rejects(client.searchMusic("artist"), error => error instanceof catalog.CatalogError && error.code === "APPLE_RATE_LIMITED" && error.upstreamStatus === 429 && error.retryAfterSeconds === 83 && error.message.includes("잠시") && !error.message.includes("private"));
  assert.deepEqual(requests, ["/api/session", "/api/search?q=artist"]);
});

test("relay 403 and 503 failures stay on the server path", async t => {
  const { client, catalog } = await modules(); const requests = []; let status = 403;
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    if (input === "/api/session") return json({ authenticated: true, catalogTransport: "relay" });
    return Response.json({ error: "private response", code: status === 403 ? "CATALOG_FORBIDDEN" : undefined, upstreamStatus: status }, { status });
  });
  await assert.rejects(client.searchMusic("artist"), error => error instanceof catalog.CatalogError && error.code === "CATALOG_FORBIDDEN" && error.upstreamStatus === 403 && !error.message.includes("private"));
  status = 503;
  await assert.rejects(client.lookupMusic("apple:123"), error => error instanceof catalog.CatalogError && error.code === "CATALOG_RELAY_UNAVAILABLE" && error.upstreamStatus === 503);
  assert.deepEqual(requests, ["/api/session", "/api/search?q=artist", "/api/session", "/api/tracks/apple%3A123"]);
});

test("malformed relay success and error responses fail closed without Apple requests", async t => {
  const { client, catalog } = await modules(); const requests = [];
  const responses = [json(null), json({ tracks: [null] }), json({ tracks: [{ ...savedTrack, seed: "wrong" }] }), new Response("not JSON"), new Response("unavailable", { status: 503 })];
  let index = 0;
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    return input === "/api/session" ? json({ authenticated: true, catalogTransport: "relay" }) : responses[index++];
  });
  for (const response of responses) await assert.rejects(client.searchMusic("artist"), error => error instanceof catalog.CatalogError, String(response.status));
  assert.equal(requests.length, responses.length * 2);
  assert.ok(requests.every(input => input === "/api/session" || input === "/api/search?q=artist"));
});

test("relay lookup rejects a mismatched or malformed successful track", async t => {
  const { client, catalog } = await modules(); const requests = []; let malformed = false;
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    if (input === "/api/session") return json({ authenticated: true, catalogTransport: "relay" });
    return json({ track: malformed ? null : { ...savedTrack, id: "apple:999" } });
  });
  await assert.rejects(client.lookupMusic("apple:123"), error => error instanceof catalog.CatalogError && error.code === "CATALOG_INVALID_RESPONSE");
  malformed = true;
  await assert.rejects(client.lookupMusic("apple:123"), error => error.code === "CATALOG_INVALID_RESPONSE");
  assert.ok(requests.every(input => input === "/api/session" || input === "/api/tracks/apple%3A123"));
});

test("a relay network failure never falls back to Apple", async t => {
  const { client, catalog } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    if (input === "/api/session") return json({ authenticated: true, catalogTransport: "relay" });
    throw new TypeError("private network detail");
  });
  await assert.rejects(client.searchMusic("artist"), error => error instanceof catalog.CatalogError && error.code === "CATALOG_RELAY_UNAVAILABLE" && !error.message.includes("private"));
  assert.deepEqual(requests, ["/api/session", "/api/search?q=artist"]);
});

test("relay cancellation preserves custom reasons on older Safari signals", async t => {
  const { client } = await modules(); const controller = new AbortController(); const reason = new Error("user canceled"); const requests = [];
  Object.defineProperty(controller.signal, "throwIfAborted", { value: undefined });
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    if (input === "/api/session") return json({ authenticated: true, catalogTransport: "relay" });
    controller.abort(reason); throw reason;
  });
  await assert.rejects(client.lookupMusic("apple:123", controller.signal), error => error === reason);
  assert.deepEqual(requests, ["/api/session", "/api/tracks/apple%3A123"]);
});

test("one relay timeout includes reading the response body and never tries Apple", { timeout: 1_000 }, async t => {
  const { client, catalog } = await modules(); const requests = []; const deadlines = [];
  const originalTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (callback, delay, ...args) => {
    deadlines.push(delay);
    return originalTimeout(callback, delay === 12_000 ? 5 : delay, ...args);
  });
  t.mock.method(globalThis, "fetch", async (input, options) => {
    requests.push(input);
    if (input === "/api/session") return json({ authenticated: true, catalogTransport: "relay" });
    return { status: 200, ok: true, json: () => new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true })) };
  });
  await assert.rejects(client.searchMusic("artist"), error => error instanceof catalog.CatalogError && error.code === "CATALOG_RELAY_TIMEOUT");
  assert.deepEqual(requests, ["/api/session", "/api/search?q=artist"]);
  assert.deepEqual(deadlines, [8_000, 12_000]);
});
