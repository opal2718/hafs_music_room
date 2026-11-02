import assert from "node:assert/strict";
import test from "node:test";
import deployed, { createCatalogRelay } from "../api/catalog.mjs";

const SECRET = "test-only-secret-with-at-least-32-characters";
const SEARCH = { action: "search", term: "백예린", country: "kr" };
const APPLE = { resultCount: 1, results: [{ kind: "song", trackId: 123, trackName: "A song", artistName: "An artist", artworkUrl100: "https://example.invalid/art.jpg" }] };

function request(body = SEARCH, { secret = SECRET, method = "POST", url = "https://relay.example/api/catalog", headers = {} } = {}) {
  return new Request(url, {
    method,
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json", ...headers },
    ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
  });
}

function setup({ fetchImpl = async () => Response.json(APPLE), ...options } = {}) {
  const calls = [];
  const handler = createCatalogRelay({
    getSecret: () => SECRET,
    ...options,
    fetchImpl: async (...args) => { calls.push(args); return fetchImpl(...args); },
  });
  return { handler, calls };
}

test("exports the Vercel Web Request handler", () => {
  assert.equal(typeof deployed.fetch, "function");
});

test("missing, short and whitespace secrets fail closed before any fetch", async () => {
  for (const secret of [undefined, "short", `${"x".repeat(32)} `]) {
    const { handler, calls } = setup({ getSecret: () => secret });
    const response = await handler(request());
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "RELAY_NOT_CONFIGURED");
    assert.equal(calls.length, 0);
  }
});

test("wrong or absent bearer authentication cannot fetch or read the cache", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(request())).status, 200);
  for (const headers of [{ Authorization: "" }, { Authorization: "Basic token" }, { Authorization: `Bearer ${SECRET}x` }]) {
    const response = await handler(request(SEARCH, { headers }));
    assert.equal(response.status, 401);
    assert.equal((await response.json()).code, "RELAY_UNAUTHORIZED");
    assert.equal(response.headers.get("access-control-allow-origin"), null);
  }
  assert.equal(calls.length, 1);
});

test("requires POST JSON and never enables CORS", async () => {
  const { handler, calls } = setup();
  for (const method of ["GET", "OPTIONS", "PUT"]) {
    const response = await handler(request(undefined, { method }));
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "POST");
    assert.equal(response.headers.get("access-control-allow-origin"), null);
  }
  assert.equal((await handler(request(SEARCH, { headers: { "Content-Type": "text/plain" } }))).status, 400);
  assert.equal((await handler(request(SEARCH, { url: "https://relay.example/api/catalog?callback=evil" }))).status, 400);
  assert.equal(calls.length, 0);
});

test("rejects arbitrary destinations, callbacks, invalid IDs/countries and oversized bodies", async () => {
  const { handler, calls } = setup();
  const invalid = [
    null, [], "{", { ...SEARCH, url: "https://example.com/" }, { ...SEARCH, callback: "evil" },
    { ...SEARCH, action: "https://example.com/" }, { ...SEARCH, country: "gb" },
    { ...SEARCH, term: "a" }, { ...SEARCH, term: "x".repeat(101) },
    { action: "lookup", id: "apple:123", country: "kr" },
    { action: "lookup", id: "123&callback=evil", country: "kr" },
    { action: "lookup", id: "1".repeat(21), country: "kr" },
    { action: "lookup", id: "0", country: "kr" },
    `{"action":"search","term":"${"x".repeat(3_000)}","country":"kr"}`,
  ];
  for (const input of invalid) assert.equal((await handler(request(input))).status, 400);
  assert.equal(calls.length, 0);
});

test("search forwards only fixed Apple music parameters and returns raw JSON", async () => {
  const { handler, calls } = setup();
  const response = await handler(request({ ...SEARCH, term: "  백예린  " }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), APPLE);
  const [address, options] = calls[0];
  const url = new URL(address);
  assert.equal(url.origin, "https://itunes.apple.com");
  assert.equal(url.pathname, "/search");
  assert.deepEqual(Object.fromEntries(url.searchParams), { term: "백예린", country: "kr", media: "music", entity: "song", limit: "30", explicit: "No" });
  assert.equal(options.redirect, "error");
  assert.equal(new Headers(options.headers).get("authorization"), null);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("lookup uses only a numeric ID and chosen storefront", async () => {
  const { handler, calls } = setup();
  assert.equal((await handler(request({ action: "lookup", id: "123", country: "us" }))).status, 200);
  const url = new URL(calls[0][0]);
  assert.equal(url.pathname, "/lookup");
  assert.deepEqual(Object.fromEntries(url.searchParams), { id: "123", country: "us", entity: "song" });
});

test("identical concurrent queries share work and successes cache for five minutes", async () => {
  let time = 10_000;
  let release;
  const { handler, calls } = setup({ now: () => time, fetchImpl: () => new Promise(resolve => { release = () => resolve(Response.json(APPLE)); }) });
  const first = handler(request());
  const second = handler(request());
  while (!release) await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  release();
  assert.equal((await first).status, 200);
  assert.equal((await second).status, 200);
  assert.equal((await handler(request())).status, 200);
  assert.equal(calls.length, 1);
  time += 300_001;
  const expired = handler(request());
  while (calls.length < 2) await new Promise(resolve => setImmediate(resolve));
  release();
  assert.equal((await expired).status, 200);
  assert.equal(calls.length, 2);
});

test("empty Apple results are successful cacheable results", async () => {
  const { handler, calls } = setup({ fetchImpl: async () => Response.json({ resultCount: 0, results: [] }) });
  assert.deepEqual(await (await handler(request())).json(), { resultCount: 0, results: [] });
  assert.equal((await handler(request())).status, 200);
  assert.equal(calls.length, 1);
});

test("Apple 429 stops outgoing work across search and lookup until Retry-After", async () => {
  let time = 100_000;
  let limited = false;
  const { handler, calls } = setup({ now: () => time, fetchImpl: async () => limited ? new Response("private upstream denial", { status: 429, headers: { "Retry-After": "90" } }) : Response.json(APPLE) });
  await handler(request());
  limited = true;
  const other = { ...SEARCH, term: "Radiohead" };
  const blocked = await handler(request(other));
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get("retry-after"), "90");
  assert.deepEqual(await blocked.json(), { error: "Apple is limiting catalog requests. Please try again later.", code: "APPLE_RATE_LIMITED", upstreamStatus: 429, retryAfterSeconds: 90 });
  time += 1_000;
  const lookup = await handler(request({ action: "lookup", id: "123", country: "us" }));
  assert.equal(lookup.headers.get("retry-after"), "89");
  assert.equal(calls.length, 2);
  assert.equal((await handler(request())).status, 200); // An existing success remains useful.
  assert.equal(calls.length, 2);
  time += 90_000;
  limited = false;
  assert.equal((await handler(request(other))).status, 200);
  assert.equal(calls.length, 3);
});

test("HTTP-date Retry-After is honored, malformed or missing values default to 60 seconds", async () => {
  for (const [header, seconds] of [["Mon, 02 Nov 2026 00:02:00 GMT", 120], ["nonsense", 60], [undefined, 60]]) {
    const { handler, calls } = setup({ now: () => Date.parse("2026-11-02T00:00:00Z"), fetchImpl: async () => new Response("busy", { status: 429, headers: header ? { "Retry-After": header } : {} }) });
    const response = await handler(request());
    assert.equal((await response.json()).retryAfterSeconds, seconds);
    assert.equal(calls.length, 1);
  }
});

test("non-429 failures never retry, expose upstream body, or poison the success cache", async () => {
  let succeeds = false;
  const { handler, calls } = setup({ fetchImpl: async () => succeeds ? Response.json(APPLE) : new Response("do not expose this response", { status: 403 }) });
  const response = await handler(request());
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "Apple did not accept the catalog request.", code: "APPLE_HTTP_ERROR", upstreamStatus: 403 });
  assert.equal(calls.length, 1);
  succeeds = true;
  assert.equal((await handler(request())).status, 200);
  assert.equal(calls.length, 2);
});

test("rejects malformed and excessively large upstream JSON", async () => {
  for (const body of ["not json", "null", "[]", '{"resultCount":0}', JSON.stringify({ results: [], padding: "x".repeat(2 * 1024 * 1024) })]) {
    const { handler, calls } = setup({ fetchImpl: async () => new Response(body) });
    const response = await handler(request());
    assert.equal(response.status, 502);
    assert.equal((await response.json()).code, "APPLE_INVALID_RESPONSE");
    assert.equal(calls.length, 1);
  }
});

test("network failures do not retry and do not leak thrown error text", async () => {
  const { handler, calls } = setup({ fetchImpl: async () => { throw new Error(`private details ${SECRET}`); } });
  const response = await handler(request());
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: "The Apple catalog could not be reached.", code: "APPLE_NETWORK_ERROR" });
  assert.equal(calls.length, 1);
});

test("bounds the outgoing request with an abort timeout", async () => {
  const { handler, calls } = setup({ timeoutMs: 10, fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true })) });
  const response = await handler(request());
  assert.equal(response.status, 504);
  assert.equal((await response.json()).code, "APPLE_TIMEOUT");
  assert.equal(calls.length, 1);
});
