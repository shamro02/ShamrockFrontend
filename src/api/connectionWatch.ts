import type { Socket } from "socket.io-client";

/**
 * Spots a bad or unstable internet connection, or game graphics that couldn't load, and raises the
 * "Internet connection issue. / Please reload" card (components/ConnectionIssueCard.tsx).
 *
 * Why: on a weak connection (or a phone short on memory) a game's pictures can fail to load and the
 * game keeps running with blank symbols, or a request just dies — and the player sees no reason.
 * Reloading the page is what fixes it, so the card says so and offers the button. Spins are decided
 * and paid by the server, so a reload never loses a win or a bet.
 *
 * What raises it (installConnectionWatch, called once from main.tsx):
 *   - the browser reports being offline for OFFLINE_GRACE_MS;
 *   - a request to the server fails on the network or times out (axios — api/client.ts), or the
 *     server's gateway answers 502/504;
 *   - any fetch() fails on the network;
 *   - a picture fails to load — on the page or loaded by a game in code. Before blaming the
 *     connection, the same address is asked for again: a missing file (404/403/410) is our bug, not
 *     the player's internet, so it's only logged;
 *   - the site's own code can't be downloaded (a game opened on a dropping connection);
 *   - the live connection (api/liveSocket.ts) stays down for SOCKET_DOWN_MS while the page is open;
 *   - and, from elsewhere through reportConnectionIssue: a game whose graphics failed to load
 *     (games/shared/LoadingScreen.tsx), graphics the phone took away and never gave back
 *     (games/shared/GraphicsRecovery.tsx), a Zeus vs Hades side that couldn't load.
 *
 * Once raised it stays until the page reloads: whatever failed to load meanwhile is still missing.
 * Nothing is raised while the page is being left or reloaded (requests cut short then are normal).
 */

/** Offline this long (ms) before the card shows — a blip while switching Wi-Fi/mobile data isn't one. */
const OFFLINE_GRACE_MS = 3_000;
/** The live connection down this long (ms, while the page is on screen) counts as a connection issue. */
const SOCKET_DOWN_MS = 15_000;
/** How long the re-check of a failed address may take (ms) before the connection is blamed. */
const RECHECK_TIMEOUT_MS = 8_000;

let raised = false;
let leaving = false;
const listeners = new Set<() => void>();

/** True once a connection issue was found (until the page reloads). */
export function hasConnectionIssue(): boolean {
  return raised;
}

/** Calls `fn` when a connection issue is found; returns the "stop listening" function. */
export function onConnectionIssue(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Shows the "Internet connection issue" card. `reason` is only logged (for us, in the console). */
export function reportConnectionIssue(reason: string): void {
  if (raised || leaving) return;
  raised = true;
  console.warn(`[connection] ${reason}`);
  for (const fn of listeners) fn();
}

// The real fetch, kept before installConnectionWatch wraps it, so a re-check never re-checks itself.
const realFetch: typeof fetch = window.fetch.bind(window);
/** Addresses being re-checked right now (one failure often fires twice: the <img> and its fetch). */
const rechecking = new Set<string>();

/** Something at `url` failed to load: ask for it again to tell a missing file from a bad connection. */
function recheckFailedUrl(url: string, what: string): void {
  if (raised || leaving || rechecking.has(url)) return;
  rechecking.add(url);
  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), RECHECK_TIMEOUT_MS);
  realFetch(url, { cache: "no-store", signal: abort.signal })
    .then((res) => {
      if (res.status === 404 || res.status === 403 || res.status === 410) {
        console.warn(`[connection] missing file (not a connection issue): ${url} → ${res.status}`);
        return;
      }
      // It answers now (or answers with a server error): the first load failed on the way, and the
      // copy the page needed is still missing.
      reportConnectionIssue(`${what}: ${url}${res.ok ? " (loads on a second try)" : ` → ${res.status}`}`);
    })
    .catch(() => reportConnectionIssue(`${what}: ${url} (unreachable)`))
    .finally(() => {
      window.clearTimeout(timer);
      rechecking.delete(url);
    });
}

/** Addresses that aren't a download: nothing to re-check (an image emptied on purpose to free it). */
function isCheckableUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  if (url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("about:")) return false;
  return url !== window.location.href;
}

/** Failure messages of the site's own code not downloading (Chrome, Safari, Firefox; Vite's CSS). */
const CODE_DOWNLOAD_FAILED =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Loading (CSS )?chunk .* failed|ChunkLoadError/i;

function watchOffline(): void {
  let timer: number | undefined;
  const check = () => {
    window.clearTimeout(timer);
    timer = undefined;
    if (navigator.onLine) return;
    timer = window.setTimeout(() => {
      if (!navigator.onLine) reportConnectionIssue("the device is offline");
    }, OFFLINE_GRACE_MS);
  };
  window.addEventListener("offline", check);
  window.addEventListener("online", check);
  check();
}

function watchFetch(): void {
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      return await realFetch(input, init);
    } catch (err) {
      const aborted = (err instanceof DOMException && err.name === "AbortError") || init?.signal?.aborted;
      if (!aborted) {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        recheckFailedUrl(new URL(url, window.location.href).href, "a download failed");
      }
      throw err;
    }
  };
}

function watchImages(): void {
  // Pictures on the page (<img>, <video>, <source>…): their "error" doesn't bubble, but the window
  // sees it in the capture phase.
  window.addEventListener(
    "error",
    (e) => {
      const el = e.target;
      if (el instanceof HTMLImageElement) {
        if (el.getAttribute("src") && isCheckableUrl(el.currentSrc || el.src)) {
          recheckFailedUrl(el.currentSrc || el.src, "a picture failed to load");
        }
      } else if (el instanceof HTMLMediaElement || el instanceof HTMLSourceElement) {
        const url = el instanceof HTMLMediaElement ? el.currentSrc || el.src : el.src;
        if (isCheckableUrl(url)) recheckFailedUrl(url, "a video/sound failed to load");
      }
    },
    true
  );

  // Pictures a game loads in code (`new Image()`, never added to the page) — the window never hears
  // about those, so each one gets its own listener the first time its address is set.
  const srcProp = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  if (!srcProp?.set || !srcProp.get) return;
  const watched = new WeakSet<HTMLImageElement>();
  const onError = function (this: HTMLImageElement) {
    if (this.isConnected) return; // on the page: the window's listener above has it
    if (this.getAttribute("src") && isCheckableUrl(this.src)) recheckFailedUrl(this.src, "a game picture failed to load");
  };
  Object.defineProperty(HTMLImageElement.prototype, "src", {
    configurable: true,
    enumerable: srcProp.enumerable,
    get: srcProp.get,
    set(this: HTMLImageElement, value: string) {
      if (!watched.has(this)) {
        watched.add(this);
        this.addEventListener("error", onError);
      }
      srcProp.set!.call(this, value);
    },
  });
}

function watchCodeDownloads(): void {
  // Vite: a part of the site's code (a game) couldn't be fetched.
  window.addEventListener("vite:preloadError", () => reportConnectionIssue("site code failed to download"));
  window.addEventListener("error", (e) => {
    if (e.message && CODE_DOWNLOAD_FAILED.test(e.message)) reportConnectionIssue(`site code failed to download: ${e.message}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const message = e.reason instanceof Error ? e.reason.message : String(e.reason ?? "");
    if (CODE_DOWNLOAD_FAILED.test(message)) reportConnectionIssue(`site code failed to download: ${message}`);
  });
}

/** The live connection (api/liveSocket.ts): down for SOCKET_DOWN_MS while the page is on screen. A
 * hidden page doesn't count — phones cut connections of pages in the background, and socket.io
 * reconnects by itself when the page comes back. */
export function watchLiveSocket(socket: Socket): void {
  let downSince: number | null = null;
  window.setInterval(() => {
    const down = socket.active && !socket.connected && document.visibilityState === "visible";
    if (!down) {
      downSince = null;
      return;
    }
    downSince ??= Date.now();
    if (Date.now() - downSince >= SOCKET_DOWN_MS) reportConnectionIssue("the live connection is down");
  }, 1_000);
}

/** Starts watching (once, from main.tsx). */
export function installConnectionWatch(): void {
  // Leaving or reloading the page cuts its requests short — not a connection issue.
  window.addEventListener("pagehide", () => (leaving = true));
  window.addEventListener("beforeunload", () => (leaving = true));
  window.addEventListener("pageshow", () => (leaving = false));
  watchOffline();
  watchFetch();
  watchImages();
  watchCodeDownloads();
}
