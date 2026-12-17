import { useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { IS_NATIVE } from "../platform";
import { isStaffRole } from "./roles";
import { useLoginModal } from "../context/LoginModalContext";
import { apiClient } from "../api/client";
import { SESSION_REPLACED_EVENT } from "./activity";

/**
 * One login per account (players, Vendors and the Super Admin alike): logging in on another device
 * or browser logs this one out. The server refuses this login's requests from then on (backEnd
 * middleware/requireAuth.ts — 401 SESSION_REPLACED, seen by api/client.ts); this logs out here,
 * goes to the lobby and opens the login popup with a note (staff: to their own login page).
 *
 * So an idle screen finds out too (not only on its next action), the login is checked every
 * CHECK_EVERY_MS and whenever the tab / app comes back into view.
 */

const NOTICE = "You were logged out because your account was logged in on another device or browser.";
const CHECK_EVERY_MS = 30_000;

export function SessionGuard() {
  const { user, logout } = useAuth();
  const { openLogin, openStaffLogin } = useLoginModal();
  const navigate = useNavigate();
  const loggingOut = useRef(false);
  const signedIn = Boolean(user);
  const isStaff = isStaffRole(user?.role);

  const onReplaced = useCallback(() => {
    if (loggingOut.current) return;
    loggingOut.current = true;
    logout();
    if (isStaff && !IS_NATIVE) return openStaffLogin(undefined, NOTICE);
    navigate("/", { replace: true });
    openLogin(undefined, NOTICE, true);
  }, [logout, navigate, openLogin, openStaffLogin, isStaff]);

  // the server said so (any request, including the checks below)
  useEffect(() => {
    window.addEventListener(SESSION_REPLACED_EVENT, onReplaced);
    return () => window.removeEventListener(SESSION_REPLACED_EVENT, onReplaced);
  }, [onReplaced]);

  // while signed in: a light check every 30 s and when the tab comes back
  useEffect(() => {
    if (!signedIn) return;
    loggingOut.current = false;
    // a 401 SESSION_REPLACED is turned into the event by api/client.ts; anything else is ignored
    const check = () => {
      if (document.visibilityState !== "visible") return;
      apiClient.get("/api/auth/me", { timeout: 10_000 }).catch(() => {});
    };
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [signedIn]);

  return null;
}
