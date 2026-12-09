import { markActivity, resetActivity } from "../auth/activity";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from "react";
import axios from "axios";
import { AuthUser, loginRequest, meRequest } from "../api/authApi";
import type { CaptchaAnswer } from "../api/authApi";
import { clearToken, getToken, setToken } from "../api/client";
import { SERVER_BALANCE_EVENT, type ServerBalanceDetail } from "../api/spinLogQueue";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  /** Set when the initial /api/auth/me check fails for a reason other than "not logged in"
   * (timeout, network error, server down) — ProtectedRoute shows this with a retry button
   * instead of hanging on a bare loading state forever. */
  authError: string | null;
  retryAuthCheck: () => void;
  /** Logs in and resolves with the account (so the caller can send a Vendor to its dashboard). */
  /** captcha: the code typed, when the login asks for one (a Vendor after inactivity) */
  login: (identifier: string, password: string, captcha?: CaptchaAnswer) => Promise<AuthUser>;
  // (no register: nobody signs up — accounts are created from the dashboard)
  logout: () => void;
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

  const login = useCallback(async (identifier: string, password: string, captcha?: CaptchaAnswer) => {
    const { token, user: loggedInUser } = await loginRequest(identifier, password, captcha);
    setToken(token);
    // a fresh login starts a fresh 5-minute idle clock (auth/IdleLogout.tsx)
    markActivity();
    setUser(loggedInUser);
    return loggedInUser;
  }, []);

  const logout = useCallback(() => {
    clearToken();
    resetActivity();
    setUser(null);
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
    () => ({ user, loading, authError, retryAuthCheck, login, logout, setBalance, updateUser }),
    [user, loading, authError, retryAuthCheck, login, logout, setBalance, updateUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
