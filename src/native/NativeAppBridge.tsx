import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { SystemBars } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { ScreenOrientation } from "@capacitor/screen-orientation";
import { SplashScreen } from "@capacitor/splash-screen";
import { GAME_EXIT_PATH } from "../games/shared/gameExit";
import { isPortraitGamePath } from "../games/registry";
import { useLoginModal } from "../context/LoginModalContext";

/**
 * Native glue for the Texas Android app (rendered by App.tsx only when IS_NATIVE — never on the website):
 *
 * - Full screen: status + navigation bars hidden (immersive; a swipe from the edge shows them briefly —
 *   see MainActivity) and the screen locked to landscape (also set in AndroidManifest.xml).
 * - Launch splash: hidden as soon as the web app is up.
 * - Android Back button: login popup open → closes it; in a game → back to the lobby; on the lobby →
 *   "Press back again to exit" (a second press within 2s closes the app); elsewhere → the previous page.
 * - Back from the background: full screen re-applied (Android can show the bars again) and a resize
 *   nudge so games re-fit. Sound pauses / resumes itself on visibilitychange (soundEngine).
 */

/** Pages where Back offers to close the app instead of navigating. */
const ROOT_PATHS = new Set(["/", "/home2"]);
const EXIT_WINDOW_MS = 2000;

async function goFullscreen(pathname: string) {
  await Promise.all([
    SystemBars.hide().catch(() => {}),
    ScreenOrientation.lock({ orientation: isPortraitGamePath(pathname) ? "portrait" : "landscape" }).catch(() => {}),
  ]);
}

export function NativeAppBridge() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [exitHint, setExitHint] = useState(false);
  const { isOpen: loginOpen, closeLogin } = useLoginModal();
  const loginRef = useRef({ open: loginOpen, close: closeLogin });
  loginRef.current = { open: loginOpen, close: closeLogin };

  // latest route for the long-lived listeners below
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const lastBackAt = useRef(0);

  // landscape everywhere, upright in a portrait game
  useEffect(() => {
    void goFullscreen(pathname);
  }, [pathname]);

  useEffect(() => {
    // the web app is mounted — drop the native launch splash (it also auto-hides after a few seconds,
    // so a failed start can never leave it stuck)
    void SplashScreen.hide().catch(() => {});

    const back = CapApp.addListener("backButton", ({ canGoBack }) => {
      const path = pathRef.current;
      if (loginRef.current.open) {
        loginRef.current.close();
      } else if (path.startsWith("/games/")) {
        navigate(GAME_EXIT_PATH);
      } else if (ROOT_PATHS.has(path)) {
        const now = Date.now();
        if (now - lastBackAt.current < EXIT_WINDOW_MS) {
          void CapApp.exitApp();
        } else {
          lastBackAt.current = now;
          setExitHint(true);
          window.setTimeout(() => setExitHint(false), EXIT_WINDOW_MS);
        }
      } else if (canGoBack) {
        window.history.back();
      } else {
        navigate(GAME_EXIT_PATH);
      }
    });

    const state = CapApp.addListener("appStateChange", ({ isActive }) => {
      if (!isActive) return;
      void goFullscreen(pathRef.current);
      window.dispatchEvent(new Event("resize"));
    });

    return () => {
      void back.then((h) => h.remove());
      void state.then((h) => h.remove());
    };
  }, [navigate]);

  if (!exitHint) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[100003] flex justify-center">
      <div className="rounded-full bg-black/80 px-4 py-2 text-sm font-semibold text-white shadow-lg">
        Press back again to exit
      </div>
    </div>
  );
}
