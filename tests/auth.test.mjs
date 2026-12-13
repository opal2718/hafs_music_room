import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import ts from "typescript";

let instance = 0;
function sourceModule(name, imports = {}) {
  let code = ts.transpileModule(readFileSync(new URL(`../lib/${name}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const [specifier, target] of Object.entries(imports)) code = code.replaceAll(JSON.stringify(specifier), JSON.stringify(target));
  return `data:text/javascript;base64,${Buffer.from(code).toString("base64")}#${instance++}`;
}
const dataModule = code => `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
const sessionUrl = sourceModule("session");
const session = await import(sessionUrl);
const validToken = "a".repeat(64);
const expiredToken = "b".repeat(64);
const unknownToken = "c".repeat(64);
const request = (path, token, method = "GET") => new Request(`https://myroom.example${path}`, { method, headers: token ? { Cookie: `myroom_session=${token}` } : {} });

async function database(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  sqlite.exec("CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT); CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT, expires_at INTEGER);");
  sqlite.prepare("INSERT INTO users VALUES (?, ?)").run("user-1", "Actual user");
  sqlite.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(await session.hashSessionToken(validToken), "user-1", Math.floor(Date.now() / 1000) + 3600);
  sqlite.prepare("INSERT INTO sessions VALUES (?, ?, ?)").run(await session.hashSessionToken(expiredToken), "user-1", Math.floor(Date.now() / 1000) - 1);
  const boundValues = [];
  return { boundValues, binding: {
    prepare(sql) {
      return { bind(...values) {
        boundValues.push(values);
        return { async first() { return sqlite.prepare(sql).get(...values) ?? null; } };
      } };
    },
  } };
}

test("missing and malformed session cookies never access the database", async () => {
  const inaccessible = { prepare() { throw new Error("must not be accessed"); } };
  for (const token of [undefined, "invalid", "a".repeat(63), "A".repeat(64)]) assert.equal(await session.sessionUser(request("/home", token), inaccessible), null);
});

test("real SQLite session query accepts only a matching unexpired session", async t => {
  const db = await database(t);
  assert.equal((await session.sessionUser(request("/home", validToken), db.binding)).id, "user-1");
  assert.equal(await session.sessionUser(request("/home", expiredToken), db.binding), null);
  assert.equal(await session.sessionUser(request("/home", unknownToken), db.binding), null);
  assert.ok(db.boundValues.every(values => values[0] !== validToken && values[0] !== expiredToken && values[0] !== unknownToken));
});

test("all signed-out document routes redirect to login without caching", async () => {
  for (const path of ["/", "/home", "/homedeco", "/playlist", "/friends/id/room", "/track/apple%3A123", "/unknown"]) {
    const response = await session.guardPage(request(path));
    assert.equal(response.status, 307, path);
    assert.equal(response.headers.get("location"), "https://myroom.example/login");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});

test("a forged or expired cookie cannot bypass page login", async t => {
  const db = await database(t);
  for (const token of [expiredToken, unknownToken]) assert.equal((await session.guardPage(request("/home", token), db.binding)).headers.get("location"), "https://myroom.example/login");
});

test("valid sessions can open app pages and are redirected away from login", async t => {
  const db = await database(t);
  assert.equal(await session.guardPage(request("/home", validToken), db.binding), null);
  assert.equal((await session.guardPage(request("/login", validToken), db.binding)).headers.get("location"), "https://myroom.example/home");
  assert.equal(await session.guardPage(request("/login")), null);
  assert.equal(await session.guardPage(request("/login/")), null);
});

test("static assets and API handlers bypass document redirects", async () => {
  for (const path of ["/_next/static/test.js", "/favicon.svg", "/favicon.ico", "/api/bootstrap", "/api/auth/google", "/api/auth/logout", "/api/search?q=artist"]) assert.equal(await session.guardPage(request(path)), null, path);
});

test("session database outages fail closed with a retryable status", async () => {
  const binding = { prepare() { throw new Error("temporary DB failure"); } };
  const response = await session.guardPage(request("/home", validToken), binding);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  await assert.rejects(session.sessionUser(request("/home", validToken), binding), session.SessionStoreError);
});

test("signed-out catalog and app API calls return JSON 401, not a page or Apple fallback", async () => {
  const envUrl = dataModule('export const env = { GOOGLE_CLIENT_ID: "test.apps.googleusercontent.com" };');
  const catalogUrl = dataModule('export class CatalogError extends Error {} export async function lookupTrack() { throw new Error("catalog must not run"); } export async function searchCatalog() { throw new Error("catalog must not run"); }');
  const relayUrl = dataModule('export function catalogRelay() { throw new Error("relay must not run before login"); }');
  const typesUrl = dataModule('export const DEFAULT_ROOM = {};');
  const server = await import(sourceModule("server", { "cloudflare:workers": envUrl, "./catalog": catalogUrl, "./catalog-relay": relayUrl, "./session": sessionUrl, "./types": typesUrl }));
  for (const path of ["session", "search?q=artist", "tracks/apple%3A123", "state", "users?q=name"]) {
    const parsed = new URL(`https://myroom.example/api/${path}`);
    const response = await server.handleApi(new Request(parsed), parsed.pathname.slice(5).split("/"));
    assert.equal(response.status, 401, path);
    assert.match(response.headers.get("content-type"), /application\/json/);
  }
  const bootstrap = await server.handleApi(request("/api/bootstrap"), ["bootstrap"]);
  assert.equal(bootstrap.status, 200);
  const data = await bootstrap.json();
  assert.equal(data.user, null);
  assert.ok(data.googleNonce);
  const logout = await server.handleApi(new Request("https://myroom.example/api/auth/logout", { method: "POST", headers: { Origin: "https://myroom.example", "Content-Type": "application/json" }, body: "{}" }), ["auth", "logout"]);
  assert.equal(logout.status, 200);
});

test("authenticated session checks return no user data and never call Apple", async t => {
  const db = await database(t);
  const key = `__myroomSessionCheck${instance++}`;
  globalThis[key] = { DB: db.binding };
  t.after(() => { delete globalThis[key]; });
  const envUrl = dataModule(`export const env = globalThis[${JSON.stringify(key)}];`);
  const catalogUrl = dataModule('export class CatalogError extends Error {} export async function lookupTrack() { throw new Error("Apple must not run"); } export async function searchCatalog() { throw new Error("Apple must not run"); }');
  const relayUrl = dataModule('export function catalogRelay() { throw new Error("relay must not run for a session check"); }');
  const typesUrl = dataModule('export const DEFAULT_ROOM = {};');
  const server = await import(sourceModule("server", { "cloudflare:workers": envUrl, "./catalog": catalogUrl, "./catalog-relay": relayUrl, "./session": sessionUrl, "./types": typesUrl }));
  for (const [config, transport] of [
    [{}, "browser"],
    [{ CATALOG_RELAY_URL: "https://catalog.vercel.app/api/catalog" }, "browser"],
    [{ CATALOG_RELAY_SECRET: "fake-test-secret" }, "browser"],
    [{ CATALOG_RELAY_URL: "https://catalog.vercel.app/api/catalog", CATALOG_RELAY_SECRET: "fake-test-secret" }, "relay"],
    [{ CATALOG_TRANSPORT: "browser", CATALOG_RELAY_URL: "https://paused.vercel.app/api/catalog", CATALOG_RELAY_SECRET: "fake-test-secret" }, "browser"],
    [{ CATALOG_TRANSPORT: "browser", CATALOG_RELAY_URL: "invalid-old-url", CATALOG_RELAY_SECRET: "short" }, "browser"],
    [{ CATALOG_TRANSPORT: "relay", CATALOG_RELAY_URL: "https://catalog.vercel.app/api/catalog", CATALOG_RELAY_SECRET: "fake-test-secret" }, "relay"],
  ]) {
    delete globalThis[key].CATALOG_TRANSPORT;
    delete globalThis[key].CATALOG_RELAY_URL;
    delete globalThis[key].CATALOG_RELAY_SECRET;
    Object.assign(globalThis[key], config);
    const response = await server.handleApi(request("/api/session", validToken), ["session"]);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await response.json(), { authenticated: true, catalogTransport: transport });
  }
});

test("explicit browser mode ignores stale Vercel settings in session, search and lookup routes", async t => {
  const db = await database(t);
  const key = `__myroomPausedRelay${instance++}`;
  globalThis[key] = { DB: db.binding, CATALOG_TRANSPORT: "browser", CATALOG_RELAY_URL: "https://paused.vercel.app/api/catalog", CATALOG_RELAY_SECRET: "test-only-secret" };
  t.after(() => { delete globalThis[key]; });
  const envUrl = dataModule(`export const env = globalThis[${JSON.stringify(key)}];`);
  const catalogUrl = dataModule(`
    export class CatalogError extends Error {}
    export async function searchCatalog(query, options) {
      if (options.request) throw new Error("unexpected relay transport");
      if (query !== "artist") throw new Error("lost query");
      return [];
    }
    export async function lookupTrack(id, options) {
      if (options.request) throw new Error("unexpected relay transport");
      return { id, title: "A song", artist: "An artist", album: "", seed: 1 };
    }
  `);
  const relayUrl = dataModule('export function catalogRelay() { throw new Error("paused Vercel relay must not be configured or called"); }');
  const typesUrl = dataModule('export const DEFAULT_ROOM = {};');
  const server = await import(sourceModule("server", { "cloudflare:workers": envUrl, "./catalog": catalogUrl, "./catalog-relay": relayUrl, "./session": sessionUrl, "./types": typesUrl }));
  const sessionResponse = await server.handleApi(request("/api/session", validToken), ["session"]);
  assert.deepEqual(await sessionResponse.json(), { authenticated: true, catalogTransport: "browser" });
  const searchResponse = await server.handleApi(request("/api/search?q=artist", validToken), ["search"]);
  assert.equal(searchResponse.status, 200);
  assert.deepEqual(await searchResponse.json(), { tracks: [] });
  const lookupResponse = await server.handleApi(request("/api/tracks/apple%3A123", validToken), ["tracks", "apple%3A123"]);
  assert.equal(lookupResponse.status, 200);
  assert.equal((await lookupResponse.json()).track.id, "apple:123");
  for (const path of [["session"], ["search"], ["tracks", "apple%3A123"]]) {
    assert.equal((await server.handleApi(request(`/api/${path.join("/")}`), path)).status, 401);
  }
});

test("production deployment defaults to the browser transport", () => {
  const config = JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"));
  assert.equal(config.vars.CATALOG_TRANSPORT, "browser");
});
