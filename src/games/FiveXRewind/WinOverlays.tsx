import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { FiveXPaytable, FiveXSymbol, WinResult } from "./api";
import * as sound from "../shared/sound/soundEngine";

/**
 * 5x Rewind's DOM overlays, all laid out in the game card's 1920-wide design px (the card is
 * CSS-scaled as a whole):
 *  - PaytableColumns: the live paytable in the two side gutters beside the reels, lighting the row
 *    that just paid.
 *  - MultiplierBadge: builds the coin maths ("20× × 2× × 3× = 120×") one step at a time, above
 *    the symbols.
 *  - WinCounter: the win counting up from 0, below the symbols.
 */

const ASSET_BASE = "/symbols/5xRewind";
const SYMBOL_FILES: Record<FiveXSymbol, string> = {
  WHITE_BAR: "WHITE-BAR.webp",
  SEVEN_BAR: "7-BAR.webp",
  RED_BAR: "RED-BAR.webp",
  PURPLE_BAR: "PURPLE-BAR.webp",
  RED_7: "RED-7.webp",
  PURPLE_7: "PURPLE-7.webp",
  BLUE_7: "BLUE-7.webp",
  COIN_2X: "2X-coin.webp",
  COIN_3X: "3X-coin.webp",
  COIN_4X: "4X-coin.webp",
  COIN_5X: "5X-coin.webp",
};
const symbolUrl = (s: FiveXSymbol) => `${ASSET_BASE}/${SYMBOL_FILES[s]}`;

const GOLD_TEXT: CSSProperties = {
  background: "linear-gradient(180deg, #fff7c2 0%, #ffd84a 45%, #f59e0b 75%, #b45309 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  filter: "drop-shadow(0 3px 0 #4a0d1f) drop-shadow(0 0 10px rgba(255,190,60,0.45))",
};

const fmt = (n: number) => n.toFixed(2);

// --- Paytable ---------------------------------------------------------------------------------

/** Which paytable row a win belongs to. */
export type PayKey = FiveXSymbol | "ANY3_SEVENS" | "ANY3_BAR_WITH_7BAR" | "ANY3_BAR_ONLY" | "JP524" | "JP424" | "COINS";

export function payKeyFor(win: WinResult): PayKey | null {
  if (!win.isWin) return null;
  if (win.winType === "SPECIAL_JACKPOT") return win.baseMultiplier >= 1000 ? "JP524" : "JP424";
  if (win.winType === "MULTIPLIER_ONLY") return "COINS";
  return win.baseCombination; // an exact symbol, or one of the ANY-3 categories
}

/** Each side gutter is 192 design px wide (the reels span x 192–1728). */
const COLUMN_WIDTH = 172;
const COLUMN_INSET = 10;
/** Below the jackpot bar (~83px), above the control bar (top at ~934). */
const COLUMN_TOP = 96;
const COLUMN_HEIGHT = 826;

interface Row {
  key: PayKey;
  icons: FiveXSymbol[];
  label?: string;
  value: string;
}

function PayRow({ row, lit }: { row: Row; lit: boolean }) {
  return (
    <div
      className="relative flex flex-1 flex-col items-center justify-center rounded-xl transition-all duration-200"
      style={{
        background: lit ? "linear-gradient(180deg, rgba(255,214,74,0.35), rgba(245,158,11,0.18))" : "transparent",
        boxShadow: lit ? "0 0 0 3px #ffd84a, 0 0 22px rgba(255,200,60,0.75)" : "none",
        transform: lit ? "scale(1.06)" : undefined,
        animation: lit ? "fxPayRowLit 0.6s ease-in-out infinite alternate" : undefined,
      }}
    >
      <div className="flex items-center justify-center gap-0.5">
        {row.icons.map((s, i) => (
          <img key={i} src={symbolUrl(s)} alt="" draggable={false} className="h-[42px] w-[46px] select-none object-contain" />
        ))}
      </div>
      <div className="mt-0.5 flex items-baseline gap-1.5 leading-none">
        {row.label && <span className="text-[13px] font-black tracking-wide text-pink-200/90">{row.label}</span>}
        <span className="text-[28px] font-black" style={GOLD_TEXT}>
          {row.value}
        </span>
      </div>
    </div>
  );
}

function Column({ side, title, rows, lit }: { side: "left" | "right"; title: string; rows: Row[]; lit: PayKey | null }) {
  return (
    <div
      className="pointer-events-none absolute z-[4] flex flex-col rounded-2xl px-1.5 pb-2 pt-1.5"
      style={{
        top: COLUMN_TOP,
        height: COLUMN_HEIGHT,
        width: COLUMN_WIDTH,
        [side]: COLUMN_INSET,
        background: "linear-gradient(180deg, rgba(40,4,28,0.88) 0%, rgba(20,2,16,0.9) 100%)",
        border: "3px solid transparent",
        backgroundClip: "padding-box",
        boxShadow: "0 0 0 3px #e6396f, 0 0 0 5px rgba(242,193,31,0.55), 0 8px 24px rgba(0,0,0,0.6)",
      }}
    >
      <div className="mb-1 text-center text-[17px] font-black leading-tight tracking-wider text-white">
        {title}
        <div className="text-[11px] font-bold tracking-[0.2em] text-pink-200/80">PAYS × BET</div>
      </div>
      <div className="flex flex-1 flex-col gap-1">
        {rows.map((row) => (
          <PayRow key={row.key} row={row} lit={row.key === lit} />
        ))}
      </div>
    </div>
  );
}

export function PaytableColumns({ table, lit }: { table: FiveXPaytable; lit: PayKey | null }) {
  const left: Row[] = table.exact.map(({ symbol, payout }) => ({
    key: symbol,
    icons: [symbol, symbol, symbol],
    value: `${payout}×`,
  }));
  const right: Row[] = [
    { key: "JP524", icons: ["COIN_2X", "COIN_5X", "COIN_2X"], value: `${table.jackpot524}×` },
    { key: "JP424", icons: ["COIN_2X", "COIN_4X", "COIN_2X"], value: `${table.jackpot424}×` },
    { key: "ANY3_SEVENS", icons: ["RED_7", "BLUE_7", "PURPLE_7"], label: "ANY", value: `${table.any3Sevens}×` },
    { key: "ANY3_BAR_WITH_7BAR", icons: ["WHITE_BAR", "SEVEN_BAR", "RED_BAR"], label: "ANY", value: `${table.any3BarWithSevenBar}×` },
    { key: "ANY3_BAR_ONLY", icons: ["WHITE_BAR", "RED_BAR", "PURPLE_BAR"], label: "ANY", value: `${table.any3BarOnly}×` },
    { key: "COINS", icons: ["COIN_2X", "COIN_3X"], label: "COINS", value: "MULTIPLY" },
  ];
  return (
    <>
      <style>{`@keyframes fxPayRowLit { from { filter: brightness(1); } to { filter: brightness(1.35); } }`}</style>
      <Column side="left" title="3 OF A KIND" rows={left} lit={lit} />
      <Column side="right" title="SPECIALS" rows={right} lit={lit} />
    </>
  );
}

// --- Multiplier badge ------------------------------------------------------------------------

/** The coin maths for a win, as the steps the badge shows one by one, plus which reel to pulse
 * at each step (null = no pulse). Null when the win has no coin multiplier to explain. */
export function multiplierSteps(win: WinResult, reels: readonly FiveXSymbol[]): { text: string; reel: number | null }[] | null {
  if (!win.isWin || win.winType === "SPECIAL_JACKPOT" || win.bonusMultipliers.length === 0) return null;
  const coinReels = reels.map((s, i) => (s.startsWith("COIN_") ? i : -1)).filter((i) => i >= 0);
  const steps: { text: string; reel: number | null }[] = [];
  if (win.baseMultiplier > 0) steps.push({ text: `${win.baseMultiplier}×`, reel: null });
  win.bonusMultipliers.forEach((m, i) => {
    steps.push({ text: steps.length === 0 ? `${m}×` : `× ${m}×`, reel: coinReels[i] ?? null });
  });
  if (steps.length > 1) steps.push({ text: `= ${win.finalMultiplier}×`, reel: null });
  return steps;
}

/** Shows the first `shown` of `steps`, each popping in as it arrives. */
export function MultiplierBadge({ steps, shown }: { steps: string[]; shown: number }) {
  const done = shown >= steps.length && steps.length > 1;
  return (
    <div className="pointer-events-none absolute left-1/2 z-[6] -translate-x-1/2" style={{ top: 192 }}>
      <style>{`@keyframes fxBadgePop { 0% { transform: scale(0.2); opacity: 0; } 70% { transform: scale(1.25); opacity: 1; } 100% { transform: scale(1); } }`}</style>
      <div
        className="flex items-center gap-4 whitespace-nowrap rounded-full px-10 py-3"
        style={{
          background: "linear-gradient(180deg, rgba(60,6,36,0.92), rgba(24,2,16,0.92))",
          boxShadow: done
            ? "0 0 0 4px #ffd84a, 0 0 36px rgba(255,200,60,0.9)"
            : "0 0 0 3px #e6396f, 0 6px 20px rgba(0,0,0,0.6)",
          transition: "box-shadow 0.25s",
        }}
      >
        {steps.slice(0, shown).map((text, i) => (
          <span
            key={i}
            className="inline-block text-[64px] font-black leading-none"
            style={{ ...GOLD_TEXT, animation: "fxBadgePop 0.38s ease-out both" }}
          >
            {text}
          </span>
        ))}
        {shown === steps.length && <span className="text-[30px] font-black leading-none text-pink-100/90">BET</span>}
      </div>
    </div>
  );
}

// --- Win counter -----------------------------------------------------------------------------

/** How long the count-up runs, by how big the win is next to the bet. */
export function countUpMs(amount: number, bet: number): number {
  const ratio = bet > 0 ? amount / bet : 1;
  if (ratio < 2) return 900;
  if (ratio < 10) return 1500;
  if (ratio < 50) return 2400;
  return 3200;
}

const TICK_EVERY_MS = 85;

/** `amount` counting up from 0 over `durationMs` (ease-out), with coin ticks, then a ding. */
export function WinCounter({ amount, durationMs }: { amount: number; durationMs: number }) {
  const [value, setValue] = useState(0);
  const doneRef = useRef(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    doneRef.current = false;
    setDone(false);
    const start = performance.now();
    let lastTick = 0;
    let ticks = 0;
    let rafId = 0;
    const frame = (now: number) => {
      const t = Math.min((now - start) / durationMs, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(amount * eased);
      if (now - lastTick >= TICK_EVERY_MS && t < 1) {
        lastTick = now;
        sound.playCoinTick(ticks++);
      }
      if (t < 1) rafId = requestAnimationFrame(frame);
      else if (!doneRef.current) {
        doneRef.current = true;
        setValue(amount);
        setDone(true);
        sound.playCoinDing();
      }
    };
    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [amount, durationMs]);

  return (
    <div className="pointer-events-none absolute left-1/2 z-[6] -translate-x-1/2" style={{ top: 776 }}>
      <style>{`@keyframes fxCounterIn { from { transform: scale(0.5); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@keyframes fxCounterDone { 0% { transform: scale(1); } 40% { transform: scale(1.12); } 100% { transform: scale(1); } }`}</style>
      <div style={{ animation: "fxCounterIn 0.25s ease-out both" }}>
        <div
          className="flex min-w-[560px] flex-col items-center rounded-[28px] px-12 pb-3 pt-1"
          style={{
            background: "linear-gradient(180deg, rgba(60,6,36,0.94), rgba(24,2,16,0.94))",
            boxShadow: done ? "0 0 0 4px #ffd84a, 0 0 40px rgba(255,200,60,0.85)" : "0 0 0 3px #e6396f, 0 8px 24px rgba(0,0,0,0.6)",
            animation: done ? "fxCounterDone 0.45s ease-out" : undefined,
          }}
        >
          <span className="text-[24px] font-black tracking-[0.35em] text-pink-100/90">WIN</span>
          <span className="text-[96px] font-black leading-none tabular-nums" style={GOLD_TEXT}>
            {fmt(value)}
          </span>
        </div>
      </div>
    </div>
  );
}
