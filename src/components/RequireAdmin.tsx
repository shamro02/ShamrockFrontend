import { Navigate } from "react-router-dom";
import { ReactNode } from "react";
import { useAuth } from "../context/AuthContext";
import { IS_NATIVE } from "../platform";

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();

  // The admin panel is web-only — not part of the Android app.
  if (IS_NATIVE) return <Navigate to="/" replace />;

  if (loading) {
    return <div className="p-8 text-center text-white/70">Loading...</div>;
  }
  if (!user || user.role !== "admin") {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}
