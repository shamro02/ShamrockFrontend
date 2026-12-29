import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Swal from "sweetalert2";
import { Banknote, Check, Clock, Percent, RefreshCw, Wallet, X } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { StatTile } from "./StatTile";
import { adminApi, type AdminWithdrawal, type AdminWithdrawalList, type WithdrawalStatus } from "./adminApi";
import { formatBalance } from "./format";
import { useLiveRefresh } from "./liveEvents";
import { useDashboard } from "./dashboardContext";
import { notifyVendorBalanceChanged } from "./vendorBalance";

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
  pending: { label: "pending", className: "bg-amber-100 text-amber-800" },
  approved: { label: "approved", className: "bg-emerald-100 text-emerald-800" },
  rejected: { label: "rejected", className: "bg-rose-100 text-rose-700" },
  cancelled: { label: "cancelled by player", className: "bg-slate-200 text-slate-600" },
};

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

export function AdminWithdrawalsPage() {
  const { base, isVendor } = useDashboard();
  const [status, setStatus] = useState<WithdrawalStatus | "all">("pending");
  const [data, setData] = useState<AdminWithdrawalList | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  return (
    <div>
      <AdminPageHeader
        title="Withdrawals"
        description={
          isVendor
            ? "Your players' withdrawal requests (minimum $50, 5% fee). Approving takes the amount from the player's balance and adds it to your vendor balance."
            : "Every player's withdrawal request (minimum $50, 5% fee). Each player's vendor approves them; you decide only for players without a vendor."
        }
        actions={
          <button
            type="button"
            onClick={() => void load(status)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label={data?.balanceLabel ?? "Your balance"} value={data ? formatBalance(data.myBalance) : "…"} icon={Wallet} accent="indigo" />
        <StatTile
          label={`Pending (${data?.pending.count ?? 0})`}
          value={data ? formatBalance(data.pending.total) : "…"}
          icon={Clock}
          accent="amber"
        />
        <StatTile
          label={`Approved (${data?.approved.count ?? 0})`}
          value={data ? formatBalance(data.approved.total) : "…"}
          icon={Banknote}
          accent="emerald"
        />
        <StatTile label="Fees kept (5%)" value={data ? formatBalance(data.approved.fees) : "…"} icon={Percent} accent="rose" />
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-800">Requests</h2>
        <div role="tablist" className="flex w-fit flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={status === t.id}
              onClick={() => setStatus(t.id)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${status === t.id ? "bg-indigo-500 text-white" : "text-slate-500 hover:text-slate-700"}`}
            >
              {t.label}
              {t.id === "pending" && data && data.pending.count > 0 ? ` (${data.pending.count})` : ""}
            </button>
          ))}
        </div>
      </div>

      {loadError && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{loadError}</p>}

      <div className="overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0] sm:text-[13px]">
            <tr>
              {["Player", ...(isVendor ? [] : ["Vendor"]), "Amount", "Fee", "Pay player", "Balance now", "Status", "Requested", "Reviewed", ""].map((h, i) => (
                <th key={i} className="whitespace-nowrap px-3 py-2">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white">
            {data?.requests.map((r) => {
              const short = r.status === "pending" && r.playerBalance !== null && r.playerBalance < r.amount;
              return (
                <tr key={r.id} className="border-t border-slate-200 even:bg-slate-50">
                  <td className="px-3 py-2">
                    {r.userId ? (
                      <Link to={`${base}/users/${r.userId}`} className="font-medium text-indigo-600 hover:underline">
                        {r.username}
                      </Link>
                    ) : (
                      <span className="text-slate-500">{r.username} (deleted)</span>
                    )}
                    {r.fullName && <div className="text-xs text-slate-400">{r.fullName}</div>}
                  </td>
                  {!isVendor && <td className="px-3 py-2 text-slate-600">{r.vendorUsername ?? <span className="text-slate-400">no vendor</span>}</td>}
                  <td className="px-3 py-2 font-semibold text-slate-800">{formatBalance(r.amount)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-rose-600">
                    {formatBalance(r.fee)} <span className="text-xs text-slate-400">({r.feePercent}%)</span>
                  </td>
                  <td className="px-3 py-2 font-semibold text-emerald-700">{formatBalance(r.payout)}</td>
                  <td className={`whitespace-nowrap px-3 py-2 ${short ? "font-semibold text-rose-600" : "text-slate-600"}`}>
                    {r.status === "approved" && r.playerBalanceAfter !== null
                      ? `${formatBalance(r.playerBalanceAfter)} after`
                      : r.playerBalance === null
                        ? "—"
                        : formatBalance(r.playerBalance)}
                    {short && <div className="text-xs font-normal">not enough to approve</div>}
                    {r.status === "pending" && r.inGame && <div className="text-xs font-medium text-amber-700">Player is in the game</div>}
                  </td>
                  <td className="px-3 py-2">
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[r.status].className}`}>
                      {STATUS_BADGE[r.status].label}
                    </span>
                    {r.status === "rejected" && r.note && <div className="mt-1 max-w-[200px] truncate text-xs text-slate-500" title={r.note}>{r.note}</div>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">{new Date(r.createdAt).toLocaleString()}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">
                    {r.reviewedAt ? new Date(r.reviewedAt).toLocaleString() : "—"}
                    {r.reviewedByUsername && <div className="text-xs text-slate-400">by {r.reviewedByUsername}</div>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {r.status === "pending" && !r.canDecide && (
                      <span className="text-xs text-slate-400">vendor decides</span>
                    )}
                    {r.status === "pending" && r.canDecide && (
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          disabled={busyId === r.id || short || !r.userId || !!r.inGame}
                          title={r.inGame ? "Player is in the game — approve once they leave it" : undefined}
                          onClick={() => void approve(r)}
                          className="flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
                        >
                          <Check size={14} /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === r.id}
                          onClick={() => void reject(r)}
                          className="flex items-center gap-1 rounded-md border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40"
                        >
                          <X size={14} /> Reject
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {data && data.requests.length === 0 && (
              <tr>
                <td colSpan={isVendor ? 9 : 10} className="px-3 py-6 text-center text-slate-500">
                  No {status === "all" ? "" : `${status} `}withdrawal requests.
                </td>
              </tr>
            )}
            {!data && !loadError && (
              <tr>
                <td colSpan={isVendor ? 9 : 10} className="px-3 py-6 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
