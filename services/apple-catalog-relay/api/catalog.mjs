import { createHash, timingSafeEqual } from "node:crypto";

const CACHE_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 100;
const MAX_REQUEST_BYTES = 2_048;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

class RelayError extends Error {
  constructor(status, code, message, { upstreamStatus, retryAfterSeconds } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.upstreamStatus = upstreamStatus;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function json(body, status = 200, extraHeaders = {}) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

function failure(error) {
  const known = error instanceof RelayError;
  const body = {
    error: known ? error.message : "The catalog relay could not complete the request.",
    code: known ? error.code : "RELAY_UNAVAILABLE",
    ...(known && error.upstreamStatus !== undefined ? { upstreamStatus: error.upstreamStatus } : {}),
    ...(known && error.retryAfterSeconds !== undefined ? { retryAfterSeconds: error.retryAfterSeconds } : {}),
  };
  const headers = body.retryAfterSeconds ? { "Retry-After": String(body.retryAfterSeconds) } : {};
  return json(body, known ? error.status : 503, headers);
}

function authenticate(request, secret) {
  if (typeof secret !== "string" || secret.length < 32 || secret.length > 512 || /\s/.test(secret)) {
    throw new RelayError(503, "RELAY_NOT_CONFIGURED", "The catalog relay is not configured.");
  }
  // Hash both inputs so timingSafeEqual always receives equal-length buffers.
  const match = /^Bearer ([^\s]{1,512})$/i.exec(request.headers.get("authorization") ?? "");
  const digest = value => createHash("sha256").update(value, "utf8").digest();
  const equal = timingSafeEqual(digest(match?.[1] ?? ""), digest(secret));
  if (!match || !equal) throw new RelayError(401, "RELAY_UNAUTHORIZED", "Authentication is required.");
}

async function readBoundedJson(body, maxBytes, error) {
  const reader = body?.getReader();
  if (!reader) throw error;
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel().catch(() => {});
        throw error;
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, total).toString("utf8"));
  } catch (cause) {
    if (cause instanceof RelayError) throw cause;
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function appleUrl(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new RelayError(400, "INVALID_REQUEST", "A catalog request object is required.");
  }
  const { action, country } = input;
  if (!["search", "lookup"].includes(action) || !["kr", "us"].includes(country)) {
    throw new RelayError(400, "INVALID_REQUEST", "Use search or lookup with country kr or us.");
  }
  const allowed = action === "search" ? ["action", "country", "term"] : ["action", "country", "id"];
  if (Object.keys(input).some(key => !allowed.includes(key))) {
    throw new RelayError(400, "INVALID_REQUEST", "Unexpected catalog request fields.");
  }
  const url = new URL(`https://itunes.apple.com/${action}`);
  if (action === "search") {
    if (typeof input.term !== "string" || input.term.trim().length < 2 || input.term.trim().length > 100) {
      throw new RelayError(400, "INVALID_REQUEST", "The search term must contain 2 to 100 characters.");
    }
    url.search = new URLSearchParams({ term: input.term.trim(), country, media: "music", entity: "song", limit: "30", explicit: "No" }).toString();
  } else {
    if (typeof input.id !== "string" || !/^[1-9]\d{0,19}$/.test(input.id)) {
      throw new RelayError(400, "INVALID_REQUEST", "A numeric Apple song ID is required.");
    }
    url.search = new URLSearchParams({ id: input.id, country, entity: "song" }).toString();
  }
  return url;
}

function retryAfterSeconds(value, time) {
  const text = value?.trim();
  const seconds = text && /^\d+$/.test(text) ? Number(text) : text ? Math.ceil((Date.parse(text) - time) / 1000) : NaN;
  return Number.isSafeInteger(seconds) ? Math.max(1, seconds) : 60;
}

// Dependencies are injectable for offline tests; the deployed handler uses only
// Node's built-in fetch, timers, crypto and the server-side environment secret.
export function createCatalogRelay({
  getSecret = () => process.env.CATALOG_RELAY_SECRET,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  timeoutMs = 10_000,
} = {}) {
  const cache = new Map();
  const pending = new Map();
  let cooldownUntil = 0;

  async function load(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url.toString(), {
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: controller.signal,
      });
      if (!response.ok) {
        // Do not retain upstream error pages or forward their contents.
        void response.body?.cancel().catch(() => {});
        if (response.status === 429) {
          const seconds = retryAfterSeconds(response.headers.get("retry-after"), now());
          cooldownUntil = Math.max(cooldownUntil, now() + seconds * 1_000);
          throw new RelayError(429, "APPLE_RATE_LIMITED", "Apple is limiting catalog requests. Please try again later.", { upstreamStatus: 429, retryAfterSeconds: Math.ceil((cooldownUntil - now()) / 1_000) });
        }
        throw new RelayError(502, "APPLE_HTTP_ERROR", "Apple did not accept the catalog request.", { upstreamStatus: response.status });
      }
      const data = await readBoundedJson(response.body, MAX_RESPONSE_BYTES, new RelayError(502, "APPLE_INVALID_RESPONSE", "Apple returned an invalid catalog response."));
      if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.results)) {
        throw new RelayError(502, "APPLE_INVALID_RESPONSE", "Apple returned an invalid catalog response.");
      }
      return data;
    } catch (error) {
      if (controller.signal.aborted) throw new RelayError(504, "APPLE_TIMEOUT", "The Apple catalog request timed out.");
      if (error instanceof RelayError) throw error;
      throw new RelayError(502, "APPLE_NETWORK_ERROR", "The Apple catalog could not be reached.");
    } finally {
      clearTimeout(timer);
    }
  }

  return async function handler(request) {
    try {
      authenticate(request, getSecret());
      if (request.method !== "POST") {
        return json({ error: "Use an authenticated POST request.", code: "METHOD_NOT_ALLOWED" }, 405, { Allow: "POST" });
      }
      if (new URL(request.url).search || !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
        throw new RelayError(400, "INVALID_REQUEST", "Send an application/json body without URL parameters.");
      }
      const input = await readBoundedJson(request.body, MAX_REQUEST_BYTES, new RelayError(400, "INVALID_REQUEST", "Send a valid JSON catalog request no larger than 2048 bytes."));
      const url = appleUrl(input);
      const key = url.toString();
      const cached = cache.get(key);
      if (cached && cached.expires > now()) return json(cached.data);
      if (cooldownUntil > now()) {
        throw new RelayError(429, "APPLE_RATE_LIMITED", "Apple is limiting catalog requests. Please try again later.", { upstreamStatus: 429, retryAfterSeconds: Math.ceil((cooldownUntil - now()) / 1_000) });
      }
      let work = pending.get(key);
      if (!work) {
        work = load(url).then(data => {
          if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
          cache.set(key, { data, expires: now() + CACHE_MS });
          return data;
        });
        pending.set(key, work);
      }
      try {
        return json(await work);
      } finally {
        if (pending.get(key) === work) pending.delete(key);
      }
    } catch (error) {
      return failure(error);
    }
  };
}

// Vercel's Node.js runtime accepts this standard Web Request/Response signature.
export default { fetch: createCatalogRelay() };
