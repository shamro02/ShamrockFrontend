import { useCallback, useEffect, useState } from "react";
import Swal from "sweetalert2";
import { ArrowDownLeft, ArrowUpRight, Wallet, X } from "lucide-react";
import { adminApi, type VendorBalanceEntry, type VendorBalanceInfo } from "./adminApi";
import { formatBalance } from "./format";
import { useAuth } from "../context/AuthContext";
import { useStaffBalanceLive } from "./liveEvents";

/**
 * Balance to give (backEnd services/vendorBalance.ts, staffBalanceController.ts): the chain admin →
 * distributor → sub-distributor → vendor → players. Each account gives to (and takes back from) only
 * the accounts directly under it, out of its own balance; the admin has no limit. This file: the
 * popup (the account directly above: add / take back; the admin: view; the account itself:
 * read-only), the history table, and the signed-in account's own balance.
 */

/** Fired after anything that may change the signed-in Vendor's balance (a player's money changed,
 * a player created with a starting balance), so every place showing it reloads. */
export const VENDOR_BALANCE_CHANGED = "vendor-balance-changed";
export const notifyVendorBalanceChanged = () => window.dispatchEvent(new Event(VENDOR_BALANCE_CHANGED));

/** The signed-in account's balance (a vendor, distributor or sub-distributor; null until loaded /
 * when `enabled` is false). Follows live balance events (the account above giving or taking back,
 * this account giving), and also reloads on VENDOR_BALANCE_CHANGED, on window focus and every 30 s. */
export function useMyVendorBalance(enabled: boolean): { info: VendorBalanceInfo | null; reload: () => void } {
  const { user } = useAuth();
  const [info, setInfo] = useState<VendorBalanceInfo | null>(null);
  // live: the number moves at once; the history follows with a reload
  useStaffBalanceLive((p) => {
    if (!enabled || p.accountId !== user?.id) return;
    setInfo((cur) => (cur ? { ...cur, vendorBalance: p.balance } : cur));
    reload();
  });
  const reload = useCallback(() => {
    if (!enabled) return;
    adminApi
      .getMyVendorBalance()
      .then(setInfo)
      .catch(() => {
        /* keep what's shown */
      });
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    reload();
    const id = window.setInterval(reload, 30_000);
    window.addEventListener(VENDOR_BALANCE_CHANGED, reload);
    window.addEventListener("focus", reload);
    return () => {
      window.clearInterval(id);
      window.removeEventListener(VENDOR_BALANCE_CHANGED, reload);
      window.removeEventListener("focus", reload);
    };
  }, [enabled, reload]);
  return { info, reload };
}

const TYPE_LABEL: Record<VendorBalanceEntry["type"], string> = {
  admin_add: "Added by admin",
  admin_remove: "Taken back by admin",
  to_player: "Given to player",
  from_player: "Taken back from player",
  player_withdrawal: "Player withdrawal",
  from_parent: "Received",
  parent_takeback: "Taken back from you",
  to_child: "Given",
  from_child: "Taken back",
};

/** The other side of a move: the player, the account below, or the account above ("admin" when
 * that's the admin). */
export function balanceCounterpart(h: VendorBalanceEntry): string {
  if (h.playerUsername) return h.playerUsername;
  if (h.type === "from_parent" || h.type === "parent_takeback") return h.childUsername ?? "admin";
  return h.childUsername ?? "-";
}

export const balanceTypeLabel = (h: VendorBalanceEntry) => TYPE_LABEL[h.type] ?? h.type;

export function VendorBalanceHistory({ history }: { history: VendorBalanceEntry[] }) {
  if (history.length === 0) return <p className="py-6 text-center text-sm text-slate-500">No balance moves yet.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
      <table className="w-full text-sm">
        <thead className="bg-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0] sm:text-[13px]">
          <tr>
            <th className="px-3 py-2">When</th>
            <th className="px-3 py-2">What</th>
            <th className="px-3 py-2">With</th>
            <th className="px-3 py-2 text-right">Amount</th>
            <th className="px-3 py-2 text-right">Balance after</th>
            <th className="px-3 py-2">By</th>
          </tr>
        </thead>
        <tbody className="bg-white">
          {history.map((h) => (
            <tr key={h._id} className="border-t border-slate-100">
              <td className="whitespace-nowrap px-3 py-1.5 text-slate-500">{new Date(h.createdAt).toLocaleString()}</td>
              <td className="whitespace-nowrap px-3 py-1.5 text-slate-700">{balanceTypeLabel(h)}</td>
              <td className="px-3 py-1.5 text-slate-600">{balanceCounterpart(h)}</td>
              <td className={`whitespace-nowrap px-3 py-1.5 text-right font-medium tabular-nums ${h.delta >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                {h.delta >= 0 ? "+" : "−"}
                {formatBalance(Math.abs(h.delta))}
              </td>
              <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-slate-700">{formatBalance(h.newBalance)}</td>
              <td className="px-3 py-1.5 text-slate-500">{h.createdByUsername ?? "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

/**
 * The balance popup. With `vendor` (any account below): its balance and history, plus Add / Take
 * back when the caller is directly above it (the server says so — canChange). Without (`own`, the
 * signed-in account): its own balance and history, read-only.
 */
export function VendorBalanceModal({
  vendor,
  own,
  kind = "vendor",
  onChanged,
  onClose,
}: {
  vendor?: { _id: string; username: string };
  own?: VendorBalanceInfo;
  /** What the account is, for the title ("vendor", "distributor", "sub-distributor"). */
  kind?: string;
  /** The account's new balance after an add / take back. */
  onChanged?: (vendorBalance: number) => void;
  onClose: () => void;
}) {
  const { user } = useAuth();
  // the giver (not the admin, who has no limit): its own balance, shown next to the amount
  const giverHasBalance = Boolean(vendor) && user?.role !== "admin";
  const { info: mine } = useMyVendorBalance(giverHasBalance);
  const [info, setInfo] = useState<VendorBalanceInfo | null>(own ?? null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!vendor) return;
    adminApi
      .getAccountBalance(vendor._id)
      .then(setInfo)
      .catch((err) => setError(apiError(err, "Couldn't load the balance.")));
  }, [vendor]);
  useEffect(load, [load]);
  // live: this account's balance changed (given / taken back / spent on its players) → follow it
  useStaffBalanceLive((p) => {
    if (!vendor || p.accountId !== vendor._id) return;
    setInfo((cur) => (cur ? { ...cur, vendorBalance: p.balance } : cur));
    load();
  });
  useEffect(() => {
    if (own) setInfo(own);
  }, [own]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const amountValue = Number(amount);
  const amountValid = Number.isFinite(amountValue) && amountValue > 0 && Math.abs(Math.round(amountValue * 100) / 100 - amountValue) < 1e-9;
  // as the amount is typed: what both balances become (giving takes from the giver; taking back
  // returns to it)
  const typed = amountValid ? amountValue : 0;
  const myNow = mine?.vendorBalance ?? null;
  const childNow = info?.vendorBalance ?? null;
  const tooMuchToGive = giverHasBalance && myNow !== null && typed > myNow;
  const tooMuchToTake = childNow !== null && typed > childNow;

  const change = async (action: "add" | "remove") => {
    if (!vendor || !amountValid || !info) return;
    const after = info.vendorBalance + (action === "add" ? amountValue : -amountValue);
    const confirm = await Swal.fire({
      title: `${action === "add" ? "Add" : "Take back"} ${formatBalance(amountValue)} ${action === "add" ? "to" : "from"} ${vendor.username}?`,
      text: `${vendor.username}'s balance goes from ${formatBalance(info.vendorBalance)} to ${formatBalance(after)}.${
        action === "add" ? " It comes out of your own balance." : " It goes back into your own balance."
      }`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: action === "add" ? "Add" : "Take back",
    });
    if (!confirm.isConfirmed) return;
    setBusy(true);
    setError(null);
    try {
      const next = await adminApi.adjustAccountBalance(vendor._id, action, amountValue);
      setAmount("");
      onChanged?.(next);
      // the caller's own "Balance to give" changed too
      notifyVendorBalanceChanged();
      load();
    } catch (err) {
      setError(apiError(err, "Couldn't change the balance."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" className="flex max-h-[calc(100vh-2rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-800">
              <Wallet size={20} className="text-emerald-600" />
              {vendor ? `${vendor.username} — ${kind} balance` : "Your balance to give"}
            </h2>
            <p className="text-sm text-slate-500">
              {vendor
                ? kind === "vendor"
                  ? "The money this vendor can give its players. Adding takes it from your own balance; taking back returns it to yours."
                  : `The money this ${kind} can give the accounts under it. Adding takes it from your own balance; taking back returns it to yours.`
                : "The money you can give the accounts under you (a vendor: its players), given to you by the account above. Giving takes it from here; taking back returns it."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Balance to give</div>
            <div className="text-3xl font-bold tabular-nums text-emerald-800">{info ? formatBalance(info.vendorBalance) : "…"}</div>
          </div>

          {vendor && info && !info.canChange && (
            <p className="text-xs text-slate-500">View only — only the account directly above can add or take back balance.</p>
          )}
          {vendor && info?.canChange && (
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs text-slate-500">Amount</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  disabled={busy}
                  className="mt-1 w-36 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                />
              </div>
              <button
                type="button"
                onClick={() => void change("add")}
                disabled={busy || !amountValid || !info || tooMuchToGive}
                className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                <ArrowDownLeft size={16} />
                Add
              </button>
              <button
                type="button"
                onClick={() => void change("remove")}
                disabled={busy || !amountValid || !info || amountValue > (info?.vendorBalance ?? 0)}
                className="flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-4 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-40"
              >
                <ArrowUpRight size={16} />
                Take back
              </button>
            </div>
          )}
          {vendor && info?.canChange && (
            <div className={`grid grid-cols-1 gap-2 ${giverHasBalance ? "sm:grid-cols-2" : ""}`}>
              {giverHasBalance && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Your balance</div>
                  <div className="font-bold tabular-nums text-slate-800">{myNow === null ? "…" : formatBalance(myNow)}</div>
                  {typed > 0 && myNow !== null && (
                    <div className="mt-1 text-xs text-slate-600">
                      After adding: <b className={tooMuchToGive ? "text-rose-600" : "text-slate-800"}>{formatBalance(myNow - typed)}</b>
                      {!tooMuchToTake && (
                        <>
                          {" · "}after taking back: <b className="text-slate-800">{formatBalance(myNow + typed)}</b>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{vendor.username}'s balance</div>
                <div className="font-bold tabular-nums text-slate-800">{childNow === null ? "…" : formatBalance(childNow)}</div>
                {typed > 0 && childNow !== null && (
                  <div className="mt-1 text-xs text-slate-600">
                    After adding: <b className="text-slate-800">{formatBalance(childNow + typed)}</b>
                    {" · "}after taking back: <b className={tooMuchToTake ? "text-rose-600" : "text-slate-800"}>{tooMuchToTake ? "not enough" : formatBalance(childNow - typed)}</b>
                  </div>
                )}
              </div>
            </div>
          )}
          {tooMuchToGive && <p className="text-sm font-medium text-rose-600">More than your balance ({formatBalance(myNow ?? 0)}) — ask the account above you to add more.</p>}
          {error && <p className="text-sm font-medium text-rose-600">{error}</p>}

          <div>
            <div className="mb-2 text-sm font-semibold text-slate-700">History</div>
            {info ? <VendorBalanceHistory history={info.history} /> : <p className="text-sm text-slate-500">Loading…</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
