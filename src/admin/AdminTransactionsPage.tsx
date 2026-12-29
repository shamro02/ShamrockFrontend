import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowDownCircle, ArrowUpCircle, ChevronLeft, ChevronRight, Download, ReceiptText, RotateCcw, Scale, Search, X } from "lucide-react";
import { useDashboard } from "./dashboardContext";
import { useLiveRefresh } from "./liveEvents";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, KpiCard, LabelSelect, SkeletonRows, useFitHeight } from "./tableUi";
import { adminApi, type TransactionFilters, type TransactionsResponse, type TransactionType } from "./adminApi";
import { formatBalance, formatCount, formatFullDateTime } from "./format";

/**
 * Transactions Report: every Add balance / Redeem — date and time, vendor, player, amount, the
 * player's balance before → after and the vendor's shareable balance before → after
 * (backEnd controllers/admin/transactionsController.ts). A vendor sees only its own transactions
 * (the server enforces it); the Super Admin sees all and can pick a vendor.
 */

type Preset = "today" | "yesterday" | "thisWeek" | "lastWeek" | "custom";
const PRESETS: { id: Preset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "thisWeek", label: "This week" },
  { id: "lastWeek", label: "Last week" },
  { id: "custom", label: "Custom range" },
];

const TYPES: { id: TransactionType | "all"; label: string }[] = [
  { id: "all", label: "All types" },
  { id: "add", label: "Add balance" },
  { id: "starting", label: "Starting balance" },
  { id: "redeem", label: "Redeem" },
];

/** Date → the "YYYY-MM-DDTHH:mm" local time a datetime-local box holds. */
function local(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** A preset's From / To (local time; "To" is its last minute — the request adds the rest of it). Weeks start on Monday. */
function presetRange(p: Exclude<Preset, "custom">): { from: string; to: string } {
  const now = new Date();
  const start = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const end = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 23, 59);
  const sinceMonday = (now.getDay() + 6) % 7;
  switch (p) {
    case "today":
      return { from: local(start(0)), to: local(end(0)) };
    case "yesterday":
      return { from: local(start(-1)), to: local(end(-1)) };
    case "thisWeek":
      return { from: local(start(-sinceMonday)), to: local(end(0)) };
    case "lastWeek":
      return { from: local(start(-sinceMonday - 7)), to: local(end(-sinceMonday - 1)) };
  }
}

interface FilterForm {
  type: TransactionType | "all";
  player: string;
  vendorId: string;
  from: string;
  to: string;
}

/** The form's date + time are the viewer's own local time, whatever the server's timezone; "To"
 * includes its whole minute. */
function toRequestFilters(form: FilterForm): TransactionFilters {
  return {
    type: form.type,
    player: form.player.trim() || undefined,
    vendorId: form.vendorId || undefined,
    from: form.from ? new Date(form.from).toISOString() : undefined,
    to: form.to ? new Date(new Date(form.to).getTime() + 59_999).toISOString() : undefined,
  };
}

/** Clicking anywhere on a date/time box opens its calendar (no typing needed). */
function openPicker(e: React.MouseEvent<HTMLInputElement>) {
  try {
    e.currentTarget.showPicker();
  } catch {
    /* older browsers: they open it from the calendar icon */
  }
}

/** The date/time is picked from the calendar, not typed — Tab moves on, Space opens it, Backspace/Delete clears. */
function blockTyping(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key === "Tab" || e.key === "Enter") return; // Enter still applies the filter
  e.preventDefault();
  if (e.key === "Backspace" || e.key === "Delete") {
    const input = e.currentTarget;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, "");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  } else if (e.key === " ") {
    try {
      e.currentTarget.showPicker();
    } catch {
      /* not supported */
    }
  }
}

async function errorMessage(err: unknown, fallback: string): Promise<string> {
  const data = (err as { response?: { data?: unknown } })?.response?.data;
  // the export asks for a file, so its error body arrives as a Blob too
  if (data instanceof Blob) {
    try {
      return (JSON.parse(await data.text()) as { error?: string }).error ?? fallback;
    } catch {
      return fallback;
    }
  }
  return (data as { error?: string } | undefined)?.error ?? fallback;
}

const beforeAfter = (before: number | null, after: number | null) =>
  before === null || after === null ? (
    <span className="text-slate-400">—</span>
  ) : (
    <>
      {formatBalance(before)} <span className="text-slate-400">→</span> <b className="font-medium text-slate-700">{formatBalance(after)}</b>
    </>
  );

export function AdminTransactionsPage() {
  const { base, isVendor } = useDashboard();
  const [searchParams] = useSearchParams();
  // opened from a player's page (?player=…): every date; otherwise today
  const linkedPlayer = searchParams.get("player") ?? "";
  const [preset, setPreset] = useState<Preset>(linkedPlayer ? "custom" : "today");
  const [form, setForm] = useState<FilterForm>(() => ({ type: "all", player: linkedPlayer, vendorId: "", ...(linkedPlayer ? { from: "", to: "" } : presetRange("today")) }));
  const [applied, setApplied] = useState<TransactionFilters>(() => toRequestFilters(form));
  const [page, setPage] = useState(1);
  const [data, setData] = useState<TransactionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // live: a new add / redeem shows up without a reload
  const [liveTick, setLiveTick] = useState(0);
  useLiveRefresh(() => setLiveTick((n) => n + 1), { types: ["balance"] });

  useEffect(() => {
    let current = true;
    if (liveTick === 0) setLoading(true);
    adminApi
      .getTransactions(applied, page)
      .then((response) => {
        if (!current) return;
        setData(response);
        setError(null);
      })
      .catch(async (err) => {
        const message = await errorMessage(err, "Could not load the transactions.");
        if (current) setError(message);
      })
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [applied, page, liveTick]);

  const applyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setApplied(toRequestFilters(form));
  };
  /** A preset fills From / To and applies at once (with the other filters as they are in the form). */
  const pickPreset = (p: Preset) => {
    setPreset(p);
    if (p === "custom") return;
    const next = { ...form, ...presetRange(p) };
    setForm(next);
    setPage(1);
    setApplied(toRequestFilters(next));
  };
  const resetFilters = () => {
    const next: FilterForm = { type: "all", player: "", vendorId: "", ...presetRange("today") };
    setPreset("today");
    setForm(next);
    setPage(1);
    setApplied(toRequestFilters(next));
  };

  const exportCsv = async () => {
    setExporting(true);
    setError(null);
    try {
      const url = URL.createObjectURL(await adminApi.exportTransactions(applied));
      const link = document.createElement("a");
      link.href = url;
      link.download = "transactions-report.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(await errorMessage(err, "Could not export the transactions."));
    } finally {
      setExporting(false);
    }
  };

  const lastPage = data ? Math.max(Math.ceil(data.total / data.pageSize), 1) : 1;
  const showVendor = !isVendor;

  // the table fills the rest of the screen (under it: the pager); only the table scrolls
  const tableBox = useRef<HTMLDivElement>(null);
  const footBox = useRef<HTMLDivElement>(null);
  const tableMax = useFitHeight(tableBox, footBox);
  useEffect(() => {
    tableBox.current?.scrollTo({ top: 0 });
  }, [applied, page]);

  const first = data && data.total > 0 ? (page - 1) * data.pageSize + 1 : 0;
  const last = data ? Math.min(page * data.pageSize, data.total) : 0;
  // up to 5 page numbers around the current one
  const pages = (() => {
    const lo = Math.max(1, Math.min(page - 2, lastPage - 4));
    return Array.from({ length: Math.min(5, lastPage) }, (_, i) => lo + i);
  })();
  const description = isVendor
    ? "Every balance you added to or redeemed from your players (starting balances included), with date and time."
    : "Every Add balance, Starting balance and Redeem, with date and time.";
  const td = "whitespace-nowrap px-3 py-1 sm:py-1.5";
  const dateBox = `flex items-center gap-1.5 px-2.5 2xl:gap-2 2xl:px-3 ${CONTROL}`;

  return (
    <div className="space-y-2 sm:space-y-3">
      {/* Filters: the periods, then the fields (Apply uses the fields; a period applies at once) */}
      <form onSubmit={applyFilters} className="space-y-2">
        <div role="tablist" aria-label="Period" className="flex h-10 w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm sm:w-fit">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={preset === p.id}
              onClick={() => pickPreset(p.id)}
              className={`h-full flex-1 whitespace-nowrap rounded-md px-3 text-sm font-medium transition sm:flex-none 2xl:px-4 ${
                preset === p.id ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 md:grid-cols-6 lg:grid-cols-12 min-[1440px]:flex min-[1440px]:items-stretch">
          <LabelSelect
            label="Type"
            value={form.type}
            options={TYPES}
            onChange={(type) => setForm({ ...form, type })}
            className="col-span-1 md:col-span-2 lg:col-span-3 min-[1440px]:w-[165px] min-[1440px]:flex-none 2xl:w-[200px]"
          />
          <label className={`col-span-1 flex items-center gap-2.5 px-3 md:col-span-2 lg:col-span-4 min-[1440px]:min-w-0 min-[1440px]:flex-1 ${CONTROL}`}>
            <Search size={17} className="flex-shrink-0 text-slate-500" />
            <input
              type="text"
              placeholder="Player username or name"
              aria-label="Player username or name"
              value={form.player}
              onChange={(e) => setForm({ ...form, player: e.target.value })}
              className="h-full min-w-0 flex-1 bg-transparent placeholder:text-slate-400 focus:outline-none"
            />
            {form.player && (
              <button type="button" onClick={() => setForm({ ...form, player: "" })} aria-label="Clear player" className="text-slate-400 hover:text-slate-600">
                <X size={16} />
              </button>
            )}
          </label>
          {showVendor && (
            <LabelSelect
              label="Vendor"
              labelShown="never"
              value={form.vendorId}
              options={[{ id: "", label: "All vendors" }, ...(data?.vendors ?? []).map((v) => ({ id: v._id, label: v.username }))]}
              onChange={(vendorId) => setForm({ ...form, vendorId })}
              className="col-span-2 md:col-span-2 lg:col-span-3 min-[1440px]:w-[170px] min-[1440px]:flex-none 2xl:w-[190px]"
            />
          )}
          <label className={`col-span-2 md:col-span-3 lg:col-span-5 min-[1440px]:w-[232px] min-[1440px]:flex-none 2xl:w-[250px] ${dateBox}`}>
            <span className="flex-shrink-0 text-slate-500">From</span>
            <input
              type="datetime-local"
              value={form.from}
              onChange={(e) => {
                setPreset("custom");
                setForm({ ...form, from: e.target.value });
              }}
              onClick={openPicker}
              onKeyDown={blockTyping}
              className="h-full min-w-0 flex-1 cursor-pointer bg-transparent text-[13px] font-medium text-slate-800 [color-scheme:light] focus:outline-none 2xl:text-sm"
            />
          </label>
          <label className={`col-span-2 md:col-span-3 lg:col-span-5 min-[1440px]:w-[232px] min-[1440px]:flex-none 2xl:w-[250px] ${dateBox}`}>
            <span className="flex-shrink-0 text-slate-500">To</span>
            <input
              type="datetime-local"
              value={form.to}
              onChange={(e) => {
                setPreset("custom");
                setForm({ ...form, to: e.target.value });
              }}
              onClick={openPicker}
              onKeyDown={blockTyping}
              className="h-full min-w-0 flex-1 cursor-pointer bg-transparent text-[13px] font-medium text-slate-800 [color-scheme:light] focus:outline-none 2xl:text-sm"
            />
          </label>
          <button
            type="submit"
            className="col-span-1 flex h-10 items-center justify-center rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-6 text-sm font-semibold text-white shadow-sm hover:brightness-110 md:col-span-3 lg:col-span-2 min-[1440px]:flex-none"
          >
            Apply
          </button>
          <button
            type="button"
            onClick={resetFilters}
            title="Reset filters"
            className={`col-span-1 flex items-center justify-center gap-2 px-3 font-medium md:col-span-3 lg:col-span-2 lg:row-start-1 lg:col-start-11 min-[1440px]:flex-none 2xl:px-4 ${CONTROL}`}
          >
            <RotateCcw size={16} className="text-slate-600" />
            <span className="min-[1440px]:sr-only 2xl:not-sr-only">Reset filters</span>
          </button>
        </div>
      </form>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-3 sm:gap-3">
        <KpiCard icon={ArrowUpCircle} label="Total added" value={data ? formatBalance(data.totals.added) : "…"} accent="emerald" loading={loading} />
        <KpiCard icon={ArrowDownCircle} label="Total redeemed" value={data ? formatBalance(data.totals.redeemed) : "…"} accent="rose" loading={loading} />
        <KpiCard icon={Scale} label="Net" value={data ? formatBalance(data.totals.net) : "…"} accent="violet" loading={loading} />
      </div>

      {/* Transaction history */}
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:h-[60px] sm:flex-nowrap sm:px-4 sm:py-0 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 ${GRAY_ICON}`}>
              <ReceiptText className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Transaction history</h2>
            <span className="hidden flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10 sm:inline">
              {data ? `${formatCount(data.total)} ${data.total === 1 ? "transaction" : "transactions"}` : "…"}
            </span>
          </div>
          <button
            type="button"
            onClick={exportCsv}
            disabled={exporting || !data || data.total === 0}
            className="ml-auto flex h-8 flex-shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-3 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50 sm:h-9 sm:px-4"
          >
            <Download size={16} />
            {exporting ? "Exporting…" : "Download CSV"}
          </button>
        </div>

        <p title={description} className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:truncate xl:whitespace-nowrap">
          {description}
        </p>

        <div ref={tableBox} className="flex flex-col overflow-auto overscroll-contain" style={tableMax ? { height: tableMax } : undefined}>
          <table className="w-full min-w-[900px] border-separate border-spacing-0 text-left text-sm sm:text-base">
            <thead className="text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:whitespace-nowrap [&>th]:bg-slate-100 [&>th]:px-3 [&>th]:py-2 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
                <th className="!pl-4">Date &amp; time</th>
                {showVendor && <th>Vendor</th>}
                <th>Player</th>
                <th>Type</th>
                <th className="text-right">Amount</th>
                <th>Player before → after</th>
                <th className="!pr-4">{isVendor ? "Your balance before → after" : "Vendor before → after"}</th>
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
              {loading && <SkeletonRows cols={showVendor ? 7 : 6} cell={td} firstCell={`${td} pl-4`} />}
              {!loading && data?.rows.map((r, i) => (
                <tr key={r._id} className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                  <td className={`${td} pl-4 text-[13px] tabular-nums text-slate-600 sm:text-sm`}>{formatFullDateTime(r.createdAt)}</td>
                  {showVendor && <td className={`${td} font-medium text-slate-800`}>{r.vendor ?? <span className="text-slate-400">—</span>}</td>}
                  <td className={td}>
                    {r.playerExists ? (
                      <Link to={`${base}/users/${r.playerId}`} className="font-semibold text-sky-700 hover:underline">
                        {r.player}
                      </Link>
                    ) : (
                      <span className="text-slate-500">{r.player} (purged)</span>
                    )}
                    {r.playerFullName && <span className="ml-1.5 text-xs text-slate-500">{r.playerFullName}</span>}
                  </td>
                  <td className={td}>
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                        r.type === "add" ? "bg-emerald-100 text-emerald-800" : r.type === "starting" ? "bg-sky-100 text-sky-800" : "bg-rose-100 text-rose-800"
                      }`}
                    >
                      {r.type === "add" ? "Add" : r.type === "starting" ? "Starting balance" : "Redeem"}
                    </span>
                  </td>
                  <td className={`${td} text-right font-semibold tabular-nums ${r.type === "redeem" ? "text-rose-600" : "text-emerald-600"}`}>
                    {r.type === "redeem" ? "-" : "+"}
                    {formatBalance(r.amount)}
                  </td>
                  <td className={`${td} tabular-nums text-slate-500`}>{beforeAfter(r.playerBalanceBefore, r.playerBalanceAfter)}</td>
                  <td className={`${td} pr-4 tabular-nums text-slate-500`}>{beforeAfter(r.vendorBalanceBefore, r.vendorBalanceAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!loading && (!data || data.rows.length === 0) && (
            <div className="flex flex-1 items-center justify-center bg-white px-3 py-8 text-center">
              {!data ? (
                <p className="text-sm text-slate-500">—</p>
              ) : (
                <div className="flex flex-col items-center gap-1.5">
                  <ReceiptText className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
                  <p className="text-lg font-bold text-slate-900">No transactions match these filters</p>
                  <p className="text-sm text-slate-500">Change the filters to view transactions.</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* the pager */}
        <div ref={footBox} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2 sm:px-4">
          <p className="text-sm text-slate-600">
            {data ? (data.total === 0 ? "0 transactions" : `${formatCount(first)}–${formatCount(last)} of ${formatCount(data.total)} ${data.total === 1 ? "transaction" : "transactions"}`) : "Loading…"}
          </p>
          {data && lastPage > 1 && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => p - 1)}
                disabled={loading || page <= 1}
                aria-label="Previous page"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft size={16} />
              </button>
              {pages.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPage(n)}
                  aria-current={n === page ? "page" : undefined}
                  className={`h-8 min-w-8 rounded-lg px-2 text-sm font-semibold ${
                    n === page ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPage((p) => p + 1)}
                disabled={loading || page >= lastPage}
                aria-label="Next page"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
