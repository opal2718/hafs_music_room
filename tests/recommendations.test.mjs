import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import ts from "typescript";

let instance = 0;
const dataModule = source => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
function sourceModule(name, imports = {}) {
  let source = ts.transpileModule(readFileSync(new URL(`../lib/${name}.ts`, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const [from, to] of Object.entries(imports)) source = source.replaceAll(JSON.stringify(from), JSON.stringify(to));
  return `${dataModule(source)}#${instance++}`;
}
const track = { id: "apple:123", title: "A song", artist: "An artist", album: "An album", seed: 1 };
const senderToken = "a".repeat(64), receiverToken = "b".repeat(64);

async function fixture(t, { legacy = false } = {}) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  const migrations = readdirSync(new URL("../drizzle/", import.meta.url)).filter(file => /^\d.*\.sql$/.test(file)).sort();
  const apply = file => sqlite.exec(readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8"));
  for (const file of legacy ? migrations.slice(0, -1) : migrations) apply(file);
  const typesUrl = sourceModule("types");
  const { DEFAULT_ROOM } = await import(typesUrl);
  const sessionUrl = sourceModule("session");
  const session = await import(sessionUrl);
  for (const id of ["sender", "receiver"]) {
    sqlite.prepare("INSERT INTO users (id,google_sub,handle,friend_code,name,room_json,created_at) VALUES (?,?,?,?,?,?,?)")
      .run(id, `google-${id}`, `handle-${id}`, `code-${id}`, id === "sender" ? "보낸친구실명이름" : "받는친구", JSON.stringify(DEFAULT_ROOM), new Date().toISOString());
  }
  sqlite.prepare("INSERT INTO friendships (id,pair_key,requester_id,recipient_id,status,created_at) VALUES ('friendship','receiver:sender','sender','receiver','accepted',?)").run(new Date().toISOString());
  for (const [id, token] of [["sender", senderToken], ["receiver", receiverToken]]) {
    sqlite.prepare("INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)").run(await session.hashSessionToken(token), id, Math.floor(Date.now() / 1000) + 3600);
  }
  if (legacy) {
    sqlite.prepare("INSERT INTO recommendations (id,sender_id,recipient_id,track_json,request_key,created_at) VALUES ('legacy','sender','receiver',?,'legacy',?)").run(JSON.stringify(track), new Date().toISOString());
    sqlite.prepare("INSERT INTO notifications (id,user_id,actor_id,type,track_json,created_at) VALUES ('recommendation:legacy','receiver','sender','recommendation',?,?)").run(JSON.stringify(track), new Date().toISOString());
    apply(migrations.at(-1));
  }
  const binding = {
    prepare(sql) {
      let args = [];
      const statement = {
        bind(...values) { args = values; return statement; },
        async first() { return sqlite.prepare(sql).get(...args) ?? null; },
        async all() { return { results: sqlite.prepare(sql).all(...args) }; },
        async run() { const result = sqlite.prepare(sql).run(...args); return { meta: { changes: Number(result.changes) } }; },
      };
      return statement;
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try { const results = []; for (const statement of statements) results.push(await statement.run()); sqlite.exec("COMMIT"); return results; }
      catch (error) { sqlite.exec("ROLLBACK"); throw error; }
    },
  };
  const globalKey = `__recommendations_db_${instance++}`;
  globalThis[globalKey] = binding;
  t.after(() => { sqlite.close(); delete globalThis[globalKey]; });
  const server = await import(sourceModule("server", {
    "cloudflare:workers": dataModule(`export const env = { DB: globalThis[${JSON.stringify(globalKey)}] };`),
    "./session": sessionUrl,
    "./types": typesUrl,
    "./catalog": dataModule('export class CatalogError extends Error {} export async function searchCatalog(){throw new Error("unexpected catalog call")} export async function lookupTrack(){throw new Error("unexpected catalog call")}'),
    "./catalog-relay": dataModule('export async function catalogRelay(){throw new Error("unexpected relay call")}'),
  }));
  const call = async (route, token, body) => {
    const headers = { "Cookie": token ? `myroom_session=${token}` : "" };
    if (body !== undefined) { headers.Origin = "https://myroom.example"; headers["Content-Type"] = "application/json"; }
    const response = await server.handleApi(new Request(`https://myroom.example/api/${route}`, {
      method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body),
    }), route.split("/"));
    return { status: response.status, body: await response.json() };
  };
  const send = (extra = {}, token = senderToken) => call("recommend", token, { recipientId: "receiver", track, idempotencyKey: "request-1", ...extra });
  return { sqlite, call, send };
}

test("anonymous recommendations persist and hide sender name and ID on every recipient API", async t => {
  const { sqlite, call, send } = await fixture(t);
  assert.equal((await send({ anonymous: true })).status, 200);
  assert.equal(sqlite.prepare("SELECT is_anonymous FROM recommendations").get().is_anonymous, 1);
  assert.equal(sqlite.prepare("SELECT is_anonymous FROM notifications").get().is_anonymous, 1);
  for (const route of ["notifications", "state", "bootstrap"]) {
    const result = await call(route, receiverToken);
    assert.equal(result.status, 200);
    const notifications = route === "notifications" ? result.body.notifications : result.body.state.notifications;
    assert.equal(notifications.length, 1);
    const notice = notifications[0];
    assert.equal(notice.actorName, "익명의 친구");
    assert.equal(notice.actorId, null);
    assert.equal(notice.anonymous, true);
    assert.equal(notice.track.id, track.id);
    for (const identity of ["보낸친구실명이름", "handle-sender", '"sender"', "google-sender"]) assert.equal(JSON.stringify(notice).includes(identity), false);
  }
});

test("normal recommendations and callers without the new flag still show the sender", async t => {
  const { call, send } = await fixture(t);
  for (const extra of [{}, { anonymous: false, idempotencyKey: "request-2" }]) assert.equal((await send(extra)).status, 200);
  const { body } = await call("notifications", receiverToken);
  assert.equal(body.notifications.length, 2);
  for (const notice of body.notifications) {
    assert.equal(notice.actorId, "sender");
    assert.equal(notice.actorName, "보낸친구실명이름");
    assert.equal(notice.anonymous, false);
  }
});

test("database upgrade keeps existing recommendations attributed and readable", async t => {
  const { sqlite, call } = await fixture(t, { legacy: true });
  assert.equal(sqlite.prepare("SELECT is_anonymous FROM recommendations WHERE id='legacy'").get().is_anonymous, 0);
  const result = await call("notifications", receiverToken);
  assert.equal(result.status, 200);
  assert.equal(result.body.notifications[0].actorId, "sender");
});

test("retrying a send cannot duplicate it or change its original anonymity", async t => {
  const { sqlite, call, send } = await fixture(t);
  assert.equal((await send({ anonymous: true })).status, 200);
  assert.equal((await send({ anonymous: false })).status, 200);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM recommendations").get().n, 1);
  const result = await call("notifications", receiverToken);
  assert.equal(result.body.notifications.length, 1);
  assert.equal(result.body.notifications[0].anonymous, true);
});

test("invalid anonymity flags and unauthenticated sends never write recommendations", async t => {
  const { sqlite, send } = await fixture(t);
  for (const anonymous of ["true", "false", 1, null, {}]) assert.equal((await send({ anonymous })).status, 400);
  assert.equal((await send({ anonymous: true }, null)).status, 401);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM recommendations").get().n, 0);
});

test("anonymous sends still require friendship and respect blocks", async t => {
  const { sqlite, call, send } = await fixture(t);
  assert.equal((await send({ anonymous: true, recipientId: "stranger" })).status, 403);
  assert.equal((await send({ anonymous: true })).status, 200);
  sqlite.prepare("INSERT INTO blocks (id,user_id,blocked_id,created_at) VALUES ('block','receiver','sender',?)").run(new Date().toISOString());
  assert.equal((await send({ anonymous: true, idempotencyKey: "blocked" })).status, 403);
  const result = await call("notifications", receiverToken);
  assert.deepEqual(result.body.notifications, []);
});

test("anonymous sends use the same sender rate limit as normal recommendations", async t => {
  const { sqlite, send } = await fixture(t);
  for (let i = 0; i < 20; i++) sqlite.prepare("INSERT INTO recommendations (id,sender_id,recipient_id,track_json,request_key,created_at,is_anonymous) VALUES (?,'sender','receiver',?,?,?,1)").run(`old-${i}`, JSON.stringify(track), `old-${i}`, new Date().toISOString());
  assert.equal((await send({ anonymous: true })).status, 429);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM recommendations").get().n, 20);
});
