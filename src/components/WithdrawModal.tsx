import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Banknote, Info, X } from "lucide-react";
import {
  cancelWithdrawalRequest,
  createWithdrawalRequest,
  getWithdrawalsRequest,
  type WithdrawalInfo,
  type WithdrawalStatus,
} from "../api/userApi";

/**
 * The player's withdraw / redeem popup (home page → REDEEM). The player enters how much to
 * withdraw (at least the minimum, at most their balance), sees the fee and what they'll receive,
 * and sends a request to the admin. Nothing leaves the balance until the admin approves it in the
 * dashboard (Withdrawals) — then the full amount is taken from the balance.
 *
 * Same look as the profile popup (PlayerProfileModal): navy panel, cyan glow, gold serif title,
 * sized by its own width (cqw), turned with the lobby on upright phones (force-landscape-wrapper).
 */

const SERIF = "[font-family:Ultra,Georgia,serif]";
/** Shown until the server's rules arrive (backEnd config/withdrawals.ts). */
const DEFAULT_MIN = 50;
const DEFAULT_FEE = 5;

const money = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const roundCents = (n: number) => Math.round(n * 100) / 100;
const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

const STATUS: Record<WithdrawalStatus, { label: string; className: string }> = {
  pending: { label: "Waiting for approval", className: "bg-amber-400/20 text-amber-200 border-amber-300/50" },
  approved: { label: "Approved", className: "bg-emerald-400/20 text-emerald-200 border-emerald-300/50" },
  rejected: { label: "Rejected", className: "bg-rose-500/20 text-rose-200 border-rose-300/50" },
  cancelled: { label: "Cancelled", className: "bg-slate-400/20 text-slate-300 border-slate-300/40" },
};

interface Props {
  onClose: () => void;
  /** The balance as the server has it now (an approved withdrawal may have lowered it). */
  onBalance: (balance: number) => void;
}

export function WithdrawModal({ onClose, onBalance }: Props) {
  const frameRef = useRef<HTMLDivElement>(null);
  const pressStartedOutside = useRef(false);
  const [info, setInfo] = useState<WithdrawalInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [amountText, setAmountText] = useState("");
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await getWithdrawalsRequest();
      setInfo(data);
      setLoadError(null);
      onBalance(data.balance);
    } catch (err) {
      setLoadError(apiError(err, "Couldn't load your withdrawals. Please try again."));
    }
  }, [onBalance]);

  useEffect(() => {
    void load();
  }, [load]);

  // Esc closes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const outside = (target: EventTarget) => !frameRef.current?.contains(target as Node);

  const minAmount = info?.minAmount ?? DEFAULT_MIN;
  const feePercent = info?.feePercent ?? DEFAULT_FEE;
  const balance = info?.balance ?? 0;
  /** The most a player can redeem: their whole balance (down to the cent). */
  const maxAmount = Math.floor(balance * 100) / 100;
  const pending = info?.requests.find((r) => r.status === "pending") ?? null;

  const amount = Number(amountText);
  const hasAmount = amountText.trim() !== "" && Number.isFinite(amount);
  const fee = hasAmount ? roundCents((amount * feePercent) / 100) : 0;
  const payout = hasAmount ? roundCents(amount - fee) : 0;

  let invalid: string | null = null;
  if (!hasAmount) invalid = "Enter the amount you want to withdraw.";
  else if (Math.abs(roundCents(amount) - amount) > 1e-9) invalid = "Use at most 2 decimal places.";
  else if (amount < minAmount) invalid = `The minimum withdrawal is ${money(minAmount)}.`;
  else if (amount > maxAmount) invalid = `The maximum you can withdraw is your balance, ${money(maxAmount)}.`;
  const canWithdraw = balance >= minAmount;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    setSuccess(null);
    if (invalid || pending || !info) return;
    setSending(true);
    try {
      const request = await createWithdrawalRequest(roundCents(amount));
      setSuccess(`Request sent! Once the admin approves it you'll receive ${money(request.payout)}.`);
      setAmountText("");
      setTouched(false);
      await load();
    } catch (err) {
      setError(apiError(err, "Couldn't send your request. Please try again."));
    } finally {
      setSending(false);
    }
  };

  const cancelPending = async () => {
    if (!pending) return;
    setError(null);
    setSuccess(null);
    try {
      await cancelWithdrawalRequest(pending.id);
      setSuccess("Your withdrawal request was cancelled.");
      await load();
    } catch (err) {
      setError(apiError(err, "Couldn't cancel the request."));
      await load();
    }
  };

  const recent = info?.requests.filter((r) => r.status !== "pending").slice(0, 3) ?? [];

  return createPortal(
    <div
      className="force-landscape-wrapper fixed inset-0 z-[10050] overflow-y-auto bg-[#02040d]/75 backdrop-blur-[3px] [container-type:size]"
      onPointerDown={(e) => {
        pressStartedOutside.current = outside(e.target);
      }}
      onClick={(e) => {
        if (pressStartedOutside.current && outside(e.target)) onClose();
      }}
    >
      <div className="flex min-h-full items-center justify-center p-3">
        <div className="w-[min(94cqw,max(300px,min(640px,calc((100cqh-24px)*1.3))))] [container-type:inline-size]">
          <div
            ref={frameRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="withdraw-title"
            className="rounded-[3cqw] border-[max(2px,0.35cqw)] border-cyan-300/80 bg-gradient-to-b from-[#1d3170] via-[#13214d] to-[#0a1230] px-[1.4cqw] pb-[1.4cqw] shadow-[0_0_28px_rgba(34,211,238,0.45),inset_0_2px_0_rgba(255,255,255,0.18)]"
          >
            {/* ---- header ---- */}
            <div className="relative flex items-center justify-center pb-[1.4cqw] pt-[1.6cqw]">
              <h2
                id="withdraw-title"
                className={`${SERIF} bg-gradient-to-b from-[#fff6c7] via-[#fcd34d] to-[#d97706] bg-clip-text text-[5.6cqw] leading-none tracking-[0.04em] text-transparent [filter:drop-shadow(0_0.35cqw_0_#5b2a06)_drop-shadow(0_0_0.8cqw_rgba(250,204,21,0.45))]`}
              >
                REDEEM
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="absolute right-[0.8cqw] top-1/2 flex h-[max(28px,5.6cqw)] w-[max(28px,5.6cqw)] -translate-y-1/2 items-center justify-center text-sky-200/85 transition-colors [filter:drop-shadow(0_0.25cqw_0_rgba(0,0,0,0.55))] hover:text-white"
              >
                <X strokeWidth={4.5} className="h-full w-full" />
              </button>
            </div>

            <form
              onSubmit={submit}
              className="space-y-[2cqw] rounded-[2.4cqw] border border-sky-400/25 bg-[#050a1e] px-[3.4cqw] py-[3cqw] text-[max(12px,2.4cqw)] text-white shadow-[inset_0_0.4cqw_1.4cqw_rgba(0,0,0,0.65)]"
            >
              {loadError && <p className="rounded-[1cqw] bg-rose-500/20 px-[2cqw] py-[1cqw] text-rose-200">{loadError}</p>}

              {/* balance */}
              <div className="flex items-center justify-between rounded-[1.4cqw] border border-amber-400/50 bg-[#0a1230] px-[2.4cqw] py-[1.4cqw]">
                <span className={`${SERIF} text-sky-200`}>Your balance</span>
                <span className="font-stats text-[max(15px,3.4cqw)] font-bold text-[#fcd34d]">{info ? money(balance) : "…"}</span>
              </div>

              {/* rules */}
              <div className="flex gap-[1.4cqw] rounded-[1.4cqw] border border-sky-400/40 bg-sky-500/10 px-[2.4cqw] py-[1.4cqw] text-sky-100">
                <Info className="mt-[0.2cqw] h-[max(15px,2.8cqw)] w-[max(15px,2.8cqw)] shrink-0 text-cyan-300" />
                <p className="leading-snug">
                  Minimum withdrawal is <b className="text-white">{money(minAmount)}</b>, maximum is your balance{" "}
                  <b className="text-white">{info ? money(maxAmount) : "…"}</b>. A{" "}
                  <b className="text-white">{feePercent}% withdrawal fee</b> is deducted from the amount you withdraw.
                </p>
              </div>

              {pending ? (
                <div className="rounded-[1.4cqw] border border-amber-300/60 bg-amber-400/10 px-[2.4cqw] py-[1.6cqw] text-amber-100">
                  <p className="leading-snug">
                    Your withdrawal of <b className="text-white">{money(pending.amount)}</b> (you'll receive{" "}
                    <b className="text-white">{money(pending.payout)}</b>) is waiting for admin approval.
                  </p>
                  <button
                    type="button"
                    onClick={() => void cancelPending()}
                    className="mt-[1.2cqw] rounded-full border border-rose-300/60 px-[2.4cqw] py-[0.6cqw] text-rose-200 hover:bg-rose-500/20"
                  >
                    Cancel request
                  </button>
                </div>
              ) : (
                <>
                  {/* amount */}
                  <div>
                    <label htmlFor="withdraw-amount" className={`${SERIF} mb-[0.8cqw] block text-sky-200`}>
                      How much do you want to withdraw?
                    </label>
                    <div className="flex gap-[1.4cqw]">
                      <div className="relative flex-1">
                        <span className="pointer-events-none absolute left-[2cqw] top-1/2 -translate-y-1/2 font-bold text-[#fcd34d]">$</span>
                        <input
                          id="withdraw-amount"
                          type="number"
                          inputMode="decimal"
                          min={minAmount}
                          max={maxAmount || undefined}
                          step="0.01"
                          placeholder={`Min ${minAmount}`}
                          value={amountText}
                          disabled={!info || !canWithdraw}
                          onChange={(e) => {
                            // never more than the balance: a bigger number is capped to it
                            const typed = e.target.value;
                            const n = Number(typed);
                            setAmountText(typed.trim() !== "" && Number.isFinite(n) && n > maxAmount ? String(maxAmount) : typed);
                            setError(null);
                            setSuccess(null);
                          }}
                          onBlur={() => setTouched(true)}
                          className="h-[max(38px,6.4cqw)] w-full rounded-[1.2cqw] border border-sky-400/50 bg-[#0d1838] pl-[4.4cqw] pr-[2cqw] font-stats text-[max(14px,2.8cqw)] text-white outline-none placeholder:text-sky-200/40 focus:border-cyan-300 disabled:opacity-50"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!info || !canWithdraw}
                        onClick={() => {
                          setAmountText(String(maxAmount));
                          setTouched(true);
                        }}
                        className="rounded-[1.2cqw] border border-amber-400/70 px-[2.4cqw] font-bold text-amber-300 hover:bg-amber-400 hover:text-black disabled:opacity-40"
                      >
                        MAX
                      </button>
                    </div>
                    {info && canWithdraw && (
                      <p className="mt-[0.8cqw] text-sky-200/70">
                        Min {money(minAmount)} · Max {money(maxAmount)}
                      </p>
                    )}
                    {touched && invalid && <p className="mt-[0.8cqw] text-rose-300">{invalid}</p>}
                    {info && !canWithdraw && (
                      <p className="mt-[0.8cqw] text-rose-300">You need at least {money(minAmount)} in your balance to withdraw.</p>
                    )}
                  </div>

                  {/* breakdown */}
                  <dl className="grid grid-cols-[1fr_auto] gap-y-[0.6cqw] rounded-[1.4cqw] border border-sky-400/25 bg-[#0a1230] px-[2.4cqw] py-[1.4cqw]">
                    <dt className="text-sky-200">Withdraw amount</dt>
                    <dd className="text-right font-stats">{money(hasAmount ? amount : 0)}</dd>
                    <dt className="text-sky-200">Fee ({feePercent}%)</dt>
                    <dd className="text-right font-stats text-rose-300">− {money(fee)}</dd>
                    <dt className={`${SERIF} border-t border-sky-400/25 pt-[0.8cqw] text-[#fcd34d]`}>You will receive</dt>
                    <dd className="border-t border-sky-400/25 pt-[0.8cqw] text-right font-stats text-[max(15px,3.2cqw)] font-bold text-emerald-300">
                      {money(payout > 0 ? payout : 0)}
                    </dd>
                  </dl>
                </>
              )}

              {error && <p className="rounded-[1cqw] bg-rose-500/20 px-[2cqw] py-[1cqw] text-rose-200">{error}</p>}
              {success && <p className="rounded-[1cqw] bg-emerald-500/20 px-[2cqw] py-[1cqw] text-emerald-200">{success}</p>}

              {!pending && (
                <div className="flex justify-center">
                  <button
                    type="submit"
                    disabled={sending || !info || !canWithdraw || (touched && !!invalid)}
                    className={`${SERIF} relative flex h-[max(38px,6.8cqw)] min-w-[max(150px,28cqw)] items-center justify-center gap-[1cqw] overflow-hidden rounded-full border-[max(1.5px,0.3cqw)] border-emerald-200/70 bg-gradient-to-b from-[#4ade80] via-[#16a34a] to-[#166534] px-[3cqw] text-[max(13px,2.8cqw)] leading-none text-white shadow-[0_0.5cqw_0_#14532d,0_0.8cqw_1.6cqw_rgba(0,0,0,0.5)] transition [text-shadow:0_0.25cqw_0_#14532d] hover:brightness-110 active:translate-y-[0.3cqw] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:brightness-100`}
                  >
                    <span className="pointer-events-none absolute inset-x-[6%] top-[6%] h-[42%] rounded-full bg-gradient-to-b from-white/50 to-white/5" />
                    <Banknote className="relative h-[max(16px,3cqw)] w-[max(16px,3cqw)]" />
                    <span className="relative">{sending ? "Sending…" : "Withdraw"}</span>
                  </button>
                </div>
              )}

              {/* latest finished requests */}
              {recent.length > 0 && (
                <div>
                  <p className={`${SERIF} mb-[0.8cqw] text-sky-200`}>Recent requests</p>
                  <ul className="space-y-[0.8cqw]">
                    {recent.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-[1cqw] rounded-[1cqw] bg-[#0a1230] px-[2cqw] py-[0.8cqw]">
                        <span className="font-stats">
                          {money(r.amount)} <span className="text-sky-200/60">→ {money(r.payout)}</span>
                        </span>
                        <span className="text-sky-200/60">{new Date(r.createdAt).toLocaleDateString()}</span>
                        <span className={`rounded-full border px-[1.6cqw] py-[0.2cqw] text-[max(10px,2cqw)] ${STATUS[r.status].className}`}>
                          {STATUS[r.status].label}
                        </span>
                        {r.status === "rejected" && r.note && <span className="w-full text-rose-200/80">Reason: {r.note}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
