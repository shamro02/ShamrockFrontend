import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { PAY_SYMBOLS, REEL_COUNT, ROW_COUNT, WILD_REELS, isCoin, type Cell, type Collection, type Grid, type CVSymbol } from "./engine";
import { symbolUrl } from "./symbols";
import * as sound from "../shared/sound/soundEngine";

/**
 * The 5x3 reels, drawn with plain DOM. While spinning, every cell shows SLOTS picture slots that are
 * always on the page: one frame loop moves them down and, as a slot leaves the window, gives it the
 * next symbol to come in from the top (real reels recycle the same way). So nothing is built when SPIN
 * is pressed or when the answer arrives — building long strips of blurred pictures at those two moments
 * froze phones for 150–380 ms on every spin (the "jerk", worst in autoplay).
 *
 * Motion: the reels scroll at one steady speed from the press (while the server answers), keep that
 * speed when the answer comes, then each slows down over its last DECEL_CELLS cells, goes a little past
 * and settles back; they stop left to right. Speed and timing as the other slot games (Gold Bar 7s'
 * speed, Crystal Clover's stops). Cells marked `held` (Vault Lock's sticky coins) stay put.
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

/** One reel's movement: `pos` = how many cells it has scrolled (symbol k of its sequence sits exactly in
 * the window at pos = k). Free until the answer; then it lands on cell `land`. */
interface ReelMotion {
  /** Steady scrolling: pos = (t - freeFrom) / per. */
  freeFrom: number;
  /** Set when the answer is in. */
  land: {
    /** pos when the answer came, and when. */
    pos0: number;
    t0: number;
    /** Slowing down starts here (pos land - DECEL_CELLS). */
    decelAt: number;
    /** Slowing down to land + bounce, then settling back to land. */
    decelMs: number;
    bounce: number;
    bounceMs: number;
    target: number;
    landed: boolean;
  } | null;
  /** Every cell of this reel is held (Vault Lock): it doesn't move. */
  still: boolean;
}

interface Motion {
  per: number;
  reels: ReelMotion[];
  held: boolean[][];
  /** Per cell: the symbols it scrolls through, by index (0 = what it showed when it started). */
  seq: Map<number, Cell>[][];
  /** Per cell, per slot: the sequence index the slot shows now. */
  painted: number[][][];
  raf: number;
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

/** Scroll speed — ms for one cell to pass, as the other slot games (Gold Bar 7s: 55). Turbo: 2.5x faster. */
const MS_PER_CELL = 55;
const FAST_MS_PER_CELL = 22;
/** When each reel stops, from the press: the first, then each next reel this much later (Crystal
 * Clover's 900 + 350 per reel; turbo 0.4 of it). */
const FIRST_STOP_MS = 900;
const STOP_STEP_MS = 350;
const FAST_FIRST_STOP_MS = 360;
const FAST_STOP_STEP_MS = 140;
/** A slow answer: the reels still stop one after another, at least this far apart. */
const MIN_STOP_GAP_MS = 150;
const FAST_MIN_STOP_GAP_MS = 70;
/** Cells covered while slowing down (it starts at the scrolling speed, so there's no jump). */
const DECEL_CELLS = 3;
/** How far past its stop a reel goes (cells) before settling back, and how long settling takes. */
const BOUNCE_CELLS = 0.08;
const FAST_BOUNCE_CELLS = 0.05;
const BOUNCE_MS = 180;
const FAST_BOUNCE_MS = 100;
/** Picture slots per cell: two can be in the window at once; the others wait above, already painted. */
const SLOTS = 4;

const FILLER_SYMBOLS: CVSymbol[] = [...PAY_SYMBOLS, ...PAY_SYMBOLS, "RED"];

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

/** Paints a spinning slot (the same picture as SymbolView, set directly — it changes many times a
 * second while the reels spin, without React). */
function paintSlot(slot: HTMLDivElement, cell: Cell, bet: number, size: { w: number; h: number }, coinsOnly: boolean): void {
  const img = slot.querySelector("img")!;
  const coinText = slot.querySelector<HTMLSpanElement>("[data-coin]")!;
  if (cell.symbol === "BLANK") {
    img.style.display = "none";
    coinText.style.display = "none";
    return;
  }
  const coin = isCoin(cell.symbol);
  const box = Math.min(size.w, size.h) * (coin ? 0.86 : 0.9);
  const url = symbolUrl(cell.symbol);
  if (img.getAttribute("src") !== url) img.setAttribute("src", url);
  img.style.display = "";
  img.style.width = img.style.height = `${box}px`;
  slot.style.opacity = coinsOnly && isBackdrop(cell) ? String(BACKDROP_OPACITY) : "1";
  if (coin && cell.value > 0) {
    const text = formatCoin(cell.value * bet);
    coinText.style.display = "";
    coinText.style.fontSize = `${Math.round(box * 0.24)}px`;
    coinText.querySelectorAll("span").forEach((s) => (s.textContent = text));
  } else {
    coinText.style.display = "none";
  }
}

/** A spinning slot's frame (painted by paintSlot). Never re-rendered by React. */
const SpinSlot = memo(function SpinSlot({ w, h, slotRef }: { w: number; h: number; slotRef: (el: HTMLDivElement | null) => void }) {
  return (
    <div ref={slotRef} className="absolute left-0 top-0" style={{ width: w, height: h, willChange: "transform" }}>
      <div className="relative flex items-center justify-center" style={{ width: w, height: h }}>
        <img alt="" draggable={false} className="pointer-events-none select-none object-contain" style={{ display: "none" }} />
        <span
          data-coin
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap font-black tabular-nums"
          style={{ display: "none", fontFamily: "Arial Black, Arial, Helvetica, sans-serif" }}
        >
          <span aria-hidden className="absolute inset-0" style={COIN_TEXT_OUTLINE} />
          <span className="relative" style={COIN_TEXT_GOLD} />
        </span>
      </div>
    </div>
  );
});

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

const ReelsView = forwardRef<ReelsHandle, ReelsProps>(function Reels({ cellW, cellH, bet, highlight, sticky, initial }, ref) {
  const [grid, setGridState] = useState<Grid>(() => initial ?? randomGrid());
  const gridRef = useRef(grid);
  const setGrid = useCallback((g: Grid) => {
    gridRef.current = g;
    setGridState(g);
  }, []);
  /** The reels are moving: the cells show their spinning slots (held ones keep their symbol). */
  const [moving, setMoving] = useState<{ held: boolean[][] } | null>(null);
  const motionRef = useRef<Motion | null>(null);
  /** slots[reel][row][slot] */
  const slotEls = useRef<(HTMLDivElement | null)[][][]>(Array.from({ length: REEL_COUNT }, () => Array.from({ length: ROW_COUNT }, () => Array(SLOTS).fill(null))));
  const slotRefs = useRef(
    Array.from({ length: REEL_COUNT }, (_, r) =>
      Array.from({ length: ROW_COUNT }, (_, row) => Array.from({ length: SLOTS }, (_, j) => (el: HTMLDivElement | null) => void (slotEls.current[r][row][j] = el)))
    )
  );
  const betRef = useRef(bet);
  betRef.current = bet;
  const coinsOnlyRef = useRef(!!sticky);
  coinsOnlyRef.current = !!sticky;
  const timers = useRef<number[]>([]);
  const [balls, setBalls] = useState<{ list: Ball[]; ms: number } | null>(null);
  /** Per cell: how many balls have hit it (replays its bump) and the "+total" shown on it. */
  const [hits, setHits] = useState<Map<string, number>>(new Map());
  const [gains, setGains] = useState<Map<string, string> | null>(null);
  const ballId = useRef(0);

  const stopMotion = useCallback(() => {
    const m = motionRef.current;
    if (m) cancelAnimationFrame(m.raf);
    motionRef.current = null;
  }, []);

  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      stopMotion();
    },
    [stopMotion]
  );

  /** Where reel r is now (cells scrolled). */
  const posOf = (m: Motion, rm: ReelMotion, t: number): number => {
    const L = rm.land;
    if (!L) return Math.max(0, (t - rm.freeFrom) / m.per);
    const decelStart = L.t0 + (L.decelAt - L.pos0) * m.per;
    if (t < decelStart) return L.pos0 + (t - L.t0) / m.per;
    const u = (t - decelStart) / L.decelMs;
    const reach = DECEL_CELLS + L.bounce;
    // slows down evenly from the scrolling speed to a stop just past the target...
    if (u < 1) return L.decelAt + reach * (1 - (1 - u) * (1 - u));
    // ...then settles back onto it
    const v = (t - decelStart - L.decelMs) / L.bounceMs;
    if (v < 1) return L.target + L.bounce * (1 + Math.cos(Math.PI * v)) / 2;
    return L.target;
  };

  /** Moves (and, as they come round, repaints) every spinning slot — once per frame. */
  const frame = useCallback(
    (t: number) => {
      const m = motionRef.current;
      if (!m) return;
      const size = { w: cellW, h: cellH };
      m.reels.forEach((rm, r) => {
        if (rm.still) return;
        const pos = posOf(m, rm, t);
        const base = Math.floor(pos);
        for (let row = 0; row < ROW_COUNT; row++) {
          if (m.held[r][row]) continue;
          for (let k = base; k < base + SLOTS; k++) {
            const j = k % SLOTS;
            const el = slotEls.current[r][row][j];
            if (!el) continue;
            if (m.painted[r][row][j] !== k) {
              let cell = m.seq[r][row].get(k);
              if (!cell) {
                cell = randomCell(r);
                m.seq[r][row].set(k, cell);
              }
              paintSlot(el, cell, betRef.current, size, coinsOnlyRef.current);
              m.painted[r][row][j] = k;
            }
            el.style.transform = `translate3d(0, ${((pos - k) * cellH).toFixed(1)}px, 0)`;
          }
        }
      });
      m.raf = requestAnimationFrame(frame);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cellW, cellH]
  );

  /** Starts every (not held) cell scrolling from the symbol it shows now. */
  const begin = useCallback(
    (per: number, held: boolean[][], at: number) => {
      stopMotion();
      const m: Motion = {
        per,
        held,
        reels: Array.from({ length: REEL_COUNT }, (_, r) => ({ freeFrom: at, land: null, still: held[r].every(Boolean) })),
        seq: Array.from({ length: REEL_COUNT }, (_, r) => Array.from({ length: ROW_COUNT }, (_, row) => new Map([[0, gridRef.current[r][row]]]))),
        painted: Array.from({ length: REEL_COUNT }, () => Array.from({ length: ROW_COUNT }, () => Array(SLOTS).fill(-1))),
        raf: 0,
      };
      motionRef.current = m;
      // painted and placed now, so the first frame on screen already shows them where the cells were
      frame(at);
      setMoving({ held });
    },
    [frame, stopMotion]
  );

  const startSpin = useCallback(
    (fast: boolean) => {
      const held = Array.from({ length: REEL_COUNT }, () => Array(ROW_COUNT).fill(false));
      begin(fast ? FAST_MS_PER_CELL : MS_PER_CELL, held, performance.now());
    },
    [begin]
  );

  const cancelSpin = useCallback(() => {
    stopMotion();
    setMoving(null);
  }, [stopMotion]);

  const spin = useCallback(
    (result: Grid, opts: SpinOptions) =>
      new Promise<void>((resolve) => {
        const to = withBackdrop(result);
        const held = opts.held ?? to.map((reel) => reel.map(() => false));
        const now = performance.now();
        // not already scrolling since startSpin (a bonus spin): start now
        if (!motionRef.current) begin(opts.fast ? FAST_MS_PER_CELL : MS_PER_CELL, held, now);
        const m = motionRef.current!;
        m.held = held;
        const per = m.per;
        const fast = per === FAST_MS_PER_CELL;
        const pressedAt = m.reels[0].freeFrom;
        const bounce = fast ? FAST_BOUNCE_CELLS : BOUNCE_CELLS;
        const bounceMs = fast ? FAST_BOUNCE_MS : BOUNCE_MS;
        // slowing down from the scrolling speed to a stop, evenly: twice the time the cells take at full speed
        const decelMs = 2 * (DECEL_CELLS + bounce) * per;
        let lastStop = -Infinity;
        const ends: number[] = [];
        m.reels.forEach((rm, r) => {
          rm.still = held[r].every(Boolean);
          const pos0 = posOf(m, rm, now);
          // when this reel should stop (from the press), never sooner than the cells it must still pass
          const wanted = pressedAt + (fast ? FAST_FIRST_STOP_MS + r * FAST_STOP_STEP_MS : FIRST_STOP_MS + r * STOP_STEP_MS);
          const stopAt = Math.max(wanted, lastStop + (fast ? FAST_MIN_STOP_GAP_MS : MIN_STOP_GAP_MS));
          // the target cell: reached at stopAt, at least SLOTS cells ahead (its slot isn't painted yet)
          const target = Math.max(Math.ceil(pos0 + (stopAt - now - decelMs) / per + DECEL_CELLS), Math.floor(pos0) + SLOTS);
          rm.land = { pos0, t0: now, decelAt: target - DECEL_CELLS, decelMs, bounce, bounceMs, target, landed: false };
          const landAt = now + (target - DECEL_CELLS - pos0) * per + decelMs;
          lastStop = landAt;
          for (let row = 0; row < ROW_COUNT; row++) {
            m.seq[r][row].set(target, to[r][row]);
            m.seq[r][row].set(target + 1, randomCell(r)); // peeks in at the top while it goes past
          }
          if (!rm.still) {
            timers.current.push(window.setTimeout(() => opts.onReelLand?.(r), landAt - now));
            ends.push(landAt + bounceMs);
          }
        });
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          stopMotion();
          setGrid(to);
          setMoving(null);
          resolve();
        };
        const total = Math.max(now, ...ends) - now + 60;
        // the frame loop lands them; this ends the spin even if frames stop coming (page in the background)
        timers.current.push(window.setTimeout(finish, total));
      }),
    [begin, setGrid, stopMotion]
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
          const isHeld = moving ? moving.held[r][row] : false;
          const spinning = moving !== null && !isHeld;
          const dim = highlight !== null && !highlight.has(k);
          const pulse = highlight !== null && highlight.has(k);
          const flash = gains?.get(k);
          const hit = hits.get(k) ?? 0;
          const stuck = sticky?.[r]?.[row] ?? false;
          const cell = spinning ? null : grid[r][row];
          return (
            <div key={k} className="absolute overflow-hidden" style={{ left: r * cellW, top: row * cellH, width: cellW, height: cellH }}>
              {stuck && (
                <div
                  className="absolute inset-[6px] rounded-2xl"
                  style={{ background: "radial-gradient(circle, rgba(255,214,90,0.35) 0%, rgba(255,160,20,0.12) 60%, rgba(0,0,0,0) 75%)", boxShadow: "inset 0 0 0 3px rgba(255,214,90,0.55)" }}
                />
              )}
              {/* the spinning slots: always here (painted and moved by the frame loop), shown while it spins */}
              <div className="absolute inset-0" style={{ visibility: spinning ? "visible" : "hidden" }}>
                {slotRefs.current[r][row].map((setRef, j) => (
                  <SpinSlot key={j} w={cellW} h={cellH} slotRef={setRef} />
                ))}
              </div>
              {cell && (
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


/** Re-renders only when what it shows changes (not on every balance / button change of the game). */
export const Reels = memo(ReelsView);
const REEL_KEYFRAMES = `
  @keyframes cvPulse { 0%, 100% { transform: scale(1) } 50% { transform: scale(1.1) } }
  @keyframes cvCollect { 0% { transform: scale(1); filter: brightness(1) } 35% { transform: scale(1.22); filter: brightness(1.9) } 100% { transform: scale(1); filter: brightness(1) } }
  @keyframes flBall { 0% { opacity: 0; transform: translate(0, 0) scale(0.3) } 18% { opacity: 1; transform: translate(0, 0) scale(1.15) } 97% { opacity: 1; transform: translate(var(--dx), var(--dy)) scale(0.85) } 100% { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(1.5) } }
  @keyframes cvGain { 0% { opacity: 0; transform: translate(-50%, 14px) scale(.6) } 15% { opacity: 1; transform: translate(-50%, 0) scale(1.08) } 80% { opacity: 1 } 100% { opacity: 0; transform: translate(-50%, -60px) } }
`;
