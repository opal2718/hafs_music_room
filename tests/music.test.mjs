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

test("browser search uses Apple's public API when the app server fails", async t => {
  const { client } = await modules(); const requests = [];
  t.mock.method(globalThis, "fetch", async input => {
    requests.push(input);
    return input.startsWith("/api/") ? new Response("unavailable", { status: 503 }) : json({ results: [song] });
  });
  assert.equal((await client.searchMusic("백예린"))[0].id, "apple:123");
  assert.ok(requests[0].startsWith("/api/search?"));
  assert.equal(new URL(requests[1]).origin, "https://itunes.apple.com");
  assert.equal(new URL(requests[1]).searchParams.get("term"), "백예린");
});

test("healthy app-server searches do not call Apple again in the browser", async t => {
  const { client } = await modules(); let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return json({ tracks: [{ id: "apple:123" }] }); });
  assert.equal((await client.searchMusic("artist"))[0].id, "apple:123");
  assert.equal(calls, 1);
});

test("a failed browser fallback preserves the confirmed server rate limit", async t => {
  const { client } = await modules(); let calls = 0;
  t.mock.method(globalThis, "fetch", async input => {
    calls++;
    if (input.startsWith("/api/")) return Response.json({ error: "Apple에서 음악 검색 요청을 제한하고 있어요.", code: "APPLE_RATE_LIMITED", upstreamStatus: 429, retryAfterSeconds: 75 }, { status: 503 });
    throw new TypeError("script failed");
  });
  await assert.rejects(client.searchMusic("artist"), error => error.code === "APPLE_RATE_LIMITED" && error.retryAfterSeconds === 75);
  // A failed script cannot reveal whether Apple sent429. Do not retry the US.
  assert.equal(calls, 2);
});

test("a browser route can still succeed independently of a server rate limit", async t => {
  const { client } = await modules();
  t.mock.method(globalThis, "fetch", async input => input.startsWith("/api/") ? Response.json({ code: "APPLE_RATE_LIMITED", retryAfterSeconds: 60 }, { status: 503 }) : json({ results: [song] }));
  assert.equal((await client.searchMusic("artist"))[0].id, "apple:123");
});

test("malformed app responses keep the browser fallback error readable", async t => {
  const { client } = await modules();
  t.mock.method(globalThis, "fetch", async input => {
    if (input.startsWith("/api/")) return Response.json(null, { status: 503 });
    throw new TypeError("script failed");
  });
  await assert.rejects(client.searchMusic("artist"), error => error.code === "APPLE_NETWORK_ERROR");
});

test("custom cancellation reasons are preserved after a server rate limit", async t => {
  const { client } = await modules(); const controller = new AbortController(); const reason = new Error("user canceled");
  t.mock.method(globalThis, "fetch", async input => {
    if (input.startsWith("/api/")) return Response.json({ code: "APPLE_RATE_LIMITED" }, { status: 503 });
    controller.abort(reason); throw reason;
  });
  await assert.rejects(client.searchMusic("artist", controller.signal), error => error === reason);
});

test("canceled searches never start fallback requests", async t => {
  const { client } = await modules(); const controller = new AbortController(); let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; controller.abort(); throw controller.signal.reason; });
  await assert.rejects(client.searchMusic("artist", controller.signal), error => error.name === "AbortError");
  assert.equal(calls, 1);
});

test("track details use Apple lookup when server lookup fails", async t => {
  const { client } = await modules();
  t.mock.method(globalThis, "fetch", async input => input.startsWith("/api/") ? new Response("unavailable", { status: 500 }) : json({ results: [song] }));
  assert.equal((await client.lookupMusic("apple:123")).title, song.trackName);
});

test("missing tracks do not trigger a fallback search", async t => {
  const { client } = await modules(); let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Response("missing", { status: 404 }); });
  assert.equal(await client.lookupMusic("apple:123"), null);
  assert.equal(calls, 1);
});


test("a stalled app server times out and falls back to Apple", { timeout: 10_000 }, async t => {
  const { client } = await modules(); let calls = 0;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    calls++;
    if (input.startsWith("/api/")) return new Promise((resolve, reject) => options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true }));
    return json({ results: [song] });
  });
  assert.equal((await client.searchMusic("artist"))[0].id, "apple:123");
  assert.equal(calls, 2);
});


test("expired login never falls back to Apple catalog requests", async t => {
  const { client } = await modules(); let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Response("sign in", { status: 401 }); });
  await assert.rejects(client.searchMusic("artist"), error => error.status === 401);
  await assert.rejects(client.lookupMusic("apple:123"), error => error.status === 401);
  assert.equal(calls, 2);
});


test("older Safari abort signals do not need throwIfAborted", async t => {
  const { client } = await modules();
  const controller = new AbortController();
  Object.defineProperty(controller.signal, "throwIfAborted", { value: undefined });
  t.mock.method(globalThis, "fetch", async () => json({ tracks: [{ id: "apple:123" }] }));
  assert.equal((await client.searchMusic("artist", controller.signal))[0].id, "apple:123");
});
