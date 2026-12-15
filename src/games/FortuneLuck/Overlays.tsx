import { useEffect, useState } from "react";
import { JACKPOT_KEYS, PICK_TILES, type FeatureKind, type JackpotKey, type JackpotTier } from "./engine";
import { UI, symbolUrl } from "./symbols";
import type { BonusGameResult } from "./api";
import { CountUpAmount } from "../shared/CountUpAmount";
import * as sound from "../shared/sound/soundEngine";

export const DISPLAY_FONT = "Arial Black, Arial, Helvetica, sans-serif";

export const GOLD_TEXT = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 80%, #a85a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  textShadow: "none",
  filter: "drop-shadow(0 4px 0 #4a0a00) drop-shadow(0 8px 14px rgba(0,0,0,0.6))",
} as const;

export const JACKPOT_STYLE: Record<JackpotKey, { label: string; face: string; rim: string }> = {
  GRAND: { label: "GRAND", face: "linear-gradient(180deg,#ff5a5a,#8a0010)", rim: "#ffd23f" },
  MAJOR: { label: "MAJOR", face: "linear-gradient(180deg,#c07aff,#4a0a8a)", rim: "#ffd23f" },
  MINOR: { label: "MINOR", face: "linear-gradient(180deg,#4fc3ff,#0a3f8a)", rim: "#ffe9a8" },
  MINI: { label: "MINI", face: "linear-gradient(180deg,#5aff8a,#0a6a2a)", rim: "#ffe9a8" },
};

function Backdrop({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center" style={{ background: "radial-gradient(ellipse at center, rgba(4,52,34,0.82) 0%, rgba(0,10,6,0.92) 100%)" }}>
      {children}
    </div>
  );
}

/** Vault Pick: pick tiles until 3 of a jackpot match. A jackpot the bet hasn't unlocked pays nothing. */
export function JackpotPick({
  result,
  tiers,
  bet,
  onDone,
}: {
  result: BonusGameResult;
  tiers: JackpotTier[];
  bet: number;
  onDone: () => void;
}) {
  /** tile index → what it revealed (in pick order). */
  const [revealed, setRevealed] = useState<Map<number, JackpotKey>>(new Map());
  const [finished, setFinished] = useState(false);
  const picks = revealed.size;
  const pick = (tile: number) => {
    if (finished || revealed.has(tile) || picks >= result.reveals.length) return;
    sound.resumeAudio();
    sound.playSymbolHit(Math.min(picks, 6));
    const next = new Map(revealed);
    next.set(tile, result.reveals[picks]);
    setRevealed(next);
    if (next.size === result.reveals.length) {
      window.setTimeout(() => {
        setFinished(true);
        if (result.amount > 0) sound.playWinHorn();
      }, 700);
    }
  };
  const counts = new Map<JackpotKey, number>();
  revealed.forEach((k) => counts.set(k, (counts.get(k) ?? 0) + 1));
  const tierOf = (k: JackpotKey) => tiers.find((t) => t.key === k)!;

  return (
    <Backdrop>
      <div className="flex flex-col items-center" style={{ fontFamily: DISPLAY_FONT }}>
        <div className="text-[96px] font-black italic leading-none" style={GOLD_TEXT}>
          VAULT PICK
        </div>
        <div className="mt-4 text-[32px] font-bold text-[#ffe9a8]">Pick 3 matching prizes to win that jackpot</div>
        <div className="mt-10 grid grid-cols-2 gap-x-10 gap-y-6">
          {JACKPOT_KEYS.map((k) => {
            const t = tierOf(k);
            const unlocked = bet + 1e-9 >= t.unlockBet;
            const st = JACKPOT_STYLE[k];
            return (
              <div
                key={k}
                className="relative flex w-[430px] flex-col items-center rounded-2xl border-4 px-4 py-2"
                style={{ background: st.face, borderColor: st.rim, opacity: unlocked ? 1 : 0.45 }}
              >
                <div className="text-[36px] font-black leading-tight text-white" style={{ textShadow: "0 2px 0 rgba(0,0,0,0.6)" }}>
                  {st.label}
                </div>
                <div className="text-[44px] font-black leading-tight tabular-nums" style={GOLD_TEXT}>
                  {(t.x * bet).toFixed(2)}
                </div>
                <div className="mt-1 flex gap-2">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="h-6 w-6 rounded-full border-2 border-white/70" style={{ background: (counts.get(k) ?? 0) > i ? "#ffd23f" : "transparent" }} />
                  ))}
                </div>
                {!unlocked && <div className="absolute -right-3 -top-3 rounded-full bg-black/80 px-4 py-1 text-[24px] font-black text-white">🔒 {t.unlockBet.toFixed(2)}+</div>}
              </div>
            );
          })}
        </div>
        <div className="mt-12 grid grid-cols-4 gap-6">
          {Array.from({ length: PICK_TILES }, (_, i) => {
            const k = revealed.get(i);
            const st = k ? JACKPOT_STYLE[k] : null;
            const winner = finished && k === result.tier;
            return (
              <button
                key={i}
                type="button"
                onClick={() => pick(i)}
                disabled={finished || k !== undefined}
                className="relative h-[205px] w-[205px] transition-transform duration-200 enabled:hover:scale-105"
                style={{ animation: winner ? "cvPulse 0.6s ease-in-out infinite" : undefined }}
              >
                {st ? (
                  <div
                    className="flex h-full w-full items-center justify-center rounded-[24px] border-[6px] text-[38px] font-black text-white"
                    style={{ background: st.face, borderColor: st.rim, textShadow: "0 2px 0 rgba(0,0,0,0.6)", animation: "cvFlip 0.35s ease-out", opacity: finished && !winner ? 0.4 : 1 }}
                  >
                    {st.label}
                  </div>
                ) : (
                  <img src={UI.pickTile} alt="" draggable={false} className="h-full w-full select-none" />
                )}
              </button>
            );
          })}
        </div>
        <div className="mt-12 h-[110px] text-center">
          {finished ? (
            <button type="button" onClick={onDone} className="flex flex-col items-center">
              <span className="text-[44px] font-black" style={GOLD_TEXT}>
                {result.amount > 0 ? `${JACKPOT_STYLE[result.tier].label} WIN ${result.amount.toFixed(2)}` : `${JACKPOT_STYLE[result.tier].label} IS LOCKED AT THIS BET`}
              </span>
              <span className="mt-2 text-[28px] font-bold text-white/70">Tap to continue</span>
            </button>
          ) : (
            <span className="text-[30px] font-bold text-white/70">Tap a tile to open it</span>
          )}
        </div>
      </div>
      <style>{`@keyframes cvFlip { from { transform: rotateY(90deg) } to { transform: rotateY(0) } }`}</style>
    </Backdrop>
  );
}

/** The feature's total — closing it adds the total to the WIN box and the balance. */
export function FeatureOutro({ kind, total, spins, onDismiss }: { kind: FeatureKind; total: number; spins: number; onDismiss: () => void }) {
  useEffect(() => {
    sound.playCardFanfare("total");
  }, []);
  return (
    <Backdrop>
      <button type="button" onClick={onDismiss} className="flex flex-col items-center" style={{ fontFamily: DISPLAY_FONT, animation: "cvCardIn 0.45s ease-out" }}>
        <div className="text-[60px] font-black italic" style={GOLD_TEXT}>
          {kind === "free" ? "FREE SPINS" : "FORTUNE"} COMPLETE
        </div>
        <div className="mt-2 text-[30px] font-bold text-[#ffe9a8]">{spins} spins played</div>
        <div className="mt-8 text-[30px] font-bold text-white">TOTAL WIN</div>
        <div className="text-[150px] font-black leading-none tabular-nums" style={GOLD_TEXT}>
          <CountUpAmount value={total} />
        </div>
        <div className="mt-12 rounded-2xl border-4 border-[#ffd23f] px-16 py-4 text-[44px] font-black text-[#3a0a00]" style={{ background: "linear-gradient(180deg,#fff3b0,#ffc21a 50%,#d18a00)" }}>
          COLLECT
        </div>
      </button>
      <style>{`@keyframes cvCardIn { from { opacity: 0; transform: scale(.6) } to { opacity: 1; transform: scale(1) } }`}</style>
    </Backdrop>
  );
}

/** Asks before spending the Special Feature price. */
export function BuyConfirm({ cost, redCount, freeSpins, onConfirm, onCancel }: { cost: number; redCount: number; freeSpins: number; onConfirm: () => void; onCancel: () => void }) {
  return (
    <Backdrop>
      <div className="flex flex-col items-center rounded-[32px] border-4 border-[#ffd23f] px-16 py-10" style={{ fontFamily: DISPLAY_FONT, transform: "scale(1.45)", background: "linear-gradient(180deg,#0f5a3a,#04241a)" }}>
        <img src={symbolUrl("RED")} alt="" className="h-[170px] w-[170px]" draggable={false} />
        <div className="mt-4 whitespace-nowrap text-[44px] font-black" style={GOLD_TEXT}>
          SPECIAL FEATURE
        </div>
        <div className="mt-2 text-[34px] font-bold text-white">
          for <span style={GOLD_TEXT}>{cost.toFixed(2)}</span>?
        </div>
        <div className="mt-4 text-center text-[22px] font-bold leading-snug text-[#ffe9a8]">
          {redCount} red coins land, then choose
          <br />
          {freeSpins} Free Spins or Fortune
        </div>
        <div className="mt-8 flex gap-8">
          <button type="button" onClick={onCancel} className="rounded-2xl border-4 border-white/40 bg-black/40 px-10 py-3 text-[32px] font-black text-white">
            CANCEL
          </button>
          <button type="button" onClick={onConfirm} className="rounded-2xl border-4 border-[#ffd23f] px-10 py-3 text-[32px] font-black text-[#3a0a00]" style={{ background: "linear-gradient(180deg,#fff3b0,#ffc21a 50%,#d18a00)" }}>
            BUY
          </button>
        </div>
      </div>
    </Backdrop>
  );
}
