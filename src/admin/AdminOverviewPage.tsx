import { ReactNode, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Users,
  Coins,
  Zap,
  TrendingUp,
  Wifi,
  Store,
  Wallet,
  PiggyBank,
  Banknote,
  Building,
  Radio,
  Megaphone,
  Sparkles,
  ClipboardList,
  Activity,
  ArrowRight,
  ChevronRight,
  ChartColumn,
  LucideIcon,
} from "lucide-react";
import { adminApi, AdminStats, EarningsResponse } from "./adminApi";
import { formatBalance, formatCount, formatRelativeTime } from "./format";
import { useLiveSpinFeed } from "./useLiveSpinFeed";
import { useLiveRefresh } from "./liveEvents";
import { useDashboard } from "./dashboardContext";
import { VendorBalanceModal, useMyVendorBalance } from "./vendorBalance";
import { InspectLockSwitch } from "./InspectLockSwitch";
import { MaintenancePanel } from "./MaintenancePanel";
import { HomeBackgroundPanel } from "./HomeBackgroundPanel";
import { ResetDataPanel } from "./ResetDataPanel";
import { useAuth } from "../context/AuthContext";
import { GAME_THUMBNAILS } from "../games/thumbnails";
import { slotGames } from "../games/registry";
import { Skel } from "./tableUi";

const gameName = (slug: string) => slotGames.find((g) => g.slug === slug)?.name ?? slug;

/** The admin's blue, a Vendor's dashboard emerald (the chart bars and the shortcuts). */
const THEMES = {
  admin: {
    bar: "from-blue-600 to-sky-400",
    ring: "hover:ring-sky-300",
    soft: "bg-sky-50 text-sky-700",
  },
  vendor: {
    bar: "from-emerald-600 to-emerald-400",
    ring: "hover:ring-emerald-300",
    soft: "bg-emerald-50 text-emerald-700",
  },
} as const;
type Theme = (typeof THEMES)[keyof typeof THEMES];

/** A KPI card's colour: its icon tile and its left edge. */
const ACCENTS = {
  sky: { icon: "from-sky-400 to-blue-600 shadow-blue-500/30", edge: "border-l-blue-500" },
  indigo: { icon: "from-sky-400 to-blue-600 shadow-blue-500/30", edge: "border-l-blue-500" },
  emerald: { icon: "from-emerald-400 to-green-600 shadow-emerald-500/30", edge: "border-l-emerald-500" },
  amber: { icon: "from-amber-400 to-orange-500 shadow-orange-500/30", edge: "border-l-orange-500" },
  rose: { icon: "from-rose-400 to-red-500 shadow-rose-500/30", edge: "border-l-rose-500" },
  violet: { icon: "from-violet-400 to-purple-600 shadow-violet-500/30", edge: "border-l-violet-500" },
} as const;

/** The cards' soft shadow. */
const CARD = "rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]";
/** A card's title bar: dark gray (the sidebar and the top bar stay navy). */
const NAVY_HEAD = "bg-gradient-to-r from-[#0b1f3c] via-[#132f58] to-[#1c4078] text-white";
/** An icon tile on a navy title bar. */
const NAVY_ICON = "bg-white/10 text-sky-300 ring-1 ring-white/10";

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** A KPI card: coloured left edge, gradient icon tile, big value and its label. Clickable when `to` /
 * `onClick` is given. */
function KpiCard({
  label,
  value,
  icon: Icon,
  accent,
  hint,
  showHint,
  to,
  onClick,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  accent: keyof typeof ACCENTS;
  hint?: ReactNode;
  /** Show the hint under the label (otherwise only as the tooltip). */
  showHint?: boolean;
  to?: string;
  onClick?: () => void;
}) {
  const a = ACCENTS[accent];
  const tip = typeof hint === "string" ? hint : undefined;
  const body = (
    <div
      title={tip}
      className={`flex h-full items-center gap-2.5 border-l-4 px-2.5 py-2 sm:px-3 sm:py-2.5 2xl:gap-3 2xl:px-4 ${CARD} ${a.edge}`}
    >
      <div
        className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-md sm:h-9 sm:w-9 2xl:h-10 2xl:w-10 ${a.icon}`}
      >
        <Icon className="h-4 w-4 sm:h-[18px] sm:w-[18px] 2xl:h-5 2xl:w-5" />
      </div>
      <div className="min-w-0">
        <div title={value === "…" ? undefined : value} className="truncate text-base font-extrabold leading-tight tracking-tight text-slate-900 sm:text-xl xl:text-lg 2xl:text-[22px]">
          {value === "…" ? <Skel className="w-20 sm:w-24" /> : value}
        </div>
        <div title={label} className="mt-0.5 truncate whitespace-nowrap text-[9.5px] font-semibold uppercase leading-tight text-slate-500 sm:text-[11px] sm:tracking-wide xl:text-[10px] xl:tracking-normal 2xl:text-[11px] 2xl:tracking-wide">
          {label}
        </div>
        {showHint && hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
      </div>
    </div>
  );
  const cls = "group block h-full rounded-xl text-left transition hover:-translate-y-0.5 hover:shadow-md";
  if (to)
    return (
      <Link to={to} className={cls}>
        {body}
      </Link>
    );
  if (onClick)
    return (
      <button type="button" onClick={onClick} className={cls}>
        {body}
      </button>
    );
  return body;
}

/** A round top for the chart's axis: 1, 2, 2.5 or 5 × a power of ten per step (5 steps). */
function chartTop(max: number): number {
  if (max <= 0) return 1;
  const raw = max / 5;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p * 5;
}

function tickLabel(v: number, top: number): string {
  if (top < 10) return v.toFixed(2);
  if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `${+(v / 1_000).toFixed(1)}K`;
  return v.toFixed(0);
}

/** the plot and its axis labels share this height */
const PLOT_H = "h-[150px] sm:h-[190px] xl:h-[170px] 2xl:h-[190px]";

/** Wagered per day over the last 7 days (bars), with paid out / net in each bar's tooltip. */
function WeekChart({ data, theme }: { data: EarningsResponse | null; theme: Theme }) {
  // the API only returns days that had spins: lay out all 7 so empty days show as gaps
  const days = useMemo(() => {
    const byDay = new Map<string, { wagered: number; paid: number; net: number; spins: number }>();
    for (const p of data?.series ?? []) {
      const key = new Date(p.bucket).toDateString();
      const d = byDay.get(key) ?? { wagered: 0, paid: 0, net: 0, spins: 0 };
      d.wagered += p.wagered;
      d.paid += p.totalWin;
      d.net += p.net;
      d.spins += p.spinCount;
      byDay.set(key, d);
    }
    return Array.from({ length: 7 }, (_, i) => {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - (6 - i));
      return { date, ...(byDay.get(date.toDateString()) ?? { wagered: 0, paid: 0, net: 0, spins: 0 }) };
    });
  }, [data]);
  const max = Math.max(...days.map((d) => d.wagered), 0);
  const top = chartTop(max);
  const ticks = [0, 1, 2, 3, 4, 5].map((i) => (top * i) / 5);
  const summary = data?.summary;
  const today = new Date().toDateString();

  return (
    <section className={`flex h-full flex-col overflow-hidden ${CARD}`}>
      <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5 sm:h-[60px] sm:flex-nowrap sm:px-4 sm:py-0 ${NAVY_HEAD}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${NAVY_ICON}`}>
            <ChartColumn size={19} />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-bold leading-tight text-white sm:text-lg">Wagered — last 7 days</h2>
            <p className="hidden truncate text-[13px] leading-tight text-slate-300 sm:block">Hover a day for paid out and net</p>
          </div>
        </div>
        <div className="flex w-full items-stretch justify-around gap-5 text-center sm:w-auto sm:justify-end sm:gap-6 sm:text-right">
          <div>
            <div className="text-[10px] font-medium uppercase leading-tight tracking-wide text-slate-300">Week wagered</div>
            <div className="text-base font-bold leading-tight text-white">{formatBalance(summary?.wagered ?? 0)}</div>
          </div>
          <span className="w-px bg-white/15" />
          <div>
            <div className="text-[10px] font-medium uppercase leading-tight tracking-wide text-slate-300">Week net</div>
            <div className={`text-base font-bold leading-tight ${(summary?.net ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
              {formatBalance(summary?.net ?? 0)}
            </div>
          </div>
        </div>
      </div>

      {!data ? (
        // loading: grey bars where the week's 7 days will draw
        // (the same boxes as the chart: value axis, plot, day labels, so the card keeps its height)
        <div aria-hidden className="m-3 flex flex-1 gap-2 sm:m-4 sm:gap-3">
          <div className={`flex w-8 flex-shrink-0 flex-col justify-between py-0.5 sm:w-11 ${PLOT_H}`}>
            {[0, 1, 2, 3].map((i) => (
              <Skel key={i} className="ml-auto w-6 text-[10px] sm:w-8 sm:text-[13px]" />
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className={`flex items-end gap-2 border-b border-l border-slate-200 px-1.5 sm:gap-4 sm:px-3 ${PLOT_H}`}>
              {[55, 75, 40, 85, 60, 70, 50].map((h, i) => (
                <div key={i} className="flex h-full flex-1 items-end justify-center">
                  <div className="w-full max-w-[40px] animate-pulse rounded-t-md bg-slate-200/90" style={{ height: `${h}%` }} />
                </div>
              ))}
            </div>
            <div className="mt-2 flex gap-2 px-1.5 sm:gap-4 sm:px-3">
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="flex flex-1 justify-center text-[10px] sm:text-[13px]">
                  <Skel className="w-full max-w-[44px]" />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="m-3 flex flex-1 gap-2 sm:m-4 sm:gap-3">
          {/* the value axis */}
          <div className={`relative w-8 flex-shrink-0 sm:w-11 ${PLOT_H}`}>
            {ticks.map((t, i) => (
              <span
                key={i}
                className="absolute right-0 translate-y-1/2 text-[10px] tabular-nums text-slate-600 sm:text-[13px]"
                style={{ bottom: `${i * 20}%` }}
              >
                {tickLabel(t, top)}
              </span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className={`relative border-b border-l border-slate-300 ${PLOT_H}`}>
              {/* recessive grid */}
              {ticks.slice(1).map((_, i) => (
                <div
                  key={i}
                  className="pointer-events-none absolute inset-x-0 border-t border-dashed border-slate-200"
                  style={{ bottom: `${(i + 1) * 20}%` }}
                />
              ))}
              <div className="absolute inset-0 flex items-end gap-2 px-1.5 sm:gap-4 sm:px-3">
                {days.map((d, i) => {
                  const pct = (d.wagered / top) * 100;
                  return (
                    <div key={d.date.toISOString()} className="group relative flex h-full flex-1 items-end justify-center">
                      <div
                        className={`w-full max-w-[40px] rounded-t-md bg-gradient-to-t transition-[filter] group-hover:brightness-110 ${theme.bar}`}
                        style={{ height: d.wagered > 0 ? `max(${pct}%, 4px)` : 0 }}
                      />
                      {/* tooltip: inside the chart (the card clips anything above it), at the top of the
                          day; the first / last days line it up with that edge so it never runs off the side */}
                      <div
                        className={`pointer-events-none absolute top-1 z-20 hidden w-44 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-xl group-hover:block ${
                          i < 2 ? "left-0" : i > 4 ? "right-0" : "left-1/2 -translate-x-1/2"
                        }`}
                      >
                        <div className="mb-1 font-semibold">{d.date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</div>
                        <div className="flex justify-between"><span className="text-slate-400">Wagered</span><span>{formatBalance(d.wagered)}</span></div>
                        <div className="flex justify-between"><span className="text-slate-400">Paid out</span><span>{formatBalance(d.paid)}</span></div>
                        <div className="flex justify-between"><span className="text-slate-400">Net</span><span className={d.net >= 0 ? "text-emerald-300" : "text-rose-300"}>{formatBalance(d.net)}</span></div>
                        <div className="flex justify-between"><span className="text-slate-400">Spins</span><span>{formatCount(d.spins)}</span></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            {/* the day axis */}
            <div className="mt-2 flex gap-2 px-1.5 sm:gap-4 sm:px-3">
              {days.map((d) => (
                <div
                  key={d.date.toISOString()}
                  className={`flex-1 whitespace-nowrap text-center text-[10px] sm:text-[13px] ${
                    d.date.toDateString() === today ? "font-bold text-slate-900" : "font-medium text-slate-700"
                  }`}
                >
                  {d.date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/** Shortcuts to the pages this dashboard can open. */
function QuickActions({ base, can }: { base: string; can: (...p: string[]) => boolean; theme: Theme }) {
  const items = [
    { to: "users", label: "Players", icon: Users, show: can("players.view") },
    // withdrawals: the Super Admin only for now (not distributors, sub-distributors or vendors)
    { to: "withdrawals", label: "Withdrawals", icon: Banknote, show: can("super_admin.only") },
    { to: "earnings", label: "Earnings", icon: TrendingUp, show: can("earnings.view") },
    { to: "transactions", label: "Transactions Report", icon: ClipboardList, show: can("transactions.view") },
    { to: "live-feed", label: "Live Feed", icon: Radio, show: can("live_feed.view") },
    { to: "announcements", label: "Announcements", icon: Megaphone, show: can("announcements.manage") },
  ].filter((i) => i.show);
  if (items.length === 0) return null;
  return (
    // phone: 2 a row; tablet: 3; wide desktop: all 6 in one row
    <div className="mt-2 grid grid-cols-2 gap-2 sm:mt-3 sm:gap-3 md:grid-cols-3 xl:grid-cols-6">
      {items.map(({ to, label, icon: Icon }) => (
        <Link
          key={to}
          to={`${base}/${to}`}
          className="group flex min-h-[48px] items-center gap-2 rounded-xl border-2 border-slate-300/70 bg-white px-2 py-1.5 shadow-[0_6px_16px_rgba(15,23,42,0.08)] transition hover:-translate-y-0.5 hover:border-transparent hover:shadow-md hover:[background:linear-gradient(to_right,#f2f8ff,#f6f7ff)_padding-box,linear-gradient(to_right,#0ea5e9,#4f46e5)_border-box] focus-visible:outline-none focus-visible:[background:linear-gradient(to_right,#f2f8ff,#f6f7ff)_padding-box,linear-gradient(to_right,#0ea5e9,#4f46e5)_border-box] sm:min-h-[56px] sm:gap-2.5 sm:px-3 xl:px-2.5 2xl:px-3"
        >
          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#13305a] to-[#0e2546] text-sky-300 shadow-sm sm:h-9 sm:w-9">
            <Icon className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
          </span>
          <span className="min-w-0 flex-1 text-[13px] font-semibold leading-tight text-slate-900 sm:text-[15px] xl:text-sm 2xl:text-[15px]">{label}</span>
          <ChevronRight size={16} className="flex-shrink-0 text-slate-500 transition group-hover:translate-x-0.5 group-hover:text-slate-800" />
        </Link>
      ))}
    </div>
  );
}

/** The latest spins, live (needs the live feed — a Vendor sees only its own players'). */
function RecentActivity({ base }: { base: string }) {
  const { spins, connected, loading } = useLiveSpinFeed();
  // the columns: user · game · bet · result · time (the table scrolls sideways on a phone)
  const cols = "grid grid-cols-[minmax(0,1.1fr)_minmax(0,1.8fr)_5.5rem_8.5rem_6.5rem] items-center gap-4 px-4 sm:px-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)_7rem_11rem_8rem]";
  return (
    <section className={`mt-2 overflow-hidden sm:mt-3 ${CARD}`}>
      <div className={`flex items-center justify-between gap-3 px-3 py-2.5 sm:h-[60px] sm:px-4 sm:py-0 ${NAVY_HEAD}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 ${NAVY_ICON}`}>
            <Activity className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
          </span>
          <h2 className="truncate text-base font-bold text-white sm:text-lg">Recent activity</h2>
          <span
            className={`flex flex-shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold sm:text-xs ${
              connected ? "bg-emerald-400/15 text-emerald-300 ring-1 ring-emerald-400/30" : "bg-white/10 text-slate-300"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? "animate-pulse bg-emerald-400" : "bg-slate-400"}`} />
            {connected ? "LIVE" : "connecting…"}
          </span>
        </div>
        <Link
          to={`${base}/live-feed`}
          className="flex flex-shrink-0 items-center gap-1.5 text-sm font-semibold text-sky-300 hover:text-white"
        >
          View all <ArrowRight size={16} />
        </Link>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[640px]">
          <div className={`${cols} border-b border-slate-200 bg-slate-100 py-2 text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]`}>
            <span>User</span>
            <span>Game</span>
            <span className="text-right">Bet</span>
            <span className="text-center">Result</span>
            <span>Time</span>
          </div>
          <div className="divide-y divide-slate-200/80">
            {spins.slice(0, 8).map((s, i) => {
              const name = s.username || s.userId;
              const thumb = GAME_THUMBNAILS[s.gameId];
              const won = s.winAmount > 0;
              return (
                <div key={s.id ?? i} className={`${cols} py-1.5 transition-colors hover:bg-sky-50/60 sm:py-[7px] ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#24476f] to-[#0c1f3b] text-[10px] font-bold uppercase text-white shadow-sm sm:h-8 sm:w-8 sm:text-[11px]">
                      {name.slice(0, 2)}
                    </span>
                    <span className="truncate text-sm font-medium text-slate-900 sm:text-base">{name}</span>
                  </div>
                  <div className="flex min-w-0 items-center gap-3">
                    {thumb ? (
                      <img src={thumb} alt="" className="h-7 w-7 flex-shrink-0 rounded-md object-cover shadow-sm sm:h-8 sm:w-8" />
                    ) : (
                      <span className="h-7 w-7 flex-shrink-0 rounded-md bg-slate-100 sm:h-8 sm:w-8" />
                    )}
                    <span className="truncate text-sm text-slate-800 sm:text-base">{gameName(s.gameId)}</span>
                  </div>
                  <div className="text-right text-sm font-bold tabular-nums text-slate-900 sm:text-base">{formatBalance(s.bet)}</div>
                  <div className="flex justify-center">
                    {won ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-0.5 text-xs font-semibold text-emerald-700 sm:px-3.5 sm:text-[13px]">
                        {s.tier && <Sparkles size={13} />}+{formatBalance(s.winAmount)}
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-3 py-0.5 text-xs text-slate-600 sm:px-3.5 sm:text-[13px]">No win</span>
                    )}
                  </div>
                  <span className="text-sm text-slate-500 sm:text-base">{formatRelativeTime(s.createdAt)}</span>
                </div>
              );
            })}
          </div>
          {loading && spins.length === 0 && (
            <div aria-hidden className="divide-y divide-slate-200/80">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className={`${cols} py-1.5 sm:py-[7px] ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="h-7 w-7 flex-shrink-0 animate-pulse rounded-full bg-slate-200/90 sm:h-8 sm:w-8" />
                    <Skel className={`text-sm sm:text-base ${i % 2 ? "w-16" : "w-24"}`} />
                  </div>
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="h-7 w-7 flex-shrink-0 animate-pulse rounded-md bg-slate-200/90 sm:h-8 sm:w-8" />
                    <Skel className={`text-sm sm:text-base ${i % 3 ? "w-28" : "w-36"}`} />
                  </div>
                  <div className="text-right">
                    <Skel className="w-14 text-sm sm:text-base" />
                  </div>
                  <div className="flex justify-center">
                    <Skel className="w-20 rounded-full text-xs sm:text-[13px]" />
                  </div>
                  <Skel className="w-20 text-sm sm:text-base" />
                </div>
              ))}
            </div>
          )}
          {!loading && spins.length === 0 && <div className="px-5 py-8 text-center text-sm text-slate-500">No spins yet.</div>}
        </div>
      </div>
    </section>
  );
}

export function AdminOverviewPage() {
  const { base, isVendor, isAdmin, can, role } = useDashboard();
  const isPartner = role === "distributor" || role === "sub_distributor";
  const { user } = useAuth();
  const theme = isVendor ? THEMES.vendor : THEMES.admin;
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [week, setWeek] = useState<EarningsResponse | null>(null);
  // The account's own balance to give (a vendor: from its sub-distributor; a distributor /
  // sub-distributor: from the account above) — live (vendorBalance.tsx).
  const { info: myBalance, reload: reloadMyBalance } = useMyVendorBalance(isVendor || isPartner);
  const [balanceOpen, setBalanceOpen] = useState(false);
  const showChart = can("earnings.view");

  useEffect(() => {
    adminApi.stats().then(setStats);
    if (showChart) adminApi.getEarnings("week").then(setWeek).catch(() => {});
  }, [showChart]);
  // live: totals refresh as players spin, get money added / removed, or come online / go offline
  useLiveRefresh(() => {
    adminApi.stats().then(setStats).catch(() => {});
    if (showChart) adminApi.getEarnings("week").then(setWeek).catch(() => {});
    reloadMyBalance();
  });

  const name = user?.fullName || user?.username || "";
  // the hints under the cards: everyone but the Super Admin (its cards keep them as tooltips)
  const showHint = !isAdmin;

  return (
    <div className="mx-auto max-w-[1600px]">
      {/* greeting */}
      {/* one row: the greeting on the left, the Super Admin's switches at the right edge (they wrap to
          the next line, still right-aligned, when the screen is too narrow) */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-600 sm:text-[13px]">
            {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
          </div>
          <h1 className="min-w-0 text-xl font-extrabold leading-tight tracking-tight text-slate-900 sm:text-2xl">
            {greeting()}
            {name && `, ${name}`}
          </h1>
        </div>
        {/* Super Admin only: lock "Inspect" on the home page and games, and
            maintenance mode (turned on through its popup — MaintenancePanel.tsx) */}
        {isAdmin && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2 sm:gap-3">
            <InspectLockSwitch />
            <MaintenancePanel />
          </div>
        )}
      </div>

      {/* first load: grey cards in the same grid, so nothing moves when the numbers come */}
      {!stats && (
        <div aria-hidden className="mt-2 grid grid-cols-2 gap-2 sm:mt-3 sm:gap-3 md:grid-cols-3 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1">
          {Array.from({ length: isAdmin ? 5 : 4 }, (_, i) => (
            <div key={i} className={`flex h-full items-center gap-2.5 border-l-4 border-l-slate-200 px-2.5 py-2 sm:px-3 sm:py-2.5 2xl:gap-3 2xl:px-4 ${CARD}`}>
              <span className="h-8 w-8 flex-shrink-0 animate-pulse rounded-lg bg-slate-200/90 sm:h-9 sm:w-9 2xl:h-10 2xl:w-10" />
              <div className="min-w-0 flex-1">
                <div className="text-base font-extrabold leading-tight sm:text-xl xl:text-lg 2xl:text-[22px]">
                  <Skel className="w-20 sm:w-24" />
                </div>
                <div className="mt-0.5 text-[9.5px] leading-tight sm:text-[11px] xl:text-[10px] 2xl:text-[11px]">
                  <Skel className="w-24 sm:w-28" />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {stats && (
        // phone: 2 a row (an odd last card takes the whole row); tablet: 3; wide desktop: all in one row
        <div className="mt-2 grid grid-cols-2 gap-2 sm:mt-3 sm:gap-3 md:grid-cols-3 xl:auto-cols-fr xl:grid-flow-col xl:grid-cols-none [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1">
          {/* Vendor: its balance to give its players (click for the history) */}
          {isVendor && (
            <KpiCard
              label="Your balance to give"
              value={myBalance ? formatBalance(myBalance.vendorBalance) : "…"}
              icon={Wallet}
              accent="emerald"
              hint="Click for the history"
              showHint={showHint}
              onClick={() => setBalanceOpen(true)}
            />
          )}
          {/* Vendor, all time: what it earned from the games, and from player balance */}
          {isVendor && stats.vendorEarnings && (
            <>
              <KpiCard
                label="Earned from games"
                value={formatBalance(stats.vendorEarnings.games.net)}
                icon={TrendingUp}
                accent={stats.vendorEarnings.games.net >= 0 ? "sky" : "rose"}
                hint={`All time · bets ${formatBalance(stats.vendorEarnings.games.wagered)} − wins ${formatBalance(stats.vendorEarnings.games.won)}`}
                showHint={showHint}
              />
              <KpiCard
                label="Earned from player balance"
                value={formatBalance(stats.vendorEarnings.balance.net)}
                icon={Banknote}
                accent={stats.vendorEarnings.balance.net >= 0 ? "violet" : "rose"}
                hint={`All time · added ${formatBalance(stats.vendorEarnings.balance.added)} − redeemed ${formatBalance(stats.vendorEarnings.balance.redeemed)}`}
                showHint={showHint}
                to={can("transactions.view") ? `${base}/transactions` : undefined}
              />
            </>
          )}
          {/* Distributor / sub-distributor: its own balance first (in place of "Balance in circulation");
              opens its Balance Report (its own transactions) */}
          {isPartner && (
            <KpiCard
              label="Your balance"
              value={myBalance ? formatBalance(myBalance.vendorBalance) : "…"}
              icon={Wallet}
              accent="emerald"
              hint="Open your transactions report"
              showHint={showHint}
              to={`${base}/balance-report`}
            />
          )}
          {/* Distributor: its sub-distributors */}
          {role === "distributor" && stats.totalSubDistributors !== undefined && (
            <KpiCard
              label="Sub-distributors"
              value={formatCount(stats.totalSubDistributors)}
              icon={Building}
              accent="amber"
              hint="Open your sub-distributors"
              showHint={showHint}
              to={`${base}/network/sub-distributors`}
            />
          )}
          {/* Super Admin / distributors / sub-distributors: how many vendors (under them) */}
          {!isVendor && stats.totalVendors !== undefined && (
            <KpiCard
              label={isPartner ? "Vendors" : "Total vendors"}
              value={formatCount(stats.totalVendors)}
              icon={Store}
              accent="violet"
              hint={isAdmin ? "Open the Vendor Report" : "Open your vendors"}
              showHint={showHint}
              to={isAdmin ? `${base}/vendors/report` : `${base}/vendors/add`}
            />
          )}
          {/* not for a vendor */}
          {!isVendor && (
            <KpiCard
              label={isPartner ? "Players" : "Total players"}
              value={formatCount(stats.totalPlayers)}
              icon={Users}
              accent="indigo"
              hint={can("players.view") ? "Open the players" : undefined}
              to={can("players.view") ? `${base}/users` : undefined}
            />
          )}
          {/* not for a distributor (Balance, Sub-distributors, Vendors, Players only) nor a vendor */}
          {role !== "distributor" && !isVendor && (
            <KpiCard
              label="Online now"
              value={formatCount(stats.onlineNow)}
              icon={Wifi}
              accent="emerald"
              hint={stats.totalPlayers > 0 ? `${((stats.onlineNow / stats.totalPlayers) * 100).toFixed(0)}% of players` : undefined}
              showHint={showHint}
            />
          )}
          {!isPartner && (
            <KpiCard
              label="Balance in circulation"
              value={formatBalance(stats.totalBalance)}
              icon={Coins}
              accent="amber"
              hint="Held by players right now"
              showHint={showHint}
            />
          )}
          {/* the Super Admin only (a house-side number: confusing for a vendor, esp. below 0) */}
          {isAdmin && (
            <KpiCard
              label="House hold available"
              value={formatBalance(stats.houseHoldPool ?? 0)}
              icon={PiggyBank}
              accent="rose"
              hint="In the house hold pool right now"
            />
          )}
        </div>
      )}

      {isVendor && balanceOpen && myBalance && <VendorBalanceModal own={myBalance} onClose={() => setBalanceOpen(false)} />}

      {stats && stats.pendingForcedOutcomes > 0 && can("force_outcome.manage") && (
        <Link
          to={`${base}/reward`}
          className="mt-2 flex items-center gap-2 rounded-lg border border-amber-300 sm:mt-3 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 hover:bg-amber-100"
        >
          <Zap size={16} />
          {stats.pendingForcedOutcomes} pending reward{stats.pendingForcedOutcomes === 1 ? "" : "s"} — review
        </Link>
      )}

      {/* the week's chart, and (Super Admin) the Home page background beside it — stacked below xl */}
      {(showChart || isAdmin) && (
        <div className={`mt-2 grid gap-2 sm:mt-3 sm:gap-3 ${showChart && isAdmin ? "xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]" : ""}`}>
          {showChart && <WeekChart data={week} theme={theme} />}
          {/* Super Admin only: change the home page's background picture */}
          {isAdmin && <HomeBackgroundPanel />}
        </div>
      )}


      <QuickActions base={base} can={can} theme={theme} />

      {can("live_feed.view") && <RecentActivity base={base} />}

      {/* Super Admin only: reset every balance / history to 0 (accounts kept) */}
      {isAdmin && (
        <ResetDataPanel
          onDone={() => {
            adminApi.stats().then(setStats).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
