import { Navigate, useLocation } from "react-router-dom";
import { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { IS_NATIVE } from "../platform";
import { LoginRedirect } from "../context/LoginModalContext";

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  // The admin panel is web-only — not part of the Android app.
  if (IS_NATIVE) return <Navigate to="/" replace />;

  if (loading) {
    return <div className="p-8 text-center text-white/70">Loading...</div>;
  }
  // signed out: login popup, then straight back to the admin page
  if (!user) return <LoginRedirect next={location.pathname + location.search} />;
  if (user.role !== "admin") {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}
