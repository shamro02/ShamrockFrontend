import { useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { IS_NATIVE } from "../platform";
import { isStaffRole } from "./roles";
import { useLoginModal } from "../context/LoginModalContext";
import { apiClient } from "../api/client";
import { SESSION_REPLACED_EVENT } from "./activity";
import { restartLiveSocket, useLiveEvent } from "../api/liveSocket";

/**
 * One login per account (players, Vendors and the Super Admin alike): logging in on another device
 * or browser logs this one out. The server refuses this login's requests from then on (backEnd
 * middleware/requireAuth.ts — 401 SESSION_REPLACED, seen by api/client.ts); this logs out here,
 * goes to the lobby and opens the login popup with a note (staff: to their own login page).
 *
 * So an idle screen finds out too (not only on its next action), the server says so at once over
 * the page's socket (api/liveSocket.ts), and the login is checked whenever the tab / app comes
 * back into view. The socket reconnects whenever the login changes, so the server knows who it is.
 */

const NOTICE = "You were logged out because your account was logged in on another device or browser.";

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

  // a login, logout or another account: the live connection follows it
  const userId = user?.id ?? null;
  const lastUserId = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (lastUserId.current !== undefined && lastUserId.current !== userId) restartLiveSocket();
    lastUserId.current = userId;
  }, [userId]);

  // the server pushed it over the socket (this account just logged in elsewhere)
  useLiveEvent("session:replaced", onReplaced, signedIn);

  // the server said so (any request, including the checks below)
  useEffect(() => {
    window.addEventListener(SESSION_REPLACED_EVENT, onReplaced);
    return () => window.removeEventListener(SESSION_REPLACED_EVENT, onReplaced);
  }, [onReplaced]);

  // while signed in: a light check when the tab comes back (the socket may have been asleep)
  useEffect(() => {
    if (!signedIn) return;
    loggingOut.current = false;
    // a 401 SESSION_REPLACED is turned into the event by api/client.ts; anything else is ignored
    const check = () => {
      if (document.visibilityState !== "visible") return;
      apiClient.get("/api/auth/me", { timeout: 10_000 }).catch(() => {});
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [signedIn]);

  return null;
}
