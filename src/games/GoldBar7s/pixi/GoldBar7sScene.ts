import { Application, Container, Graphics } from "pixi.js";
import { Reel } from "./Reel";
import { loadSymbolTextures } from "./symbols";
import type { Cell } from "../engine";

export const REEL_COUNT = 5;
export const ROW_COUNT = 3;
/** Cell geometry in frame.webp's pixels (1832x859): the five silver drums run x 262-1566, y 292-677,
 * one column per drum. The canvas sits on top of the frame there (see GoldBar7sGame.tsx). */
export const CELL_WIDTH = 250;
export const COLUMN_GAP = 11;
export const GRID_WIDTH = REEL_COUNT * CELL_WIDTH + (REEL_COUNT - 1) * COLUMN_GAP;
/** The reel window's height (the drums' full height). */
export const GRID_HEIGHT = 385;
/** Row pitch — tighter than a third of the window, so the rows sit close together and the next
 * strip cell peeks in at the top and bottom edges. */
export const CELL_HEIGHT = 108;
/** Top of row 0 inside the window (the 3 rows are centred). */
const ROW_OFFSET = Math.round((GRID_HEIGHT - ROW_COUNT * CELL_HEIGHT) / 2);
/** The box each symbol is fitted into — taller than a row: a symbol's neighbours on the strip are
 * always blank, so it never touches another symbol. */
const SYMBOL_W = 236;
const SYMBOL_H = 140;

// --- Spin (same model as Buffalo 777 / Sizzling 7s: timed in cells, one shared speed) ---------
/** ms for one row to scroll past at full speed — lower is faster. */
const MS_PER_CELL = 55;
const SCROLL_SPEED = CELL_HEIGHT / MS_PER_CELL;
/** Cells reel 1 scrolls before it starts slowing down. */
const MIN_SPIN_CELLS = 14;
/** Extra cells each next reel scrolls — the left-to-right staggered stop. Even, so every reel's
 * strip phase lines up the same way. */
const STOP_STAGGER_CELLS = 6;
/** Cells covered while slowing down (>= 3: the landing itself is 3 cells). */
const DECEL_CELLS = 4;
/** Turbo scrolls faster over the same cells: same shape, compressed in time. */
const TURBO_SPEED_MULTIPLIER = 2.5;

// --- Win look: winning symbols pulse, the rest dim -------------------------------------------
const PULSE_PERIOD_MS = 560;
/** How much a winning symbol grows at the top of its pulse. */
const PULSE_GROWTH = 0.14;
/** Brightness of the symbols that aren't part of the win. */
const DIM_ALPHA = 0.35;
/** Each winning line is shown for this long (only its symbols pulse). */
const LINE_SHOW_MS = 1300;

export type PaylinePattern = readonly [number, number, number, number, number];

export interface WinLine {
  lineNumber: number;
  positions: [number, number][];
}

const keyOf = (reel: number, row: number) => `${reel},${row}`;

export class GoldBar7sScene {
  private root: Container;
  private reels: Reel[] = [];
  private paylines: readonly PaylinePattern[] = [];
  private stopLineShow: (() => void) | null = null;
  private pulseRaf = 0;
  /** Every winning cell of the current spin. */
  private winners: [number, number][] = [];
  /** The cells pulsing right now (all winners, or the line on show). */
  private pulsing = new Set<string>();

  private constructor(app: Application, textures: Awaited<ReturnType<typeof loadSymbolTextures>>) {
    this.root = new Container();
    app.stage.addChild(this.root);

    for (let i = 0; i < REEL_COUNT; i++) {
      const reelWindow = new Container();
      reelWindow.x = i * (CELL_WIDTH + COLUMN_GAP);
      const mask = new Graphics().rect(0, 0, CELL_WIDTH, GRID_HEIGHT).fill({ color: 0xffffff });
      reelWindow.addChild(mask);
      reelWindow.mask = mask;
      const reel = new Reel(textures, CELL_WIDTH, CELL_HEIGHT, SYMBOL_W, SYMBOL_H);
      // The strip scrolls by moving reel.container; this holder centres the rows in the window.
      const holder = new Container();
      holder.y = ROW_OFFSET;
      holder.addChild(reel.container);
      reelWindow.addChild(holder);
      reel.showRandomIdle();
      this.root.addChild(reelWindow);
      this.reels.push(reel);
    }

  }

  static async create(app: Application): Promise<GoldBar7sScene> {
    return new GoldBar7sScene(app, await loadSymbolTextures());
  }

  setPaylines(paylines: readonly PaylinePattern[]): void {
    this.paylines = paylines;
  }

  /** Spins every reel and lands on `grid[reel][row]`: all reels scroll together at one speed and
   * stop left to right. `onReelLand(i)` fires as each reel reaches its stop. */
  async spin(grid: Cell[][], turbo = false, onReelLand?: (index: number) => void): Promise<void> {
    this.clearWinHighlights();
    const speed = SCROLL_SPEED * (turbo ? TURBO_SPEED_MULTIPLIER : 1);
    const startTime = performance.now();
    await Promise.all(
      this.reels.map((reel, i) => reel.spinTo(grid[i], MIN_SPIN_CELLS + i * STOP_STAGGER_CELLS, speed, DECEL_CELLS, startTime, () => onReelLand?.(i)))
    );
  }

  /** Marks the spin's winning cells (line wins and paying / triggering Gold Bricks): they pulse and
   * every other symbol dims, until the next spin. */
  showWin(lines: WinLine[], brickPositions: [number, number][]): void {
    const seen = new Set<string>();
    this.winners = [];
    for (const [reel, row] of [...brickPositions, ...lines.flatMap((l) => l.positions)]) {
      const k = keyOf(reel, row);
      if (seen.has(k)) continue;
      seen.add(k);
      this.winners.push([reel, row]);
    }
    this.reels.forEach((reel, r) => {
      const rows = new Set(this.winners.filter(([wr]) => wr === r).map(([, row]) => row));
      reel.dimExcept(rows, DIM_ALPHA);
    });
    this.setPulsing(this.winners);
    this.startPulse();
  }

  private setPulsing(cells: [number, number][]): void {
    // Cells leaving the set go back to their resting size.
    const next = new Set(cells.map(([r, row]) => keyOf(r, row)));
    for (const k of this.pulsing) {
      if (next.has(k)) continue;
      const [r, row] = k.split(",").map(Number);
      this.reels[r]?.cellAt(row)?.content.scale.set(1);
    }
    this.pulsing = next;
  }

  private startPulse(): void {
    cancelAnimationFrame(this.pulseRaf);
    if (this.winners.length === 0) return;
    const start = performance.now();
    const tick = (now: number) => {
      // 1 -> 1 + growth -> 1 over one period, starting at rest.
      const wave = 0.5 - 0.5 * Math.cos((((now - start) % PULSE_PERIOD_MS) / PULSE_PERIOD_MS) * Math.PI * 2);
      const scale = 1 + PULSE_GROWTH * wave;
      for (const k of this.pulsing) {
        const [r, row] = k.split(",").map(Number);
        this.reels[r]?.cellAt(row)?.content.scale.set(scale);
      }
      this.pulseRaf = requestAnimationFrame(tick);
    };
    this.pulseRaf = requestAnimationFrame(tick);
  }

  /** Shows each winning line in turn: only its symbols pulse (no line is drawn). Then
   * every winner pulses again. `onLine` reports the line on show (null at the end). */
  playLineShow(lines: WinLine[], onLine: (lineNumber: number | null) => void): Promise<void> {
    this.stopLineShow?.();
    const shown = lines.filter((l) => this.paylines[l.lineNumber - 1]);
    if (shown.length === 0) {
      onLine(null);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let index = -1;
      let timer = 0;
      const finish = () => {
        window.clearTimeout(timer);
        this.stopLineShow = null;
        this.setPulsing(this.winners);
        onLine(null);
        resolve();
      };
      const next = () => {
        index++;
        if (index >= shown.length) {
          finish();
          return;
        }
        const l = shown[index];
        onLine(l.lineNumber);
        this.setPulsing(l.positions);
        timer = window.setTimeout(next, LINE_SHOW_MS);
      };
      this.stopLineShow = finish;
      // Everything pulses together first, then the lines one by one.
      timer = window.setTimeout(next, LINE_SHOW_MS);
    });
  }

  clearWinHighlights(): void {
    this.stopLineShow?.();
    cancelAnimationFrame(this.pulseRaf);
    this.pulseRaf = 0;
    this.pulsing.clear();
    this.winners = [];
    this.reels.forEach((r) => r.resetWinLook());
  }

  destroy(): void {
    this.stopLineShow?.();
    cancelAnimationFrame(this.pulseRaf);
    this.reels.forEach((r) => r.destroy());
    this.root.destroy({ children: true });
  }
}
