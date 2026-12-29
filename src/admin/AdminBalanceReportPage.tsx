import { useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, RefreshCw, Wallet } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { StatTile } from "./StatTile";
import { adminApi, type BalanceReportPage } from "./adminApi";
import { formatBalance } from "./format";
import { useDashboard } from "./dashboardContext";
import { Pager } from "./Pager";
import { balanceCounterpart, balanceTypeLabel, VENDOR_BALANCE_CHANGED } from "./vendorBalance";

/**
 * Balance Report: the signed-in account's OWN balance moves, newest first, 10 a page — what it
 * received from the account above, what it gave the accounts directly under it and took back (a
 * vendor: its players too). The admin (no balance of its own): what it gave its distributors and
 * took back. Nothing from the levels below (backEnd staffBalanceController.getBalanceReport).
 */
export function AdminBalanceReportPage() {
  const { isAdmin, isVendor } = useDashboard();
  const [data, setData] = useState<BalanceReportPage | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // only the newest request's answer is shown (paging quickly can answer out of order)
  const requestRef = useRef(0);

  const load = () => {
    const id = ++requestRef.current;
    setLoading(true);
    setError(null);
    adminApi
      .balanceReport(page)
      .then((res) => {
        if (id !== requestRef.current) return;
        setData(res);
        if (res.page !== page) setPage(res.page);
      })
      .catch(() => id === requestRef.current && setError("Couldn't load the balance report."))
      .finally(() => id === requestRef.current && setLoading(false));
  };
  useEffect(load, [page]);
  // a balance change made elsewhere on the dashboard → show it
  useEffect(() => {
    window.addEventListener(VENDOR_BALANCE_CHANGED, load);
    return () => window.removeEventListener(VENDOR_BALANCE_CHANGED, load);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const rows = data?.rows ?? [];
  const pageSize = data?.pageSize ?? 10;
  // short last page: empty rows keep the table (and the page buttons under it) at the same height
  const fillers = data && data.pages > 1 ? Math.max(0, pageSize - rows.length) : 0;
  const columns = 5;

  return (
    <div>
      <AdminPageHeader
        title="Balance Report"
        description={
          isAdmin
            ? "The balance you gave your distributors, and what you took back."
            : isVendor
              ? "Your own balance moves: what you received, and what you gave your players or took back."
              : `Your own balance moves: what you received, and what you gave your ${data?.childLabel ?? "accounts"}s or took back.`
        }
        actions={
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        }
      />

      <div className={`mb-4 grid grid-cols-1 gap-3 ${isAdmin ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
        {!isAdmin && <StatTile label="Balance to give now" value={data?.myBalance != null ? formatBalance(data.myBalance) : "…"} icon={Wallet} accent="emerald" />}
        <StatTile label={isAdmin ? "Taken back" : "Money in"} value={data ? formatBalance(data.totalIn) : "…"} icon={ArrowDownLeft} accent="indigo" />
        <StatTile label={isAdmin ? "Given" : "Money out"} value={data ? formatBalance(data.totalOut) : "…"} icon={ArrowUpRight} accent="amber" />
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0] sm:text-[13px]">
            <tr>
              <th className="whitespace-nowrap px-3 py-2">Date</th>
              <th className="px-3 py-2">What</th>
              <th className="px-3 py-2">With</th>
              <th className="px-3 py-2 text-right">Amount</th>
              <th className="whitespace-nowrap px-3 py-2 text-right">{isAdmin ? "Their balance after" : "Your balance after"}</th>
            </tr>
          </thead>
          <tbody className="bg-white">
            {rows.map((r) => (
              <tr key={r._id} className="h-11 border-t border-slate-200 even:bg-slate-50/80 transition-colors hover:bg-sky-50/60">
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">{new Date(r.createdAt).toLocaleString()}</td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-700">{balanceTypeLabel(r)}</td>
                <td className="px-3 py-2 font-medium text-slate-700">{balanceCounterpart(r)}</td>
                <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums ${r.delta >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                  {r.delta >= 0 ? "+" : "−"}
                  {formatBalance(Math.abs(r.delta))}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-700">
                  {formatBalance(isAdmin ? r.accountBalanceAfter ?? r.newBalance : r.newBalance)}
                </td>
              </tr>
            ))}
            {Array.from({ length: fillers }, (_, i) => (
              <tr key={`filler-${i}`} aria-hidden="true" className="h-11 border-t border-slate-100">
                <td colSpan={columns} />
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={columns} className="px-3 py-6 text-center text-slate-500">
                  {error ?? "No balance moves yet."}
                </td>
              </tr>
            )}
            {loading && !data && (
              <tr>
                <td colSpan={columns} className="px-3 py-6 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {data && <Pager page={page} pages={data.pages} total={data.total} pageSize={pageSize} loading={loading} onPage={setPage} noun="move" />}
    </div>
  );
}
