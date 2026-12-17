import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { PAY_SYMBOLS, REEL_COUNT, ROW_COUNT, WILD_REELS, isCoin, type Cell, type Collection, type Grid, type CVSymbol } from "./engine";
import { symbolUrl } from "./symbols";
import * as sound from "../shared/sound/soundEngine";
import { spinCellsFor } from "../shared/pixi/freeScroll";

/**
 * The 5x3 reels, drawn with plain DOM + CSS (every cell is its own short strip that scrolls down and
 * settles with a small bounce; the reels stop left to right). Cells marked `held` (Vault Lock'
 * sticky coins) stay put.
 */

export interface SpinOptions {
  fast: boolean;
  /** held[reel][row]: the cell doesn't spin. */
  held?: boolean[][];
  onReelLand?: (reel: number) => void;
}

export interface ReelsHandle {
  /** SPIN was pressed: every reel scrolls now, while the result is on its way; spin() then lands
   * them on it (see shared/pixi/freeScroll.ts — the same idea, for these DOM reels). */
  startSpin(fast: boolean): void;
  /** The spin didn't happen: the reels show what they showed before. */
  cancelSpin(): void;
  spin(grid: Grid, opts: SpinOptions): Promise<void>;
  /** Vault Lock: a small golden ball flies from each coin to the one collecting it, whose number goes
   * up as each ball hits. Ends showing `after`. */
  collect(collections: Collection[], after: Grid, fast: boolean): Promise<void>;
}

interface Anim {
  from: Grid;
  to: Grid;
  held: boolean[][];
  fillers: Cell[][][];
  ms: number[];
  go: boolean;
}

/** One golden ball on its way between two cells. */
interface Ball {
  id: number;
  from: [number, number];
  to: [number, number];
  delay: number;
}

const BALL_MS = 420;
const BALL_GAP_MS = 130;
const FAST_BALL_MS = 260;
const FAST_BALL_GAP_MS = 70;
/** After a coin's last ball: its "+total" is read before the next coin collects. */
const GAIN_MS = 450;

const MS_PER_CELL = 48;
const FAST_MS_PER_CELL = 26;
const BASE_CELLS = 9;
const STAGGER_CELLS = 4;
const FAST_BASE_CELLS = 5;
const FAST_STAGGER_CELLS = 2;

const FILLER_SYMBOLS: CVSymbol[] = [...PAY_SYMBOLS, ...PAY_SYMBOLS, "RED"];
/** startSpin's looping strip, in cells (shown twice in a row, so the loop has no seam). */
const LOOP_CELLS = 8;
/** spin() after startSpin: each reel still scrolls at least this many cells before it lands. */
const MIN_CELLS_AFTER_PRESPIN = 3;

function randomCell(reel: number): Cell {
  const pool = WILD_REELS.includes(reel) ? [...FILLER_SYMBOLS, "WILD" as const] : FILLER_SYMBOLS;
  const symbol = pool[Math.floor(Math.random() * pool.length)];
  return { symbol, value: symbol === "RED" ? [0.5, 1, 2, 3][Math.floor(Math.random() * 4)] : 0 };
}

export function randomGrid(): Grid {
  return Array.from({ length: REEL_COUNT }, (_, r) =>
    Array.from({ length: ROW_COUNT }, (): Cell => {
      const c = randomCell(r);
      return c.symbol === "RED" ? { symbol: "Q", value: 0 } : c;
    })
  );
}

/** Vault Lock: how visible the symbols behind the coins are (0 = hidden, 1 = fully clear). */
const BACKDROP_OPACITY = 0.28;
/** Coins and +1 SPIN stay clear in Vault Lock; every other symbol is only a dim backdrop. */
const isBackdrop = (c: Cell) => !isCoin(c.symbol) && c.symbol !== "PLUS";

/** Vault Lock's open positions come as BLANK: show a symbol there instead (picture only, it never
 * pays). Reels 1 and 2 draw from different symbols, so the backdrop can't look like an unpaid win.
 * `keep`: the board on show, whose backdrop symbols stay where they are. */
function withBackdrop(g: Grid, keep?: Grid): Grid {
  return g.map((reel, r) =>
    reel.map((c, row): Cell => {
      if (c.symbol !== "BLANK") return c;
      const shown = keep?.[r]?.[row];
      if (shown && shown.symbol !== "BLANK" && isBackdrop(shown)) return shown;
      const pool = r < 2 ? PAY_SYMBOLS.filter((_, i) => i % 2 === r) : PAY_SYMBOLS;
      return { symbol: pool[Math.floor(Math.random() * pool.length)], value: 0 };
    })
  );
}

export const keyOf = (reel: number, row: number) => `${reel},${row}`;

export function formatCoin(amount: number): string {
  if (amount >= 100000) return `${Math.round(amount / 1000)}K`;
  if (amount >= 10000) return `${(amount / 1000).toFixed(1)}K`;
  return amount.toFixed(2);
}

/** The amount on a coin: gold letters over a dark outline. */
const COIN_TEXT_GOLD = {
  backgroundImage: "linear-gradient(180deg, #fffbd6 0%, #ffe45c 45%, #ffc21a 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
} as const;
const COIN_TEXT_OUTLINE = {
  color: "#3a0f00",
  WebkitTextStroke: "9px #3a0f00",
  textShadow: "0 4px 4px rgba(0,0,0,0.7)",
} as const;

/** One symbol, fitted to its cell; coins carry their money value. */
export function SymbolView({ cell, bet, size }: { cell: Cell; bet: number; size: { w: number; h: number } }) {
  if (cell.symbol === "BLANK") return null;
  const coin = isCoin(cell.symbol);
  const box = Math.min(size.w, size.h) * (coin ? 0.86 : 0.9);
  return (
    <div className="relative flex items-center justify-center" style={{ width: size.w, height: size.h }}>
      <img src={symbolUrl(cell.symbol)} alt="" draggable={false} className="pointer-events-none select-none object-contain" style={{ width: box, height: box }} />
      {coin && cell.value > 0 && (
        <span
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-black tabular-nums"
          style={{ fontSize: Math.round(box * 0.24), fontFamily: "Arial Black, Arial, Helvetica, sans-serif" }}
        >
          {/* dark outline behind, gold on top: readable on the gold coin too */}
          <span aria-hidden className="absolute inset-0" style={COIN_TEXT_OUTLINE}>
            {formatCoin(cell.value * bet)}
          </span>
          <span className="relative" style={COIN_TEXT_GOLD}>
            {formatCoin(cell.value * bet)}
          </span>
        </span>
      )}
    </div>
  );
}

export interface ReelsProps {
  cellW: number;
  cellH: number;
  /** Bet the coin values are shown at. */
  bet: number;
  /** Winning cells to pulse (the rest dim), or null. */
  highlight: Set<string> | null;
  /** Vault Lock: sticky cells get a glowing plate. */
  sticky?: boolean[][] | null;
  initial?: Grid;
}

export const Reels = forwardRef<ReelsHandle, ReelsProps>(function Reels({ cellW, cellH, bet, highlight, sticky, initial }, ref) {
  const [grid, setGridState] = useState<Grid>(() => initial ?? randomGrid());
  const gridRef = useRef(grid);
  const setGrid = useCallback((g: Grid) => {
    gridRef.current = g;
    setGridState(g);
  }, []);
  const [anim, setAnim] = useState<Anim | null>(null);
  /** startSpin's scrolling: each cell's looping strip, and the time per cell. */
  const [preSpin, setPreSpin] = useState<{ strips: Cell[][][]; per: number; at: number } | null>(null);
  const preSpinRef = useRef(preSpin);
  preSpinRef.current = preSpin;
  const timers = useRef<number[]>([]);
  const [balls, setBalls] = useState<{ list: Ball[]; ms: number } | null>(null);
  /** Per cell: how many balls have hit it (replays its bump) and the "+total" shown on it. */
  const [hits, setHits] = useState<Map<string, number>>(new Map());
  const [gains, setGains] = useState<Map<string, string> | null>(null);
  const ballId = useRef(0);

  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t));
    },
    []
  );

  const startSpin = useCallback((fast: boolean) => {
    // each strip starts on the symbol the cell shows now, so nothing jumps when it starts moving
    const strips = Array.from({ length: REEL_COUNT }, (_, r) =>
      Array.from({ length: ROW_COUNT }, (_, row) => [gridRef.current[r][row], ...Array.from({ length: LOOP_CELLS - 1 }, () => randomCell(r))])
    );
    setPreSpin({ strips, per: fast ? FAST_MS_PER_CELL : MS_PER_CELL, at: performance.now() });
  }, []);

  const cancelSpin = useCallback(() => setPreSpin(null), []);

  const spin = useCallback(
    (result: Grid, opts: SpinOptions) =>
      new Promise<void>((resolve) => {
        const to = withBackdrop(result);
        const held = opts.held ?? to.map((reel) => reel.map(() => false));
        const per = opts.fast ? FAST_MS_PER_CELL : MS_PER_CELL;
        // every spin takes 3s from SPIN (shared/pixi/freeScroll.ts): a quick answer keeps the reels
        // scrolling until then; a late one lands them right away, still left to right. A reel's run
        // here counts from now and takes (cells + 1) × per ms.
        const pre = preSpinRef.current;
        const scrolled = pre ? (performance.now() - pre.at) / per : null;
        setPreSpin(null);
        const counts = Array.from({ length: REEL_COUNT }, (_, r) =>
          scrolled === null
            ? opts.fast ? FAST_BASE_CELLS + r * FAST_STAGGER_CELLS : BASE_CELLS + r * STAGGER_CELLS
            : Math.max(MIN_CELLS_AFTER_PRESPIN, Math.round(spinCellsFor(r, REEL_COUNT, per, per, scrolled + MIN_CELLS_AFTER_PRESPIN, per / MS_PER_CELL) - scrolled))
        );
        const fillers = counts.map((n, r) => Array.from({ length: ROW_COUNT }, () => Array.from({ length: n }, () => randomCell(r))));
        const ms = counts.map((n) => (n + 1) * per);
        setAnim({ from: gridRef.current, to, held, fillers, ms, go: false });
        // two frames: the strips render at their start offset first, then the transition runs
        requestAnimationFrame(() => requestAnimationFrame(() => setAnim((a) => (a ? { ...a, go: true } : a))));
        ms.forEach((t, r) => {
          const allHeld = held[r].every(Boolean);
          if (!allHeld) timers.current.push(window.setTimeout(() => opts.onReelLand?.(r), t + 40));
        });
        const total = Math.max(...ms.filter((_, r) => !held[r].every(Boolean)), 0) + 120;
        timers.current.push(
          window.setTimeout(() => {
            setGrid(to);
            setAnim(null);
            resolve();
          }, total)
        );
      }),
    [setGrid]
  );

  const collect = useCallback(
    async (collections: Collection[], after: Grid, fast: boolean) => {
      const wait = (ms: number) => new Promise<void>((res) => timers.current.push(window.setTimeout(res, ms)));
      const ms = fast ? FAST_BALL_MS : BALL_MS;
      const gap = fast ? FAST_BALL_GAP_MS : BALL_GAP_MS;
      const symbolAt = ([r, row]: [number, number]) => after[r][row].symbol;
      // all the gold coins collect together, then the green ones one by one (they also take the golds)
      const golds = collections.filter((c) => symbolAt(c.at) === "GOLD");
      const steps = [...(golds.length > 0 ? [golds] : []), ...collections.filter((c) => symbolAt(c.at) !== "GOLD").map((c) => [c])];
      for (const step of steps) {
        setBalls({ ms, list: step.flatMap((c) => c.from.map((f, i) => ({ id: ++ballId.current, from: f.at, to: c.at, delay: i * gap }))) });
        const most = Math.max(...step.map((c) => c.from.length));
        for (let i = 0; i < most; i++) {
          await wait(i === 0 ? ms : gap);
          const hit = step.filter((c) => i < c.from.length);
          setGrid(
            gridRef.current.map((reel, r) =>
              reel.map((cell, row) => {
                const c = hit.find((h) => h.at[0] === r && h.at[1] === row);
                return c ? { ...cell, value: cell.value + c.from[i].x } : cell;
              })
            )
          );
          setHits((prev) => {
            const next = new Map(prev);
            hit.forEach((c) => next.set(keyOf(...c.at), (next.get(keyOf(...c.at)) ?? 0) + 1));
            return next;
          });
          sound.playCoinTick(i);
        }
        setBalls(null);
        setGains(new Map(step.map((c) => [keyOf(...c.at), `+${(c.gainX * bet).toFixed(2)}`])));
        await wait(fast ? GAIN_MS / 2 : GAIN_MS);
      }
      setGrid(withBackdrop(after, gridRef.current));
      await wait(fast ? 200 : 500);
      setGains(null);
      setHits(new Map());
    },
    [bet, setGrid]
  );

  useImperativeHandle(ref, () => ({ startSpin, cancelSpin, spin, collect }), [startSpin, cancelSpin, spin, collect]);

  const size = { w: cellW, h: cellH };
  /** Vault Lock is playing: only the coins are in focus. */
  const coinsOnly = !!sticky;
  return (
    <div className="relative" style={{ width: cellW * REEL_COUNT, height: cellH * ROW_COUNT }}>
      <style>{REEL_KEYFRAMES}</style>
      {Array.from({ length: REEL_COUNT }, (_, r) =>
        Array.from({ length: ROW_COUNT }, (_, row) => {
          const k = keyOf(r, row);
          const isHeld = anim ? anim.held[r][row] : false;
          const spinning = anim !== null && !isHeld;
          const dim = highlight !== null && !highlight.has(k);
          const pulse = highlight !== null && highlight.has(k);
          const flash = gains?.get(k);
          const hit = hits.get(k) ?? 0;
          const stuck = sticky?.[r]?.[row] ?? false;
          const cell = anim ? (isHeld ? anim.to[r][row] : null) : grid[r][row];
          return (
            <div key={k} className="absolute overflow-hidden" style={{ left: r * cellW, top: row * cellH, width: cellW, height: cellH }}>
              {stuck && (
                <div
                  className="absolute inset-[6px] rounded-2xl"
                  style={{ background: "radial-gradient(circle, rgba(255,214,90,0.35) 0%, rgba(255,160,20,0.12) 60%, rgba(0,0,0,0) 75%)", boxShadow: "inset 0 0 0 3px rgba(255,214,90,0.55)" }}
                />
              )}
              {preSpin && !anim ? (
                // startSpin: the cell's strip loops downward, blurred, until spin() takes over
                <div
                  className="absolute left-0 top-0"
                  style={{ animation: `flLoop ${LOOP_CELLS * preSpin.per}ms linear infinite`, ["--loop" as string]: `${-LOOP_CELLS * cellH}px`, willChange: "transform" }}
                >
                  {[...preSpin.strips[r][row], ...preSpin.strips[r][row]].map((c, i) => (
                    <div key={i} style={{ height: cellH, opacity: coinsOnly && isBackdrop(c) ? BACKDROP_OPACITY : 1, filter: "blur(1.2px)" }}>
                      <SymbolView cell={c} bet={bet} size={size} />
                    </div>
                  ))}
                </div>
              ) : spinning && anim ? (
                <div
                  className="absolute left-0 top-0"
                  style={{
                    transform: `translateY(${anim.go ? 0 : -(anim.fillers[r][row].length + 1) * cellH}px)`,
                    transition: anim.go ? `transform ${anim.ms[r]}ms cubic-bezier(0.3, 0.05, 0.35, 1.06)` : "none",
                    willChange: "transform",
                  }}
                >
                  {[anim.to[r][row], ...anim.fillers[r][row], anim.from[r][row]].map((c, i) => (
                    <div key={i} style={{ height: cellH, opacity: coinsOnly && isBackdrop(c) ? BACKDROP_OPACITY : 1, filter: i > 0 && i <= anim.fillers[r][row].length ? "blur(1.2px)" : undefined }}>
                      <SymbolView cell={c} bet={bet} size={size} />
                    </div>
                  ))}
                </div>
              ) : (
                cell && (
                  <div
                    key={hit}
                    className="absolute inset-0"
                    style={{
                      opacity: coinsOnly && isBackdrop(cell) ? BACKDROP_OPACITY : dim && !coinsOnly ? 0.32 : 1,
                      transition: "opacity 200ms",
                      animation: pulse ? "cvPulse 0.6s ease-in-out infinite" : hit > 0 ? "cvCollect 0.35s ease-out" : undefined,
                    }}
                  >
                    <SymbolView cell={cell} bet={bet} size={size} />
                  </div>
                )
              )}
              {pulse && <div className="pointer-events-none absolute inset-[4px] rounded-2xl" style={{ boxShadow: "inset 0 0 0 4px #ffe066, 0 0 22px rgba(255,224,102,0.8)" }} />}
              {flash && (
                <div
                  key={flash}
                  className="pointer-events-none absolute left-1/2 top-[18%] z-10 whitespace-nowrap rounded-full border-2 border-[#ffd23f] px-4 py-1 text-[30px] font-black text-[#fff3b0]"
                  style={{ background: "rgba(40,90,10,0.92)", textShadow: "0 2px 0 #052e16", animation: "cvGain 1.3s ease-out forwards" }}
                >
                  {flash}
                </div>
              )}
            </div>
          );
        })
      )}
      {balls?.list.map((b) => (
        <div
          key={b.id}
          className="pointer-events-none absolute z-20"
          style={{
            left: (b.from[0] + 0.5) * cellW,
            top: (b.from[1] + 0.5) * cellH,
            ["--dx" as string]: `${(b.to[0] - b.from[0]) * cellW}px`,
            ["--dy" as string]: `${(b.to[1] - b.from[1]) * cellH}px`,
            animation: `flBall ${balls.ms}ms cubic-bezier(0.45, 0, 0.8, 0.6) ${b.delay}ms both`,
          }}
        >
          <div
            className="h-[46px] w-[46px] rounded-full"
            style={{
              margin: "-23px 0 0 -23px",
              background: "radial-gradient(circle at 35% 30%, #fffef0 0%, #ffe45c 35%, #f5a800 75%, #a85a00 100%)",
              boxShadow: "0 0 16px 6px rgba(255,220,90,0.9), 0 0 42px 14px rgba(255,170,20,0.55)",
            }}
          />
        </div>
      ))}
    </div>
  );
});

const REEL_KEYFRAMES = `
  @keyframes flLoop { from { transform: translateY(var(--loop)) } to { transform: translateY(0) } }
  @keyframes cvPulse { 0%, 100% { transform: scale(1) } 50% { transform: scale(1.1) } }
  @keyframes cvCollect { 0% { transform: scale(1); filter: brightness(1) } 35% { transform: scale(1.22); filter: brightness(1.9) } 100% { transform: scale(1); filter: brightness(1) } }
  @keyframes flBall { 0% { opacity: 0; transform: translate(0, 0) scale(0.3) } 18% { opacity: 1; transform: translate(0, 0) scale(1.15) } 97% { opacity: 1; transform: translate(var(--dx), var(--dy)) scale(0.85) } 100% { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(1.5) } }
  @keyframes cvGain { 0% { opacity: 0; transform: translate(-50%, 14px) scale(.6) } 15% { opacity: 1; transform: translate(-50%, 0) scale(1.08) } 80% { opacity: 1 } 100% { opacity: 0; transform: translate(-50%, -60px) } }
`;
