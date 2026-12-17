import { Link, useLocation } from "react-router-dom";
import { Coins, Clover, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useLoginModal } from "../context/LoginModalContext";
import { IS_NATIVE } from "../platform";
import { isStaffPage, vendorBase } from "../admin/vendorPath";

export function Navbar() {
  const { user, logoutWithSpinner } = useAuth();
  const { openLogin } = useLoginModal();
  const { pathname } = useLocation();
  // The Super Admin in the admin dashboard: the logo opens the games home page in a new tab, so the
  // dashboard stays open (everyone else / everywhere else: the same tab, as before).
  const logoInNewTab = user?.role === "admin" && isStaffPage(pathname);

  return (
    <nav className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-800 bg-[#163049] px-3 py-2 sm:flex-nowrap sm:gap-4 sm:px-6 sm:py-3">
      <Link
        to="/"
        target={logoInNewTab ? "_blank" : undefined}
        rel={logoInNewTab ? "noopener noreferrer" : undefined}
        className="flex shrink-0 items-center gap-1.5 text-base font-bold tracking-wide text-white sm:gap-2 sm:text-lg"
      >
        <Clover size={18} className="shrink-0 text-amber-400 sm:size-5" />
        Shamrock Spin
      </Link>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 sm:flex-nowrap sm:gap-4">
        {user ? (
          <>
            <span className="flex items-center gap-1.5 rounded-full bg-slate-900 px-2.5 py-1 text-xs text-amber-400 sm:px-3 sm:text-sm">
              <Coins size={14} />
              {user.balance.toFixed(2)}
            </span>
            {/* user dashboard link — switched off for now (the /panel page itself still exists)
            <Link to="/panel" className="text-xs text-slate-300 hover:text-white sm:text-sm">
              {user.username}
            </Link>
            */}
            {user.role === "admin" && !IS_NATIVE && (
              <Link
                to={vendorBase(user)}
                className="flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 sm:text-sm"
              >
                <ShieldCheck size={14} />
                Admin
              </Link>
            )}
            <button onClick={logoutWithSpinner} className="text-xs text-slate-500 hover:text-slate-300 sm:text-sm">
              Log out
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => openLogin()}
            className="rounded-lg bg-gradient-to-b from-amber-400 to-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:brightness-110 sm:px-4 sm:text-sm"
          >
            Log in
          </button>
        )}
      </div>
    </nav>
  );
}
