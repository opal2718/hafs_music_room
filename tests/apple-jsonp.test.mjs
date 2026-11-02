import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const code = ts.transpileModule(readFileSync(new URL("../lib/apple-jsonp.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { fetchAppleJsonp } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);

function browser(t, { failAppend = false } = {}) {
  const originals = new Map(["window", "document", "setTimeout", "clearTimeout"].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const listeners = new Set();
  const created = [];
  const active = new Set();
  const timers = new Map();
  let timerId = 0;
  const container = {
    appendChild(frame) {
      if (failAppend) throw new Error("browser refused iframe");
      active.add(frame);
      return frame;
    },
  };
  const host = {
    addEventListener(type, listener) { assert.equal(type, "message"); listeners.add(listener); },
    removeEventListener(type, listener) { assert.equal(type, "message"); listeners.delete(listener); },
  };
  const document = {
    body: container,
    documentElement: container,
    createElement(tag) {
      assert.equal(tag, "iframe");
      const handlers = new Map();
      const frame = {
        attributes: new Map(), style: {}, contentWindow: {}, removed: false, srcdoc: "",
        setAttribute(name, value) { this.attributes.set(name, value); },
        addEventListener(type, listener) { handlers.set(type, listener); },
        removeEventListener(type, listener) { if (handlers.get(type) === listener) handlers.delete(type); },
        remove() { this.removed = true; active.delete(this); },
        error() { handlers.get("error")?.({}); },
        get handlerCount() { return handlers.size; },
      };
      created.push(frame);
      return frame;
    },
  };
  const globals = {
    window: host,
    document,
    setTimeout(fn, ms) { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  t.after(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  function config(frame = created.at(-1)) { return JSON.parse(/const config = (.+);/.exec(frame.srcdoc)[1]); }
  function message(data, { source = created.at(-1)?.contentWindow, origin = "null" } = {}) {
    for (const listener of [...listeners]) listener({ source, origin, data });
  }
  function result(status, payload, overrides = {}) {
    const current = config();
    message({ type: current.type, requestId: current.requestId, status, payload, ...overrides });
  }
  function cleaned() {
    assert.equal(active.size, 0);
    assert.equal(listeners.size, 0);
    assert.equal(timers.size, 0);
    assert.ok(created.every(frame => frame.removed && frame.handlerCount === 0));
  }
  return { host, created, active, listeners, timers, config, message, result, cleaned };
}

const url = () => new URL("https://itunes.apple.com/search?term=Yerin+Baek&country=kr&entity=song&limit=30");

test("only exact Apple HTTPS search and lookup URLs are accepted", async t => {
  const b = browser(t);
  for (const candidate of [
    "http://itunes.apple.com/search", "https://itunes.apple.com.evil.example/search",
    "https://example.com/search", "https://itunes.apple.com:444/search",
    "https://user:password@itunes.apple.com/search", "https://itunes.apple.com/search/nested",
    "https://itunes.apple.com/other", "https://itunes.apple.com/search#fragment",
  ]) await assert.rejects(fetchAppleJsonp(new URL(candidate)), /지원하지 않는/);
  assert.equal(b.created.length, 0);
  for (const path of ["search", "lookup"]) {
    const pending = fetchAppleJsonp(new URL(`https://itunes.apple.com/${path}?id=123`));
    b.result("success", { results: [] });
    assert.deepEqual(await pending, { results: [] });
    b.cleaned();
  }
});

test("provider executes only inside a sandboxed opaque-origin iframe", async t => {
  const b = browser(t);
  const original = url();
  const pending = fetchAppleJsonp(original);
  const frame = b.created[0];
  assert.equal(frame.attributes.get("sandbox"), "allow-scripts");
  assert.equal(frame.attributes.get("aria-hidden"), "true");
  assert.equal(frame.referrerPolicy, "no-referrer");
  assert.equal(frame.tabIndex, -1);
  assert.equal(frame.style.display, "none");
  assert.equal(Object.hasOwn(b.host, "__myRoomAppleCatalog"), false);
  const config = b.config();
  const outbound = new URL(config.url);
  assert.equal(outbound.origin, "https://itunes.apple.com");
  for (const [key, value] of original.searchParams) assert.equal(outbound.searchParams.get(key), value);
  assert.equal(outbound.searchParams.get("callback"), "__myRoomAppleCatalog");
  assert.equal(original.searchParams.has("callback"), false);
  assert.match(config.requestId, /^[0-9a-f]{32}$/);
  assert.match(frame.srcdoc, /script\.onerror/);
  assert.match(frame.srcdoc, /script\.onload/);
  b.result("success", { resultCount: 1, results: [{ trackId: 123 }] });
  assert.equal((await pending).results[0].trackId, 123);
  b.cleaned();
});

test("messages from wrong windows, origins, request IDs and types are ignored", async t => {
  const b = browser(t);
  const pending = fetchAppleJsonp(url());
  const c = b.config();
  const data = { type: c.type, requestId: c.requestId, status: "success", payload: "wrong" };
  b.message(data, { source: {} });
  b.message(data, { source: null });
  b.message(data, { origin: "https://itunes.apple.com" });
  b.message({ ...data, requestId: "other-request" });
  b.message({ ...data, type: "other-type" });
  b.message({ ...data, status: "unknown" });
  b.message(null);
  b.message("invalid");
  assert.equal(b.active.size, 1);
  assert.equal(b.listeners.size, 1);
  assert.equal(b.timers.size, 1);
  b.result("success", "actual result");
  assert.equal(await pending, "actual result");
  b.cleaned();
});

test("script failure rejects safely and cleans resources", async t => {
  const b = browser(t);
  const pending = fetchAppleJsonp(url());
  b.result("error", { error: "private query should not be exposed" });
  await assert.rejects(pending, error => error instanceof Error && !error.message.includes("Yerin") && !error.message.includes("itunes.apple.com") && !error.message.includes("private query"));
  b.cleaned();
});

test("already-aborted requests do not create frames or timers", async t => {
  const b = browser(t);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(fetchAppleJsonp(url(), controller.signal), error => error.name === "AbortError");
  assert.equal(b.created.length, 0);
  b.cleaned();
});

test("canceling a request removes the frame, listeners and timeout", async t => {
  const b = browser(t);
  const controller = new AbortController();
  const pending = fetchAppleJsonp(url(), controller.signal);
  controller.abort();
  await assert.rejects(pending, error => error.name === "AbortError");
  b.cleaned();
});

test("iframe errors remove all resources", async t => {
  const b = browser(t);
  const pending = fetchAppleJsonp(url());
  b.created[0].error();
  await assert.rejects(pending, Error);
  b.cleaned();
});

test("requests time out after ten seconds and ignore late messages", async t => {
  const b = browser(t);
  const pending = fetchAppleJsonp(url());
  const c = b.config();
  const timer = [...b.timers.values()][0];
  assert.equal(timer.ms, 10_000);
  timer.fn();
  await assert.rejects(pending, /지연/);
  b.message({ type: c.type, requestId: c.requestId, status: "success", payload: "too late" });
  b.cleaned();
});

test("srcdoc serialization cannot terminate the trusted inline script", async t => {
  const b = browser(t);
  const candidate = url(); candidate.searchParams.set("term", '</script><script>malicious()</script>\u2028\u2029');
  const pending = fetchAppleJsonp(candidate);
  const frame = b.created[0];
  assert.equal((frame.srcdoc.match(/<script>/g) ?? []).length, 1);
  assert.equal((frame.srcdoc.match(/<\/script>/g) ?? []).length, 1);
  assert.equal(new URL(b.config().url).searchParams.get("term"), '</script><script>malicious()</script>\u2028\u2029');
  b.result("success", { results: [] });
  await pending;
  b.cleaned();
});

test("iframe insertion failures also clean listeners and timers", async t => {
  const b = browser(t, { failAppend: true });
  await assert.rejects(fetchAppleJsonp(url()), Error);
  b.cleaned();
});
