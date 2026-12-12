import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, X } from "lucide-react";
import { adminApi, type AdminUser } from "./adminApi";
import { formatBalance } from "./format";
import { gameName } from "./VendorGamesModal";
import { notifyVendorBalanceChanged, useMyVendorBalance } from "./vendorBalance";
import { useAuth } from "../context/AuthContext";

/**
 * A Vendor adds balance to one of its players, or redeems (takes back) balance from them: a popup
 * with the Vendor, the player, the player's balance, the Vendor's shareable balance, the amount, and
 * what both will be after. Adding takes from the Vendor's balance; redeeming returns to it. The
 * player's home page updates right away (backEnd /api/users/balance-stream).
 */
export type BalanceMode = "add" | "redeem";

export function PlayerBalanceModal({
  player,
  mode,
  onClose,
  onDone,
}: {
  /** Kept live by the page that opens it, so the balance shown here follows the player's play. */
  player: AdminUser;
  mode: BalanceMode;
  onClose: () => void;
  onDone: (user: AdminUser) => void;
}) {
  const { user: me } = useAuth();
  const { info: mine } = useMyVendorBalance(true);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const isAdd = mode === "add";
  const value = Number(amount);
  const valid = amount.trim() !== "" && Number.isFinite(value) && value > 0;
  const shareable = mine?.vendorBalance ?? null;
  const playerAfter = player.balance + (isAdd ? value : -value);
  const vendorAfter = shareable === null ? null : shareable + (isAdd ? -value : value);
  const inGame = player.inGame ?? null;
  const problem = !valid
    ? null
    : isAdd && shareable !== null && value > shareable
      ? "More than your shareable balance — ask your sub-distributor to add more."
      : !isAdd && value > player.balance
        ? `The player only has ${formatBalance(player.balance)}.`
        : null;
  const canSubmit = valid && !problem && !inGame && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await adminApi.adjustBalance(player._id, isAdd ? "add" : "remove", Math.round(value * 100) / 100);
      notifyVendorBalanceChanged();
      onDone(updated);
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Could not change the balance.");
      setBusy(false);
    }
  };

  const Row = ({ label, children }: { label: string; children: ReactNode }) => (
    <div className="flex items-center justify-between gap-4 py-1.5 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="text-right font-medium text-slate-800">{children}</span>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-800">
            {isAdd ? <ArrowUpRight size={20} className="text-emerald-600" /> : <ArrowDownLeft size={20} className="text-rose-600" />}
            {isAdd ? "Add balance" : "Redeem"}
          </h2>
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

        <form
          className="space-y-4 px-5 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-4">
            <Row label="Vendor">{me?.username ?? "—"}</Row>
            <Row label="Player">
              {player.username}
              {player.fullName && <span className="ml-1 font-normal text-slate-500">({player.fullName})</span>}
            </Row>
            <Row label="Player's current balance">
              <span className="text-amber-600">{formatBalance(player.balance)}</span>
            </Row>
            <Row label="Your shareable balance">
              <span className="text-emerald-700">{shareable === null ? "…" : formatBalance(shareable)}</span>
            </Row>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">{isAdd ? "Amount to add ($)" : "Amount to redeem ($)"}</span>
            <input
              ref={inputRef}
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base text-slate-800 focus:border-indigo-400 focus:outline-none"
            />
          </label>
          {!isAdd && player.balance > 0 && (
            <button type="button" onClick={() => setAmount(String(player.balance))} className="-mt-2 text-xs font-medium text-indigo-600 hover:underline">
              Redeem all ({formatBalance(player.balance)})
            </button>
          )}

          {valid && !problem && (
            <div className="rounded-xl bg-slate-50 px-4 py-1">
              <Row label="Player's balance after">
                <span className="text-amber-600">{formatBalance(playerAfter)}</span>
              </Row>
              {vendorAfter !== null && (
                <Row label="Your shareable balance after">
                  <span className="text-emerald-700">{formatBalance(vendorAfter)}</span>
                </Row>
              )}
            </div>
          )}

          {inGame && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800">
              {player.username} is in a game ({gameName(inGame)}). The balance can't be changed until they leave it.
            </p>
          )}
          {problem && <p className="text-sm font-medium text-rose-600">{problem}</p>}
          {error && <p className="text-sm font-medium text-rose-600">{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className={`rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50 ${
                isAdd ? "bg-emerald-600 hover:bg-emerald-500" : "bg-rose-600 hover:bg-rose-500"
              }`}
            >
              {busy ? "Saving…" : isAdd ? "Add balance" : "Redeem"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
