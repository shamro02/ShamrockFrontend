import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Coins, Store, TrendingUp, Users } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { useDashboard } from "./dashboardContext";
import { StatTile } from "./StatTile";
import { adminApi, AdminUser, VendorReport, VendorReportTotals } from "./adminApi";
import { formatBalance, formatCount } from "./format";
import { patchPlayers, useLiveEvent, useLiveRefresh, useOfflinePoll } from "./liveEvents";

/**
 * Vendor → Vendor Report (Super Admin): every Vendor and the players under it — players, balance in
 * circulation, money added / removed, wagered / won and profit (all-time and today). Open a row to
 * see that Vendor's players. Players are managed by their Vendor; this page only reports.
 */

const money = (n: number) => formatBalance(n);
const profitClass = (n: number) => (n > 0 ? "text-emerald-600" : n < 0 ? "text-rose-600" : "text-slate-500");

function Cells({ t }: { t: VendorReportTotals }) {
  return (
    <>
      <td className="px-3 py-2 text-slate-700">
        {formatCount(t.activePlayers)} <span className="text-slate-400">/ {formatCount(t.players)}</span>
      </td>
      <td className="px-3 py-2 text-slate-700">{formatCount(t.onlinePlayers)}</td>
      <td className="px-3 py-2 text-amber-600">{money(t.balance)}</td>
      <td className="px-3 py-2 text-emerald-600">{money(t.moneyAdded)}</td>
      <td className="px-3 py-2 text-rose-600">{money(t.moneyRemoved)}</td>
      <td className="px-3 py-2 text-slate-700">{money(t.wagered)}</td>
      <td className="px-3 py-2 text-slate-700">{money(t.won)}</td>
      <td className={`px-3 py-2 font-medium ${profitClass(t.profit)}`}>{money(t.profit)}</td>
      <td className={`px-3 py-2 ${profitClass(t.profitToday)}`}>{money(t.profitToday)}</td>
    </>
  );
}

/** The players under one Vendor (loaded when its row is opened). */
function VendorPlayers({ vendorId }: { vendorId: string }) {
  const { base } = useDashboard();
  const [players, setPlayers] = useState<AdminUser[] | null>(null);
  useEffect(() => {
    adminApi
      .listUsers("all", vendorId)
      .then(setPlayers)
      .catch(() => setPlayers([]));
  }, [vendorId]);
  // live: balances and online dots update in place
  useLiveEvent((e) => setPlayers((list) => (list ? patchPlayers(list, e) : list)));
  // no live stream right now → quietly re-load every few seconds instead
  useOfflinePoll(() => {
    adminApi.listUsers("all", vendorId).then(setPlayers).catch(() => {});
  });

  if (!players) return <p className="px-2 py-2 text-xs text-slate-500">Loading players…</p>;
  if (players.length === 0) return <p className="px-2 py-2 text-xs text-slate-500">No players under this vendor yet.</p>;
  return (
    <table className="w-full text-xs">
      <thead className="text-left text-slate-500">
        <tr>
          <th className="px-2 py-1 font-medium">Player</th>
          <th className="px-2 py-1 font-medium">Name</th>
          <th className="px-2 py-1 font-medium">Balance</th>
          <th className="px-2 py-1 font-medium">Status</th>
          <th className="px-2 py-1 font-medium">Joined</th>
        </tr>
      </thead>
      <tbody>
        {players.map((p) => (
          <tr key={p._id} className="border-t border-slate-200/70">
            <td className="px-2 py-1">
              <Link to={`${base}/users/${p._id}`} className="font-medium text-indigo-600 hover:underline">
                {p.username}
              </Link>
              {p.online && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />}
            </td>
            <td className="px-2 py-1 text-slate-700">{p.fullName ?? "-"}</td>
            <td className="px-2 py-1 text-amber-600">{money(p.balance)}</td>
            <td className="px-2 py-1 text-slate-600">{p.deletedAt ? "deleted" : p.disabled ? "disabled" : "active"}</td>
            <td className="px-2 py-1 text-slate-500">{new Date(p.createdAt).toLocaleDateString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AdminVendorReportPage() {
  const [report, setReport] = useState<VendorReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    adminApi
      .vendorReport()
      .then(setReport)
      .catch(() => setError("Couldn't load the report."));
  }, []);
  // live: every total refreshes as players spin, get money, or come online / go offline
  useLiveRefresh(
    () => {
      adminApi.vendorReport().then(setReport).catch(() => {});
    },
    { delayMs: 1200 }
  );

  const head = ["Vendor", "Players (active / total)", "Online", "Balance", "Money added", "Money removed", "Wagered", "Won", "Profit", "Profit today"];

  return (
    <div>
      <AdminPageHeader
        title="Vendor Report"
        description="Every vendor and the players under it. Players are managed by their vendor — open a row to see its players."
      />

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {report && (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Vendors" value={formatCount(report.vendors.length)} icon={Store} accent="indigo" />
            <StatTile label="Players" value={formatCount(report.totals.players)} icon={Users} accent="emerald" />
            <StatTile label="Balance in circulation" value={money(report.totals.balance)} icon={Coins} accent="amber" />
            <StatTile label="Profit (all time)" value={money(report.totals.profit)} icon={TrendingUp} accent="indigo" />
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
                <tr>
                  {head.map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white">
                {report.vendors.map((v) => {
                  const isOpen = open === v.vendorId;
                  return (
                    <Fragment key={v.vendorId}>
                      <tr className="border-t border-slate-200 even:bg-slate-50 hover:bg-sky-50">
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => setOpen(isOpen ? null : v.vendorId)}
                            aria-expanded={isOpen}
                            className="flex items-center gap-1.5 font-medium text-slate-800 hover:text-indigo-600"
                          >
                            <ChevronDown size={14} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
                            {v.username}
                          </button>
                          <span className="ml-5 block text-xs text-slate-500">
                            {v.fullName ?? ""}
                            {v.disabled && <span className="ml-1 rounded bg-slate-400 px-1.5 text-[10px] text-white">disabled</span>}
                          </span>
                        </td>
                        <Cells t={v} />
                      </tr>
                      {isOpen && (
                        <tr className="border-t border-slate-100 bg-sky-50/40">
                          <td colSpan={head.length} className="px-6 py-2">
                            <VendorPlayers vendorId={v.vendorId} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {report.unassigned && (
                  <tr className="border-t border-slate-200 bg-amber-50/60">
                    <td className="px-3 py-2 text-sm text-amber-800">No vendor</td>
                    <Cells t={report.unassigned} />
                  </tr>
                )}
                {report.vendors.length === 0 && !report.unassigned && (
                  <tr>
                    <td colSpan={head.length} className="px-3 py-6 text-center text-slate-500">
                      No vendors yet.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-100 font-semibold">
                <tr>
                  <td className="px-3 py-2 text-slate-800">Total</td>
                  <Cells t={report.totals} />
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
      {!report && !error && <p className="text-sm text-slate-500">Loading…</p>}
    </div>
  );
}
