import { Application, BlurFilter, Container, Graphics } from "pixi.js";
import { spinCellsFor } from "../../shared/pixi/freeScroll";
import { FILLER_AHEAD, Reel } from "./Reel";
import { loadSymbolTextures } from "./symbols";
import { BRICK_TRIGGER_COUNT, type Cell } from "../engine";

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
/** Cells covered while slowing down (>= 3: the landing itself is 3 cells). */
const DECEL_CELLS = 4;
/** Turbo scrolls faster over the same cells: same shape, compressed in time. */
const TURBO_SPEED_MULTIPLIER = 2.5;

// --- Near-miss suspense: the reels still to stop glow and spin longer ------------------------
/** Off at the client's request (2026-12-09): every reel stops on its normal stagger, no glow, no drum roll. */
const SUSPENSE_ON = false;
/** Gold Bricks landed before a reel stops that make it a suspense reel (when 5 can still be reached). */
const SUSPENSE_FROM_BRICKS = 3;
/** Extra cells each suspense reel scrolls on top of the normal stagger (even: keeps strip phase). */
const SUSPENSE_EXTRA_CELLS = 16;
const SUSPENSE_GLOW_PERIOD_MS = 520;
/** Vertical motion blur on a reel while it spins (cleared as it lands). */
const SPIN_BLUR = 9;
/** Off: the reels spin sharp, with no blur (set true to bring the motion blur back). */
const SPIN_BLUR_ON = false;

// --- Win look: winning symbols pulse, the rest dim -------------------------------------------
const PULSE_PERIOD_MS = 560;
/** How much a winning symbol grows at the top of its pulse. */
const PULSE_GROWTH = 0.14;
/** Brightness of the symbols that aren't part of the win. */
const DIM_ALPHA = 0.35;
/** Each winning line is shown for this long (only its symbols pulse). */
const LINE_SHOW_MS = 1300;

export type PaylinePattern = readonly [number, number, number, number, number];

export interface SpinEffects {
  /** Fires as each reel reaches its stop. */
  onReelLand?: (index: number) => void;
  /** Fires for every paying Gold Brick as its reel lands; `count` is how many have landed so far this spin. */
  onBrickLand?: (count: number) => void;
  /** Text floated over each landing Gold Brick (what it pays, in money) — or null when the bricks
   * don't pay on this spin: they then land like any other symbol (no pop, no value). */
  brickLabel?: (cell: Cell) => string | null;
  /** Suspense starts (some reels will glow and spin longer) — `durationMs` until the last one stops. */
  onSuspenseStart?: (durationMs: number) => void;
  /** The last suspense reel has landed. */
  onSuspenseEnd?: () => void;
}

/** Which reels get the suspense treatment: those still spinning once `SUSPENSE_FROM_BRICKS` Gold
 * Bricks have landed, while 5 can still be reached (each reel holds at most 2). Worked out from the
 * landed reels only, the same way whatever the rest of the result is. */
export function suspenseReels(grid: Cell[][]): boolean[] {
  const flags: boolean[] = [];
  let landed = 0;
  for (let i = 0; i < grid.length; i++) {
    if (!SUSPENSE_ON) {
      flags.push(false);
      continue;
    }
    const stillPossible = landed + 2 * (grid.length - i) >= BRICK_TRIGGER_COUNT;
    flags.push(landed >= SUSPENSE_FROM_BRICKS && stillPossible);
    landed += grid[i].filter((c) => c.symbol === "BRICK").length;
  }
  return flags;
}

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
  /** A gold glow over each reel window, lit while that reel is a suspense reel. */
  private suspenseGlows: Graphics[] = [];
  private suspenseRaf = 0;
  /** Each reel window's motion blur — on while that reel spins. */
  private blurs: BlurFilter[] = [];
  private reelWindows: Container[] = [];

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
      const glow = new Graphics()
        .rect(0, 0, CELL_WIDTH, GRID_HEIGHT)
        .fill({ color: 0xffc93c, alpha: 0.16 })
        .rect(3, 3, CELL_WIDTH - 6, GRID_HEIGHT - 6)
        .stroke({ color: 0xffe066, width: 6, alpha: 0.95 });
      glow.blendMode = "add";
      glow.visible = false;
      reelWindow.addChild(glow);
      this.suspenseGlows.push(glow);
      const blur = new BlurFilter({ strength: 0, quality: 2 });
      blur.strengthX = 0;
      blur.strengthY = SPIN_BLUR;
      this.blurs.push(blur);
      this.reelWindows.push(reelWindow);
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
   * stop left to right. Gold Bricks pop as they land; once 3 have landed (and 5 can still be
   * reached) the reels still spinning glow and spin longer. Timing and looks only — the result is
   * `grid`, decided before the spin. */
  /** The spin in progress, from startSpin (or spin) until its reels have landed. */
  private running: {
    speed: number;
    startTime: number;
    /** Each reel's result and phase-1 length — null until the result is known. */
    plan: ({ target: Cell[]; spinCells: number } | null)[];
    onLand: (i: number) => void;
    done: Promise<void>;
  } | null = null;

  /** SPIN was pressed: every reel starts scrolling now, while the result is on its way; spin() then
   * lands them on it (shared/pixi/freeScroll.ts). */
  startSpin(turbo = false): void {
    if (this.running) return;
    this.clearWinHighlights();
    this.stopSuspense();
    const speed = SCROLL_SPEED * (turbo ? TURBO_SPEED_MULTIPLIER : 1);
    const startTime = performance.now();
    // Motion blur on every reel while it scrolls; each one sharpens as it lands.
    if (SPIN_BLUR_ON) this.reelWindows.forEach((w, i) => (w.filters = [this.blurs[i]]));
    const run: NonNullable<GoldBar7sScene["running"]> = {
      speed,
      startTime,
      plan: this.reels.map(() => null),
      onLand: (i) => (this.reelWindows[i].filters = []),
      done: Promise.resolve(),
    };
    run.done = Promise.all(
      this.reels.map((reel, i) => reel.spinWhenKnown(() => run.plan[i], speed, DECEL_CELLS, startTime, () => run.onLand(i)))
    )
      .then(() => undefined)
      .finally(() => this.reelWindows.forEach((w) => (w.filters = [])));
    this.running = run;
  }

  /** The spin didn't happen: the reels land back on the board they showed before. */
  async cancelSpin(): Promise<void> {
    const run = this.running;
    if (!run) return;
    this.running = null;
    run.plan = this.reels.map((reel) => ({ target: reel.shownCells(), spinCells: 0 }));
    await run.done;
  }

  async spin(grid: Cell[][], turbo = false, effects: SpinEffects = {}): Promise<void> {
    if (!this.running) this.startSpin(turbo);
    const run = this.running!;
    this.running = null;
    const { speed } = run;

    const suspense = suspenseReels(grid);
    // every spin takes 3s from SPIN (shared/pixi/freeScroll.ts): a quick answer keeps the reels
    // scrolling until then; a late one lands them right away, still left to right
    const msPerCell = CELL_HEIGHT / speed;
    const earliest = Math.ceil((performance.now() - run.startTime) / msPerCell) + FILLER_AHEAD;
    let extra = 0;
    const spinCells = this.reels.map((_, i) => {
      if (suspense[i]) extra += SUSPENSE_EXTRA_CELLS;
      // even, so every reel's strip phase lines up the same way
      const cells = spinCellsFor(i, REEL_COUNT, msPerCell, 3 * DECEL_CELLS * msPerCell, earliest, SCROLL_SPEED / speed);
      return Math.ceil(cells / 2) * 2 + extra;
    });
    const firstSuspense = suspense.indexOf(true);
    const lastSuspense = suspense.lastIndexOf(true);

    let bricks = 0;
    run.onLand = (i: number) => {
      this.reelWindows[i].filters = [];
      effects.onReelLand?.(i);
      this.suspenseGlows[i].visible = false;
      grid[i].forEach((cell, row) => {
        if (cell.symbol !== "BRICK") return;
        const label = effects.brickLabel?.(cell) ?? null;
        if (label === null) return;
        bricks += 1;
        this.reels[i].popCell(row, label);
        effects.onBrickLand?.(bricks);
      });
      // The reel before the first suspense reel just landed: light up the ones still to stop.
      if (firstSuspense > 0 && i === firstSuspense - 1) {
        this.startSuspense(suspense);
        const ms = ((spinCells[lastSuspense] - spinCells[i]) * CELL_HEIGHT) / speed;
        effects.onSuspenseStart?.(ms);
      }
      if (i === lastSuspense) {
        this.stopSuspense();
        effects.onSuspenseEnd?.();
      }
    };

    run.plan = this.reels.map((_, i) => ({ target: grid[i], spinCells: spinCells[i] }));
    await run.done;
  }

  private startSuspense(suspense: boolean[]): void {
    suspense.forEach((on, i) => (this.suspenseGlows[i].visible = on));
    cancelAnimationFrame(this.suspenseRaf);
    const start = performance.now();
    const tick = (now: number) => {
      const wave = 0.5 + 0.5 * Math.sin(((now - start) / SUSPENSE_GLOW_PERIOD_MS) * Math.PI * 2);
      for (const g of this.suspenseGlows) if (g.visible) g.alpha = 0.55 + 0.45 * wave;
      this.suspenseRaf = requestAnimationFrame(tick);
    };
    this.suspenseRaf = requestAnimationFrame(tick);
  }

  private stopSuspense(): void {
    cancelAnimationFrame(this.suspenseRaf);
    this.suspenseRaf = 0;
    this.suspenseGlows.forEach((g) => (g.visible = false));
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
    cancelAnimationFrame(this.suspenseRaf);
    this.blurs.forEach((b) => b.destroy());
    this.reels.forEach((r) => r.destroy());
    this.root.destroy({ children: true });
  }
}
