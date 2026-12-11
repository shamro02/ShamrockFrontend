import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { fullscreenWouldInterruptTyping, isFullscreen } from "../games/shared/fullscreen";
import { SwipeUpPrompt } from "./SwipeUpPrompt";
import { useTyping } from "./useTyping";

/**
 * Full screen in landscape on iPhone / iPad (every browser there is Safari's WebKit). Mounted by
 * App.tsx on every page except admin, only on iOS (src/ios.ts). Android / desktop never run this.
 *
 * - iPad: real full screen (Safari's Fullscreen API). Safari only grants it right after a tap, never
 *   from a rotation alone, so: the first tap in landscape enters it, and turning to landscape tries
 *   it straight away (works when the player tapped a moment before). It is KEPT while the device is
 *   upright (RotatePhone covers the page), so turning back to landscape is full screen again.
 * - iPhone: no Fullscreen API for web pages at all. In landscape, while Safari's address / tab bars
 *   are showing, a "Swipe up for full screen" layer covers the page; the swipe scrolls the document
 *   (html.ios-bar-collapse in index.css gives it a little scroll room while #root stays fixed) and
 *   Safari collapses its own bars — the closest thing to full screen an iPhone allows. The layer
 *   hides once the bars are gone and comes back if they return.
 * - Opened from the Home Screen icon (installed app): already full screen — nothing runs.
 */

const LANDSCAPE_QUERY = "(orientation: landscape)";
/** iPhone: bars count as collapsed once the visible height is within this of the screen height. */
const IOS_BAR_TOLERANCE = 24;

/**
 * Google Chrome on iPhone (`CriOS` in its user agent) differs from Safari in two ways that broke the swipe:
 *  - Pulling the page down past its top opens Chrome's own New Tab / Reload / Close Tab menu (a
 *    slightly sideways release picks New Tab or Close Tab). The page was put back at the very top
 *    after every swipe, so a swipe that started a little downward, or its bounce, landed in that menu.
 *    Fixes: no bounce past the top (index.css, html.ios-chrome) and the page is put back 1px below
 *    the top instead of at 0.
 *  - Its collapsed address bar keeps a strip with the site name, taller than Safari's, so the
 *    Safari check above never saw the bars as gone: the layer stayed and the page kept being put back
 *    (bringing the bars back). Chrome also counts as collapsed once the visible height has grown by
 *    CHROME_COLLAPSE_GROWTH since the smallest landscape height seen (= its bars fully showing).
 * Safari and every other browser keep the behaviour unchanged.
 */
const IS_IOS_CHROME = /CriOS/.test(navigator.userAgent);
const CHROME_COLLAPSE_GROWTH = 15;
/** where the page is put back to between swipes */
const REARM_TOP = IS_IOS_CHROME ? 1 : 0;
/** Chrome: the smallest landscape visible height seen since the last rotation (its bars showing) */
let chromeBarsShownHeight = Infinity;

type FsDocument = Document & { webkitFullscreenEnabled?: boolean };
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function hasFullscreenApi(): boolean {
  const d = document as FsDocument;
  return !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
}

function enterFullscreen() {
  const el = document.documentElement as FsElement;
  try {
    const p = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen?.();
    if (p && typeof (p as Promise<void>).catch === "function") (p as Promise<void>).catch(() => {});
  } catch {
    /* refused — the next tap tries again */
  }
}

function recentTapActive(): boolean {
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  return !!activation?.isActive;
}

/** iPhone: Safari's bars are collapsed when the visible height is (about) the screen's short side. */
function iosBarsCollapsed(): boolean {
  const screenHeight = Math.min(window.screen.width, window.screen.height);
  if (window.innerHeight >= screenHeight - IOS_BAR_TOLERANCE) return true;
  if (!IS_IOS_CHROME || !window.matchMedia(LANDSCAPE_QUERY).matches) return false;
  chromeBarsShownHeight = Math.min(chromeBarsShownHeight, window.innerHeight);
  return window.innerHeight - chromeBarsShownHeight >= CHROME_COLLAPSE_GROWTH;
}

export function IOSFullscreen() {
  const [mode] = useState<"ipad" | "iphone" | "none">(() =>
    isStandalone() ? "none" : hasFullscreenApi() ? "ipad" : "iphone"
  );
  if (mode === "ipad") return <IPadFullscreen />;
  if (mode === "iphone") return <IPhoneSwipeUp />;
  return null;
}

/* ---------------------------------------------- iPad ---------------------------------------------- */

function IPadFullscreen() {
  useEffect(() => {
    const mql = window.matchMedia(LANDSCAPE_QUERY);
    // turned to landscape: try right away (granted only if the player tapped a moment before)
    const onRotate = () => {
      if (mql.matches && !isFullscreen() && recentTapActive() && !fullscreenWouldInterruptTyping()) enterFullscreen();
    };
    // any tap in landscape: enter full screen. pointerup — the moment Safari counts the gesture.
    // Never for a tap on a text field or while typing: Safari leaves full screen when the keyboard
    // opens, so re-entering on every tap made the login form flick in and out and never take text.
    const onTap = (e: PointerEvent) => {
      if (mql.matches && !isFullscreen() && !fullscreenWouldInterruptTyping(e.target)) enterFullscreen();
    };
    mql.addEventListener("change", onRotate);
    document.addEventListener("pointerup", onTap, { capture: true, passive: true });
    return () => {
      mql.removeEventListener("change", onRotate);
      document.removeEventListener("pointerup", onTap, { capture: true });
    };
  }, []);
  return null;
}

/* --------------------------------------------- iPhone --------------------------------------------- */

/** How long after the last touch / scroll before the page is put back at the top (see below). */
const REARM_DELAY_MS = 350;

function IPhoneSwipeUp() {
  const [landscape, setLandscape] = useState(() => window.matchMedia(LANDSCAPE_QUERY).matches);
  const [collapsed, setCollapsed] = useState(iosBarsCollapsed);
  // bumped every time the layer appears, so the text reveal replays
  const [shownCount, setShownCount] = useState(0);

  // never over a field the player is typing in (the keyboard brings Safari's bars back — see useTyping)
  const typing = useTyping();
  const visible = landscape && !collapsed && !typing;

  useEffect(() => {
    // scroll room for the swipe (index.css) — only while this flow is mounted
    document.documentElement.classList.add("ios-bar-collapse");
    if (IS_IOS_CHROME) document.documentElement.classList.add("ios-chrome");
    const mql = window.matchMedia(LANDSCAPE_QUERY);
    let touching = false;
    let rearmTimer: number | undefined;

    /* The swipe works by SCROLLING the page down (into the extra room index.css adds) — that is
     * what makes Safari collapse its bars. But Safari brings its bars back on its own: a tap near
     * the top of the screen (e.g. the header's BUY / DEAL buttons), the login popup, the keyboard…
     * and the page then stays scrolled down, with no room left, so the next swipe can't scroll and
     * the bars never collapse again. So: whenever the bars are showing and no finger is on the
     * screen (and any momentum has settled), put the page back at the top — every swipe then has its
     * full room. Never during a swipe, so it can't fight one. */
    const rearm = () => {
      window.clearTimeout(rearmTimer);
      rearmTimer = window.setTimeout(() => {
        if (touching || !mql.matches || iosBarsCollapsed()) return;
        if (window.scrollY !== REARM_TOP) window.scrollTo(0, REARM_TOP);
      }, REARM_DELAY_MS);
    };

    const onRotate = () => {
      setLandscape(mql.matches);
      chromeBarsShownHeight = Infinity; // new orientation: measure Chrome's bars again
      if (!mql.matches) window.scrollTo(0, 0);
      rearm();
    };
    const update = () => {
      const isCollapsed = iosBarsCollapsed();
      setCollapsed(isCollapsed);
      if (!isCollapsed) rearm();
    };
    const onTouchStart = () => {
      touching = true;
      window.clearTimeout(rearmTimer);
    };
    const onTouchEnd = (e: TouchEvent) => {
      touching = e.touches.length > 0;
      if (!touching) rearm();
    };
    mql.addEventListener("change", onRotate);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, { passive: true });
    window.visualViewport?.addEventListener("resize", update);
    // capture: seen before anything on the page can stop them
    document.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    document.addEventListener("touchend", onTouchEnd, { capture: true, passive: true });
    document.addEventListener("touchcancel", onTouchEnd, { capture: true, passive: true });
    rearm();
    return () => {
      window.clearTimeout(rearmTimer);
      document.documentElement.classList.remove("ios-bar-collapse");
      document.documentElement.classList.remove("ios-chrome");
      mql.removeEventListener("change", onRotate);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
      window.visualViewport?.removeEventListener("resize", update);
      document.removeEventListener("touchstart", onTouchStart, { capture: true });
      document.removeEventListener("touchend", onTouchEnd, { capture: true });
      document.removeEventListener("touchcancel", onTouchEnd, { capture: true });
    };
  }, []);

  useEffect(() => {
    if (visible) setShownCount((n) => n + 1);
  }, [visible]);

  if (!landscape) return null;

  // Rendered straight into <body>, outside the fixed #root, so a swipe on it scrolls the document
  // itself — that is what makes Safari collapse its bars.
  return createPortal(
    <SwipeUpPrompt visible={visible} replayKey={shownCount} touchClass="touch-pan-y" />,
    document.body
  );
}
