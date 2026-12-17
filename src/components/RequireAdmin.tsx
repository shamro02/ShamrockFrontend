import { Navigate, useLocation } from "react-router-dom";
import { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { IS_NATIVE } from "../platform";
import { StaffLoginRedirect } from "../context/LoginModalContext";
import { firstSegment, looksLikeVendorSlug, vendorBase, vendorSlug } from "../admin/vendorPath";
import { isStaffRole } from "../auth/roles";

/**
 * /<first 4 of the username>-<last 4 of the id> (e.g. /jhon-6dd9) — a staff account's own dashboard:
 * the Super Admin, distributors, sub-distributors and vendors. Also takes the old addresses (/admin/…,
 * a full-name one, someone else's): staff go on to their own, keeping the page. Signed out → the staff
 * login, then back to that page. Players → the home page.
 */
export function RequireVendor({ children }: { children?: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  const segment = firstSegment(location.pathname);

  if (loading) {
    return <div className="p-8 text-center text-white/70">Loading...</div>;
  }
  // not a dashboard address at all → the home page
  if (segment !== "admin" && !looksLikeVendorSlug(segment)) return <Navigate to="/" replace />;
  if (!user) {
    // the Android app is for players: no staff login there
    if (IS_NATIVE) return <Navigate to="/" replace />;
    return <StaffLoginRedirect next={location.pathname + location.search} />;
  }
  if (!isStaffRole(user.role)) return <Navigate to="/" replace />;
  // the Super Admin's dashboard is website-only
  if (user.role === "admin" && IS_NATIVE) return <Navigate to="/" replace />;
  if (segment !== vendorSlug(user)) {
    const rest = location.pathname.split("/").slice(2).join("/");
    return <Navigate to={`${vendorBase(user)}${rest ? `/${rest}` : ""}${location.search}`} replace />;
  }
  return <>{children}</>;
}
