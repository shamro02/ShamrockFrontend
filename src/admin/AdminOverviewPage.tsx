import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Users, Coins, Zap, TrendingUp, Wifi, Store, Wallet } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { StatTile } from "./StatTile";
import { adminApi, AdminStats } from "./adminApi";
import { formatBalance, formatCount, formatRelativeTime } from "./format";
import { useLiveSpinFeed } from "./useLiveSpinFeed";
import { useLiveRefresh } from "./liveEvents";
import { useDashboard } from "./dashboardContext";
import { VendorBalanceModal, useMyVendorBalance } from "./vendorBalance";
import { InspectLockSwitch } from "./InspectLockSwitch";
import { ResetDataPanel } from "./ResetDataPanel";

/** The latest spins, live (needs the live feed — a Vendor sees only its own players'). */
function RecentActivity() {
  const { spins, connected } = useLiveSpinFeed();
  return (
    <div className="mt-6 rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-800">Recent activity</h2>
        <span className={`flex items-center gap-1 text-xs ${connected ? "text-emerald-600" : "text-slate-500"}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-emerald-500" : "bg-slate-400"}`} />
          {connected ? "live" : "connecting..."}
        </span>
      </div>
      <div className="divide-y divide-slate-200">
        {spins.slice(0, 6).map((s, i) => (
          <div key={i} className="flex hover:bg-slate-50 items-center justify-between px-4 py-2.5 text-sm">
            <span className="text-slate-700">{s.username || s.userId}</span>
            <span className="text-slate-500">bet {formatBalance(s.bet)}</span>
            <span className={s.winAmount > 0 ? "text-emerald-600" : "text-slate-500"}>
              {s.winAmount > 0 ? `+${formatBalance(s.winAmount)}` : "-"}
            </span>
            <span className="text-xs text-slate-500">{formatRelativeTime(s.createdAt)}</span>
          </div>
        ))}
        {spins.length === 0 && <div className="px-4 py-6 text-center text-sm text-slate-500">No spins yet.</div>}
      </div>
    </div>
  );
}

export function AdminOverviewPage() {
  const { base, isVendor, can } = useDashboard();
  const [stats, setStats] = useState<AdminStats | null>(null);
  // A Vendor's own balance — the money the admin gave it to hand out to its players.
  const { info: myBalance, reload: reloadMyBalance } = useMyVendorBalance(isVendor);
  const [balanceOpen, setBalanceOpen] = useState(false);

  useEffect(() => {
    adminApi.stats().then(setStats);
  }, []);
  // live: totals refresh as players spin, get money added / removed, or come online / go offline
  useLiveRefresh(() => {
    adminApi.stats().then(setStats).catch(() => {});
    reloadMyBalance();
  });

  return (
    <div>
      <AdminPageHeader
        title="Overview"
        description={isVendor ? "Your players' activity at a glance." : "Platform-wide activity at a glance."}
        // Super Admin only: lock "Inspect" on the home page and games
        actions={isVendor ? undefined : <InspectLockSwitch />}
      />

      {stats && (
        <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5`}>
          {/* Vendor: its balance to give its players (click for the history) */}
          {isVendor && (
            <button
              type="button"
              onClick={() => setBalanceOpen(true)}
              title="The money you can give your players — click for the history"
              className="block h-full rounded-xl text-left transition hover:ring-2 hover:ring-emerald-300"
            >
              <StatTile label="Your balance to give" value={myBalance ? formatBalance(myBalance.vendorBalance) : "…"} icon={Wallet} accent="emerald" />
            </button>
          )}
          {/* Super Admin: how many vendors there are (links to the Vendor Report) */}
          {!isVendor && stats.totalVendors !== undefined && (
            <Link to={`${base}/vendors/report`} className="block h-full rounded-xl transition hover:ring-2 hover:ring-sky-300">
              <StatTile label="Total vendors" value={formatCount(stats.totalVendors)} icon={Store} accent="emerald" />
            </Link>
          )}
          <StatTile label={isVendor ? "Your players" : "Total players"} value={formatCount(stats.totalPlayers)} icon={Users} accent="indigo" />
          <StatTile label="Online now" value={formatCount(stats.onlineNow)} icon={Wifi} accent="emerald" />
          <StatTile label="Balance in circulation" value={formatBalance(stats.totalBalance)} icon={Coins} accent="amber" />
          <StatTile
            label="Wagered today"
            value={formatBalance(stats.today.wagered)}
            icon={TrendingUp}
            accent="indigo"
          />
        </div>
      )}

      {isVendor && balanceOpen && myBalance && <VendorBalanceModal own={myBalance} onClose={() => setBalanceOpen(false)} />}

      {stats && stats.pendingForcedOutcomes > 0 && can("force_outcome.manage") && (
        <Link
          to={`${base}/force-outcome`}
          className="mt-4 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 hover:bg-amber-100"
        >
          <Zap size={16} />
          {stats.pendingForcedOutcomes} pending forced outcome{stats.pendingForcedOutcomes === 1 ? "" : "s"} — review
        </Link>
      )}

      {can("live_feed.view") && <RecentActivity />}

      {/* Super Admin only: reset every balance / history to 0 (accounts kept) */}
      {!isVendor && (
        <ResetDataPanel
          onDone={() => {
            adminApi.stats().then(setStats).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
