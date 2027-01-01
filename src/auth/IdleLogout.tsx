import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { IS_NATIVE } from "../platform";
import { isStaffRole } from "./roles";
import { useLoginModal } from "../context/LoginModalContext";
import { apiClient } from "../api/client";
import { idleLockRequest } from "../api/authApi";
import {
  IDLE_LIMIT_MINUTES,
  IDLE_TIMEOUT_EVENT,
  LOGOUT_KEY,
  WARNING_MS,
  lastActivity,
  markActivity,
  onActivity,
  storedLastActivity,
} from "./activity";

/**
 * Logs ANY account out after a while without activity (IDLE_LIMIT_MINUTES in auth/activity.ts):
 * players 15 minutes (home page and every game), the Super Admin, distributors and sub-distributors
 * 30, vendors 60 (in their own way — see below).
 *
 *   - Activity: a tap, click, key, mouse move, scroll or swipe, and any action the page sends to
 *     the server (a spin — autoplay included —, a bet…) — see auth/activity.ts.
 *   - 30 seconds before that an "Are you still there?" warning counts down 30 seconds; "Stay logged in" (or any
 *     activity) keeps the player in. At the limit they're logged out and land on the lobby with the
 *     login popup and a short note. Logging in again returns to the page they were on.
 *   - Staff (Super Admin, distributors, sub-distributors) land on their own login page instead.
 *   - Players: logged out like that, any tap or click anywhere asks them to log in again (the login popup
 *     comes back if they closed it) — nothing on the page works until they do.
 *   - The last activity time is shared by all tabs and kept across reloads: activity in any tab
 *     keeps every tab in, a logout in one logs out all, and coming back after longer than that
 *     away (screen locked, app switched, tab closed) logs out straight away.
 *   - The server enforces it too (backEnd services/playerIdle.ts): this sends a "still active"
 *     signal about once a minute while the player is active, and if the server reports the login
 *     idle (401 IDLE_TIMEOUT, seen by api/client.ts), this logs out.
 */

const idleNotice = (minutes: number) => `You were logged out after ${minutes} minutes of inactivity. Please log in again.`;
const VENDOR_NOTICE = `You were logged out after ${IDLE_LIMIT_MINUTES.vendor} minutes of inactivity. Log in again and type the code to continue.`;
/** written by the tab that locks a Vendor — the Vendor's other tabs lock too */
const VENDOR_LOCK_KEY = "texas-slots-vendor-idle-lock";
/** the login, shared by every tab — a new one written means the Vendor logged in again somewhere */
const TOKEN_KEY = "texas-slots-token";
/** how often the "still active" signal goes to the server while the player is active */
const SIGNAL_EVERY_MS = 60_000;
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"] as const;

export function IdleLogout() {
  const { user, logout } = useAuth();
  const { openLogin, openStaffLogin, isOpen: loginOpen, openRelogin, closeRelogin } = useLoginModal();
  /**
   * Vendors are handled differently (no warning, no leaving the page): after 60 minutes without
   * activity the server logs them out (POST /api/auth/idle-lock — every later request is refused),
   * but their page stays exactly as it was. When they come back and do anything (move the mouse,
   * click, type, scroll), a black overlay covers the page with the login popup; they log in again
   * with their username / email, password AND the code shown (made by the server, like a captcha).
   * Logged in again, the overlay goes and they carry on where they were.
   */
  const isVendor = user?.role === "vendor";
  /** this account's limit; the ref keeps the last one for the note shown after logging out */
  const isStaff = isStaffRole(user?.role) && !IS_NATIVE;
  const limitMinutes = user ? IDLE_LIMIT_MINUTES[user.role] : null;
  const noticeMinutes = useRef(IDLE_LIMIT_MINUTES.user);
  if (limitMinutes !== null) noticeMinutes.current = limitMinutes;
  const [vendorLocked, setVendorLocked] = useState(false);
  const vendorLockedRef = useRef(false);
  const lockVendor = useCallback((tellOtherTabs: boolean) => {
    if (vendorLockedRef.current) return;
    vendorLockedRef.current = true;
    setVendorLocked(true);
    void idleLockRequest().catch(() => {}); // the server may already have done it itself
    if (tellOtherTabs) {
      try {
        localStorage.setItem(VENDOR_LOCK_KEY, String(Date.now()));
      } catch {
        /* ignore */
      }
    }
  }, []);
  const navigate = useNavigate();
  const location = useLocation();
  const loggedIn = !!user;
  /** Where they were when logged out — logging in again goes back there. */
  const returnTo = useRef<string | undefined>(undefined);
  const pathRef = useRef(location.pathname + location.search);
  pathRef.current = location.pathname + location.search;
  /** Logged out for being idle (until someone logs in again): every click asks for the login. */
  const [idleLoggedOut, setIdleLoggedOut] = useState(false);
  const loginOpenRef = useRef(loginOpen);
  loginOpenRef.current = loginOpen;
  /** seconds left while the warning shows; null = no warning */
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const loggingOut = useRef(false);

  const doLogout = useCallback(
    (tellOtherTabs: boolean) => {
      if (loggingOut.current) return;
      loggingOut.current = true;
      setSecondsLeft(null);
      if (tellOtherTabs) {
        try {
          localStorage.setItem(LOGOUT_KEY, String(Date.now()));
        } catch {
          /* ignore */
        }
      }
      // a game or dashboard page: logging in again returns there (the lobby itself needs no return)
      returnTo.current = pathRef.current === "/" ? undefined : pathRef.current;
      logout();
      // staff: their own login page (/admin, /distributors-hub or /vendor), then back to where they were
      if (isStaff) return openStaffLogin(returnTo.current, idleNotice(noticeMinutes.current));
      setIdleLoggedOut(true);
      navigate("/", { replace: true });
      openLogin(returnTo.current, idleNotice(noticeMinutes.current), true);
    },
    [logout, navigate, openLogin, openStaffLogin, isStaff]
  );

  // Logged out for being idle: any tap/click anywhere (but inside the login popup) asks them to log
  // in again, and does nothing else. Ends once someone is logged in.
  useEffect(() => {
    if (loggedIn) {
      setIdleLoggedOut(false);
      return;
    }
    if (!idleLoggedOut) return;
    const onClick = (e: MouseEvent) => {
      if (loginOpenRef.current) return; // the popup itself (typing, logging in, closing it)
      e.preventDefault();
      e.stopPropagation();
      openLogin(returnTo.current, idleNotice(noticeMinutes.current));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [loggedIn, idleLoggedOut, openLogin]);

  useEffect(() => {
    if (!loggedIn || limitMinutes === null) return;
    loggingOut.current = false;

    // Back after longer than the limit away (screen locked, tab closed…)? Then the login is over.
    const stored = storedLastActivity();
    const limit = limitMinutes * 60_000;
    if (stored && Date.now() - stored >= limit) {
      if (isVendor) lockVendor(true);
      else {
        doLogout(true);
        return;
      }
    } else markActivity();

    const check = () => {
      if (loggingOut.current || vendorLockedRef.current) return;
      const idle = Date.now() - lastActivity();
      if (isVendor) {
        // Vendors: no warning — quietly logged out (on the server); the page stays as it is
        if (idle >= limit) lockVendor(true);
        return;
      }
      if (idle >= limit) doLogout(true);
      else if (idle >= limit - WARNING_MS) setSecondsLeft(Math.ceil((limit - idle) / 1000));
      else setSecondsLeft(null);
    };
    const tick = window.setInterval(check, 1000);
    // a phone waking up / the tab coming back: check right away (timers sleep meanwhile)
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);

    // the player doing something
    const onUserActivity = () => markActivity();
    for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onUserActivity, { capture: true, passive: true });
    // any activity hides the warning at once
    const offActivity = onActivity(() => setSecondsLeft(null));

    // "still active" signal to the server, while there's been activity since the last one
    let signalledFor = 0;
    const signal = () => {
      const last = lastActivity();
      if (vendorLockedRef.current || last <= signalledFor || Date.now() - last >= limit) return;
      signalledFor = last;
      apiClient.post("/api/users/activity", null, { timeout: 10_000 }).catch(() => {});
    };
    signal();
    const signalTimer = window.setInterval(signal, SIGNAL_EVERY_MS);

    // other tabs: one logged out → log out here too
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOGOUT_KEY && e.newValue && !isVendor) doLogout(false);
      if (e.key === VENDOR_LOCK_KEY && e.newValue && isVendor) lockVendor(false);
    };
    window.addEventListener("storage", onStorage);
    // the server says this login was idle too long
    const onServerTimeout = () => (isVendor ? lockVendor(true) : doLogout(true));
    window.addEventListener(IDLE_TIMEOUT_EVENT, onServerTimeout);

    return () => {
      window.clearInterval(tick);
      window.clearInterval(signalTimer);
      document.removeEventListener("visibilitychange", onVisible);
      for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onUserActivity, { capture: true });
      offActivity();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(IDLE_TIMEOUT_EVENT, onServerTimeout);
      setSecondsLeft(null);
    };
  }, [loggedIn, limitMinutes, doLogout, isVendor, lockVendor]);

  // A locked Vendor comes back: the first activity (mouse move, click, key, scroll…) shows the black
  // overlay and the login popup with the code. Logging in again (here or in another tab) unlocks.
  const userId = user?.id;
  useEffect(() => {
    if (!vendorLocked || !userId) return;
    const unlock = () => {
      vendorLockedRef.current = false;
      setVendorLocked(false);
      markActivity();
    };
    let shown = false;
    const onBack = () => {
      if (shown) return;
      shown = true;
      openRelogin(userId, VENDOR_NOTICE, unlock);
    };
    for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onBack, { capture: true, passive: true });
    // logged in again in another tab (a new login written): carry on here too
    const onToken = (e: StorageEvent) => {
      if (e.key === TOKEN_KEY && e.newValue && e.newValue !== e.oldValue) {
        closeRelogin();
        unlock();
      }
    };
    window.addEventListener("storage", onToken);
    return () => {
      for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onBack, { capture: true });
      window.removeEventListener("storage", onToken);
    };
  }, [vendorLocked, userId, openRelogin, closeRelogin]);

  // not a Vendor any more (logged out, or another account logged in): no lock left over
  useEffect(() => {
    if (isVendor) return;
    vendorLockedRef.current = false;
    setVendorLocked(false);
  }, [isVendor]);

  if (!loggedIn || secondsLeft === null) return null;

  return createPortal(
    // force-landscape-wrapper: turns with the site's CSS-rotated landscape pages on upright phones
    <div className="force-landscape-wrapper fixed inset-0 z-[10060] flex items-center justify-center bg-[#02040d]/75 p-4 backdrop-blur-[3px]">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-title"
        aria-describedby="idle-desc"
        className="w-full max-w-[360px] rounded-2xl border-2 border-cyan-300/80 bg-gradient-to-b from-[#1d3170] via-[#13214d] to-[#0a1230] p-5 text-center text-white shadow-[0_0_28px_rgba(34,211,238,0.45)]"
      >
        <h2 id="idle-title" className="text-xl font-black text-[#fcd34d]">
          Are you still there?
        </h2>
        <p id="idle-desc" className="mt-2 text-sm text-sky-100/85">
          You'll be logged out in{" "}
          <b className="font-stats text-lg tabular-nums text-white">{secondsLeft}</b> second{secondsLeft === 1 ? "" : "s"} because
          you haven't been active.
        </p>
        <button
          type="button"
          autoFocus
          onClick={() => markActivity()}
          className="mt-4 w-full rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-6 py-2.5 text-sm font-bold text-slate-950 shadow-[0_3px_0_#7a4a08] hover:brightness-110 active:translate-y-px"
        >
          Stay logged in
        </button>
        <button type="button" onClick={() => doLogout(true)} className="mt-3 text-xs font-semibold text-sky-200/70 underline-offset-2 hover:text-white hover:underline">
          Log out now
        </button>
      </div>
    </div>,
    document.body
  );
}
