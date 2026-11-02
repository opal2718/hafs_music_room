import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const source = name => ts.transpileModule(readFileSync(new URL(`../lib/${name}.ts`, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleUrl = code => `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
const catalogUrl = moduleUrl(source("catalog"));
const { catalogRelay } = await import(moduleUrl(source("catalog-relay").replace('"./catalog"', JSON.stringify(catalogUrl))));
const endpoint = "https://my-catalog.vercel.app/api/catalog";
const secret = "test-only-".padEnd(48, "x");
const apple = new URL("https://itunes.apple.com/search?term=radiohead&country=kr&callback=never-forward-this");

test("no relay is activated unless both settings are valid", () => {
  assert.equal(catalogRelay(), undefined);
  for (const [url, key] of [[endpoint], [undefined, secret], [endpoint, "short"], ["http://example.com/api/catalog", secret], [endpoint + "?token=test", secret], ["https://u:p@example.com/api/catalog", secret], [endpoint + "#fragment", secret], ["https://example.com/other", secret]]) {
    assert.throws(() => catalogRelay(url, key), error => error.code === "CATALOG_RELAY_CONFIG_ERROR");
  }
});

test("only typed catalog parameters go to the authenticated server transport", async t => {
  const controller = new AbortController(); const payload = { results: [] };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, endpoint);
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.Authorization, `Bearer ${secret}`);
    assert.equal(options.signal, controller.signal);
    assert.deepEqual(JSON.parse(options.body), { action: "search", term: "radiohead", country: "kr" });
    assert.ok(!options.body.includes("callback"));
    return Response.json(payload);
  });
  assert.deepEqual(await catalogRelay(endpoint, secret)(apple, controller.signal), payload);
});

test("relay lookup sends the numeric Apple ID rather than an arbitrary URL", async t => {
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    assert.deepEqual(JSON.parse(options.body), { action: "lookup", id: "123", country: "us" });
    return Response.json({ results: [] });
  });
  await catalogRelay(endpoint, secret)(new URL("https://itunes.apple.com/lookup?id=123&country=us"));
  await assert.rejects(catalogRelay(endpoint, secret)(new URL("https://example.com/search")), error => error.code === "CATALOG_RELAY_INVALID_REQUEST");
});

test("provider rate limits retain their wait time across the relay", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ upstreamStatus: 429 }, { status: 429, headers: { "Retry-After": "83" } }));
  await assert.rejects(catalogRelay(endpoint, secret)(apple), error => error.code === "APPLE_RATE_LIMITED" && error.upstreamStatus === 429 && error.retryAfterSeconds === 83);
});

test("an untrusted relay failure body cannot become the app's error message", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "untrusted detail", upstreamStatus: 403 }, { status: 502 }));
  await assert.rejects(catalogRelay(endpoint, secret)(apple), error => error.code === "CATALOG_RELAY_UNAVAILABLE" && !error.message.includes("untrusted detail"));
});

test("relay redirects are rejected without forwarding the secret to another host", async t => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls++;
    assert.equal(url, endpoint);
    assert.equal(options.redirect, "manual");
    return new Response(null, { status: 307, headers: { Location: "https://another.example/api/catalog" } });
  });
  await assert.rejects(catalogRelay(endpoint, secret)(apple), error => error.code === "CATALOG_RELAY_REDIRECT");
  assert.equal(calls, 1);
});
