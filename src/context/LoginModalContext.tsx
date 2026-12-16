import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { LoginModal } from "../components/LoginModal";
import type { AuthUser } from "../api/authApi";
import { vendorBase } from "../admin/vendorPath";
import { hasOwnDashboard } from "../auth/roles";
import { IS_NATIVE } from "../platform";

/**
 * The login popup — the site has no separate login page. Anything that needs a signed-in player
 * calls openLogin(); a page that needs one (a game, /admin) is sent through <LoginRedirect next=…>,
 * which goes to the lobby and, once logged in, continues to that page.
 *
 * On the lobby itself (Home2Page) no popup opens: when a login is asked for, its header, cards and
 * footer make way for the logo and the login panel, straight on its background. It reads when to
 * show them, the note and the "what next" from here (`homeLogin`).
 */
interface LoginModalValue {
  /** a login is being asked for: the popup, or the lobby's own login screen */
  isOpen: boolean;
  /** the lobby's own login screen. `open`: show it now — also still true after logging in while the
   * game / dashboard they go on to loads, so the lobby doesn't flash up in between. `setShown` tells
   * this provider the lobby is there (no popup then). */
  homeLogin: { open: boolean; notice?: string; onLoggedIn: (user: AuthUser) => void; setShown: (shown: boolean) => void };
  /** next: page to open after a successful login (e.g. the game the player tapped); notice: a short
   * note shown above the form (e.g. "logged out after 15 minutes of inactivity"); toLobby:
   * the caller is also going to the lobby, which shows the login itself — no popup over the page
   * being left, not even while the lobby loads */
  openLogin: (next?: string, notice?: string, toLobby?: boolean) => void;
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
  const { user, loggingIn } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState<{ open: boolean; next?: string; notice?: string; toLobby?: boolean; goingOn?: boolean }>({ open: false });

  // A call without a notice keeps one already showing (e.g. the idle logout's note, when a game
  // page then sends the player here with LoginRedirect).
  const openLogin = useCallback(
    (next?: string, notice?: string, toLobby = false) =>
      setState((s) => ({ open: true, next, notice: notice ?? (s.open ? s.notice : undefined), toLobby })),
    []
  );
  // not while a login is on its way (e.g. Android's Back during the spinner)
  const loggingInRef = useRef(loggingIn);
  loggingInRef.current = loggingIn;
  const closeLogin = useCallback(() => {
    if (!loggingInRef.current) setState({ open: false });
  }, []);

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
      const to = hasOwnDashboard(loggedIn.role)
        ? vendorBase(loggedIn)
        : // the Super Admin starts in the admin dashboard (website only — the Android app hides it)
          loggedIn.role === "admin" && !IS_NATIVE
          ? "/admin"
          : state.next;
      if (to) navigate(to, { replace: true });
      setState({ open: false, goingOn: !!to && to !== "/" });
    },
    [state.next, navigate]
  );

  // already signed in = nothing to show (e.g. a session restored in the background)
  const [homeShown, setHomeShown] = useState(false);
  // (logged in but the spinner still shows: the login isn't over yet)
  const isOpen = state.open && (!user || loggingIn);
  // signed in without this login (e.g. the saved session came back): nothing left to ask. A moment
  // later, so a login made here gets to say where to go on to first (onLoggedIn).
  useEffect(() => {
    if (!user || !state.open || loggingIn) return;
    const id = window.setTimeout(() => setState({ open: false }), 0);
    return () => window.clearTimeout(id);
  }, [user, state.open, loggingIn]);
  // never over the lobby ("/"), also while it's still loading: it shows the login itself
  const { pathname } = useLocation();
  const popupOpen = isOpen && !homeShown && !state.toLobby && pathname !== "/";
  const setShown = useCallback((shown: boolean) => {
    setHomeShown(shown);
    // left the lobby: arrived where the login was going
    if (!shown) setState((s) => (s.goingOn ? { open: false } : s));
  }, []);
  const homeLogin = useMemo(
    () => ({
      open: state.open || !!state.goingOn,
      notice: state.notice,
      onLoggedIn,
      setShown,
    }),
    [state.open, state.goingOn, state.notice, onLoggedIn, setShown]
  );

  const reloginOpen = relogin !== null;
  const value = useMemo(
    () => ({ isOpen, homeLogin, openLogin, closeLogin, openRelogin, reloginOpen, closeRelogin }),
    [isOpen, homeLogin, openLogin, closeLogin, openRelogin, reloginOpen, closeRelogin]
  );

  return (
    <LoginModalContext.Provider value={value}>
      {children}
      {popupOpen && !relogin && <LoginModal onClose={closeLogin} onLoggedIn={onLoggedIn} notice={state.notice} />}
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
    openLogin(next, undefined, true);
    navigate("/", { replace: true });
    // once, on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
