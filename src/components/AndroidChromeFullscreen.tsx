import { useEffect, useRef, useState } from "react";
import { isFullscreen } from "../games/shared/fullscreen";

/**
 * Full-screen flow for Google Chrome on Android phones / tablets ONLY (iPhone / iPad have their own,
 * separate IOSFullscreen.tsx — nothing here runs there, on other Android browsers or desktop).
 * Mounted by App.tsx on every page except admin, only when IS_ANDROID_CHROME (src/platform.ts).
 *
 * - Full screen is KEPT when the device is turned upright (the RotatePhone screen covers the page),
 *   so turning back to landscape is full screen again automatically — no swipe. Chrome only lets a
 *   page ENTER full screen right after a tap / swipe (a rotation alone never counts), so staying in
 *   it is the only way rotation can return to full screen by itself. Trade-off: while upright the
 *   address bar stays hidden.
 * - The "Swipe up for full screen" layer shows only when the page is in landscape and really not
 *   full screen: the first time (nothing has entered full screen yet), or after full screen was
 *   left (the phone's Back button, swipe-down from the top). One swipe up enters it again.
 * - Turned to landscape while not full screen: full screen is still tried straight away (works when
 *   the player tapped a moment before); otherwise the layer shows.
 *
 * Underneath, the page / game stays mounted and keeps running — entering or leaving full screen
 * only resizes the viewport, which the games already handle (useFitScale re-fits on resize).
 */

const KEYFRAMES = `
@keyframes acf-trail {
  0%, 22% { clip-path: inset(100% 0 0 0); animation-timing-function: cubic-bezier(.65,0,.35,1); }
  60% { clip-path: inset(0 0 0 0); animation-timing-function: cubic-bezier(.6,0,.4,1); }
  72%, 100% { clip-path: inset(0 0 100% 0); }
}
@keyframes acf-ripple {
  0%, 12% { opacity: 0; transform: scale(.3); }
  14% { opacity: 1; transform: scale(.4); }
  34%, 100% { opacity: 0; transform: scale(1.5); }
}
@keyframes acf-hand {
  0% { opacity: 0; transform: translateY(40px) scale(1); animation-timing-function: ease-out; }
  10% { opacity: 1; transform: translateY(0) scale(1); }
  16% { opacity: 1; transform: translateY(0) scale(.9); }
  22% { opacity: 1; transform: translateY(0) scale(.9); animation-timing-function: cubic-bezier(.65,0,.35,1); }
  60% { opacity: 1; transform: translateY(-340px) scale(.9); }
  66% { opacity: 1; transform: translateY(-350px) scale(1); }
  80%, 100% { opacity: 0; transform: translateY(-370px) scale(1); }
}
@keyframes acf-text {
  from { clip-path: inset(0 0 100% 0); transform: translateY(12px); }
  to { clip-path: inset(0 0 0 0); transform: translateY(0); }
}`;

const LANDSCAPE_QUERY = "(orientation: landscape)";
const TOUCH_QUERY = "(any-pointer: coarse)";
/** Minimum upward travel (CSS px) for a swipe. */
const SWIPE_MIN = 60;

type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Google Chrome on Android — not Samsung Internet, Edge, Opera, Firefox, other Chromium
 * browsers or in-app WebViews (all of which also say "Chrome/" in their user agent). */
function isAndroidChrome(): boolean {
  const ua = navigator.userAgent;
  return (
    /Android/.test(ua) &&
    /Chrome\/\d/.test(ua) &&
    !/SamsungBrowser|EdgA|OPR\/|Firefox|YaBrowser|UCBrowser|MiuiBrowser|HuaweiBrowser|DuckDuckGo|; wv\)/.test(ua)
  );
}

function enterFullscreen() {
  const el = document.documentElement as FsElement;
  try {
    const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: "hide" }) : el.webkitRequestFullscreen?.();
    if (p && typeof (p as Promise<void>).catch === "function") (p as Promise<void>).catch(() => {});
  } catch {
    /* refused — the layer stays up and the next swipe tries again */
  }
}

/** A tap within the last few seconds still counts as the user's permission for full screen. */
function recentTapActive(): boolean {
  const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
  return !!activation?.isActive;
}

export function AndroidChromeFullscreen() {
  const [enabled] = useState(() => isAndroidChrome() && !isStandalone() && window.matchMedia(TOUCH_QUERY).matches);
  const [landscape, setLandscape] = useState(() => window.matchMedia(LANDSCAPE_QUERY).matches);
  const [full, setFull] = useState(isFullscreen);
  // bumped every time the layer appears, so the text reveal replays
  const [shownCount, setShownCount] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const startY = useRef<number | null>(null);

  const visible = enabled && landscape && !full;

  /* orientation: full screen is kept through portrait (so landscape returns to it by itself);
   * landscape while not full screen → try it right away */
  useEffect(() => {
    if (!enabled) return;
    const mql = window.matchMedia(LANDSCAPE_QUERY);
    const onChange = () => {
      setLandscape(mql.matches);
      if (mql.matches && !isFullscreen() && recentTapActive()) {
        enterFullscreen(); // otherwise Chrome refuses — the swipe layer shows instead
      }
    };
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [enabled]);

  /* full-screen state (entered by a swipe, a game opening, or left by Back / swipe-down) */
  useEffect(() => {
    if (!enabled) return;
    const update = () => setFull(isFullscreen());
    document.addEventListener("fullscreenchange", update);
    document.addEventListener("webkitfullscreenchange", update);
    return () => {
      document.removeEventListener("fullscreenchange", update);
      document.removeEventListener("webkitfullscreenchange", update);
    };
  }, [enabled]);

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

  if (!enabled || !landscape) return null;

  const onTouchStart = (e: React.TouchEvent) => {
    startY.current = e.touches[0]?.clientY ?? null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const from = startY.current;
    startY.current = null;
    const to = e.changedTouches[0]?.clientY;
    // touchend is the moment Chrome grants the gesture full screen needs
    if (from !== null && to !== undefined && from - to >= SWIPE_MIN) enterFullscreen();
  };

  return (
    <div
      aria-hidden={!visible}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      className={`fixed inset-0 z-[99999] flex touch-none items-center justify-center overflow-hidden bg-black transition-opacity duration-[400ms] ${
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
        <div className="absolute left-[242px] top-[220px] h-[340px] w-[4px] rounded-[2px] bg-gradient-to-t from-white/0 to-white to-70% [clip-path:inset(100%_0_0_0)] animate-[acf-trail_2.6s_infinite] motion-reduce:animate-none motion-reduce:[clip-path:none]" />

        {/* ---------- Touch ripple at the starting point ---------- */}
        <div className="absolute left-[244px] top-[560px] -ml-[28px] -mt-[28px] h-[56px] w-[56px] scale-[.3] rounded-full border-[2.5px] border-white opacity-0 animate-[acf-ripple_2.6s_ease-out_infinite] motion-reduce:animate-none" />

        {/* ---------- Finger / hand (fingertip on (244, 560); scales around the fingertip) ---------- */}
        <div className="absolute left-[179.6px] top-[548.8px] h-[182px] w-[140px] origin-[64.4px_11.2px] animate-[acf-hand_2.6s_infinite] motion-reduce:animate-none motion-reduce:-translate-y-[170px]">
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
        <div className="absolute inset-x-0 top-[740px] text-center font-['Helvetica_Neue',Helvetica,Arial,sans-serif] text-[44px] font-medium leading-[52px] tracking-[-0.3px] text-white animate-[acf-text_.9s_cubic-bezier(.5,0,.2,1)_.2s_both]">
          Swipe up for
          <br />
          full screen
        </div>
      </div>
    </div>
  );
}
