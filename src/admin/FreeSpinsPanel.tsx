import { useEffect, useState, type ReactNode } from "react";
import { DEFAULT_MIN_RANGE, MAX_MIN_RANGE_X, normalizeMinRange, type MinRange } from "../games/shared/bonusRoundMinimum";

/**
 * The "Free spins" box on a game's admin RTP page: how often free spins start, and the game's own
 * free spins round minimum range (every round pays at least a random min-max x of the bet, lower
 * amounts more often). Applying a new range never moves the target RTP: the page pays for it (or
 * gives it back) through the losing spins only — symbol frequencies, pays and the free spins
 * chance stay as set.
 */
export function FreeSpinsPanel({
  label = "Free spins",
  frequencyPercent,
  range,
  defaultRange = DEFAULT_MIN_RANGE,
  onApply,
  disabled = false,
  note,
  rtpPercent,
  targetRtpPercent,
  onFrequencyApply,
  frequencyNote,
  sharePercent,
  onShareApply,
  shareNote,
}: {
  label?: string;
  /** Chance (%) that a paid spin starts free spins; null while it's being measured. */
  frequencyPercent: number | null;
  range: MinRange | undefined;
  /** The game's own range when none is saved (default: the standard 4x-10x). */
  defaultRange?: MinRange;
  onApply: (range: MinRange) => void;
  disabled?: boolean;
  note?: ReactNode;
  /** Pages with an exact RTP formula: the live RTP and target, to warn when a range can't hold it. */
  rtpPercent?: number;
  targetRtpPercent?: number;
  /** Makes the free spins chance editable: called with the new chance (% of paid spins). */
  onFrequencyApply?: (percent: number) => void;
  /** What the chance is set through, shown under the box (e.g. "the Coin chance per cell"). */
  frequencyNote?: string;
  /** Free spins' share (%) of the RTP now (null while it's being measured). */
  sharePercent?: number | null;
  /** Makes the share editable: called with the wanted share (% of the RTP paid by free spins). */
  onShareApply?: (percent: number) => void;
  /** Extra line under the share box (e.g. "measured by simulation"). */
  shareNote?: string;
}) {
  const offTarget =
    rtpPercent !== undefined && targetRtpPercent !== undefined && Number.isFinite(rtpPercent) && Math.abs(rtpPercent - targetRtpPercent) > 0.1;
  const current = normalizeMinRange(range ?? defaultRange);
  const shownFrequency = frequencyPercent === null || !Number.isFinite(frequencyPercent) ? "" : String(Math.round(frequencyPercent * 1000) / 1000);
  const [freqText, setFreqText] = useState(shownFrequency);
  useEffect(() => setFreqText(shownFrequency), [shownFrequency]);
  const freq = Number(freqText);
  const freqValid = freqText.trim() !== "" && Number.isFinite(freq) && freq > 0 && freq <= 50;
  const freqChanged = freqValid && freqText !== shownFrequency;
  const shownShare = sharePercent === null || sharePercent === undefined || !Number.isFinite(sharePercent) ? "" : String(Math.round(sharePercent * 10) / 10);
  const [shareText, setShareText] = useState(shownShare);
  useEffect(() => setShareText(shownShare), [shownShare]);
  const share = Number(shareText);
  const shareValid = shareText.trim() !== "" && Number.isFinite(share) && share > 0 && share < 100;
  const shareChanged = shareValid && shareText !== shownShare;
  // The share is solved on the spot (a few seconds on some games): show "Working…" first.
  const [shareBusy, setShareBusy] = useState(false);
  const [shareAsked, setShareAsked] = useState<number | null>(null);
  const applyShare = () => {
    if (!onShareApply) return;
    setShareBusy(true);
    setShareAsked(share);
    window.setTimeout(() => {
      try {
        onShareApply(share);
      } finally {
        setShareBusy(false);
      }
    }, 30);
  };
  const shareMissed =
    shareAsked !== null && !shareBusy && sharePercent !== null && sharePercent !== undefined && Number.isFinite(sharePercent) && Math.abs(sharePercent - shareAsked) > 1;
  const [minX, setMinX] = useState(String(current.minX));
  const [maxX, setMaxX] = useState(String(current.maxX));
  useEffect(() => {
    setMinX(String(current.minX));
    setMaxX(String(current.maxX));
  }, [current.minX, current.maxX]);

  const min = Number(minX);
  const max = Number(maxX);
  const valid = Number.isInteger(min) && Number.isInteger(max) && min >= 1 && max <= MAX_MIN_RANGE_X && min <= max;
  const changed = valid && (min !== current.minX || max !== current.maxX);
  const isDefault = current.minX === defaultRange.minX && current.maxX === defaultRange.maxX;

  const input = (value: string, set: (v: string) => void, aria: string) => (
    <input
      type="number"
      step="1"
      min={1}
      max={MAX_MIN_RANGE_X}
      value={value}
      aria-label={aria}
      onChange={(e) => set(e.target.value)}
      disabled={disabled}
      className={`w-20 rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm [color-scheme:light] focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${valid ? "border-slate-300" : "border-rose-500"}`}
    />
  );

  return (
    <div className="overflow-hidden rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
      <div className="flex items-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-sm font-bold text-white">
        <span className="h-2 w-2 rounded-full bg-white/80" />
        {label}
      </div>
      <div className="p-4 pt-3">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div>
          <div className="text-xs text-slate-500">Free spins start (% of spins)</div>
          {onFrequencyApply ? (
            <div className="mt-1 flex items-center gap-2 text-sm text-slate-600">
              <input
                type="number"
                step="0.01"
                min={0.001}
                max={50}
                value={freqText}
                aria-label="Free spins chance percent"
                onChange={(e) => setFreqText(e.target.value)}
                disabled={disabled || frequencyPercent === null}
                className={`w-24 rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm [color-scheme:light] focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${
                  freqText === "" || freqValid ? "border-slate-300" : "border-rose-500"
                }`}
              />
              <span>%</span>
              <span className="tabular-nums text-slate-500">{freqValid ? `1 in ${Math.round(100 / freq).toLocaleString()}` : ""}</span>
              <button
                type="button"
                onClick={() => onFrequencyApply(freq)}
                disabled={disabled || !freqChanged}
                className="rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
              >
                Apply
              </button>
            </div>
          ) : (
            <div className="mt-1 text-lg font-bold tabular-nums text-slate-800">
              {frequencyPercent === null || !Number.isFinite(frequencyPercent)
                ? "—"
                : frequencyPercent > 0
                  ? `${frequencyPercent.toFixed(frequencyPercent < 0.1 ? 3 : 2)}% · 1 in ${Math.round(100 / frequencyPercent).toLocaleString()}`
                  : "never"}
            </div>
          )}
        </div>
        <div>
          <div className="text-xs text-slate-500">Round minimum (x of the bet)</div>
          <div className="mt-1 flex items-center gap-2 text-sm text-slate-600">
            {input(minX, setMinX, "Minimum x")}
            <span>to</span>
            {input(maxX, setMaxX, "Maximum x")}
            <button
              type="button"
              onClick={() => onApply({ minX: min, maxX: max })}
              disabled={disabled || !changed}
              className="rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
            >
              Apply
            </button>
          </div>
        </div>
      </div>
      {sharePercent !== undefined && (
        <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
          <div className="text-xs text-slate-500">Free spins share of the RTP</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            {onShareApply ? (
              <>
                <input
                  type="number"
                  step="1"
                  min={1}
                  max={99}
                  value={shareText}
                  aria-label="Free spins share of RTP percent"
                  onChange={(e) => setShareText(e.target.value)}
                  disabled={disabled || sharePercent === null}
                  className={`w-24 rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm [color-scheme:light] focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${
                    shareText === "" || shareValid ? "border-slate-300" : "border-rose-500"
                  }`}
                />
                <span>%</span>
                <button
                  type="button"
                  onClick={applyShare}
                  disabled={disabled || shareBusy || !shareChanged}
                  className="rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
                >
                  {shareBusy ? "Working…" : "Apply"}
                </button>
              </>
            ) : null}
            <span className="tabular-nums text-slate-500">
              {sharePercent === null || !Number.isFinite(sharePercent)
                ? "measuring…"
                : `now: free spins ${sharePercent.toFixed(1)}% · regular wins ${(100 - sharePercent).toFixed(1)}% of the RTP` +
                  (rtpPercent !== undefined && Number.isFinite(rtpPercent)
                    ? ` (${((rtpPercent * sharePercent) / 100).toFixed(1)}% + ${((rtpPercent * (100 - sharePercent)) / 100).toFixed(1)}% = ${rtpPercent.toFixed(1)}% RTP)`
                    : "")}
            </span>
          </div>
          {shareMissed && (
            <p className="mt-2 text-sm font-medium text-amber-700">
              Landed on {sharePercent!.toFixed(1)}% (asked {shareAsked}%) — press Apply again to get closer; if it doesn't move, that's as far as this
              game can go while keeping its target RTP.
            </p>
          )}
          <p className="mt-2 text-xs text-slate-500">
            Applying a share sets the free spins chance above so free spins pay that part of the RTP; the total RTP stays on target — the losing
            spins go up (or down) to pay for it, symbol pays and the round minimum stay as set.{shareNote ? ` ${shareNote}` : ""}
          </p>
        </div>
      )}
      {!valid && <p className="mt-2 text-sm text-rose-600">Whole numbers from 1 to {MAX_MIN_RANGE_X}, min not above max.</p>}
      <p className="mt-2 text-xs leading-snug text-slate-500">
        Every free spins round pays at least a random {current.minX}x–{current.maxX}x of its bet (lower amounts more often{isDefault ? `, the standard ${defaultRange.minX}x–${defaultRange.maxX}x` : ""}).
        Applying a new range or free spins chance keeps the target RTP: only the losing spins go up (or down) to pay for it — the symbol
        frequencies and pays stay as they are.{frequencyNote ? ` The free spins chance is set through ${frequencyNote}.` : ""}
      </p>
      {offTarget && (
        <p className="mt-2 text-sm font-medium text-rose-600">
          With free spins this often, this range can't stay at {targetRtpPercent}% even with more losing spins (RTP is now {rtpPercent!.toFixed(2)}%) — lower
          the range, or make free spins rarer.
        </p>
      )}
      {note && <div className="mt-2 text-xs text-slate-600">{note}</div>}
      </div>
    </div>
  );
}
