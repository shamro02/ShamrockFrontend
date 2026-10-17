import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isFullscreen } from "../games/shared/fullscreen";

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

const KEYFRAMES = `
@keyframes ios-swipe-trail {
  0%, 22% { clip-path: inset(100% 0 0 0); animation-timing-function: cubic-bezier(.65,0,.35,1); }
  60% { clip-path: inset(0 0 0 0); animation-timing-function: cubic-bezier(.6,0,.4,1); }
  72%, 100% { clip-path: inset(0 0 100% 0); }
}
@keyframes ios-swipe-ripple {
  0%, 12% { opacity: 0; transform: scale(.3); }
  14% { opacity: 1; transform: scale(.4); }
  34%, 100% { opacity: 0; transform: scale(1.5); }
}
@keyframes ios-swipe-hand {
  0% { opacity: 0; transform: translateY(40px) scale(1); animation-timing-function: ease-out; }
  10% { opacity: 1; transform: translateY(0) scale(1); }
  16% { opacity: 1; transform: translateY(0) scale(.9); }
  22% { opacity: 1; transform: translateY(0) scale(.9); animation-timing-function: cubic-bezier(.65,0,.35,1); }
  60% { opacity: 1; transform: translateY(-340px) scale(.9); }
  66% { opacity: 1; transform: translateY(-350px) scale(1); }
  80%, 100% { opacity: 0; transform: translateY(-370px) scale(1); }
}
@keyframes ios-swipe-text {
  from { clip-path: inset(0 0 100% 0); transform: translateY(12px); }
  to { clip-path: inset(0 0 0 0); transform: translateY(0); }
}`;

const LANDSCAPE_QUERY = "(orientation: landscape)";
/** iPhone: bars count as collapsed once the visible height is within this of the screen height. */
const IOS_BAR_TOLERANCE = 24;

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
  return window.innerHeight >= screenHeight - IOS_BAR_TOLERANCE;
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
      if (mql.matches && !isFullscreen() && recentTapActive()) enterFullscreen();
    };
    // any tap in landscape: enter full screen. pointerup — the moment Safari counts the gesture.
    const onTap = () => {
      if (mql.matches && !isFullscreen()) enterFullscreen();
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

function IPhoneSwipeUp() {
  const [landscape, setLandscape] = useState(() => window.matchMedia(LANDSCAPE_QUERY).matches);
  const [collapsed, setCollapsed] = useState(iosBarsCollapsed);
  // bumped every time the layer appears, so the text reveal replays
  const [shownCount, setShownCount] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);

  const visible = landscape && !collapsed;

  useEffect(() => {
    // scroll room for the swipe (index.css) — only while this flow is mounted
    document.documentElement.classList.add("ios-bar-collapse");
    const mql = window.matchMedia(LANDSCAPE_QUERY);
    const onRotate = () => {
      setLandscape(mql.matches);
      if (!mql.matches) window.scrollTo(0, 0);
    };
    const update = () => setCollapsed(iosBarsCollapsed());
    mql.addEventListener("change", onRotate);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, { passive: true });
    window.visualViewport?.addEventListener("resize", update);
    return () => {
      document.documentElement.classList.remove("ios-bar-collapse");
      mql.removeEventListener("change", onRotate);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, []);

  useEffect(() => {
    if (visible) setShownCount((n) => n + 1);
  }, [visible]);

  /* fit the 488×892 design canvas to the screen */
  useEffect(() => {
    if (!visible) return;
    const fit = () => {
      const s = Math.min(window.innerWidth / 488, window.innerHeight / 892);
      if (stageRef.current) stageRef.current.style.transform = `scale(${s})`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [visible, shownCount]);

  if (!landscape) return null;

  // Rendered straight into <body>, outside the fixed #root, so a swipe on it scrolls the document
  // itself — that is what makes Safari collapse its bars.
  return createPortal(
    <div
      aria-hidden={!visible}
      className={`fixed inset-0 z-[99999] flex touch-pan-y items-center justify-center overflow-hidden bg-black transition-opacity duration-[400ms] ${
        visible ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      <style>{KEYFRAMES}</style>
      <div
        key={shownCount}
        ref={stageRef}
        role="img"
        aria-label="Swipe up for full screen"
        className="relative h-[892px] w-[488px] flex-none origin-center"
      >
        {/* ---------- Trail line (follows the finger) ---------- */}
        <div className="absolute left-[242px] top-[220px] h-[340px] w-[4px] rounded-[2px] bg-gradient-to-t from-white/0 to-white to-70% [clip-path:inset(100%_0_0_0)] animate-[ios-swipe-trail_2.6s_infinite] motion-reduce:animate-none motion-reduce:[clip-path:none]" />

        {/* ---------- Touch ripple at the starting point ---------- */}
        <div className="absolute left-[244px] top-[560px] -ml-[28px] -mt-[28px] h-[56px] w-[56px] scale-[.3] rounded-full border-[2.5px] border-white opacity-0 animate-[ios-swipe-ripple_2.6s_ease-out_infinite] motion-reduce:animate-none" />

        {/* ---------- Finger / hand (fingertip on (244, 560); scales around the fingertip) ---------- */}
        <div className="absolute left-[179.6px] top-[548.8px] h-[182px] w-[140px] origin-[64.4px_11.2px] animate-[ios-swipe-hand_2.6s_infinite] motion-reduce:animate-none motion-reduce:-translate-y-[170px]">
          <svg viewBox="0 0 100 130" className="h-full w-full overflow-visible" aria-hidden>
            <path
              d="M38 88 V16 A8 8 0 0 1 54 16 V58 V50 A8 8 0 0 1 70 50 V60 V56 A8 8 0 0 1 86 56 V64 V62 A7 7 0 0 1 100 62 V96 C100 114 90 126 72 126 H56 C46 126 40 122 34 114 L14 88 A7 7 0 0 1 25 79 L38 92 Z"
              fill="#000"
              stroke="#fff"
              strokeWidth={2.6}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>

        {/* ---------- Text ---------- */}
        <div className="absolute inset-x-0 top-[740px] text-center font-['Helvetica_Neue',Helvetica,Arial,sans-serif] text-[44px] font-medium leading-[52px] tracking-[-0.3px] text-white animate-[ios-swipe-text_.9s_cubic-bezier(.5,0,.2,1)_.2s_both]">
          Swipe up for
          <br />
          full screen
        </div>
      </div>
    </div>,
    document.body
  );
}
