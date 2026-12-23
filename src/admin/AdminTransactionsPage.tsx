import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowDownCircle, ArrowUpCircle, Download, Scale } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { useDashboard } from "./dashboardContext";
import { useLiveRefresh } from "./liveEvents";
import { StatTile } from "./StatTile";
import { adminApi, type TransactionFilters, type TransactionsResponse, type TransactionType } from "./adminApi";
import { formatBalance, formatCount, formatFullDateTime } from "./format";

/**
 * Transactions Report: every Add balance / Redeem — date and time, vendor, player, amount, the
 * player's balance before → after and the vendor's shareable balance before → after
 * (backEnd controllers/admin/transactionsController.ts). A vendor sees only its own transactions
 * (the server enforces it); the Super Admin sees all and can pick a vendor.
 */

const inputClass = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800";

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
  const [form, setForm] = useState<FilterForm>({ type: "all", player: searchParams.get("player") ?? "", vendorId: "", from: "", to: "" });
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
  const columns = 6 + (showVendor ? 1 : 0);

  return (
    <div>
      <AdminPageHeader
        title="Transactions Report"
        description={isVendor ? "Every balance you added to or redeemed from your players (starting balances included), with date and time." : "Every Add balance, Starting balance and Redeem, with date and time."}
        actions={
          <button
            onClick={exportCsv}
            disabled={exporting || !data || data.total === 0}
            className="flex items-center gap-2 rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
          >
            <Download size={16} />
            {exporting ? "Exporting..." : "Download CSV"}
          </button>
        }
      />

      <form onSubmit={applyFilters} className="mb-6 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <label className="text-xs text-slate-500">
          <span className="mb-1 block">Type</span>
          <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as FilterForm["type"] })} className={inputClass}>
            <option value="all">All</option>
            <option value="add">Add balance</option>
            <option value="starting">Starting balance</option>
            <option value="redeem">Redeem</option>
          </select>
        </label>
        <label className="text-xs text-slate-500">
          <span className="mb-1 block">Player</span>
          <input
            type="text"
            placeholder="Username or name"
            value={form.player}
            onChange={(e) => setForm({ ...form, player: e.target.value })}
            className={inputClass}
          />
        </label>
        {showVendor && (
          <label className="text-xs text-slate-500">
            <span className="mb-1 block">Vendor</span>
            <select value={form.vendorId} onChange={(e) => setForm({ ...form, vendorId: e.target.value })} className={inputClass}>
              <option value="">All vendors</option>
              {data?.vendors.map((v) => (
                <option key={v._id} value={v._id}>
                  {v.username}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-xs text-slate-500">
          <span className="mb-1 block">From</span>
          <input
            type="datetime-local"
            value={form.from}
            onChange={(e) => setForm({ ...form, from: e.target.value })}
            onClick={openPicker}
            onKeyDown={blockTyping}
            className={`${inputClass} cursor-pointer`}
          />
        </label>
        <label className="text-xs text-slate-500">
          <span className="mb-1 block">To</span>
          <input
            type="datetime-local"
            value={form.to}
            onChange={(e) => setForm({ ...form, to: e.target.value })}
            onClick={openPicker}
            onKeyDown={blockTyping}
            className={`${inputClass} cursor-pointer`}
          />
        </label>
        <button type="submit" className="rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400">
          Apply
        </button>
      </form>

      {error && <p className="mb-4 text-sm text-rose-600">{error}</p>}

      {data && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatTile label="Total added" value={formatBalance(data.totals.added)} icon={ArrowUpCircle} accent="emerald" />
            <StatTile label="Total redeemed" value={formatBalance(data.totals.redeemed)} icon={ArrowDownCircle} accent="rose" />
            <StatTile label="Net" value={formatBalance(data.totals.net)} icon={Scale} accent="indigo" />
          </div>

          <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Date &amp; time</th>
                  {showVendor && <th className="px-3 py-2">Vendor</th>}
                  <th className="px-3 py-2">Player</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2">Player before → after</th>
                  <th className="px-3 py-2">{isVendor ? "Your balance before → after" : "Vendor before → after"}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r._id} className="border-t border-slate-200">
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">{formatFullDateTime(r.createdAt)}</td>
                    {showVendor && <td className="px-3 py-2 text-slate-700">{r.vendor ?? <span className="text-slate-400">—</span>}</td>}
                    <td className="px-3 py-2">
                      {r.playerExists ? (
                        <Link to={`${base}/users/${r.playerId}`} className="font-medium text-indigo-600 hover:text-indigo-500">
                          {r.player}
                        </Link>
                      ) : (
                        <span className="text-slate-500">{r.player} (purged)</span>
                      )}
                      {r.playerFullName && <div className="text-xs text-slate-500">{r.playerFullName}</div>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          r.type === "add"
                            ? "bg-emerald-100 text-emerald-800"
                            : r.type === "starting"
                              ? "bg-sky-100 text-sky-800"
                              : "bg-rose-100 text-rose-800"
                        }`}
                      >
                        {r.type === "add" ? "Add" : r.type === "starting" ? "Starting balance" : "Redeem"}
                      </span>
                    </td>
                    <td className={`whitespace-nowrap px-3 py-2 text-right font-medium ${r.type === "redeem" ? "text-rose-600" : "text-emerald-600"}`}>
                      {r.type === "redeem" ? "-" : "+"}
                      {formatBalance(r.amount)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">{beforeAfter(r.playerBalanceBefore, r.playerBalanceAfter)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-500">{beforeAfter(r.vendorBalanceBefore, r.vendorBalanceAfter)}</td>
                  </tr>
                ))}
                {data.rows.length === 0 && (
                  <tr>
                    <td colSpan={columns} className="px-3 py-8 text-center text-slate-500">
                      No transactions match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex items-center justify-between text-sm text-slate-500">
            <span>
              {formatCount(data.total)} {data.total === 1 ? "transaction" : "transactions"}
            </span>
            <div className="flex items-center gap-3">
              <button
                onClick={() => setPage((p) => p - 1)}
                disabled={loading || page <= 1}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-slate-700 disabled:opacity-50"
              >
                Previous
              </button>
              <span>
                Page {page} of {lastPage}
              </span>
              <button
                onClick={() => setPage((p) => p + 1)}
                disabled={loading || page >= lastPage}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-slate-700 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      {!data && loading && <div className="text-slate-500">Loading...</div>}
    </div>
  );
}
