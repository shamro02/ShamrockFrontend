import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Swal from "sweetalert2";
import { Banknote, Check, Clock, Download, HandCoins, Percent, RefreshCw, RotateCcw, Wallet, X } from "lucide-react";
import { adminApi, type AdminWithdrawal, type AdminWithdrawalList, type WithdrawalStatus } from "./adminApi";
import { formatBalance, formatFullDateTime } from "./format";
import { useLiveRefresh } from "./liveEvents";
import { useDashboard } from "./dashboardContext";
import { notifyVendorBalanceChanged } from "./vendorBalance";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, KpiCard, LabelSelect, Skel, SkeletonRows, SortIcon, useFitHeight, SuggestSearch } from "./tableUi";

/**
 * Withdrawals: players ask to withdraw part of their balance from the home page (REDEEM — minimum
 * $50, 5% fee). The player's own Vendor approves or rejects: approving takes the full amount from
 * the player's balance and adds it to the Vendor's vendor balance; the player is paid the payout
 * (amount minus the fee) outside the site. Rejecting moves nothing.
 * The Super Admin sees every request, and decides only those of players without a Vendor (the
 * amount then goes to the admin's own balance). The server checks all of this again.
 */

const STATUS_TABS: { id: WithdrawalStatus | "all"; label: string }[] = [
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "cancelled", label: "Cancelled" },
  { id: "all", label: "All" },
];

const STATUS_BADGE: Record<WithdrawalStatus, { label: string; className: string }> = {
  pending: { label: "Pending", className: "bg-amber-100 text-amber-800" },
  approved: { label: "Approved", className: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "Rejected", className: "bg-rose-100 text-rose-700" },
  cancelled: { label: "Cancelled by player", className: "bg-slate-200 text-slate-600" },
};

type SortKey = "player" | "vendor" | "amount" | "payout" | "requested" | "reviewed";
type Sort = { key: SortKey; dir: "asc" | "desc" };

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function AdminWithdrawalsPage() {
  const { base, isVendor } = useDashboard();
  const [status, setStatus] = useState<WithdrawalStatus | "all">("pending");
  const [data, setData] = useState<AdminWithdrawalList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [vendor, setVendor] = useState("all");
  const [sort, setSort] = useState<Sort>({ key: "requested", dir: "desc" });

  const load = useCallback(async (s: WithdrawalStatus | "all") => {
    try {
      setData(await adminApi.listWithdrawals(s));
      setLoadError(null);
    } catch (err) {
      setLoadError(apiError(err, "Couldn't load withdrawal requests."));
    }
  }, []);

  useEffect(() => {
    setData(null);
    void load(status);
  }, [status, load]);

  // a player's balance changed (spins, approvals…) — keep the "balance now" column current
  useLiveRefresh(() => void load(status), { types: ["balance", "presence"], delayMs: 1500 });

  const refresh = async () => {
    setRefreshing(true);
    await load(status);
    setRefreshing(false);
  };

  const approve = async (r: AdminWithdrawal) => {
    const ok = await Swal.fire({
      title: `Approve ${r.username}'s withdrawal?`,
      html:
        `<b>${formatBalance(r.amount)}</b> will be taken from the player's balance and added to ${isVendor ? "your vendor balance" : "yours"}.<br/>` +
        `Pay the player <b>${formatBalance(r.payout)}</b> (after the ${r.feePercent}% fee of ${formatBalance(r.fee)}).`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Approve",
      confirmButtonColor: "#059669",
      cancelButtonColor: "#94a3b8",
    });
    if (!ok.isConfirmed) return;
    setBusyId(r.id);
    try {
      const result = await adminApi.approveWithdrawal(r.id);
      if (isVendor) notifyVendorBalanceChanged();
      await Swal.fire({
        title: "Approved",
        text: `${r.username}'s balance is now ${formatBalance(result.playerBalance)}. ${data?.balanceLabel ?? "Your balance"}: ${formatBalance(result.myBalance)}.`,
        icon: "success",
        timer: 2500,
      });
    } catch (err) {
      await Swal.fire({ title: "Couldn't approve", text: apiError(err, "Please try again."), icon: "error" });
    } finally {
      setBusyId(null);
      void load(status);
    }
  };

  const reject = async (r: AdminWithdrawal) => {
    const ok = await Swal.fire({
      title: `Reject ${r.username}'s ${formatBalance(r.amount)} withdrawal?`,
      text: "Nothing is taken from the player's balance.",
      input: "text",
      inputPlaceholder: "Reason (optional — the player sees it)",
      inputAttributes: { maxlength: "200" },
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Reject",
      confirmButtonColor: "#e11d48",
      cancelButtonColor: "#94a3b8",
    });
    if (!ok.isConfirmed) return;
    setBusyId(r.id);
    try {
      await adminApi.rejectWithdrawal(r.id, typeof ok.value === "string" ? ok.value : undefined);
    } catch (err) {
      await Swal.fire({ title: "Couldn't reject", text: apiError(err, "Please try again."), icon: "error" });
    } finally {
      setBusyId(null);
      void load(status);
    }
  };

  /* ---------- filters and sorting (on the loaded list) ---------- */

  const requests = useMemo(() => data?.requests ?? [], [data]);
  const vendorOptions = useMemo(() => {
    const names = [...new Set(requests.map((r) => r.vendorUsername).filter((n): n is string => Boolean(n)))].sort((a, b) => a.localeCompare(b));
    return [{ id: "all", label: "All vendors" }, { id: "none", label: "No vendor" }, ...names.map((n) => ({ id: n, label: n }))];
  }, [requests]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = requests.filter(
      (r) =>
        (!q || r.username.toLowerCase().includes(q) || (r.fullName ?? "").toLowerCase().includes(q)) &&
        (vendor === "all" || (vendor === "none" ? !r.vendorUsername : r.vendorUsername === vendor))
    );
    const time = (s: string | null) => (s ? new Date(s).getTime() : 0);
    const value = (r: AdminWithdrawal): number | string =>
      sort.key === "player"
        ? r.username.toLowerCase()
        : sort.key === "vendor"
          ? (r.vendorUsername ?? "").toLowerCase()
          : sort.key === "amount"
            ? r.amount
            : sort.key === "payout"
              ? r.payout
              : sort.key === "reviewed"
                ? time(r.reviewedAt)
                : time(r.createdAt);
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      return (typeof x === "string" ? x.localeCompare(y as string) : x - (y as number)) * dir;
    });
  }, [requests, query, vendor, sort]);

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "player" || key === "vendor" ? "asc" : "desc" }));
  const filtersOn = query !== "" || vendor !== "all";

  const exportCsv = () => {
    const head = ["Player", "Full name", ...(isVendor ? [] : ["Vendor"]), "Amount", "Fee", "Fee %", "Pay player", "Balance now", "Status", "Requested", "Reviewed", "Reviewed by", "Note"];
    const lines = rows.map((r) =>
      [
        r.username,
        r.fullName ?? "",
        ...(isVendor ? [] : [r.vendorUsername ?? ""]),
        r.amount.toFixed(2),
        r.fee.toFixed(2),
        r.feePercent,
        r.payout.toFixed(2),
        r.playerBalance === null ? "" : r.playerBalance.toFixed(2),
        r.status,
        formatFullDateTime(r.createdAt),
        r.reviewedAt ? formatFullDateTime(r.reviewedAt) : "",
        r.reviewedByUsername ?? "",
        r.note ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `withdrawals-${status}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // the table fills the rest of the screen (under it: the count); only the table scrolls
  const tableBox = useRef<HTMLDivElement>(null);
  const footBox = useRef<HTMLDivElement>(null);
  const tableMax = useFitHeight(tableBox, footBox);

  const columns: { label: string; key?: SortKey; right?: boolean }[] = [
    { label: "Player", key: "player" },
    ...(isVendor ? [] : [{ label: "Vendor", key: "vendor" as SortKey }]),
    { label: "Amount", key: "amount", right: true },
    { label: "Fee", right: true },
    { label: "Pay player", key: "payout", right: true },
    { label: "Balance now" },
    { label: "Status" },
    { label: "Requested", key: "requested" },
    { label: "Reviewed", key: "reviewed" },
    { label: "Action" },
  ];
  const td = "whitespace-nowrap px-3 py-1 sm:py-1.5";
  const tabLabel = STATUS_TABS.find((t) => t.id === status)?.label ?? "";

  return (
    <div>
      {/* Filters */}
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-6 min-[1440px]:flex min-[1440px]:items-stretch">
        <div role="tablist" aria-label="Status" className="col-span-2 flex h-10 items-center gap-1 overflow-x-auto rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm md:col-span-6 min-[1440px]:flex-none">
          {STATUS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={status === t.id}
              onClick={() => setStatus(t.id)}
              className={`flex h-full flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm font-semibold transition min-[1440px]:flex-none ${
                status === t.id ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {t.label}
              {t.id === "pending" && data && data.pending.count > 0 && (
                <span className={`rounded-full px-1.5 text-[11px] font-bold ${status === t.id ? "bg-white/25 text-white" : "bg-amber-100 text-amber-800"}`}>{data.pending.count}</span>
              )}
            </button>
          ))}
        </div>
        <SuggestSearch value={query} onChange={setQuery} options={requests.map((r) => ({ id: r.username, label: r.username, sub: r.fullName }))} placeholder="Search player..." ariaLabel="Search player" noun="players" className="col-span-2 md:col-span-3 min-[1440px]:min-w-0 min-[1440px]:flex-1" />
        {!isVendor && (
          <LabelSelect label="Vendor" labelShown="never" value={vendor} options={vendorOptions} onChange={setVendor} className="col-span-2 md:col-span-3 min-[1440px]:w-[180px] min-[1440px]:flex-none" />
        )}
        <button
          type="button"
          onClick={() => {
            setQuery("");
            setVendor("all");
          }}
          disabled={!filtersOn}
          className={`flex items-center justify-center gap-2 px-4 font-medium disabled:opacity-60 md:col-span-2 min-[1440px]:flex-none ${CONTROL}`}
        >
          <RotateCcw size={16} className="text-slate-600" />
          Reset
        </button>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={refreshing}
          className={`flex items-center justify-center gap-2 px-4 font-medium md:col-span-2 min-[1440px]:flex-none ${CONTROL}`}
        >
          <RefreshCw size={16} className={`text-sky-600 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
        <button
          type="button"
          onClick={exportCsv}
          disabled={!data || rows.length === 0}
          className="col-span-2 flex h-10 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-4 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50 md:col-span-2 min-[1440px]:flex-none"
        >
          <Download size={16} />
          Export
        </button>
      </div>

      {/* Totals */}
      <div className="mb-3 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <KpiCard icon={Wallet} label={data?.balanceLabel ?? "Your balance"} value={data ? formatBalance(data.myBalance) : "…"} accent="indigo" />
        <KpiCard icon={Clock} label={`Pending (${data?.pending.count ?? 0})`} value={data ? formatBalance(data.pending.total) : "…"} accent="amber" />
        <KpiCard icon={Banknote} label={`Approved (${data?.approved.count ?? 0})`} value={data ? formatBalance(data.approved.total) : "…"} accent="emerald" />
        <KpiCard icon={Percent} label="Fees kept (5%)" value={data ? formatBalance(data.approved.fees) : "…"} accent="rose" />
      </div>

      {loadError && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{loadError}</p>}

      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex items-center justify-between gap-3 px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
              <HandCoins className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Withdrawal requests</h2>
            <span className="flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10">
              {data ? (rows.length !== requests.length ? `${rows.length} of ${requests.length}` : `${requests.length} ${tabLabel.toLowerCase()}`) : "…"}
            </span>
          </div>
        </div>
        <p className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:truncate xl:whitespace-nowrap">
          {isVendor
            ? "Your players' withdrawal requests (minimum $50, 5% fee). Approving takes the amount from the player's balance and adds it to your vendor balance."
            : "Every player's withdrawal request (minimum $50, 5% fee). Each player's vendor approves them; you decide only for players without a vendor."}
        </p>

        <div ref={tableBox} className="flex flex-col overflow-auto overscroll-contain" style={tableMax ? { height: tableMax } : undefined}>
          <table className={`w-full border-separate border-spacing-0 text-left text-sm sm:text-base ${isVendor ? "min-w-[1040px]" : "min-w-[1160px]"}`}>
            <thead className="text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:whitespace-nowrap [&>th]:bg-slate-100 [&>th]:px-3 [&>th]:py-2 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
                {columns.map((c, i) => (
                  <th
                    key={c.label}
                    aria-sort={c.key && sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={`${i === 0 ? "!pl-4" : ""} ${i === columns.length - 1 ? "!pr-4 text-right" : ""} ${c.right ? "text-right" : ""}`}
                  >
                    {c.key ? (
                      <button type="button" onClick={() => toggleSort(c.key!)} className={`inline-flex items-center gap-1.5 uppercase hover:text-slate-900 ${c.right ? "flex-row-reverse" : ""}`}>
                        {c.label}
                        <SortIcon dir={sort.key === c.key ? sort.dir : null} />
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
              {!data && !loadError && <SkeletonRows cols={columns.length} cell={td} firstCell={`${td} pl-4`} />}
              {rows.map((r, i) => {
                const short = r.status === "pending" && r.playerBalance !== null && r.playerBalance < r.amount;
                return (
                  <tr key={r.id} className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                    <td className={`${td} pl-4`}>
                      {r.userId ? (
                        <Link to={`${base}/users/${r.userId}`} className="font-semibold text-sky-700 hover:underline">
                          {r.username}
                        </Link>
                      ) : (
                        <span className="text-slate-500">{r.username} (deleted)</span>
                      )}
                      {r.fullName && <span className="ml-1.5 text-xs text-slate-500">{r.fullName}</span>}
                    </td>
                    {!isVendor && (
                      <td className={td}>
                        {r.vendorUsername ? (
                          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700">{r.vendorUsername}</span>
                        ) : (
                          <span className="text-xs text-slate-400">No vendor</span>
                        )}
                      </td>
                    )}
                    <td className={`${td} text-right font-bold tabular-nums text-slate-900`}>{formatBalance(r.amount)}</td>
                    <td className={`${td} text-right tabular-nums text-rose-600`}>
                      {formatBalance(r.fee)} <span className="text-xs text-slate-400">({r.feePercent}%)</span>
                    </td>
                    <td className={`${td} text-right font-semibold tabular-nums text-emerald-700`}>{formatBalance(r.payout)}</td>
                    <td className={`${td} tabular-nums ${short ? "font-semibold text-rose-600" : "text-slate-700"}`}>
                      {r.status === "approved" && r.playerBalanceAfter !== null
                        ? `${formatBalance(r.playerBalanceAfter)} after`
                        : r.playerBalance === null
                          ? "—"
                          : formatBalance(r.playerBalance)}
                      {short && <span className="block text-xs font-normal">not enough to approve</span>}
                      {r.status === "pending" && r.inGame && <span className="block text-xs font-medium text-amber-700">Player is in the game</span>}
                    </td>
                    <td className={td}>
                      <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[r.status].className}`}>{STATUS_BADGE[r.status].label}</span>
                      {r.status === "rejected" && r.note && (
                        <span className="mt-0.5 block max-w-[200px] truncate text-xs text-slate-500" title={r.note}>
                          {r.note}
                        </span>
                      )}
                    </td>
                    <td className={`${td} text-[13px] tabular-nums text-slate-600 sm:text-sm`}>{formatFullDateTime(r.createdAt)}</td>
                    <td className={`${td} text-[13px] tabular-nums text-slate-600 sm:text-sm`}>
                      {r.reviewedAt ? formatFullDateTime(r.reviewedAt) : "—"}
                      {r.reviewedByUsername && <span className="block text-xs text-slate-400">by {r.reviewedByUsername}</span>}
                    </td>
                    <td className={`${td} pr-4 text-right`}>
                      {r.status === "pending" && !r.canDecide && <span className="text-xs text-slate-400">Vendor decides</span>}
                      {r.status === "pending" && r.canDecide && (
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === r.id || short || !r.userId || !!r.inGame}
                            title={r.inGame ? "Player is in the game — approve once they leave it" : undefined}
                            onClick={() => void approve(r)}
                            className="flex h-8 items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-emerald-600 px-3 text-xs font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
                          >
                            <Check size={14} /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyId === r.id}
                            onClick={() => void reject(r)}
                            className="flex h-8 items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-600 shadow-sm hover:bg-rose-50 disabled:opacity-40"
                          >
                            <X size={14} /> Reject
                          </button>
                        </div>
                      )}
                      {r.status !== "pending" && <span className="text-slate-300">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {data && rows.length === 0 && (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 bg-white px-3 py-10 text-center">
              <HandCoins className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
              <p className="text-lg font-bold text-slate-900">
                {requests.length === 0 ? `No ${status === "all" ? "" : `${status} `}withdrawal requests` : "No requests match these filters"}
              </p>
              <p className="text-sm text-slate-500">{requests.length === 0 ? "Requests from players show up here." : "Change the search or vendor to see more."}</p>
            </div>
          )}
        </div>

        <div ref={footBox} className="border-t border-slate-200 bg-white px-3 py-2 sm:px-4">
          <p className="text-sm text-slate-600">
            {data ? (
              <>
                {rows.length} {rows.length === 1 ? "request" : "requests"} · {formatBalance(rows.reduce((s, r) => s + r.amount, 0))} asked · pay{" "}
                {formatBalance(rows.reduce((s, r) => s + r.payout, 0))}
              </>
            ) : (
              <Skel className="w-52" />
            )}
          </p>
        </div>
      </section>
    </div>
  );
}
