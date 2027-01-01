import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useLoginModal } from "../context/LoginModalContext";
import { isStaffPage } from "../admin/vendorPath";
import { isStaffRole } from "../auth/roles";
import { IS_NATIVE } from "../platform";
import { GooeySpinner } from "./GooeySpinner";

/**
 * "Log out" pressed on a dashboard or any other page: the spinner over it until they're logged out.
 * The home page shows its own, on its background in place of the cards (Home2Page).
 * Staff always end up on their own login page (/admin, /distributors-hub, /vendor), also when they log out from the lobby.
 */
export function LogoutSpinner() {
  const { user, loggingOut } = useAuth();
  const { openStaffLogin } = useLoginModal();
  const { pathname } = useLocation();
  // who pressed it, and where: they're logged out (and moved on) a moment before the spinner ends
  const pressed = useRef({ pathname, staff: false });
  if (!loggingOut) pressed.current = { pathname, staff: isStaffRole(user?.role) && !IS_NATIVE };
  const staffLeft = loggingOut && !user && pressed.current.staff;

  useEffect(() => {
    // (from a dashboard page, RequireVendor does this itself)
    if (staffLeft && !isStaffPage(pressed.current.pathname)) openStaffLogin();
  }, [staffLeft, openStaffLogin]);

  const onHome = pressed.current.pathname === "/" || pressed.current.pathname === "/home2";
  if (!loggingOut || (onHome && !staffLeft)) return null;
  return (
    <div className="logout-spinner force-landscape-wrapper fixed inset-0 z-[10055] flex items-center justify-center bg-[#050a1e]/90">
      <GooeySpinner label="Logging out" />
    </div>
  );
}
