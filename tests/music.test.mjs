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

test("catalog failures are errors, never cached as no results", async t => {
  const { catalog } = await modules(); let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return new Response("busy", { status: 429 }); });
  await assert.rejects(catalog.searchCatalog("artist"), error => error instanceof catalog.CatalogError && error.upstreamStatus === 429);
  await assert.rejects(catalog.searchCatalog("artist"), catalog.CatalogError);
  assert.equal(calls, 4);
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
