import { Navigate, useLocation } from "react-router-dom";
import { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { IS_NATIVE } from "../platform";
import { LoginRedirect } from "../context/LoginModalContext";
import { firstSegment, looksLikeVendorSlug, vendorBase, vendorSlug } from "../admin/vendorPath";
import { hasOwnDashboard } from "../auth/roles";

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <div className="p-8 text-center text-white/70">Loading...</div>;
  }
  // a distributor / sub-distributor / vendor has its own dashboard
  if (hasOwnDashboard(user?.role)) return <Navigate to={vendorBase(user)} replace />;
  // The admin panel is web-only — not part of the Android app.
  if (IS_NATIVE) return <Navigate to="/" replace />;
  // signed out: login popup, then straight back to the admin page
  if (!user) return <LoginRedirect next={location.pathname + location.search} />;
  if (user.role !== "admin") {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

/**
 * /<vendor name>-<last 4 of its id> (e.g. /jhon-6dd9) — a Vendor's own dashboard
 * (website and Android app). A Vendor on another / an old address goes to its own (same page);
 * anyone else goes elsewhere.
 */
export function RequireVendor({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  const segment = firstSegment(location.pathname);

  if (loading) {
    return <div className="p-8 text-center text-white/70">Loading...</div>;
  }
  // not a vendor-dashboard-looking address at all → the home page
  if (!looksLikeVendorSlug(segment)) return <Navigate to="/" replace />;
  // signed out: login popup, then straight back to this vendor page
  if (!user) return <LoginRedirect next={location.pathname + location.search} />;
  if (user.role === "admin") return <Navigate to="/admin" replace />;
  if (!hasOwnDashboard(user.role)) return <Navigate to="/" replace />;
  // a Vendor on someone else's / an outdated address → its own, keeping the page
  if (segment !== vendorSlug(user)) {
    const rest = location.pathname.split("/").slice(2).join("/");
    return <Navigate to={`${vendorBase(user)}${rest ? `/${rest}` : ""}${location.search}`} replace />;
  }
  return <>{children}</>;
}
