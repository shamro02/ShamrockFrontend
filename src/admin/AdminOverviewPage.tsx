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
  ArrowUpRight,
  PiggyBank,
  Banknote,
  Building,
  Radio,
  Megaphone,
  ReceiptText,
  Sparkles,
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

const gameName = (slug: string) => slotGames.find((g) => g.slug === slug)?.name ?? slug;

/** The admin's sky blue, a Vendor's dashboard emerald — the same split as the sidebar. */
const THEMES = {
  admin: {
    hero: "from-sky-600 via-sky-500 to-indigo-500",
    bar: "bg-sky-500 group-hover:bg-sky-600",
    ring: "hover:ring-sky-300",
    soft: "bg-sky-50 text-sky-700",
  },
  vendor: {
    hero: "from-emerald-600 via-emerald-500 to-teal-500",
    bar: "bg-emerald-500 group-hover:bg-emerald-600",
    ring: "hover:ring-emerald-300",
    soft: "bg-emerald-50 text-emerald-700",
  },
} as const;
type Theme = (typeof THEMES)[keyof typeof THEMES];

const ACCENTS = {
  sky: "from-sky-400 to-sky-600 shadow-sky-500/30",
  indigo: "from-indigo-400 to-indigo-600 shadow-indigo-500/30",
  emerald: "from-emerald-400 to-emerald-600 shadow-emerald-500/30",
  amber: "from-amber-400 to-orange-500 shadow-amber-500/30",
  rose: "from-rose-400 to-rose-600 shadow-rose-500/30",
  violet: "from-violet-400 to-violet-600 shadow-violet-500/30",
} as const;

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** A KPI card: gradient icon, big value, label, and an optional hint line. Clickable when `to` /
 * `onClick` is given. */
function KpiCard({
  label,
  value,
  icon: Icon,
  accent,
  hint,
  to,
  onClick,
  live,
  theme,
}: {
  label: string;
  value: string;
  icon: LucideIcon;
  accent: keyof typeof ACCENTS;
  hint?: ReactNode;
  to?: string;
  onClick?: () => void;
  live?: boolean;
  theme: Theme;
}) {
  const body = (
    <div className="relative flex h-full flex-col gap-3 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition">
      {/* soft accent glow in the corner */}
      <div className={`pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br opacity-10 ${ACCENTS[accent]}`} />
      <div className="flex items-center justify-between">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-lg ${ACCENTS[accent]}`}>
          <Icon size={20} />
        </div>
        {live && (
          <span className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            LIVE
          </span>
        )}
        {(to || onClick) && !live && <ArrowUpRight size={16} className="text-slate-300 transition group-hover:text-slate-500" />}
      </div>
      <div>
        <div className="truncate text-xl font-bold tracking-tight text-slate-800 sm:text-2xl">{value}</div>
        <div className="mt-0.5 text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      </div>
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
    </div>
  );
  const cls = `group block h-full rounded-2xl text-left hover:-translate-y-0.5 hover:shadow-md hover:ring-2 transition ${theme.ring}`;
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
  const summary = data?.summary;

  return (
    <div className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-800">Wagered — last 7 days</h2>
          <p className="text-xs text-slate-500">Hover a day for paid out and net</p>
        </div>
        {summary && (
          <div className="flex gap-5 text-right">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-slate-500">Week wagered</div>
              <div className="text-sm font-bold text-slate-800">{formatBalance(summary.wagered)}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-slate-500">Week net</div>
              <div className={`text-sm font-bold ${summary.net >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{formatBalance(summary.net)}</div>
            </div>
          </div>
        )}
      </div>

      {!data ? (
        <div className="mt-4 flex flex-1 items-center justify-center text-sm text-slate-400">Loading…</div>
      ) : (
        <div className="mt-5 flex flex-1 flex-col">
          <div className="relative flex min-h-[170px] flex-1 items-end gap-3 border-b border-slate-200">
            {/* recessive grid */}
            {[0.25, 0.5, 0.75, 1].map((f) => (
              <div key={f} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-slate-100" style={{ bottom: `${f * 100}%` }} />
            ))}
            {days.map((d) => {
              const pct = max > 0 ? (d.wagered / max) * 100 : 0;
              const isToday = d.date.toDateString() === new Date().toDateString();
              return (
                <div key={d.date.toISOString()} className="group relative flex h-full flex-1 items-end justify-center">
                  <div
                    className={`w-full max-w-[44px] rounded-t-[4px] transition-colors ${d.wagered > 0 ? theme.bar : ""} ${isToday ? "" : "opacity-80"}`}
                    style={{ height: d.wagered > 0 ? `max(${pct}%, 4px)` : 0 }}
                  />
                  {/* tooltip */}
                  <div className="pointer-events-none absolute bottom-full z-10 mb-2 hidden w-44 -translate-y-1 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-xl group-hover:block">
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
          <div className="mt-2 flex gap-3">
            {days.map((d) => {
              const isToday = d.date.toDateString() === new Date().toDateString();
              return (
                <div key={d.date.toISOString()} className={`flex-1 text-center text-[11px] ${isToday ? "font-semibold text-slate-700" : "text-slate-400"}`}>
                  {isToday ? "Today" : d.date.toLocaleDateString(undefined, { weekday: "short" })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}


/** Shortcuts to the pages this dashboard can open. */
function QuickActions({ base, can, theme }: { base: string; can: (...p: string[]) => boolean; theme: Theme }) {
  const items = [
    { to: "users", label: "Players", icon: Users, show: can("players.view") },
    // withdrawals: the Super Admin only for now (not distributors, sub-distributors or vendors)
    { to: "withdrawals", label: "Withdrawals", icon: Banknote, show: can("super_admin.only") },
    { to: "earnings", label: "Earnings", icon: TrendingUp, show: can("earnings.view") },
    { to: "transactions", label: "Transactions Report", icon: ReceiptText, show: can("transactions.view") },
    { to: "live-feed", label: "Live Feed", icon: Radio, show: can("live_feed.view") },
    { to: "announcements", label: "Announcements", icon: Megaphone, show: can("announcements.manage") },
  ].filter((i) => i.show);
  if (items.length === 0) return null;
  return (
    <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map(({ to, label, icon: Icon }) => (
        <Link
          key={to}
          to={`${base}/${to}`}
          className={`group flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md hover:ring-2 ${theme.ring}`}
        >
          <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${theme.soft}`}>
            <Icon size={16} />
          </span>
          {label}
        </Link>
      ))}
    </div>
  );
}

/** The latest spins, live (needs the live feed — a Vendor sees only its own players'). */
function RecentActivity({ base }: { base: string }) {
  const { spins, connected } = useLiveSpinFeed();
  return (
    <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-800">Recent activity</h2>
          <span className={`flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${connected ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? "animate-pulse bg-emerald-500" : "bg-slate-400"}`} />
            {connected ? "LIVE" : "connecting…"}
          </span>
        </div>
        <Link to={`${base}/live-feed`} className="text-xs font-medium text-slate-500 hover:text-slate-800">
          View all →
        </Link>
      </div>
      <div className="divide-y divide-slate-100">
        {spins.slice(0, 8).map((s, i) => {
          const name = s.username || s.userId;
          const thumb = GAME_THUMBNAILS[s.gameId];
          const won = s.winAmount > 0;
          return (
            <div key={s.id ?? i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_4rem] items-center gap-4 px-5 py-2.5 text-sm hover:bg-slate-50">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-600 to-slate-800 text-xs font-bold uppercase text-white">
                  {name.slice(0, 2)}
                </span>
                <span className="truncate font-medium text-slate-700">{name}</span>
              </div>
              <div className="flex min-w-0 items-center gap-2">
                {thumb ? (
                  <img src={thumb} alt="" className="h-7 w-7 flex-shrink-0 rounded-md object-cover" />
                ) : (
                  <span className="h-7 w-7 flex-shrink-0 rounded-md bg-slate-100" />
                )}
                <span className="truncate text-slate-500">{gameName(s.gameId)}</span>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-400">bet {formatBalance(s.bet)}</div>
                {won ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                    {s.tier && <Sparkles size={11} />}+{formatBalance(s.winAmount)}
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">no win</span>
                )}
              </div>
              <span className="text-right text-xs text-slate-400">{formatRelativeTime(s.createdAt)}</span>
            </div>
          );
        })}
        {spins.length === 0 && <div className="px-5 py-8 text-center text-sm text-slate-500">No spins yet.</div>}
      </div>
    </div>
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

  return (
    <div>
      {/* hero */}
      <div className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${theme.hero} p-6 text-white shadow-lg sm:p-8`}>
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-white/80">
              {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
            </div>
            <h1 className="mt-1 text-2xl font-bold sm:text-3xl">
              {greeting()}
              {name && `, ${name}`} 👋
            </h1>
            <p className="mt-1 text-sm text-white/80">{isAdmin ? "Here's how the platform is doing today." : "Here's how your players are doing today."}</p>
          </div>
          {/* Super Admin only: lock "Inspect" on the home page and games */}
          {isAdmin && (
            <div className="rounded-xl bg-white/95 px-2 py-1 text-slate-700 shadow">
              <InspectLockSwitch />
            </div>
          )}
        </div>

      </div>

      {/* Super Admin only, side by side (stacked on small screens): switch the site into maintenance
          (players see the maintenance page) · change the home page's background picture */}
      {isAdmin && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <MaintenancePanel />
          <HomeBackgroundPanel />
        </div>
      )}

      {stats && (
        // auto-fit: however many cards this role has (4 for a distributor / sub-distributor, more for
        // the admin), they share the whole row — never an empty gap at the end
        <div className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,12.5rem),1fr))] gap-3 sm:gap-4">
          {/* Vendor: its balance to give its players (click for the history) */}
          {isVendor && (
            <KpiCard
              theme={theme}
              label="Your balance to give"
              value={myBalance ? formatBalance(myBalance.vendorBalance) : "…"}
              icon={Wallet}
              accent="emerald"
              hint="Click for the history"
              onClick={() => setBalanceOpen(true)}
            />
          )}
          {/* Vendor, all time: what it earned from the games, and from player balance */}
          {isVendor && stats.vendorEarnings && (
            <>
              <KpiCard
                theme={theme}
                label="Earned from games"
                value={formatBalance(stats.vendorEarnings.games.net)}
                icon={TrendingUp}
                accent={stats.vendorEarnings.games.net >= 0 ? "sky" : "rose"}
                hint={`All time · bets ${formatBalance(stats.vendorEarnings.games.wagered)} − wins ${formatBalance(stats.vendorEarnings.games.won)}`}
              />
              <KpiCard
                theme={theme}
                label="Earned from player balance"
                value={formatBalance(stats.vendorEarnings.balance.net)}
                icon={Banknote}
                accent={stats.vendorEarnings.balance.net >= 0 ? "violet" : "rose"}
                hint={`All time · added ${formatBalance(stats.vendorEarnings.balance.added)} − redeemed ${formatBalance(stats.vendorEarnings.balance.redeemed)}`}
                to={can("transactions.view") ? `${base}/transactions` : undefined}
              />
            </>
          )}
          {/* Distributor / sub-distributor: its own balance first (in place of "Balance in circulation");
              opens its Balance Report (its own transactions) */}
          {isPartner && (
            <KpiCard
              theme={theme}
              label="Your balance"
              value={myBalance ? formatBalance(myBalance.vendorBalance) : "…"}
              icon={Wallet}
              accent="emerald"
              hint="Open your transactions report"
              to={`${base}/balance-report`}
            />
          )}
          {/* Distributor: its sub-distributors */}
          {role === "distributor" && stats.totalSubDistributors !== undefined && (
            <KpiCard
              theme={theme}
              label="Sub-distributors"
              value={formatCount(stats.totalSubDistributors)}
              icon={Building}
              accent="amber"
              hint="Open your sub-distributors"
              to={`${base}/network/sub-distributors`}
            />
          )}
          {/* Super Admin / distributors / sub-distributors: how many vendors (under them) */}
          {!isVendor && stats.totalVendors !== undefined && (
            <KpiCard
              theme={theme}
              label={isPartner ? "Vendors" : "Total vendors"}
              value={formatCount(stats.totalVendors)}
              icon={Store}
              accent="violet"
              hint={isAdmin ? "Open the Vendor Report" : "Open your vendors"}
              to={isAdmin ? `${base}/vendors/report` : `${base}/vendors/add`}
            />
          )}
          {/* not for a vendor */}
          {!isVendor && (
          <KpiCard
            theme={theme}
            label={isPartner ? "Players" : "Total players"}
            value={formatCount(stats.totalPlayers)}
            icon={Users}
            accent="indigo"
            to={can("players.view") ? `${base}/users` : undefined}
          />
          )}
          {/* not for a distributor (Balance, Sub-distributors, Vendors, Players only) nor a vendor */}
          {role !== "distributor" && !isVendor && (
          <KpiCard
            theme={theme}
            label="Online now"
            value={formatCount(stats.onlineNow)}
            icon={Wifi}
            accent="emerald"
            live
            hint={stats.totalPlayers > 0 ? `${((stats.onlineNow / stats.totalPlayers) * 100).toFixed(0)}% of players` : undefined}
          />
          )}
          {!isPartner && (
            <KpiCard theme={theme} label="Balance in circulation" value={formatBalance(stats.totalBalance)} icon={Coins} accent="amber" hint="Held by players right now" />
          )}
          {/* the Super Admin only (a house-side number: confusing for a vendor, esp. below 0) */}
          {isAdmin && (
            <KpiCard
              theme={theme}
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
          className="mt-4 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 hover:bg-amber-100"
        >
          <Zap size={16} />
          {stats.pendingForcedOutcomes} pending reward{stats.pendingForcedOutcomes === 1 ? "" : "s"} — review
        </Link>
      )}

      {showChart && (
        <div className="mt-6">
          <WeekChart data={week} theme={theme} />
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
