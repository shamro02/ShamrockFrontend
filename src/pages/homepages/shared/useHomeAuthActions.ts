import { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../../context/AuthContext";
import { IS_NATIVE } from "../../../platform";
import { useLoginModal } from "../../../context/LoginModalContext";
import { vendorBase } from "../../../admin/vendorPath";
import { hasOwnDashboard, isStaffRole } from "../../../auth/roles";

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

  /** Super Admin / Vendor on the website: their dashboard has a place to go (the dashboards aren't
   * part of the Android app). Players: no dashboard. */
  const hasDashboard = !!user && isStaffRole(user.role) && !IS_NATIVE;

  const goToDashboard = useCallback(() => {
    if (!user || IS_NATIVE) return;
    // Super Admin → /admin; Vendor → its own dashboard (/<name>-<last 4 of its id>)
    if (user.role === "admin") navigate("/admin");
    else if (hasOwnDashboard(user.role)) navigate(vendorBase(user));
    // user dashboard link — switched off for now (the /panel page itself still exists)
    // else navigate("/panel");
  }, [user, navigate]);

  return { user, requireAuth, goToDashboard, hasDashboard };
}
