import { ReactNode, useEffect, useMemo, useState } from "react";
import { NavLink, Navigate, Outlet, Link, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  TrendingUp,
  Users,
  ReceiptText,
  Zap,
  Sliders,
  Radio,
  ArrowLeft,
  LogOut,
  Gauge,
  Fish,
  Trophy,
  Medal,
  Landmark,
  LayoutGrid,
  Scale,
  Store,
  ChevronDown,
  UserPlus,
  FileBarChart,
  PieChart,
  Gamepad2,
  Grid3x3,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  UserCircle,
  Megaphone,
  Banknote,
  Wallet,
  Vault,
  ChartColumn,
  Network,
  Building2,
  Building,
  Power,
  type LucideIcon,
  SlidersHorizontal,
  Gift,
} from "lucide-react";
import { KENO_RTP_PAGES } from "./kenoPages";
import { GAME_THUMBNAILS } from "../games/thumbnails";
import { useAuth } from "../context/AuthContext";
import { DashboardContext, type Dashboard } from "./dashboardContext";
import { vendorBase } from "./vendorPath";
import { LiveEventsProvider } from "./liveEvents";
import { VendorBalanceModal, useMyVendorBalance } from "./vendorBalance";
import { formatBalance } from "./format";

/**
 * The dashboard shell — one layout for two dashboards:
 *  - the admin's (Super Admin): every page.
 *  - a Vendor's own dashboard: the same pages in a different colour scheme, only the ones
 *    the admin gave it (Vendor → Add Vendor → Dashboard access), showing only its own players.
 * The server enforces the same permissions on every request.
 */

type GameGroup = "slots" | "keno";
const GAME_GROUPS: Record<GameGroup, { label: string; icon: LucideIcon }> = {
  slots: { label: "Slot Games", icon: Gamepad2 },
  keno: { label: "Keno Games", icon: Grid3x3 },
};

type NavItem = {
  /** Path inside the dashboard ("" = the Overview). */
  path: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Game(s) the page controls — their thumbnails replace the icon. */
  games?: string[];
  /** The sidebar group a game page is listed in. */
  group?: GameGroup;
  /** The Vendor permission that shows this page. */
  perm: string;
};

/** A page every Super Admin and Vendor has (no permission needed). */
const ALL_STAFF = "all_staff";

const NAV: NavItem[] = [
  { path: "", label: "Overview", icon: LayoutDashboard, end: true, perm: "overview.view" },
  { path: "earnings", label: "Earnings", icon: TrendingUp, perm: "earnings.view" },
  // per game: normal play, or collect up to a max hold / pay back down to a min — Super Admin only
  { path: "game-hold", label: "Game Hold", icon: Vault, perm: "super_admin.only" },
  // every vendor's real house %, and a −60…+60 slider to test another (display only) — Super Admin only
  { path: "house-tester", label: "Vendor Share Tester", icon: SlidersHorizontal, perm: "super_admin.only" },
  // one vendor: hold, stages held / released, players vs. their deposit — Super Admin only
  { path: "hold-report", label: "Hold Report", icon: ChartColumn, perm: "super_admin.only" },
  // what the house earned through each Vendor, and each Vendor's house hold per game — Super Admin only
  { path: "vendor-earnings", label: "Vendor Earnings", icon: Wallet, perm: "super_admin.only" },
  { path: "users", label: "Players", icon: Users, perm: "players.view" },
  { path: "transactions", label: "Transactions Report", icon: ReceiptText, perm: "transactions.view" },
  // messages to the Vendor's own players (home page megaphone); the Super Admin views them read-only
  { path: "announcements", label: "Announcements", icon: Megaphone, perm: "announcements.manage" },
  // players' withdrawal (redeem) requests — every Vendor approves its own players'; the Super Admin
  // sees them all (and decides only for players without a Vendor)
  // for now the Super Admin only — hidden (and blocked) for distributors, sub-distributors and vendors
  { path: "withdrawals", label: "Withdrawals", icon: Banknote, perm: "super_admin.only" },
  // who won which jackpot — only the account's own players (a Vendor: its players); view only.
  // Its own permission (ticked by default), separate from "Jackpot" (the settings)
  { path: "jackpot-records", label: "Jackpot Record", icon: Medal, perm: "jackpot_records.view" },
  // the account's own balance moves: received, given, taken back (the admin: what it gave its
  // distributors) — everyone, only their own
  { path: "balance-report", label: "Balance Report", icon: Landmark, perm: ALL_STAFF },
  // Now the Player Rewards page (AdminForceOutcomePage.tsx) — the Super Admin, or a vendor the Super
  // Admin gave "Reward" (its own players only; the server checks the same).
  { path: "reward", label: "Reward", icon: Zap, perm: "player_rewards.manage" },
  { path: "jackpot", label: "Jackpot", icon: Trophy, perm: "jackpot.manage" },
  // Games On/Off: switches a game off for the whole site (no Vendor permission grants it; the server
  // allows only the Super Admin too).
  { path: "games-on-off", label: "Games On/Off", icon: Power, perm: "super_admin.only" },
  { path: "lobby-games", label: "Lobby Games", icon: LayoutGrid, perm: "lobby_games.manage" },
  { path: "rtp", label: "RTP Control", icon: Sliders, perm: "rtp_control.manage" },
  { path: "general-rtp", label: "General RTP", icon: Scale, perm: "general_rtp.manage" },
  { path: "buffalo-rtp", label: "Buffalo 777 RTP", icon: Gauge, games: ["buffalo-777"], group: "slots", perm: "game_rtp.manage" },
  { path: "sizzling-rtp", label: "Sizzling 7s RTP", icon: Gauge, games: ["sizzling-7s"], group: "slots", perm: "game_rtp.manage" },
  { path: "life-of-luxury-rtp", label: "Life of Luxury RTP", icon: Gauge, games: ["life-of-luxury"], group: "slots", perm: "game_rtp.manage" },
  { path: "the-finer-thing-rtp", label: "Final Thing RTP", icon: Gauge, games: ["the-finer-thing"], group: "slots", perm: "game_rtp.manage" },
  { path: "president-47-rtp", label: "President 47 RTP", icon: Gauge, games: ["president-45"], group: "slots", perm: "game_rtp.manage" },
  { path: "crazy-7-rtp", label: "Lucky Fruit RTP", icon: Gauge, games: ["crazy-7"], group: "slots", perm: "game_rtp.manage" },
  { path: "gold-bar-7s-rtp", label: "Gold Bar 7s RTP", icon: Gauge, games: ["gold-bar-7s"], group: "slots", perm: "game_rtp.manage" },
  { path: "fortune-luck-rtp", label: "Fortune Luck RTP", icon: Gauge, games: ["fortune-luck"], group: "slots", perm: "game_rtp.manage" },
  { path: "pancncks-gold-rtp", label: "Pancnck's Gold RTP", icon: Gauge, games: ["pancncks-gold"], group: "slots", perm: "game_rtp.manage" },
  { path: "shamrock-rtp", label: "Shamrock Spin RTP", icon: Gauge, games: ["shamrock-spin"], group: "slots", perm: "game_rtp.manage" },
  { path: "crazy777-rtp", label: "Crazy 777 RTP", icon: Gauge, games: ["crazy-777"], group: "slots", perm: "game_rtp.manage" },
  { path: "5x-rewind-rtp", label: "5x Rewind RTP", icon: Gauge, games: ["5x-rewind"], group: "slots", perm: "game_rtp.manage" },
  { path: "cash-machine-rtp", label: "Cash Machine RTP", icon: Gauge, games: ["cash-machine"], group: "slots", perm: "game_rtp.manage" },
  { path: "crystal-clover-rtp", label: "7 Crystal Clover RTP", icon: Gauge, games: ["crystal-clover"], group: "slots", perm: "game_rtp.manage" },
  { path: "fruity-777-rtp", label: "777 Fruity RTP", icon: Gauge, games: ["fruity-777"], group: "slots", perm: "game_rtp.manage" },
  { path: "gems-deluxe-rtp", label: "Gems Deluxe RTP", icon: Gauge, games: ["gems-deluxe"], group: "slots", perm: "game_rtp.manage" },
  { path: "mega-10x-pay-rtp", label: "Mega 10X Pay RTP", icon: Gauge, games: ["mega-10x-pay"], group: "slots", perm: "game_rtp.manage" },
  { path: "rubber-duck-rtp", label: "Rubber Duck RTP", icon: Gauge, games: ["rubber-duck"], group: "slots", perm: "game_rtp.manage" },
  { path: "vegas-hits-rtp", label: "Vegas Hits RTP", icon: Gauge, games: ["vegas-hits"], group: "slots", perm: "game_rtp.manage" },
  { path: "top-dollar-rtp", label: "Top Dollar RTP", icon: Gauge, games: ["top-dollar"], group: "slots", perm: "game_rtp.manage" },
  { path: "zeus-vs-hades-rtp", label: "Zeus vs Hades RTP", icon: Gauge, games: ["zeus-vs-hades"], group: "slots", perm: "game_rtp.manage" },
  { path: "gem-temple-rtp", label: "Gem Temple RTP", icon: Gauge, games: ["gem-temple"], group: "slots", perm: "game_rtp.manage" },
  { path: "golden-dragon-rtp", label: "Golden Dragon RTP", icon: Gauge, games: ["golden-dragon"], group: "slots", perm: "game_rtp.manage" },
  { path: "hot-7-rtp", label: "Hot 7 RTP", icon: Gauge, games: ["hot-7"], group: "slots", perm: "game_rtp.manage" },
  ...KENO_RTP_PAGES.map(({ id, name, path }): NavItem => ({ path, label: `${name} RTP`, icon: Gauge, games: [id], group: "keno", perm: "game_rtp.manage" })),
  { path: "ultimate-keno-rtp", label: "Ultimate Keno RTP", icon: Gauge, games: ["ultimate-keno"], group: "keno", perm: "game_rtp.manage" },
  // neither a slot nor a Keno game: its own entry
  { path: "tiger-strike", label: "Tiger Strike", icon: Fish, perm: "tiger_strike.manage" },
  { path: "live-feed", label: "Live Feed", icon: Radio, perm: "live_feed.view" },
];

/** The "Vendor" accordion's submenu (admin only, shown right after "Players"). */
const VENDOR_MENU: { path: string; label: string; icon: LucideIcon }[] = [
  { path: "vendors/add", label: "Add Vendor", icon: UserPlus },
  { path: "vendors/report", label: "Vendor Report", icon: FileBarChart },
  { path: "vendors/pools", label: "Vendor Pools", icon: PieChart },
  { path: "vendors/reward", label: "Vendor Reward", icon: Gift },
];

/**
 * The staff tree pages ("Network" accordion) — which dashboards have each:
 *  - Tree: everyone above a vendor;
 *  - Distributors: the Super Admin; Sub-distributors: the Super Admin and distributors;
 *  - Vendors: distributors (view) and sub-distributors (their own) — the Super Admin has them in
 *    its "Vendor" accordion.
 */
type DashRole = "admin" | "distributor" | "sub_distributor" | "vendor";
const NETWORK_MENU: { path: string; label: string; icon: LucideIcon; roles: DashRole[] }[] = [
  { path: "network/tree", label: "Tree", icon: Network, roles: ["admin", "distributor", "sub_distributor"] },
  { path: "network/distributors", label: "Distributors", icon: Building2, roles: ["admin"] },
  { path: "network/sub-distributors", label: "Sub-distributors", icon: Building, roles: ["admin", "distributor"] },
  { path: "vendors/add", label: "Vendors", icon: Store, roles: ["distributor", "sub_distributor"] },
];

/** Colours: the admin's sky blue; a Vendor's dashboard the same in emerald. */
interface Theme {
  title: string;
  crumbBar: string;
  sidebar: string;
  active: string;
  idle: string;
  accordionActive: string;
  accordionLine: string;
  footerHover: string;
}

const ADMIN_THEME: Theme = {
  title: "Admin",
  crumbBar: "border-slate-300 bg-[#D9D9D9] text-slate-700",
  sidebar: "border-slate-200 bg-sky-50",
  active: "bg-sky-200 font-medium text-sky-800",
  idle: "text-slate-600 hover:bg-sky-100 hover:text-slate-800",
  accordionActive: "font-medium text-sky-800",
  accordionLine: "border-sky-200",
  footerHover: "hover:bg-sky-100",
};

const VENDOR_THEME: Theme = {
  title: "Vendor",
  crumbBar: "border-emerald-200 bg-emerald-100 text-emerald-900",
  sidebar: "border-emerald-200 bg-emerald-50",
  active: "bg-emerald-200 font-medium text-emerald-900",
  idle: "text-slate-600 hover:bg-emerald-100 hover:text-slate-800",
  accordionActive: "font-medium text-emerald-900",
  accordionLine: "border-emerald-200",
  footerHover: "hover:bg-emerald-100",
};

const DISTRIBUTOR_THEME: Theme = {
  title: "Distributor",
  crumbBar: "border-violet-200 bg-violet-100 text-violet-900",
  sidebar: "border-violet-200 bg-violet-50",
  active: "bg-violet-200 font-medium text-violet-900",
  idle: "text-slate-600 hover:bg-violet-100 hover:text-slate-800",
  accordionActive: "font-medium text-violet-900",
  accordionLine: "border-violet-200",
  footerHover: "hover:bg-violet-100",
};

const SUB_DISTRIBUTOR_THEME: Theme = {
  title: "Sub-distributor",
  crumbBar: "border-amber-200 bg-amber-100 text-amber-900",
  sidebar: "border-amber-200 bg-amber-50",
  active: "bg-amber-200 font-medium text-amber-900",
  idle: "text-slate-600 hover:bg-amber-100 hover:text-slate-800",
  accordionActive: "font-medium text-amber-900",
  accordionLine: "border-amber-200",
  footerHover: "hover:bg-amber-100",
};

const THEMES: Record<DashRole, Theme> = {
  admin: ADMIN_THEME,
  distributor: DISTRIBUTOR_THEME,
  sub_distributor: SUB_DISTRIBUTOR_THEME,
  vendor: VENDOR_THEME,
};

/** The page's path inside the dashboard ("/jhon-6dd9/users/123" → "users/123"). */
function innerPath(pathname: string, base: string): string {
  return pathname.slice(base.length).replace(/^\/+|\/+$/g, "");
}

/** The nav entry a dashboard path belongs to ("users/123" → Players). */
function itemFor(inner: string): NavItem | undefined {
  if (inner === "") return NAV[0];
  return NAV.find((item) => item.path && (inner === item.path || inner.startsWith(`${item.path}/`)));
}

/** Dashboard → Profile: every Super Admin and Vendor has it (no permission needed). */
const PROFILE_PATH = "profile";

function currentSectionLabel(inner: string, role: DashRole): string {
  if (inner === PROFILE_PATH) return "Profile";
  const net = NETWORK_MENU.find((item) => item.roles.includes(role) && inner.startsWith(item.path));
  if (net) return `Network / ${net.label}`;
  const sub = VENDOR_MENU.find((item) => inner.startsWith(item.path));
  if (sub) return `Vendor / ${sub.label}`;
  const match = itemFor(inner);
  if (match?.group) return `${GAME_GROUPS[match.group].label} / ${match.label}`;
  return match?.label ?? "Overview";
}

/** A sidebar accordion: a header that opens / closes its submenu. It opens by itself while one of
 * its pages is shown. With the sidebar collapsed (icons only) it's just its icon: a click widens the
 * sidebar and opens the submenu. */
function SidebarAccordion({
  id,
  label,
  icon: Icon,
  inside,
  theme,
  collapsed,
  onExpandSidebar,
  children,
}: {
  id: string;
  label: string;
  icon: LucideIcon;
  /** One of its pages is the current page. */
  inside: boolean;
  theme: Theme;
  /** The sidebar shows icons only. */
  collapsed: boolean;
  onExpandSidebar: () => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(inside);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);

  if (collapsed) {
    return (
      <button
        type="button"
        title={label}
        aria-label={label}
        onClick={() => {
          setOpen(true);
          onExpandSidebar();
        }}
        className={`mx-auto flex h-9 w-10 items-center justify-center rounded-lg ${inside ? theme.active : theme.idle}`}
      >
        <Icon size={18} />
      </button>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={id}
        className={`flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-sm ${inside ? theme.accordionActive : theme.idle}`}
      >
        <Icon size={16} className="flex-shrink-0" />
        <span className="flex-1 truncate">{label}</span>
        <ChevronDown size={15} className={`flex-shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={id} className={`ml-4 mt-0.5 flex flex-col gap-0.5 border-l pl-2 ${theme.accordionLine}`}>
          {children}
        </div>
      )}
    </div>
  );
}

/** Desktop = 1024px and wider (Tailwind's `lg`): the sidebar sits beside the page. Narrower (tablet,
 * phone): it starts as icons only and opens over the page. */
const DESKTOP_QUERY = "(min-width: 1024px)";
/** The desktop choice (open / icons only) is remembered in this browser. */
const SIDEBAR_KEY = "texas-dashboard-sidebar";

function readDesktopPref(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) !== "collapsed";
  } catch {
    return true;
  }
}

function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(() => typeof window !== "undefined" && window.matchMedia(DESKTOP_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => setDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return desktop;
}

function GameThumbs({ games }: { games: string[] }) {
  return (
    <span className="flex flex-shrink-0 -space-x-1.5">
      {games.map((slug) => (
        <img key={slug} src={GAME_THUMBNAILS[slug]} alt="" className="h-6 w-6 rounded-md border border-white bg-slate-800 object-cover" />
      ))}
    </span>
  );
}

/** Shown in place of a page the Vendor wasn't given. */
function NoAccess({ hasAny }: { hasAny: boolean }) {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <Lock className="mx-auto mb-3 text-slate-400" size={32} />
      <h1 className="text-lg font-semibold text-slate-800">{hasAny ? "No access to this page" : "No access yet"}</h1>
      <p className="mt-1 text-sm text-slate-500">
        {hasAny
          ? "This page isn't part of your dashboard. Pick one from the menu on the left."
          : "Your account hasn't been given any dashboard features yet. Please contact the administrator."}
      </p>
    </div>
  );
}

export function AdminLayout() {
  const { user, logoutWithSpinner } = useAuth();
  const location = useLocation();
  const role: DashRole =
    user?.role === "vendor" || user?.role === "distributor" || user?.role === "sub_distributor" ? user.role : "admin";
  const isAdmin = role === "admin";
  const isVendor = role === "vendor";
  const isPartner = role === "distributor" || role === "sub_distributor";
  // The balance to give — vendors, distributors and sub-distributors (given by the account above).
  const { info: myBalance } = useMyVendorBalance(isVendor || isPartner);
  const [balanceOpen, setBalanceOpen] = useState(false);
  // everyone's own address: /<first 4 of the username>-<last 4 of the id> (admin/vendorPath.ts)
  const base = user ? vendorBase(user) : "/admin";
  const theme = THEMES[role];
  const permissions = user?.permissions ?? [];
  const networkMenu = NETWORK_MENU.filter((m) => m.roles.includes(role));

  const dashboard = useMemo<Dashboard>(
    () => ({
      base,
      role,
      isAdmin,
      isPartner,
      isVendor,
      can: (...perms: string[]) => isAdmin || perms.some((p) => permissions.includes(p)),
    }),
    [base, role, isAdmin, isPartner, isVendor, permissions]
  );

  // ---- sidebar drawer: open (icons + names) or collapsed (icons only) ----
  const isDesktop = useIsDesktop();
  const [sidebarOpen, setSidebarOpen] = useState(() => isDesktop && readDesktopPref());
  // crossing the desktop breakpoint: desktop → the remembered choice; tablet / phone → icons only
  useEffect(() => {
    setSidebarOpen(isDesktop && readDesktopPref());
  }, [isDesktop]);
  const toggleSidebar = (next: boolean) => {
    setSidebarOpen(next);
    if (isDesktop) {
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? "open" : "collapsed");
      } catch {
        /* storage blocked — just not remembered */
      }
    }
  };
  // tablet / phone: the open menu floats over the page — it closes after picking a page, or on Esc
  const overlay = !isDesktop && sidebarOpen;
  useEffect(() => {
    if (!isDesktop) setSidebarOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay]);
  const collapsed = !sidebarOpen;

  const allowed = (perm: string) => perm === ALL_STAFF || dashboard.can(perm);
  const visible = NAV.filter((item) => allowed(item.perm));
  const inner = innerPath(location.pathname, base);
  const current = itemFor(inner);
  const href = (path: string) => (path ? `${base}/${path}` : base);
  const navClass = ({ isActive }: { isActive: boolean }) =>
    collapsed
      ? `mx-auto flex h-9 w-10 items-center justify-center rounded-lg ${isActive ? theme.active : theme.idle}`
      : `flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm ${isActive ? theme.active : theme.idle}`;

  // Anyone below the Super Admin may only open the pages it was given (its own Profile always; the
  // Network pages its role has; the admin's Vendor pages never — partners have their own Vendors).
  const networkPage = networkMenu.some((m) => inner === m.path || inner.startsWith(`${m.path}/`));
  const vendorBlocked =
    !isAdmin &&
    inner !== PROFILE_PATH &&
    !networkPage &&
    (inner.startsWith("vendors") || inner.startsWith("network") || !current || !allowed(current.perm));
  // Without the Overview: the first allowed page instead.
  if (!isAdmin && inner === "" && !dashboard.can("overview.view")) {
    const first = visible[0]?.path ?? networkMenu[0]?.path;
    if (first) return <Navigate to={href(first)} replace />;
  }

  const networkAccordion =
    networkMenu.length > 0 ? (
      <SidebarAccordion
        key="network-accordion"
        id="dashboard-network-menu"
        label="Network"
        icon={Network}
        inside={networkPage}
        theme={theme}
        collapsed={collapsed}
        onExpandSidebar={() => toggleSidebar(true)}
      >
        {networkMenu.map((m) => (
          <NavLink key={m.path} to={href(m.path)} className={navClass}>
            <m.icon size={15} className="flex-shrink-0" />
            <span className="truncate">{m.label}</span>
          </NavLink>
        ))}
      </SidebarAccordion>
    ) : null;

  return (
    <DashboardContext.Provider value={dashboard}>
      {/* one live connection for every dashboard page (liveEvents.tsx) */}
      {/* keyed by the account: logging in as someone else opens a new stream with THEIR scope (a
       * Vendor must never keep receiving the previous account's events) */}
      <LiveEventsProvider key={user?.id ?? "signed-out"}>
      <div className="flex h-[calc(100vh-56px)] flex-col bg-slate-100">
        <div className={`flex flex-shrink-0 items-center justify-between gap-2 border-b px-4 py-2 text-sm font-medium sm:px-6 ${theme.crumbBar}`}>
          <span>
            {theme.title} / {currentSectionLabel(inner, role)}
          </span>
          {isVendor && (
            <span className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBalanceOpen(true)}
                title="The money you can give your players — click for the history"
                className="rounded-full border border-emerald-600 bg-white px-2.5 py-0.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
              >
                Balance to give: {myBalance ? formatBalance(myBalance.vendorBalance) : "…"}
              </button>
              <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">Vendor dashboard</span>
            </span>
          )}
          {isPartner && (
            <span className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBalanceOpen(true)}
                title="The money you can give the accounts under you — click for the history"
                className="rounded-full border border-emerald-600 bg-white px-2.5 py-0.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
              >
                Balance to give: {myBalance ? formatBalance(myBalance.vendorBalance) : "…"}
              </button>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold text-white ${role === "distributor" ? "bg-violet-600" : "bg-amber-600"}`}>
                {theme.title} dashboard
              </span>
            </span>
          )}
          {(isVendor || isPartner) && balanceOpen && myBalance && <VendorBalanceModal own={myBalance} onClose={() => setBalanceOpen(false)} />}
        </div>

        <div className="relative flex flex-1 overflow-hidden">
          {/* tablet / phone with the menu open: the icon strip keeps its place, the menu floats over
              the page, and a tap on the dimmed page closes it */}
          {overlay && (
            <>
              <div className="w-16 flex-shrink-0" aria-hidden="true" />
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setSidebarOpen(false)}
                className="absolute inset-0 z-30 bg-slate-900/40 backdrop-blur-[1px]"
              />
            </>
          )}

          <aside
            aria-label="Dashboard menu"
            className={`flex flex-shrink-0 flex-col border-r transition-[width] duration-200 ease-out ${theme.sidebar} ${
              sidebarOpen ? "w-60" : "w-16"
            } ${overlay ? "absolute inset-y-0 left-0 z-40 shadow-2xl" : "relative"}`}
          >
            {/* the drawer button */}
            <div className={`flex flex-shrink-0 items-center border-b px-3 py-2 ${theme.accordionLine} ${collapsed ? "justify-center" : "justify-between"}`}>
              {!collapsed && <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">Menu</span>}
              <button
                type="button"
                onClick={() => toggleSidebar(!sidebarOpen)}
                aria-expanded={sidebarOpen}
                aria-label={sidebarOpen ? "Collapse menu" : "Expand menu"}
                title={sidebarOpen ? "Collapse menu" : "Expand menu"}
                className={`flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 ${theme.footerHover}`}
              >
                {sidebarOpen ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
              </button>
            </div>

            <nav className={`flex flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden py-3 ${collapsed ? "px-1" : "px-3"}`}>
              {visible.length === 0 && networkAccordion}
              {visible.flatMap(({ path, label, icon: Icon, end, group }, index) => {
                // game pages live in their group's accordion, shown where its first one was
                if (group) {
                  const games = visible.filter((item) => item.group === group);
                  return path === games[0]?.path
                    ? [
                        <SidebarAccordion
                          key={`${group}-accordion`}
                          id={`admin-${group}-menu`}
                          label={GAME_GROUPS[group].label}
                          icon={GAME_GROUPS[group].icon}
                          inside={current?.group === group}
                          theme={theme}
                          collapsed={collapsed}
                          onExpandSidebar={() => toggleSidebar(true)}
                        >
                          {games.map((g) => (
                            <NavLink key={g.path} to={href(g.path)} className={navClass}>
                              <GameThumbs games={g.games!} />
                              <span className="truncate">{g.label}</span>
                            </NavLink>
                          ))}
                        </SidebarAccordion>,
                      ]
                    : [];
                }
                return [
                  <NavLink
                    key={path || "overview"}
                    to={href(path)}
                    end={end}
                    className={navClass}
                    title={collapsed ? label : undefined}
                    aria-label={collapsed ? label : undefined}
                  >
                    <Icon size={collapsed ? 18 : 16} className="flex-shrink-0" />
                    {!collapsed && <span className="truncate">{label}</span>}
                  </NavLink>,
                  // the Network accordion (the staff tree) right after the first entry
                  ...(index === 0 && networkAccordion ? [networkAccordion] : []),
                  // the Vendor accordion (admin only) sits right after "Players"
                  ...(path === "users" && isAdmin
                    ? [
                        <SidebarAccordion
                          key="vendor-accordion"
                          id="admin-vendor-menu"
                          label="Vendor"
                          icon={Store}
                          inside={inner.startsWith("vendors")}
                          theme={theme}
                          collapsed={collapsed}
                          onExpandSidebar={() => toggleSidebar(true)}
                        >
                          {VENDOR_MENU.map((m) => (
                            <NavLink key={m.path} to={href(m.path)} className={navClass}>
                              <m.icon size={15} className="flex-shrink-0" />
                              <span className="truncate">{m.label}</span>
                            </NavLink>
                          ))}
                        </SidebarAccordion>,
                      ]
                    : []),
                ];
              })}
              {visible.length === 0 && !networkAccordion && !collapsed && <p className="px-3 py-2 text-xs text-slate-500">No dashboard features yet.</p>}
            </nav>

            <div className={`flex flex-shrink-0 flex-col gap-0.5 border-t py-3 ${theme.accordionLine} ${collapsed ? "items-center px-1" : "px-3"}`}>
              {/* the Super Admin and Vendors both get it (the lobby's avatar brings them back here) */}
              <Link
                to="/"
                title={collapsed ? "Back to lobby" : undefined}
                aria-label={collapsed ? "Back to lobby" : undefined}
                className={`flex items-center gap-2 rounded-lg text-sm text-slate-600 hover:text-slate-800 ${theme.footerHover} ${
                  collapsed ? "h-9 w-10 justify-center" : "px-3 py-1.5"
                }`}
              >
                <ArrowLeft size={collapsed ? 18 : 16} className="flex-shrink-0" />
                {!collapsed && "Back to lobby"}
              </Link>
              {!collapsed && (
                <div className="truncate px-3 py-1 text-xs text-slate-500">
                  {user?.username}
                  {!isAdmin && <span className="ml-1 text-slate-600">({theme.title.toLowerCase()})</span>}
                </div>
              )}
              {/* the account's own Profile page — its picture (or first letter) as the icon */}
              <NavLink
                to={href(PROFILE_PATH)}
                title={collapsed ? `Profile — ${user?.username ?? ""}` : undefined}
                aria-label={collapsed ? "Profile" : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-2 rounded-lg text-sm ${isActive ? theme.active : `text-slate-600 hover:text-slate-800 ${theme.footerHover}`} ${
                    collapsed ? "h-9 w-10 justify-center" : "px-3 py-1.5"
                  }`
                }
              >
                {user?.avatarUrl ? (
                  <img src={user.avatarUrl} alt="" className="h-6 w-6 flex-shrink-0 rounded-full object-cover" />
                ) : (
                  <UserCircle size={collapsed ? 20 : 18} className="flex-shrink-0" />
                )}
                {!collapsed && "Profile"}
              </NavLink>
              <button
                onClick={logoutWithSpinner}
                title={collapsed ? "Log out" : undefined}
                aria-label={collapsed ? "Log out" : undefined}
                className={`flex items-center gap-2 rounded-lg text-left text-sm text-slate-600 hover:text-slate-800 ${theme.footerHover} ${
                  collapsed ? "h-9 w-10 justify-center" : "px-3 py-1.5"
                }`}
              >
                <LogOut size={collapsed ? 18 : 16} className="flex-shrink-0" />
                {!collapsed && "Log out"}
              </button>
            </div>
          </aside>

          <main className="admin-tables min-w-0 flex-1 overflow-y-auto overflow-x-auto p-4 sm:p-6">
            {vendorBlocked ? <NoAccess hasAny={visible.length > 0} /> : <Outlet />}
          </main>
        </div>
      </div>
      </LiveEventsProvider>
    </DashboardContext.Provider>
  );
}
