import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { NavLink, Navigate, Outlet, Link, useLocation, useNavigate } from "react-router-dom";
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
  UserCircle,
  UserRound,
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
  Coins,
  Search,
  House,
  Menu,
  X,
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
  // one vendor: hold, stages held / released, players vs. their deposit — the Super Admin, or an
  // account the Super Admin gave it (only its own vendor(s); the server checks the same)
  { path: "hold-report", label: "Hold Report", icon: ChartColumn, perm: "hold_report.view" },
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
  { path: "milky-moolah-rtp", label: "Milky Moolah RTP", icon: Gauge, games: ["milky-moolah"], group: "slots", perm: "game_rtp.manage" },
  { path: "luck-shamrock-rtp", label: "Luck Shamrock RTP", icon: Gauge, games: ["luck-shamrock"], group: "slots", perm: "game_rtp.manage" },
  { path: "lucky-777-rtp", label: "Lucky 777 RTP", icon: Gauge, games: ["lucky-777"], group: "slots", perm: "game_rtp.manage" },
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

/**
 * The sidebar's sections, top to bottom. An entry is a NAV path, or one of the accordions:
 * "#network" (the staff tree), "#vendor" (the admin's Vendor menu), "#slots" / "#keno" (the game
 * RTP pages). Each section shows only the pages this account may open, and is left out when it has
 * none. A page missing here is added to the last section (never lost).
 */
const SECTIONS: { title: string; entries: string[] }[] = [
  { title: "Overview", entries: [""] },
  { title: "Operations", entries: ["#network", "earnings", "game-hold", "house-tester", "hold-report", "vendor-earnings"] },
  { title: "Management", entries: ["users", "#vendor", "announcements"] },
  { title: "Finance and reports", entries: ["transactions", "withdrawals", "jackpot-records", "balance-report", "reward", "jackpot"] },
  {
    title: "Games",
    entries: ["games-on-off", "lobby-games", "rtp", "general-rtp", "#slots", "#keno", "tiger-strike", "live-feed"],
  },
];

/** Each dashboard's colour: the active menu item and the "… dashboard" badge. */
interface RoleStyle {
  title: string;
  active: string;
  badge: string;
}

const ROLE_STYLES: Record<DashRole, RoleStyle> = {
  admin: {
    title: "Admin",
    active: "bg-gradient-to-r from-sky-500 to-indigo-600 text-white shadow-lg shadow-sky-950/40",
    badge: "bg-sky-600",
  },
  distributor: {
    title: "Distributor",
    active: "bg-gradient-to-r from-violet-500 to-purple-600 text-white shadow-lg shadow-violet-950/40",
    badge: "bg-violet-600",
  },
  sub_distributor: {
    title: "Sub-distributor",
    active: "bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-lg shadow-amber-950/40",
    badge: "bg-amber-600",
  },
  vendor: {
    title: "Vendor",
    active: "bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-lg shadow-emerald-950/40",
    badge: "bg-emerald-600",
  },
};

/** A menu item that isn't the current page. */
const IDLE = "text-slate-200 hover:bg-white/10 hover:text-white";
/** The navy sidebar (and the phone / tablet top bar). */
/** The dashboard's brand: "SHAMROCK SPIN" in bold capitals with a gold gradient. */
const GOLD_WORDMARK =
  "truncate whitespace-nowrap bg-gradient-to-b from-[#fff3b0] via-[#f5c542] to-[#c8891a] bg-clip-text font-extrabold tracking-[0.06em] text-transparent drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)]";

const SIDEBAR_BG = "bg-gradient-to-b from-[#0e2546] via-[#0b1f3c] to-[#091a33]";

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
 * its pages is shown. */
function SidebarAccordion({
  id,
  label,
  icon: Icon,
  inside,
  children,
}: {
  id: string;
  label: string;
  icon: LucideIcon;
  /** One of its pages is the current page. */
  inside: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(inside);
  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={id}
        className={`flex w-full items-center gap-3 rounded-lg px-3 py-[7px] text-left text-[14px] font-medium transition ${
          inside ? "text-white" : IDLE
        }`}
      >
        <Icon size={18} className="flex-shrink-0" />
        <span className="flex-1 truncate">{label}</span>
        <ChevronDown size={16} className={`flex-shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={id} className="ml-5 mt-0.5 flex flex-col gap-0.5 border-l border-white/15 pl-2">
          {children}
        </div>
      )}
    </div>
  );
}

/** Desktop = 1024px and wider (Tailwind's `lg`): the sidebar sits beside the page. Narrower (tablet,
 * phone): a navy top bar with a menu button, and the sidebar slides in over the page. */
const DESKTOP_QUERY = "(min-width: 1024px)";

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

/** One page the search can open. */
interface SearchPage {
  label: string;
  /** Where it sits in the menu (shown under the name). */
  section: string;
  to: string;
}

/** The top bar's search: finds a dashboard page by name and opens it. Ctrl+K (⌘K) jumps here. */
function DashboardSearch({ pages, hotkey, dark, className = "" }: { pages: SearchPage[]; hotkey?: boolean; dark?: boolean; className?: string }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hotkey) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hotkey]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const term = query.trim().toLowerCase();
  const results = (term ? pages.filter((p) => `${p.label} ${p.section}`.toLowerCase().includes(term)) : pages).slice(0, 8);
  useEffect(() => setSelected(0), [term]);

  const go = (page: SearchPage | undefined) => {
    if (!page) return;
    navigate(page.to);
    setQuery("");
    setOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      <div
        className={`flex items-center gap-2.5 rounded-full border px-3.5 py-2 transition focus-within:ring-2 ${
          dark
            ? "border-white/15 bg-white/5 text-slate-300 focus-within:ring-sky-500/50"
            : "border-slate-200 bg-white text-slate-500 shadow-sm focus-within:border-sky-300 focus-within:ring-sky-100"
        }`}
      >
        <Search size={18} className="flex-shrink-0" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSelected((s) => Math.min(s + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSelected((s) => Math.max(s - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              go(results[selected]);
            } else if (e.key === "Escape") {
              setOpen(false);
              inputRef.current?.blur();
            }
          }}
          placeholder="Search..."
          aria-label="Search dashboard pages"
          className={`min-w-0 flex-1 bg-transparent text-sm outline-none [&::-webkit-search-cancel-button]:hidden ${
            dark ? "text-white placeholder:text-slate-400" : "text-slate-800 placeholder:text-slate-500"
          }`}
        />
        {hotkey && (
          <kbd className={`flex-shrink-0 rounded-md border px-1.5 py-0.5 font-plex text-[11px] font-medium ${dark ? "border-white/20 bg-white/10 text-slate-300" : "border-slate-200 bg-slate-50 text-slate-500"}`}>
            Ctrl K
          </kbd>
        )}
      </div>
      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-slate-800 shadow-xl">
          {results.length === 0 ? (
            <div className="px-4 py-3 text-sm text-slate-500">No page matches “{query.trim()}”.</div>
          ) : (
            results.map((p, i) => (
              <button
                key={p.to}
                type="button"
                onMouseEnter={() => setSelected(i)}
                onClick={() => go(p)}
                className={`flex w-full flex-col items-start px-4 py-2 text-left ${i === selected ? "bg-sky-50" : ""}`}
              >
                <span className="text-sm font-medium">{p.label}</span>
                <span className="text-[11px] uppercase tracking-wide text-slate-400">{p.section}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

/** The account button (picture + "Admin") and its menu: Profile, Back to lobby, Sign out. */
function AccountMenu({
  avatarUrl,
  username,
  title,
  profileHref,
  onLogout,
  dark,
}: {
  avatarUrl?: string | null;
  username: string;
  title: string;
  profileHref: string;
  onLogout: () => void;
  dark?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = "flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50";
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex items-center gap-2 rounded-full py-1 pl-1 pr-2 text-sm font-semibold transition ${
          dark ? "text-white hover:bg-white/10" : "text-slate-800 hover:bg-slate-100"
        }`}
      >
        {avatarUrl ? (
          <img src={avatarUrl} alt="" className="h-9 w-9 rounded-full object-cover" />
        ) : (
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-b from-slate-200 to-slate-300 text-slate-500">
            <UserRound size={20} />
          </span>
        )}
        <span className="max-w-[9rem] truncate">{title}</span>
        <ChevronDown size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-xl">
          <div className="border-b border-slate-100 px-4 py-2.5">
            <div className="truncate text-sm font-semibold text-slate-800">{username}</div>
            <div className="text-xs text-slate-500">{title} account</div>
          </div>
          <Link role="menuitem" to={profileHref} className={item}>
            <UserCircle size={16} /> Profile
          </Link>
          <Link role="menuitem" to="/" className={item}>
            <ArrowLeft size={16} /> Back to lobby
          </Link>
          <button role="menuitem" type="button" onClick={onLogout} className={`${item} text-rose-600`}>
            <LogOut size={16} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** The gold coin balance pill. Clickable (a vendor / distributor: its balance history). */
function BalancePill({ value, title, onClick, dark }: { value: string; title: string; onClick?: () => void; dark?: boolean }) {
  const cls = `flex flex-shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold text-amber-400 sm:px-3.5 ${
    dark ? "bg-black/30 ring-1 ring-amber-400/25" : "bg-[#0b1a33] shadow-sm"
  }`;
  const body = (
    <>
      <Coins size={16} className="flex-shrink-0" />
      <span className="tabular-nums">{value}</span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} title={title} className={`${cls} hover:brightness-125`}>
      {body}
    </button>
  ) : (
    <span title={title} className={cls}>
      {body}
    </span>
  );
}

function GameThumbs({ games }: { games: string[] }) {
  return (
    <span className="flex flex-shrink-0 -space-x-1.5">
      {games.map((slug) => (
        <img key={slug} src={GAME_THUMBNAILS[slug]} alt="" className="h-6 w-6 rounded-md border border-[#0d2342] bg-slate-800 object-cover" />
      ))}
    </span>
  );
}

/** Shown in place of a page the Vendor wasn't given. */
function NoAccess({ hasAny }: { hasAny: boolean }) {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-lg border border-slate-200 bg-white p-8 text-center shadow-sm">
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
  const style = ROLE_STYLES[role];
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

  // IBM Plex Sans (self-hosted, src/fonts.css) for the whole dashboard — also on <body> while it is
  // open, so popups added outside this layout (SweetAlert dialogs, modals) use it too
  useEffect(() => {
    document.body.classList.add("font-plex");
    return () => document.body.classList.remove("font-plex");
  }, []);

  // ---- desktop: the sidebar beside the page; tablet / phone: a drawer over the page ----
  const isDesktop = useIsDesktop();
  const [drawerOpen, setDrawerOpen] = useState(false);
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname, isDesktop]);
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const allowed = (perm: string) => perm === ALL_STAFF || dashboard.can(perm);
  const visible = NAV.filter((item) => allowed(item.perm));
  const inner = innerPath(location.pathname, base);
  const current = itemFor(inner);
  const href = (path: string) => (path ? `${base}/${path}` : base);
  const navClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-lg px-3 py-[7px] text-[14px] font-medium transition ${isActive ? style.active : IDLE}`;
  const subNavClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] transition ${isActive ? style.active : IDLE}`;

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

  /** One sidebar entry: a page link, or an accordion (null when this account has none of it). */
  const renderEntry = (entry: string): ReactNode => {
    if (entry === "#network") {
      if (networkMenu.length === 0) return null;
      return (
        <SidebarAccordion key={entry} id="dashboard-network-menu" label="Network" icon={Network} inside={networkPage}>
          {networkMenu.map((m) => (
            <NavLink key={m.path} to={href(m.path)} className={subNavClass}>
              <m.icon size={15} className="flex-shrink-0" />
              <span className="truncate">{m.label}</span>
            </NavLink>
          ))}
        </SidebarAccordion>
      );
    }
    if (entry === "#vendor") {
      if (!isAdmin) return null;
      return (
        <SidebarAccordion key={entry} id="admin-vendor-menu" label="Vendor" icon={Store} inside={inner.startsWith("vendors")}>
          {VENDOR_MENU.map((m) => (
            <NavLink key={m.path} to={href(m.path)} className={subNavClass}>
              <m.icon size={15} className="flex-shrink-0" />
              <span className="truncate">{m.label}</span>
            </NavLink>
          ))}
        </SidebarAccordion>
      );
    }
    if (entry === "#slots" || entry === "#keno") {
      const group = entry.slice(1) as GameGroup;
      const games = visible.filter((item) => item.group === group);
      if (games.length === 0) return null;
      return (
        <SidebarAccordion
          key={entry}
          id={`admin-${group}-menu`}
          label={GAME_GROUPS[group].label}
          icon={GAME_GROUPS[group].icon}
          inside={current?.group === group}
        >
          {games.map((g) => (
            <NavLink key={g.path} to={href(g.path)} className={subNavClass}>
              <GameThumbs games={g.games!} />
              <span className="truncate">{g.label}</span>
            </NavLink>
          ))}
        </SidebarAccordion>
      );
    }
    const item = visible.find((i) => !i.group && i.path === entry);
    if (!item) return null;
    return (
      <NavLink key={item.path || "overview"} to={href(item.path)} end={item.end} className={navClass}>
        <item.icon size={18} className="flex-shrink-0" />
        <span className="truncate">{item.label}</span>
      </NavLink>
    );
  };

  // a page not listed in SECTIONS still shows (at the end of the last section)
  const placed = new Set(SECTIONS.flatMap((s) => s.entries));
  const extra = visible.filter((i) => !i.group && !placed.has(i.path)).map((i) => i.path);
  const sections = SECTIONS.map((s, i) => ({
    title: s.title,
    items: [...s.entries, ...(i === SECTIONS.length - 1 ? extra : [])].map(renderEntry).filter(Boolean),
  })).filter((s) => s.items.length > 0);

  // every page the search can open
  const searchPages: SearchPage[] = [
    ...visible.map((i) => ({
      label: i.label,
      section: i.group ? GAME_GROUPS[i.group].label : SECTIONS.find((s) => s.entries.includes(i.path))?.title ?? "Games",
      to: href(i.path),
    })),
    ...networkMenu.map((m) => ({ label: m.label, section: "Network", to: href(m.path) })),
    ...(isAdmin ? VENDOR_MENU.map((m) => ({ label: m.label, section: "Vendor", to: href(m.path) })) : []),
    { label: "Profile", section: "Account", to: href(PROFILE_PATH) },
  ].filter((p, i, all) => all.findIndex((q) => q.to === p.to) === i);

  const sectionLabel = currentSectionLabel(inner, role);
  // the Super Admin: its own coin balance; everyone else: the balance it can give (click: history)
  const balance =
    isVendor || isPartner
      ? {
          value: myBalance ? formatBalance(myBalance.vendorBalance) : "…",
          title: "Balance to give — click for the history",
          onClick: () => setBalanceOpen(true),
        }
      : { value: (user?.balance ?? 0).toFixed(2), title: "Your balance" };
  // the Super Admin: the logo opens the lobby in a new tab, so the dashboard stays open
  const logoTarget = isAdmin ? { target: "_blank", rel: "noopener noreferrer" } : {};
  const roleBadge = !isAdmin && (
    <span className={`hidden flex-shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold text-white sm:inline ${style.badge}`}>
      {style.title} dashboard
    </span>
  );
  const footerLink = `flex items-center gap-3 rounded-lg px-3 py-2 text-[15px] font-medium transition ${IDLE}`;

  const sidebar = (
    <aside
      aria-label="Dashboard menu"
      aria-hidden={!isDesktop && !drawerOpen ? true : undefined}
      className={`flex flex-col text-white ${SIDEBAR_BG} ${
        isDesktop
          ? "w-[236px] flex-shrink-0 overflow-hidden border-r border-white/10"
          : `fixed inset-y-0 left-0 z-50 w-[272px] max-w-[85vw] shadow-2xl transition-[transform,visibility] duration-200 ease-out ${
              drawerOpen ? "visible translate-x-0" : "invisible -translate-x-full"
            }`
      }`}
    >
      <div className={`flex flex-shrink-0 items-center justify-between gap-2 px-5 ${isDesktop ? "mb-2 h-16 border-b border-white/10" : "pb-3 pt-5"}`}>
        <Link to="/" {...logoTarget} aria-label="Shamrock Spin — home" className="flex min-w-0 items-center">
          <span className={`${GOLD_WORDMARK} text-[19px]`}>SHAMROCK SPIN</span>
        </Link>
        {!isDesktop && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close menu"
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X size={20} />
          </button>
        )}
      </div>

      {/* tablet / phone: the search lives in the menu */}
      {!isDesktop && (
        <div className="flex-shrink-0 px-4 pb-2">
          <DashboardSearch dark pages={searchPages} />
        </div>
      )}

      <nav className="flex flex-1 flex-col overflow-y-auto overflow-x-hidden px-3 pb-3 [scrollbar-color:rgba(255,255,255,0.18)_transparent] [scrollbar-width:thin]">
        {sections.map((s) => (
          <div key={s.title} className="mt-3 first:mt-1">
            <div className="mb-1.5 flex items-center gap-3 px-1.5">
              <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-white/95">{s.title}</span>
              <span className="h-px flex-1 bg-sky-500/60" />
            </div>
            <div className="flex flex-col gap-0.5">{s.items}</div>
          </div>
        ))}
        {sections.length === 0 && <p className="px-3 py-2 text-xs text-slate-400">No dashboard features yet.</p>}
      </nav>

      <div className="mx-3 flex flex-shrink-0 flex-col gap-0.5 border-t border-white/15 py-3">
        {/* the Super Admin and Vendors both get it (the lobby's avatar brings them back here) */}
        <Link to="/" className={footerLink}>
          <ArrowLeft size={19} className="flex-shrink-0" />
          Back to lobby
        </Link>
        {/* the account's own Profile page — its picture as the icon */}
        <NavLink to={href(PROFILE_PATH)} className={({ isActive }) => (isActive ? `${footerLink} ${style.active}` : footerLink)}>
          {user?.avatarUrl ? (
            <img src={user.avatarUrl} alt="" className="h-[19px] w-[19px] flex-shrink-0 rounded-full object-cover" />
          ) : (
            <UserCircle size={19} className="flex-shrink-0" />
          )}
          Profile
        </NavLink>
        <button type="button" onClick={logoutWithSpinner} className={`${footerLink} text-left`}>
          <LogOut size={19} className="flex-shrink-0" />
          Log out
        </button>
      </div>
    </aside>
  );

  const crumb = (
    <>
      <Link to={base} aria-label="Overview" className="flex-shrink-0 text-slate-300 hover:text-white">
        <House size={isDesktop ? 20 : 17} />
      </Link>
      <span className="min-w-0 truncate">
        {style.title} / {sectionLabel}
      </span>
      {roleBadge}
    </>
  );

  return (
    <DashboardContext.Provider value={dashboard}>
      {/* one live connection for every dashboard page (liveEvents.tsx) */}
      {/* keyed by the account: logging in as someone else opens a new stream with THEIR scope (a
       * Vendor must never keep receiving the previous account's events) */}
      <LiveEventsProvider key={user?.id ?? "signed-out"}>
        <div className="flex h-[100dvh] overflow-hidden bg-[#e9eef6] font-plex text-slate-800">
          {/* tablet / phone with the menu open: a tap on the dimmed page closes it */}
          {!isDesktop && drawerOpen && (
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setDrawerOpen(false)}
              className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px]"
            />
          )}
          {sidebar}

          <div className="flex min-w-0 flex-1 flex-col">
            {isDesktop ? (
              <header className="flex h-16 flex-shrink-0 items-center justify-between gap-4 border-b border-white/10 bg-[#0e2546] px-6 text-white shadow-md shadow-slate-900/10">
                <div className="flex min-w-0 items-center gap-3 text-[15px] font-semibold text-white">{crumb}</div>
                <div className="flex flex-shrink-0 items-center gap-3 xl:gap-4">
                  <DashboardSearch dark hotkey pages={searchPages} className="w-52 xl:w-64" />
                  <BalancePill dark {...balance} />
                  <AccountMenu
                    dark
                    avatarUrl={user?.avatarUrl}
                    username={user?.username ?? ""}
                    title={style.title}
                    profileHref={href(PROFILE_PATH)}
                    onLogout={logoutWithSpinner}
                  />
                  <span className="h-7 w-px bg-white/15" />
                  <button
                    type="button"
                    onClick={logoutWithSpinner}
                    className="flex items-center gap-2 rounded-lg px-2 py-1 text-[15px] font-semibold text-white hover:bg-white/10"
                  >
                    <LogOut size={19} />
                    Sign out
                  </button>
                </div>
              </header>
            ) : (
              <>
                <header className={`flex h-14 flex-shrink-0 items-center gap-1.5 px-2 text-white sm:px-4 ${SIDEBAR_BG}`}>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(true)}
                    aria-label="Open menu"
                    aria-expanded={drawerOpen}
                    className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg hover:bg-white/10"
                  >
                    <Menu size={22} />
                  </button>
                  <Link to="/" {...logoTarget} aria-label="Shamrock Spin — home" className="flex min-w-0 items-center">
                    <span className={`${GOLD_WORDMARK} text-[17px] sm:text-lg`}>SHAMROCK SPIN</span>
                  </Link>
                  <div className="ml-auto flex flex-shrink-0 items-center gap-2">
                    <BalancePill dark {...balance} />
                    {/* tablet: the account menu too (on a phone it's in the side menu) */}
                    <div className="hidden md:block">
                      <AccountMenu
                        dark
                        avatarUrl={user?.avatarUrl}
                        username={user?.username ?? ""}
                        title={style.title}
                        profileHref={href(PROFILE_PATH)}
                        onLogout={logoutWithSpinner}
                      />
                    </div>
                  </div>
                </header>
                <div className="flex flex-shrink-0 items-center gap-2.5 border-y border-white/10 bg-[#0b1f3c] px-4 py-2.5 text-[13px] font-semibold text-white sm:px-5">
                  {crumb}
                </div>
              </>
            )}

            <main className="admin-tables min-w-0 flex-1 overflow-y-auto overflow-x-auto p-2 sm:p-3 lg:p-4">
              {vendorBlocked ? <NoAccess hasAny={visible.length > 0} /> : <Outlet />}
            </main>
          </div>
        </div>
        {(isVendor || isPartner) && balanceOpen && myBalance && <VendorBalanceModal own={myBalance} onClose={() => setBalanceOpen(false)} />}
      </LiveEventsProvider>
    </DashboardContext.Provider>
  );
}
