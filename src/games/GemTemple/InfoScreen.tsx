import { useMemo } from "react";
import { EXTRA_BET_X, LINES, MAX_MULTIPLIER, MULTIPLIERS, NUDGES, PAYS, SYMBOLS } from "./math";
import { SYMBOL_LABEL, reelValueImageUrl, symbolImageUrl } from "./pixi/symbols";

const money = (n: number) => `$${n.toFixed(2)}`;

/** Rules and paytable, at the player's current bet. */
export function InfoScreen({ bet, onClose }: { bet: number; onClose: () => void }) {
  const pictures = useMemo(() => Object.fromEntries(SYMBOLS.map((s) => [s, symbolImageUrl(s)])), []);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4" onClick={onClose}>
      <div
        className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border-2 border-amber-400/70 bg-gradient-to-b from-[#3a240b] to-[#160c04] p-5 text-amber-50 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-2xl font-black tracking-wide text-amber-300">Gem Temple: Rules</h2>
          <button onClick={onClose} className="rounded-full bg-amber-500 px-3 py-1 font-bold text-[#2a1400]">
            ✕
          </button>
        </div>

        <h3 className="mb-2 font-bold text-amber-300">Paytable (3 on a line, at {money(bet)} bet)</h3>
        <div className="grid grid-cols-2 gap-2">
          {SYMBOLS.map((s) => (
            <div key={s} className="flex items-center gap-3 rounded-lg bg-black/30 p-2">
              <img src={pictures[s]} alt={SYMBOL_LABEL[s]} className="h-14 w-16 object-contain" />
              <div>
                <div className="text-sm text-amber-200/80">{s === "WILD" ? "3 Wilds" : `3 × ${SYMBOL_LABEL[s]}`}</div>
                <div className="text-lg font-bold">
                  {money(bet * PAYS[s])} <span className="text-xs text-amber-200/60">({PAYS[s]}x)</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <h3 className="mb-2 mt-5 font-bold text-amber-300">5 lines</h3>
        <div className="flex flex-wrap gap-3">
          {LINES.map((line, i) => (
            <div key={i} className="grid grid-cols-3 gap-[2px] rounded bg-black/40 p-1">
              {Array.from({ length: 9 }, (_, cell) => (
                <div key={cell} className={`h-4 w-4 rounded-sm ${line.includes(cell) ? "bg-amber-400" : "bg-amber-100/15"}`} />
              ))}
            </div>
          ))}
        </div>

        <h3 className="mb-2 mt-5 font-bold text-amber-300">Multiplier reel</h3>
        <div className="flex flex-wrap items-center gap-2">
          {MULTIPLIERS.map((m) => (
            <img key={m} src={reelValueImageUrl(m)} alt={`${m}x`} className="h-12" />
          ))}
          <span className="mx-1 text-amber-200/60">Extra Bet:</span>
          {NUDGES.map((n) => (
            <img key={n} src={reelValueImageUrl(-n)} alt={`Ex Nudge ${n}`} className="h-11" />
          ))}
        </div>

        <ul className="mt-5 list-disc space-y-2 pl-5 text-sm leading-relaxed text-amber-50/90">
          <li>3 matching symbols on any of the 5 lines win. All wins on the lines are added together.</li>
          <li>WILD stands in for every symbol. 3 WILDs on a line pay the WILD prize.</li>
          <li>
            The multiplier reel on the right lands on one of {MULTIPLIERS.map((m) => `${m}x`).join(", ")}. Every win is multiplied by it, up
            to {MAX_MULTIPLIER}x.
          </li>
          <li>
            <b className="text-amber-300">Extra Bet:</b> the spin costs {EXTRA_BET_X}x the bet and the 1x is taken off the multiplier reel, so
            every win is multiplied by at least 2x. Ex Nudge badges join the reel too. The prizes above stay the same.
          </li>
          <li>
            <b className="text-amber-300">Ex Nudge (Extra Bet only):</b> when Ex Nudge {NUDGES.join(", ")} lands in the middle of the
            multiplier reel, that spin's line wins pay at 1x and you get that many Nudge Spins: free spins at the same bet, still with
            Extra Bet, where the multiplier reel has no Ex Nudge. Everything they win is added to the spin.
          </li>
          <li>Wins are paid in money at the bet shown. A malfunction voids all pays and plays.</li>
        </ul>
      </div>
    </div>
  );
}
