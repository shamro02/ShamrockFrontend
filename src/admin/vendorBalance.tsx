import { useCallback, useEffect, useState } from "react";
import Swal from "sweetalert2";
import { ArrowDownLeft, ArrowUpRight, Wallet, X } from "lucide-react";
import { adminApi, type VendorBalanceEntry, type VendorBalanceInfo } from "./adminApi";
import { formatBalance } from "./format";

/**
 * Vendor balance (backEnd services/vendorBalance.ts): the money the admin assigns a Vendor to hand
 * out to its players. Giving a player money takes it from here; taking money back from a player
 * returns it. This file: the popup (admin: add / take back; Vendor: read-only), the history table,
 * and the Vendor's own balance for its dashboard.
 */

/** Fired after anything that may change the signed-in Vendor's balance (a player's money changed,
 * a player created with a starting balance), so every place showing it reloads. */
export const VENDOR_BALANCE_CHANGED = "vendor-balance-changed";
export const notifyVendorBalanceChanged = () => window.dispatchEvent(new Event(VENDOR_BALANCE_CHANGED));

/** The signed-in Vendor's balance (null until loaded / when `enabled` is false). Reloads on
 * VENDOR_BALANCE_CHANGED, when the window regains focus, and every 30 s. */
export function useMyVendorBalance(enabled: boolean): { info: VendorBalanceInfo | null; reload: () => void } {
  const [info, setInfo] = useState<VendorBalanceInfo | null>(null);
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
};

export function VendorBalanceHistory({ history }: { history: VendorBalanceEntry[] }) {
  if (history.length === 0) return <p className="py-6 text-center text-sm text-slate-500">No balance moves yet.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-sm">
        <thead className="bg-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
          <tr>
            <th className="px-3 py-2">When</th>
            <th className="px-3 py-2">What</th>
            <th className="px-3 py-2">Player</th>
            <th className="px-3 py-2 text-right">Amount</th>
            <th className="px-3 py-2 text-right">Balance after</th>
            <th className="px-3 py-2">By</th>
          </tr>
        </thead>
        <tbody className="bg-white">
          {history.map((h) => (
            <tr key={h._id} className="border-t border-slate-100">
              <td className="whitespace-nowrap px-3 py-1.5 text-slate-500">{new Date(h.createdAt).toLocaleString()}</td>
              <td className="whitespace-nowrap px-3 py-1.5 text-slate-700">{TYPE_LABEL[h.type]}</td>
              <td className="px-3 py-1.5 text-slate-600">{h.playerUsername ?? "-"}</td>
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
 * The balance popup. With `vendor` (admin): the Vendor's balance, Add / Take back, and its history.
 * Without (`own`, a Vendor on its dashboard): its own balance and history, read-only.
 */
export function VendorBalanceModal({
  vendor,
  own,
  onChanged,
  onClose,
}: {
  vendor?: { _id: string; username: string };
  own?: VendorBalanceInfo;
  /** Admin: the Vendor's new balance after an add / take back. */
  onChanged?: (vendorBalance: number) => void;
  onClose: () => void;
}) {
  const [info, setInfo] = useState<VendorBalanceInfo | null>(own ?? null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!vendor) return;
    adminApi
      .getVendorBalance(vendor._id)
      .then(setInfo)
      .catch((err) => setError(apiError(err, "Couldn't load the vendor balance.")));
  }, [vendor]);
  useEffect(load, [load]);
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

  const change = async (action: "add" | "remove") => {
    if (!vendor || !amountValid || !info) return;
    const after = info.vendorBalance + (action === "add" ? amountValue : -amountValue);
    const confirm = await Swal.fire({
      title: `${action === "add" ? "Add" : "Take back"} ${formatBalance(amountValue)} ${action === "add" ? "to" : "from"} ${vendor.username}?`,
      text: `Vendor balance goes from ${formatBalance(info.vendorBalance)} to ${formatBalance(after)}.`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: action === "add" ? "Add" : "Take back",
    });
    if (!confirm.isConfirmed) return;
    setBusy(true);
    setError(null);
    try {
      const next = await adminApi.adjustVendorBalance(vendor._id, action, amountValue);
      setAmount("");
      onChanged?.(next);
      load();
    } catch (err) {
      setError(apiError(err, "Couldn't change the vendor balance."));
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
              {vendor ? `${vendor.username} — vendor balance` : "Your vendor balance"}
            </h2>
            <p className="text-sm text-slate-500">
              {vendor
                ? "The money this vendor can give its players. Giving a player money takes it from here; taking money back from a player returns it."
                : "The money you can give your players, assigned by the admin. Giving a player money takes it from here; taking money back returns it."}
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

          {vendor && (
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
                disabled={busy || !amountValid || !info}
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
