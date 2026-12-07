import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { exitFullscreenSafe, isFullscreen, requestFullscreenSafe } from "../games/shared/fullscreen";

/**
 * Desktop browsers only, player site only: keeps the site in fullscreen.
 *
 *   - When the loading screen's progress bar reaches 50%, it asks for fullscreen
 *     (tryDesktopFullscreen, called by Home2's SplashScreen). Browsers only allow fullscreen right
 *     after the player clicks or presses a key, so on a fresh visit this is usually refused —
 *     quietly; nothing breaks.
 *   - So the first click or key press anywhere switches to fullscreen straight away (that is
 *     always allowed). Esc leaves fullscreen as usual (the browser does that itself); the next
 *     click or key press switches back. This repeats for as long as the player is on the site.
 *
 * Only on the games home page and the games — never in a dashboard (Super Admin, distributor,
 * sub-distributor, Vendor) or any other page: moving to such a page leaves fullscreen at once (it
 * would otherwise carry over, e.g. after logging in on the home page). Not on phones / tablets
 * (touch screens — Android shows a banner on every fullscreen entry).
 * Render once (App.tsx). It only listens; it changes no page, layout or game logic.
 */

/** Where fullscreen is used: the games home page and every game. */
function isPlayerPage(pathname: string): boolean {
  return pathname === "/" || pathname === "/home2" || pathname.startsWith("/games/");
}

/** A desktop computer: a mouse (or trackpad) that can hover — not a phone or tablet. */
function isDesktop(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;
}

/** Asks for fullscreen if this is a desktop browser on a player page and not fullscreen already. */
export function tryDesktopFullscreen(): void {
  if (!isDesktop() || !isPlayerPage(window.location.pathname) || isFullscreen()) return;
  requestFullscreenSafe(document.documentElement);
}

export function DesktopFullscreen() {
  const { pathname } = useLocation();
  const active = isPlayerPage(pathname) && isDesktop();

  // Any other page (a dashboard…): never fullscreen — leave it if it carried over from the home page.
  useEffect(() => {
    if (!isPlayerPage(pathname) && isFullscreen()) void exitFullscreenSafe();
  }, [pathname]);

  useEffect(() => {
    if (!active) return;
    // a left click anywhere (the click itself still does what it normally does)
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      tryDesktopFullscreen();
    };
    // any key except Esc (which leaves fullscreen), F11 (the browser's own fullscreen) and shortcuts
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "F11" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"].includes(e.key)) return;
      tryDesktopFullscreen();
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [active]);

  return null;
}
