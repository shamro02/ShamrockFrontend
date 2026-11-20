import { Application, BlurFilter, Container, Graphics } from "pixi.js";
import { Reel } from "./Reel";
import { loadSymbolTextures } from "./symbols";
import type { Grid, ReelSymbol } from "../engine";

export const REEL_COUNT = 5;
export const ROW_COUNT = 3;
/** Cell geometry in design px: frame.webp's 5 dark columns (129 frame px wide, 135.25 px apart, the
 * window 362 px tall) at the game's frame scale of 2.48 across x 2.17 down — see PancncksGoldGame.tsx. */
export const CELL_WIDTH = 320;
export const COLUMN_GAP = 15;
export const CELL_HEIGHT = 262;
export const GRID_WIDTH = REEL_COUNT * CELL_WIDTH + (REEL_COUNT - 1) * COLUMN_GAP;
export const GRID_HEIGHT = ROW_COUNT * CELL_HEIGHT;
/** The box each symbol is fitted into (centred in its cell). */
const SYMBOL_W = 272;
const SYMBOL_H = 238;

// --- Spin: timed in cells, one shared speed (same model as Gold Bar 7s) -----------------------
/** ms for one row to scroll past at full speed — lower is faster. */
const MS_PER_CELL = 62;
const SCROLL_SPEED = CELL_HEIGHT / MS_PER_CELL;
const MIN_SPIN_CELLS = 12;
/** Extra cells each next reel scrolls — the left-to-right staggered stop. */
const STOP_STAGGER_CELLS = 4;
const DECEL_CELLS = 4;
const TURBO_SPEED_MULTIPLIER = 2.5;

// --- WILD → multiplier flip ---------------------------------------------------------------------
const FLIP_HALF_MS = 160;
/** How long the new multiplier stays enlarged after the flip. */
const FLIP_POP_MS = 260;

// --- Win look: a glowing green box round each winning symbol, the symbol "breathing" -----------
/** One breath: the symbol grows, shakes at its biggest, and settles back to its normal size. */
const BREATH_PERIOD_MS = 1000;
/** How much a symbol grows at the top of a breath. */
const BREATH_GROWTH = 0.1;
/** The shake at the top of a breath: its angle (radians) and how many shakes per breath. */
const SHAKE_ANGLE = 0.06;
const SHAKE_COUNT = 7;
const DIM_ALPHA = 0.35;
/** How long the boxes on every winner show first, and then each line on its own. */
const ALL_WINS_MS = 1600;
const LINE_SHOW_MS = 1300;
const BOX_COLOR = 0x39ff5a;
const BOX_CORE = 0xd9ffe0;
const BOX_WIDTH = 5;
const BOX_RADIUS = 10;
/** How far inside the cell edge the box sits (design px). */
const BOX_INSET = 4;

export type PaylinePattern = readonly [number, number, number, number, number];

export interface WinLine {
  lineNumber: number;
  positions: [number, number][];
}

const keyOf = (reel: number, row: number) => `${reel},${row}`;
const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

export class PancncksGoldScene {
  private root: Container;
  private reels: Reel[] = [];
  private paylines: readonly PaylinePattern[] = [];
  private stopLineShow: (() => void) | null = null;
  private pulseRaf = 0;
  private winners: [number, number][] = [];
  private pulsing = new Set<string>();
  /** Boxes round the winning symbols on show: a blurred glow under a bright stroke. */
  private boxGlow: Graphics;
  private boxes: Graphics;
  private flipFrames: number[] = [];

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
      reelWindow.addChild(reel.container);
      reel.showRandomIdle();
      this.root.addChild(reelWindow);
      this.reels.push(reel);
    }

    this.boxGlow = new Graphics();
    this.boxGlow.filters = [new BlurFilter({ strength: 8 })];
    this.boxes = new Graphics();
    this.root.addChild(this.boxGlow, this.boxes);
  }

  static async create(app: Application): Promise<PancncksGoldScene> {
    return new PancncksGoldScene(app, await loadSymbolTextures());
  }

  setPaylines(paylines: readonly PaylinePattern[]): void {
    this.paylines = paylines;
  }

  /** Spins every reel and lands on `landed[reel][row]` (WILDs as WILD): all reels scroll together
   * and stop left to right. `onReelLand(i)` fires as each reel reaches its stop. */
  async spin(landed: ReelSymbol[][], turbo = false, onReelLand?: (index: number) => void): Promise<void> {
    this.clearWinHighlights();
    const speed = SCROLL_SPEED * (turbo ? TURBO_SPEED_MULTIPLIER : 1);
    const startTime = performance.now();
    await Promise.all(
      this.reels.map((reel, i) => reel.spinTo(landed[i], MIN_SPIN_CELLS + i * STOP_STAGGER_CELLS, speed, DECEL_CELLS, startTime, () => onReelLand?.(i)))
    );
  }

  /** Every landed WILD flips over and turns into its multiplier (`grid`), all together. Resolves
   * once they've settled; at once when there's no WILD. */
  async revealWilds(landed: ReelSymbol[][], grid: Grid, turbo = false, onFlip?: () => void): Promise<void> {
    const cells: [number, number][] = [];
    landed.forEach((reel, r) => reel.forEach((s, row) => s === "WILD" && cells.push([r, row])));
    if (cells.length === 0) return;
    const half = turbo ? FLIP_HALF_MS * 0.6 : FLIP_HALF_MS;
    onFlip?.();
    await Promise.all(
      cells.map(
        ([r, row]) =>
          new Promise<void>((resolve) => {
            const reel = this.reels[r];
            const content = reel.cellAt(row)?.content;
            if (!content) return resolve();
            const start = performance.now();
            let swapped = false;
            const tick = (now: number) => {
              const t = now - start;
              if (t < half) {
                // Close: squash to a sliver, growing a little.
                content.scale.set(Math.max(0.02, 1 - t / half), 1 + 0.15 * (t / half));
              } else if (t < half * 2) {
                if (!swapped) {
                  reel.setSymbol(row, grid[r][row]);
                  swapped = true;
                }
                const k = (t - half) / half;
                content.scale.set(k * 1.25, 1.15 + 0.1 * k);
              } else if (t < half * 2 + FLIP_POP_MS) {
                // Settle from the pop back to rest.
                const k = (t - half * 2) / FLIP_POP_MS;
                const s = 1.25 - 0.25 * (k * k * (3 - 2 * k));
                content.scale.set(s, s);
              } else {
                content.scale.set(1);
                resolve();
                return;
              }
              const id = requestAnimationFrame(tick);
              this.flipFrames.push(id);
            };
            this.flipFrames.push(requestAnimationFrame(tick));
          })
      )
    );
    await wait(turbo ? 60 : 150);
  }

  /** Marks the spin's winning cells: each gets a green box and breathes, every other symbol dims,
   * until the next spin. */
  showWin(lines: WinLine[]): void {
    const seen = new Set<string>();
    this.winners = [];
    for (const [reel, row] of lines.flatMap((l) => l.positions)) {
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
    const next = new Set(cells.map(([r, row]) => keyOf(r, row)));
    for (const k of this.pulsing) {
      if (next.has(k)) continue;
      const [r, row] = k.split(",").map(Number);
      const content = this.reels[r]?.cellAt(row)?.content;
      content?.scale.set(1);
      if (content) content.rotation = 0;
    }
    this.pulsing = next;
    this.drawBoxes(cells);
    // Only the pulsing cells are bright while one line is on show.
    if (this.winners.length > 0) {
      this.reels.forEach((reel, r) => {
        const rows = new Set([...next].filter((k) => Number(k.split(",")[0]) === r).map((k) => Number(k.split(",")[1])));
        reel.dimExcept(rows, DIM_ALPHA);
      });
    }
  }

  /** Every boxed symbol breathes in step: grows, shakes at its biggest, settles back to normal.
   * The boxes' glow swells with the breath. */
  private startPulse(): void {
    cancelAnimationFrame(this.pulseRaf);
    if (this.winners.length === 0) return;
    const start = performance.now();
    const tick = (now: number) => {
      const phase = ((now - start) % BREATH_PERIOD_MS) / BREATH_PERIOD_MS;
      // 0 → 1 → 0 over one breath, starting at rest.
      const breath = Math.sin(Math.PI * phase) ** 2;
      const scale = 1 + BREATH_GROWTH * breath;
      // The shake only near the top of the breath.
      const rotation = SHAKE_ANGLE * breath ** 3 * Math.sin(phase * Math.PI * 2 * SHAKE_COUNT);
      for (const k of this.pulsing) {
        const [r, row] = k.split(",").map(Number);
        const content = this.reels[r]?.cellAt(row)?.content;
        if (!content) continue;
        content.scale.set(scale);
        content.rotation = rotation;
      }
      this.boxGlow.alpha = 0.55 + 0.45 * breath;
      this.pulseRaf = requestAnimationFrame(tick);
    };
    this.pulseRaf = requestAnimationFrame(tick);
  }

  /** A glowing green box round each of `cells` (no payline is drawn). */
  private drawBoxes(cells: [number, number][]): void {
    this.boxes.clear();
    this.boxGlow.clear();
    for (const [reel, row] of cells) {
      const x = reel * (CELL_WIDTH + COLUMN_GAP) + BOX_INSET;
      const y = row * CELL_HEIGHT + BOX_INSET;
      const w = CELL_WIDTH - BOX_INSET * 2;
      const h = CELL_HEIGHT - BOX_INSET * 2;
      this.boxGlow.roundRect(x, y, w, h, BOX_RADIUS).stroke({ color: BOX_COLOR, width: BOX_WIDTH * 3, alpha: 0.9 });
      this.boxes.roundRect(x, y, w, h, BOX_RADIUS).stroke({ color: BOX_COLOR, width: BOX_WIDTH });
      this.boxes.roundRect(x, y, w, h, BOX_RADIUS).stroke({ color: BOX_CORE, width: 1.5, alpha: 0.9 });
    }
  }

  /** First every winner is boxed and breathing (ALL_WINS_MS), then each winning line on its own (only
   * its symbols boxed), then every winner again — breathing together until the next spin.
   * `onLine` reports the line on show (null at the end). */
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
      // Every winner together first, then the lines one by one.
      timer = window.setTimeout(next, ALL_WINS_MS);
    });
  }

  clearWinHighlights(): void {
    this.stopLineShow?.();
    cancelAnimationFrame(this.pulseRaf);
    this.pulseRaf = 0;
    this.pulsing.clear();
    this.winners = [];
    this.drawBoxes([]);
    this.reels.forEach((r) => r.resetWinLook());
  }

  destroy(): void {
    this.stopLineShow?.();
    cancelAnimationFrame(this.pulseRaf);
    this.flipFrames.forEach((id) => cancelAnimationFrame(id));
    this.reels.forEach((r) => r.destroy());
    this.root.destroy({ children: true });
  }
}
