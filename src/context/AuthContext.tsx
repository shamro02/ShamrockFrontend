import { markActivity, resetActivity } from "../auth/activity";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from "react";
import axios from "axios";
import { AuthUser, loginRequest, meRequest } from "../api/authApi";
import type { CaptchaAnswer, LoginPortal } from "../api/authApi";
import { clearToken, getToken, setToken } from "../api/client";
import { SERVER_BALANCE_EVENT, type ServerBalanceDetail } from "../api/spinLogQueue";

/** how long the spinner shows after pressing the login / "Log out" button (components/GooeySpinner) */
export const SPINNER_MS = 3000;
/** the last part of that time: they're already logged in / out, and the page behind the spinner updates
 * (balance, favourites, bonus…) — so it's done before the page animates in and can't make it stutter */
const SETTLE_MS = 600;
const wait = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms));

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  /** Set when the initial /api/auth/me check fails for a reason other than "not logged in"
   * (timeout, network error, server down) — ProtectedRoute shows this with a retry button
   * instead of hanging on a bare loading state forever. */
  authError: string | null;
  retryAuthCheck: () => void;
  /** Logs in and resolves with the account (so the caller can send a Vendor to its dashboard). */
  /** captcha: the code typed, when the login asks for one (a Vendor after inactivity). Takes at least
   * SPINNER_MS (the server's answer is part of that time); a refused login fails right away. */
  login: (identifier: string, password: string, portal: LoginPortal, captcha?: CaptchaAnswer) => Promise<AuthUser>;
  // (no register: nobody signs up — accounts are created from the dashboard)
  /** a login is on its way (its spinner shows) */
  loggingIn: boolean;
  /** Logs out right now (inactivity, logged in on another device). */
  logout: () => void;
  /** The "Log out" buttons: the spinner for SPINNER_MS, then logged out. */
  logoutWithSpinner: () => void;
  /** that spinner is showing */
  loggingOut: boolean;
  setBalance: (balance: number) => void;
  /** Updates the logged-in account's details here after they changed (e.g. dashboard → Profile). */
  updateUser: (changes: Partial<AuthUser>) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setAuthError(null);
    meRequest()
      .then((loggedInUser) => setUser(loggedInUser))
      .catch((err) => {
        // Only a genuine "this token is invalid" response should log the user out — a
        // timeout or network failure (unreachable/misconfigured backend) shouldn't silently
        // discard a possibly-still-valid token, it should surface as a retryable error
        // instead of either hanging forever or forcing a re-login.
        if (axios.isAxiosError(err) && err.response?.status === 401) {
          clearToken();
          setUser(null);
          return;
        }
        setAuthError(
          "Couldn't reach the server to verify your session. Check your connection and try again."
        );
      })
      .finally(() => setLoading(false));
  }, [retryCount]);

  const retryAuthCheck = useCallback(() => setRetryCount((c) => c + 1), []);

  const [loggingIn, setLoggingIn] = useState(false);
  const login = useCallback(async (identifier: string, password: string, portal: LoginPortal, captcha?: CaptchaAnswer) => {
    const almostDone = wait(SPINNER_MS - SETTLE_MS);
    setLoggingIn(true);
    try {
      const { token, user: loggedInUser } = await loginRequest(identifier, password, portal, captcha);
      await almostDone;
      setToken(token);
      // a fresh login starts a fresh idle clock (auth/IdleLogout.tsx)
      markActivity();
      setUser(loggedInUser);
      await wait(SETTLE_MS);
      return loggedInUser;
    } finally {
      setLoggingIn(false);
    }
  }, []);

  const [loggingOut, setLoggingOut] = useState(false);
  const logoutTimer = useRef<number | undefined>(undefined);
  const logout = useCallback(() => {
    window.clearTimeout(logoutTimer.current);
    logoutTimer.current = undefined;
    clearToken();
    resetActivity();
    setUser(null);
    setLoggingOut(false);
  }, []);
  const logoutWithSpinner = useCallback(() => {
    if (logoutTimer.current !== undefined) return; // already on its way
    setLoggingOut(true);
    logoutTimer.current = window.setTimeout(() => {
      clearToken();
      resetActivity();
      setUser(null);
      logoutTimer.current = window.setTimeout(() => {
        logoutTimer.current = undefined;
        setLoggingOut(false);
      }, SETTLE_MS);
    }, SPINNER_MS - SETTLE_MS);
  }, []);

  const setBalance = useCallback((balance: number) => {
    setUser((prev) => (prev ? { ...prev, balance } : prev));
  }, []);

  // The server's word on the balance after a spin report (api/spinLogQueue.ts): a win it paid less
  // than the game showed, a spin it refused, a jackpot paid with a spin — so the shown balance
  // follows the real one.
  useEffect(() => {
    const onServerBalance = (e: Event) => {
      const d = (e as CustomEvent<ServerBalanceDetail>).detail;
      if (!d || typeof d.add !== "number") return;
      setUser((prev) => {
        if (!prev || prev.role !== "user") return prev;
        const balance = Math.max(Math.round((prev.balance + d.add) * 100) / 100, 0);
        return Number.isFinite(balance) ? { ...prev, balance } : prev;
      });
    };
    window.addEventListener(SERVER_BALANCE_EVENT, onServerBalance);
    return () => window.removeEventListener(SERVER_BALANCE_EVENT, onServerBalance);
  }, []);

  const updateUser = useCallback((changes: Partial<AuthUser>) => {
    setUser((prev) => (prev ? { ...prev, ...changes } : prev));
  }, []);

  const value = useMemo(
    () => ({ user, loading, authError, retryAuthCheck, login, loggingIn, logout, logoutWithSpinner, loggingOut, setBalance, updateUser }),
    [user, loading, authError, retryAuthCheck, login, loggingIn, logout, logoutWithSpinner, loggingOut, setBalance, updateUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
