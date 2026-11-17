import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { apiClient } from "../api/client";

/**
 * "Inspect lock" for the home page and every game — switched on / off by the Super Admin
 * (dashboard → Overview). While it's on, these pages block:
 *   - the right-click menu (so there's no "Inspect" item), and
 *   - the developer-tools shortcuts: F12, Ctrl+Shift+I / J / C / K / E, Ctrl+U (view source),
 *     Ctrl+S (save page) — and the Mac ones (Cmd+Option+I / J / C / U, Cmd+U, Cmd+S).
 * Only those exact combinations are blocked; every other key (e.g. Space to spin) works as before.
 *
 * It deters casual visitors only: the browser's own menu can still open the developer tools. The
 * dashboards are never locked. The switch is re-read every minute and when the tab comes back into
 * view, so a change reaches visitors who are already on the site.
 */

const RECHECK_MS = 60_000;

/** The pages the lock covers: the home page(s) and the games. */
export function isLockablePage(pathname: string): boolean {
  return pathname === "/" || pathname === "/home2" || pathname.startsWith("/games/");
}

function isBlockedShortcut(e: KeyboardEvent): boolean {
  if (e.key === "F12" || e.code === "F12") return true;
  const code = e.code;
  // Windows / Linux: Ctrl+Shift+I (tools), J (console), C (inspect element), K / E (Firefox console / network)
  if (e.ctrlKey && e.shiftKey && ["KeyI", "KeyJ", "KeyC", "KeyK", "KeyE"].includes(code)) return true;
  // Mac: Cmd+Option+I / J / C, Cmd+Option+U (view source)
  if (e.metaKey && e.altKey && ["KeyI", "KeyJ", "KeyC", "KeyU"].includes(code)) return true;
  // view source and save page: Ctrl+U / Cmd+U, Ctrl+S / Cmd+S
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (code === "KeyU" || code === "KeyS")) return true;
  return false;
}

/** Whether the Super Admin has switched the lock on (re-read every minute / when the tab is shown). */
function useInspectLockSetting(): boolean {
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const read = () => {
      apiClient
        .get<{ inspectLock: boolean }>("/api/site-protection", { timeout: 8000 })
        .then(({ data }) => {
          if (!cancelled) setLocked(!!data.inspectLock);
        })
        .catch(() => {
          /* can't reach the server: keep the last known value */
        });
    };
    read();
    const id = window.setInterval(read, RECHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") read();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return locked;
}

export function InspectLock() {
  const { pathname } = useLocation();
  const locked = useInspectLockSetting();
  const active = locked && isLockablePage(pathname);

  useEffect(() => {
    if (!active) return;
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isBlockedShortcut(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    // capture phase: runs before anything else on the page sees the event
    window.addEventListener("contextmenu", onContextMenu, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [active]);

  return null;
}
