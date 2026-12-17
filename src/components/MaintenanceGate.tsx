import { ReactNode, useEffect, useState } from "react";
import { Wrench } from "lucide-react";
import { apiClient } from "../api/client";
import { MAINTENANCE_EVENT } from "../auth/activity";
import { useAuth } from "../context/AuthContext";
import { useLocation } from "react-router-dom";
import { isStaffRole } from "../auth/roles";
import { liveSiteSwitches, useLiveState, type SiteSwitches } from "../api/liveSocket";
import { isStaffPage } from "../admin/vendorPath";
// import { useLoginModal } from "../context/LoginModalContext";

/** Shown when the Super Admin leaves the message empty (admin/MaintenancePanel.tsx shows it too). */
export const DEFAULT_MAINTENANCE_MESSAGE = "We're making some improvements. Please check back soon!";

interface MaintenanceState {
  on: boolean;
  message: string;
}

/** Whether the Super Admin has switched maintenance mode on (Overview → Maintenance mode). The
 * server pushes every change over the page's live connection (api/liveSocket.ts) — the page lifts
 * by itself when it's switched off; it's read once on opening too. */
function useMaintenance(): MaintenanceState {
  const [state, setState] = useState<MaintenanceState>({ on: false, message: "" });
  const site = useLiveState<SiteSwitches>("site");
  useEffect(() => {
    if (site) setState({ on: !!site.maintenance, message: site.maintenanceMessage ?? "" });
  }, [site]);
  useEffect(() => {
    let cancelled = false;
    const read = () => {
      apiClient
        .get<{ maintenance?: boolean; maintenanceMessage?: string }>("/api/site-protection", { timeout: 8000 })
        .then(({ data }) => {
          if (!cancelled) setState({ on: !!data.maintenance, message: data.maintenanceMessage ?? "" });
        })
        .catch(() => {
          /* can't reach the server: keep the last known value */
        });
    };
    if (!liveSiteSwitches()) read();
    // the server refused a player's request because of maintenance: check now, not in 20 seconds
    window.addEventListener(MAINTENANCE_EVENT, read);
    return () => {
      cancelled = true;
      window.removeEventListener(MAINTENANCE_EVENT, read);
    };
  }, []);
  return state;
}

/**
 * Maintenance mode: while the Super Admin has it on, players (and visitors) see the maintenance page
 * instead of the site, games included. The Super Admin and Vendors see the site as usual. The server
 * enforces it too (players can't log in or play — backEnd middleware/requireAuth.ts).
 */
export function MaintenanceGate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const { on, message } = useMaintenance();
  // the staff login stays open, so they can get in to switch maintenance off again
  const { pathname } = useLocation();
  const staff = isStaffRole(user?.role) || isStaffPage(pathname);
  if (!on || staff || loading) return <>{children}</>;
  return <MaintenancePage message={message.trim() || DEFAULT_MAINTENANCE_MESSAGE} />;
}

function MaintenancePage({ message }: { message: string }) {
  // const { user } = useAuth();
  // const { openLogin } = useLoginModal();
  return (
    <div className="fixed inset-0 z-[9000] flex overflow-y-auto bg-[radial-gradient(ellipse_at_top,#14532d_0%,#052e16_45%,#020617_100%)] px-5 py-8 text-center text-white">
      {/* soft glow behind the logo */}
      <div className="pointer-events-none absolute left-1/2 top-1/3 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-400/20 blur-3xl" />

      <div className="relative m-auto flex w-full max-w-lg flex-col items-center">
        <img src="/logo/logo2.webp" alt="Shamrock Spin" className="h-auto max-h-[30vh] w-56 object-contain drop-shadow-[0_8px_24px_rgba(0,0,0,0.6)] sm:w-72" />

        <div className="mt-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-300/40 bg-amber-400/15 text-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.25)]">
          <Wrench size={28} className="animate-[spin_3s_ease-in-out_infinite]" />
        </div>

        <h1 className="mt-4 bg-gradient-to-b from-yellow-200 via-amber-300 to-amber-500 bg-clip-text text-3xl font-black uppercase tracking-wide text-transparent sm:text-4xl">
          Under maintenance
        </h1>
        <p className="mt-3 max-w-md whitespace-pre-line text-base text-emerald-50/90 sm:text-lg">{message}</p>

        <div className="mt-6 flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-1.5 text-xs text-emerald-100/70">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          This page opens the site by itself as soon as we're back
        </div>

        {/* the Super Admin / Vendors still log in from here (players are refused while it's on) */}
        {/* (bringing this back: LoginModalContext shows no popup on "/" — allow it there for this page) */}
        {/* {!user && (
          <button type="button" onClick={() => openLogin()} className="mt-8 text-xs text-white/35 underline-offset-2 hover:text-white/70 hover:underline">
            Staff login
          </button>
        )} */}
      </div>
    </div>
  );
}
