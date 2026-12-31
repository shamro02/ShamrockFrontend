import { useEffect, useRef, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Landmark, RefreshCw, Scale, Wallet } from "lucide-react";
import { adminApi, type BalanceReportPage } from "./adminApi";
import { formatBalance, formatFullDateTime } from "./format";
import { useDashboard } from "./dashboardContext";
import { balanceCounterpart, balanceTypeLabel, VENDOR_BALANCE_CHANGED } from "./vendorBalance";
import { CARD, GRAY_HEAD, GRAY_ICON, KpiCard, SkeletonRows, TablePager, useFitHeight } from "./tableUi";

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
  const head = ["Date", "What", "With", "Amount", isAdmin ? "Their balance after" : "Your balance after"];
  const td = "whitespace-nowrap px-3 py-1 sm:py-1.5";
  const description = isAdmin
    ? "The balance you gave your distributors, and what you took back. Newest first."
    : isVendor
      ? "Your own balance moves: what you received, and what you gave your players or took back. Newest first."
      : `Your own balance moves: what you received, and what you gave your ${data?.childLabel ?? "account"}s or took back. Newest first.`;

  // the table fills the rest of the screen (under it: the pager); only the table scrolls
  const tableBox = useRef<HTMLDivElement>(null);
  const footBox = useRef<HTMLDivElement>(null);
  const tableMax = useFitHeight(tableBox, footBox);
  const busy = loading && (!data || data.page !== page);
  const net = data ? data.totalIn - data.totalOut : 0;

  return (
    <div>
      {/* Totals */}
      <div className={`mb-3 grid grid-cols-2 gap-2 sm:gap-3 ${isAdmin ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>
        {!isAdmin && <KpiCard icon={Wallet} label="Balance to give now" value={data?.myBalance != null ? formatBalance(data.myBalance) : "…"} accent="emerald" />}
        <KpiCard icon={ArrowDownLeft} label={isAdmin ? "Taken back" : "Money in"} value={data ? formatBalance(data.totalIn) : "…"} accent="indigo" />
        <KpiCard icon={ArrowUpRight} label={isAdmin ? "Given" : "Money out"} value={data ? formatBalance(data.totalOut) : "…"} accent="amber" />
        <div className={isAdmin ? "col-span-2 lg:col-span-1" : ""}>
          <KpiCard icon={Scale} label={isAdmin ? "Given − taken back" : "In − out"} value={data ? `${(isAdmin ? -net : net) < 0 ? "−" : ""}${formatBalance(Math.abs(net))}` : "…"} accent="violet" />
        </div>
      </div>

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex items-center justify-between gap-3 px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
              <Landmark className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Balance moves</h2>
            <span className="flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10">{data ? data.total.toLocaleString() : "…"}</span>
          </div>
          <button type="button" onClick={load} disabled={loading} className="flex flex-shrink-0 items-center gap-1.5 text-sm font-semibold text-sky-300 hover:text-white disabled:opacity-60">
            <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
        <p title={description} className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:truncate xl:whitespace-nowrap">
          {description}
        </p>

        <div ref={tableBox} className="flex flex-col overflow-auto overscroll-contain" style={tableMax ? { height: tableMax } : undefined}>
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-left text-sm sm:text-base">
            <thead className="text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:whitespace-nowrap [&>th]:bg-slate-100 [&>th]:px-3 [&>th]:py-2 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
                {head.map((h, i) => (
                  <th key={h} className={`${i === 0 ? "!pl-4" : ""} ${i >= 3 ? "text-right" : ""} ${i === head.length - 1 ? "!pr-4" : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
              {busy && <SkeletonRows cols={head.length} rows={pageSize} cell={td} firstCell={`${td} pl-4`} />}
              {!busy &&
                rows.map((r, i) => {
                  const inflow = r.delta >= 0;
                  return (
                    <tr key={r._id} className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                      <td className={`${td} pl-4 text-[13px] tabular-nums text-slate-600 sm:text-sm`}>{formatFullDateTime(r.createdAt)}</td>
                      <td className={td}>
                        <span className="flex items-center gap-2">
                          <span
                            className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md ${inflow ? "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100" : "bg-rose-50 text-rose-600 ring-1 ring-rose-100"}`}
                          >
                            {inflow ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
                          </span>
                          <span className="text-slate-800">{balanceTypeLabel(r)}</span>
                        </span>
                      </td>
                      <td className={`${td} font-semibold text-slate-900`}>{balanceCounterpart(r)}</td>
                      <td className={`${td} text-right font-bold tabular-nums ${inflow ? "text-emerald-600" : "text-rose-600"}`}>
                        {inflow ? "+" : "−"}
                        {formatBalance(Math.abs(r.delta))}
                      </td>
                      <td className={`${td} pr-4 text-right tabular-nums text-slate-700`}>{formatBalance(isAdmin ? r.accountBalanceAfter ?? r.newBalance : r.newBalance)}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {!busy && data && rows.length === 0 && (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 bg-white px-3 py-10 text-center">
              <Landmark className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
              <p className="text-lg font-bold text-slate-900">No balance moves yet</p>
              <p className="text-sm text-slate-500">Balance you receive, give or take back shows up here.</p>
            </div>
          )}
        </div>

        <TablePager page={page} pages={data?.pages ?? 1} total={data ? data.total : null} pageSize={pageSize} loading={loading} onPage={setPage} noun="move" footRef={footBox} />
      </section>
    </div>
  );
}
