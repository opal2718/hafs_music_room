const MESSAGE_TYPE = "myroom:apple-catalog";
const CALLBACK = "__myRoomAppleCatalog";
const TIMEOUT_MS = 10_000;

type ConnectionCode = "APPLE_SCRIPT_LOAD_FAILED" | "APPLE_CALLBACK_MISSING" | "APPLE_FRAME_ERROR" | "APPLE_FRAME_SETUP_FAILED" | "APPLE_TIMEOUT";

function connectionError(code: ConnectionCode): Error & { code: ConnectionCode } {
  const messages: Record<ConnectionCode, string> = {
    APPLE_SCRIPT_LOAD_FAILED: "이 브라우저에서 Apple 음악 검색에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.",
    APPLE_CALLBACK_MISSING: "Apple 음악 검색 응답을 처리하지 못했어요. 다시 검색해 주세요.",
    APPLE_FRAME_ERROR: "음악 검색 연결이 중단됐어요. 다시 검색해 주세요.",
    APPLE_FRAME_SETUP_FAILED: "이 브라우저에서 음악 검색 연결을 준비하지 못했어요. 다시 시도해 주세요.",
    APPLE_TIMEOUT: "음악 검색이 지연되고 있어요. 다시 검색해 주세요.",
  };
  return Object.assign(new Error(messages[code]), { code });
}

function abortError(): DOMException {
  return new DOMException("음악 검색 요청이 취소됐어요.", "AbortError");
}

/** Apple's documented cross-site catalog transport, isolated from app storage. */
export async function fetchAppleJsonp(url: URL, signal?: AbortSignal): Promise<unknown> {
  if (url.origin !== "https://itunes.apple.com" || !["/search", "/lookup"].includes(url.pathname) || url.username || url.password || url.hash) {
    throw new Error("지원하지 않는 음악 검색 주소예요.");
  }
  if (signal?.aborted) throw abortError();
  if (typeof window === "undefined" || typeof document === "undefined" || !(document.body ?? document.documentElement)) {
    throw connectionError("APPLE_FRAME_SETUP_FAILED");
  }

  let requestId: string;
  let config: string;
  try {
    const requestUrl = new URL(url.href);
    requestUrl.searchParams.set("callback", CALLBACK);
    requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
    config = JSON.stringify({ requestId, url: requestUrl.href, type: MESSAGE_TYPE })
      .replace(/</g, "\\u003c")
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
  } catch {
    throw connectionError("APPLE_FRAME_SETUP_FAILED");
  }

  return new Promise((resolve, reject) => {
    let frame: HTMLIFrameElement;
    try { frame = document.createElement("iframe"); }
    catch { reject(connectionError("APPLE_FRAME_SETUP_FAILED")); return; }
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener("message", receive);
      signal?.removeEventListener("abort", abort);
      frame.removeEventListener("error", fail);
      frame.remove();
    };
    const finish = (error?: Error, value?: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(value);
    };
    const receive = (event: MessageEvent) => {
      if (!frame.contentWindow || event.source !== frame.contentWindow || event.origin !== "null") return;
      const data = event.data;
      if (!data || typeof data !== "object" || data.type !== MESSAGE_TYPE || data.requestId !== requestId) return;
      if (data.status === "success") finish(undefined, data.payload);
      else if (data.status === "error") {
        const code = data.reason === "APPLE_SCRIPT_LOAD_FAILED" || data.reason === "APPLE_CALLBACK_MISSING" || data.reason === "APPLE_FRAME_SETUP_FAILED" ? data.reason : "APPLE_FRAME_ERROR";
        finish(connectionError(code));
      }
    };
    const abort = () => finish(abortError());
    const fail = () => finish(connectionError("APPLE_FRAME_ERROR"));

    try {
      // Without allow-same-origin, this document has an opaque origin and cannot
      // read the app's DOM, storage or authenticated same-origin responses.
      frame.setAttribute("sandbox", "allow-scripts");
      frame.setAttribute("aria-hidden", "true");
      frame.referrerPolicy = "no-referrer";
      frame.tabIndex = -1;
      frame.style.display = "none";
      frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"></head><body><script>
(() => {
  const config = ${config};
  let completed = false;
  function send(status, payload, reason) {
    if (completed) return;
    completed = true;
    parent.postMessage({ type: config.type, requestId: config.requestId, status, payload, reason }, "*");
  }
  window.${CALLBACK} = payload => send("success", payload);
  try {
    const script = document.createElement("script");
    script.src = config.url;
    script.onerror = () => send("error", undefined, "APPLE_SCRIPT_LOAD_FAILED");
    script.onload = () => { if (!completed) send("error", undefined, "APPLE_CALLBACK_MISSING"); };
    document.head.appendChild(script);
  } catch {
    send("error", undefined, "APPLE_FRAME_SETUP_FAILED");
  }
})();
</script></body></html>`;

      window.addEventListener("message", receive);
      signal?.addEventListener("abort", abort, { once: true });
      frame.addEventListener("error", fail, { once: true });
      timer = setTimeout(() => finish(connectionError("APPLE_TIMEOUT")), TIMEOUT_MS);
      if (signal?.aborted) abort();
      else (document.body ?? document.documentElement).appendChild(frame);
    } catch {
      finish(connectionError("APPLE_FRAME_SETUP_FAILED"));
    }
  });
}
