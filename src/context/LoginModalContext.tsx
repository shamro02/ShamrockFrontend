import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { LoginModal } from "../components/LoginModal";
import type { AuthUser } from "../api/authApi";
import { vendorBase } from "../admin/vendorPath";
import { hasOwnDashboard } from "../auth/roles";
import { IS_NATIVE } from "../platform";

/**
 * The login popup — the site has no separate login page. Anything that needs a signed-in player
 * calls openLogin(); a page that needs one (a game, /admin) is sent through <LoginRedirect next=…>,
 * which opens the popup over the lobby and, once logged in, continues to that page.
 */
interface LoginModalValue {
  isOpen: boolean;
  /** next: page to open after a successful login (e.g. the game the player tapped); notice: a short
   * note shown above the form (e.g. "logged out after 5 minutes of inactivity") */
  openLogin: (next?: string, notice?: string) => void;
  closeLogin: () => void;
  /**
   * A Vendor logged out for inactivity (auth/IdleLogout.tsx): a black overlay over the page they're
   * on and the login popup — with the code to type, no close button. Logging in again as the same
   * account just closes it (same page, nothing reloaded) and calls onDone; another account goes to
   * its own page as usual.
   */
  openRelogin: (userId: string, notice: string, onDone: () => void) => void;
  /** the re-login popup is showing */
  reloginOpen: boolean;
  /** closes the re-login (e.g. the Vendor logged in again in another tab) */
  closeRelogin: () => void;
}

const LoginModalContext = createContext<LoginModalValue | null>(null);

export function LoginModalProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState<{ open: boolean; next?: string; notice?: string }>({ open: false });

  // A call without a notice keeps one already showing (e.g. the idle logout's note, when a game
  // page then sends the player here with LoginRedirect).
  const openLogin = useCallback(
    (next?: string, notice?: string) => setState((s) => ({ open: true, next, notice: notice ?? (s.open ? s.notice : undefined) })),
    []
  );
  const closeLogin = useCallback(() => setState({ open: false }), []);

  const [relogin, setRelogin] = useState<{ userId: string; notice: string } | null>(null);
  const reloginDone = useRef<(() => void) | null>(null);
  const openRelogin = useCallback((userId: string, notice: string, onDone: () => void) => {
    reloginDone.current = onDone;
    setRelogin({ userId, notice });
  }, []);
  const closeRelogin = useCallback(() => {
    reloginDone.current = null;
    setRelogin(null);
  }, []);
  const onRelogged = useCallback(
    (loggedIn: AuthUser) => {
      const same = loggedIn.id === relogin?.userId;
      setRelogin(null);
      reloginDone.current?.();
      reloginDone.current = null;
      if (same) return; // the same Vendor: carry on exactly where they were
      if (hasOwnDashboard(loggedIn.role)) navigate(vendorBase(loggedIn), { replace: true });
      else if (loggedIn.role === "admin" && !IS_NATIVE) navigate("/admin", { replace: true });
      else navigate("/", { replace: true });
    },
    [relogin, navigate]
  );

  const onLoggedIn = useCallback(
    (loggedIn: AuthUser) => {
      // a distributor / sub-distributor / vendor starts in its own dashboard (it can still open the
      // lobby from there afterwards)
      if (hasOwnDashboard(loggedIn.role)) navigate(vendorBase(loggedIn), { replace: true });
      // the Super Admin starts in the admin dashboard (website only — the Android app hides it)
      else if (loggedIn.role === "admin" && !IS_NATIVE) navigate("/admin", { replace: true });
      else if (state.next) navigate(state.next, { replace: true });
      setState({ open: false });
    },
    [state.next, navigate]
  );

  // already signed in = nothing to show (e.g. a session restored in the background)
  const isOpen = state.open && !user;

  const reloginOpen = relogin !== null;
  const value = useMemo(
    () => ({ isOpen, openLogin, closeLogin, openRelogin, reloginOpen, closeRelogin }),
    [isOpen, openLogin, closeLogin, openRelogin, reloginOpen, closeRelogin]
  );

  return (
    <LoginModalContext.Provider value={value}>
      {children}
      {isOpen && !relogin && <LoginModal onClose={closeLogin} onLoggedIn={onLoggedIn} notice={state.notice} />}
      {relogin && (
        <>
          {/* black overlay over the page the Vendor was on (still there underneath, untouched) */}
          <div className="fixed inset-0 z-[10040] bg-black/90" aria-hidden />
          <LoginModal onClose={() => {}} onLoggedIn={onRelogged} notice={relogin.notice} requireCaptcha locked />
        </>
      )}
    </LoginModalContext.Provider>
  );
}

export function useLoginModal(): LoginModalValue {
  const ctx = useContext(LoginModalContext);
  if (!ctx) throw new Error("useLoginModal must be used inside <LoginModalProvider>");
  return ctx;
}

/**
 * Rendered in place of a page that needs a signed-in player: goes to the lobby with the login popup
 * open, and after login continues to `next`. Also handles old /login links and bookmarks.
 */
export function LoginRedirect({ next }: { next?: string }) {
  const { openLogin } = useLoginModal();
  const navigate = useNavigate();
  useEffect(() => {
    openLogin(next);
    navigate("/", { replace: true });
    // once, on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
