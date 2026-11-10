import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../../context/AuthContext";
import { IS_NATIVE } from "../../../platform";
import { useLoginModal } from "../../../context/LoginModalContext";

/**
 * Locked actions on the home pages: signed out → the login popup (LoginModalContext); signed in →
 * the action runs immediately.
 */
export function useHomeAuthActions() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { openLogin } = useLoginModal();

  const requireAuth = useCallback(
    (action?: () => void) => () => {
      if (user) action?.();
      else openLogin();
    },
    [user, openLogin]
  );

  const goToDashboard = useCallback(() => {
    // admin dashboard (website only — the admin panel isn't part of the Android app)
    if (user?.role === "admin" && !IS_NATIVE) navigate("/admin");
    // user dashboard link — switched off for now (the /panel page itself still exists)
    // else navigate("/panel");
  }, [user, navigate]);

  return { user, requireAuth, goToDashboard };
}
