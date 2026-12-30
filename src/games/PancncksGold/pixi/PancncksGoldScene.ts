import { Application, BlurFilter, Container, Graphics, Rectangle, Text } from "pixi.js";
import { FILLER_AHEAD, Reel } from "./Reel";
import { loadSymbolTextures } from "./symbols";
import { MULTIPLIER_VALUE, type Grid, type MultiplierSymbol, type PGSymbol, type ReelSymbol } from "../engine";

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
/** The gold flash behind a flipping WILD, and the "×N" that rises off it. */
const WILD_FLASH_MS = 700;
const WILD_LABEL_MS = 1200;
const WILD_LABEL_RISE_PX = 70;

/** Vertical motion blur on a reel while it spins (cleared as it lands). */
const SPIN_BLUR = 10;
/** The spin blur is drawn at this fraction of the screen's resolution — it is a blur, so half
 * resolution looks the same and costs a quarter of the pixels. */
const SPIN_BLUR_RESOLUTION = 0.5;
/** Phones and tablets (touch screens) spin without the motion blur: at spin speed it is hardly
 * seen, and drawing five blurred, masked reels every frame is what froze slower phones on SPIN. */
const SPIN_BLUR_ON = typeof window === "undefined" || !window.matchMedia?.("(pointer: coarse)").matches;

// --- Idle life: between spins, one premium symbol at a time does a little move ---------------
const IDLE_EVERY_MS = 2600;
const IDLE_MOVE_MS = 1100;
type IdleMove = "bounce" | "tip" | "flip" | "rock";
/** What each symbol does when it comes to life (cards and multipliers stay still). */
const IDLE_MOVES: Partial<Record<string, IdleMove>> = { BEER: "bounce", HAT: "tip", HORSESHOE: "flip", PIPE: "rock" };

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
  private reelWindows: Container[] = [];
  private blurs: BlurFilter[] = [];
  private glowBlur = new BlurFilter({ strength: 8 });
  private spinning = false;
  private lastSpinEnd = 0;
  private idleTimer = 0;
  private idleRaf = 0;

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
      this.reelWindows.push(reelWindow);
      // a fixed area to blur (the reel window): Pixi doesn't measure the whole reel strip every frame
      reelWindow.filterArea = new Rectangle(0, 0, CELL_WIDTH, GRID_HEIGHT);
      const blur = new BlurFilter({ strength: 0, quality: 2, resolution: SPIN_BLUR_RESOLUTION });
      blur.strengthX = 0;
      blur.strengthY = SPIN_BLUR;
      this.blurs.push(blur);
    }

    this.boxGlow = new Graphics();
    this.boxGlow.filters = [this.glowBlur];
    this.boxes = new Graphics();
    this.root.addChild(this.boxGlow, this.boxes);
    this.idleTimer = window.setInterval(() => this.idleMove(), IDLE_EVERY_MS);
  }

  /** One random premium symbol on screen does its little move (beer bounces, hat tips, horseshoe
   * flips, pipe rocks with a puff of smoke) — only while the reels rest with no win on show. */
  private idleMove(): void {
    // not while spinning, during the WILD reveal / win right after a spin, or with a win on show
    if (this.spinning || performance.now() - this.lastSpinEnd < IDLE_EVERY_MS || this.winners.length > 0 || this.idleRaf) return;
    const candidates: { r: number; row: number; move: IdleMove }[] = [];
    this.reels.forEach((reel, r) => {
      for (let row = 0; row < ROW_COUNT; row++) {
        const move = IDLE_MOVES[reel.cellAt(row)?.view.label ?? ""];
        if (move) candidates.push({ r, row, move });
      }
    });
    if (candidates.length === 0) return;
    const { r, row, move } = candidates[Math.floor(Math.random() * candidates.length)];
    const cell = this.reels[r].cellAt(row);
    if (!cell) return;
    const sprite = cell.sprite;
    const base = sprite.scale.y;
    let puff: Graphics | null = null;
    if (move === "rock") {
      puff = new Graphics();
      puff.blendMode = "add";
      cell.content.addChild(puff);
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min((now - start) / IDLE_MOVE_MS, 1);
      // a spin started: put the symbol back (unless the strip already destroyed it) and stop
      if (sprite.destroyed || this.spinning) {
        if (!sprite.destroyed) this.resetSprite(sprite, base);
        if (puff && !puff.destroyed) puff.destroy();
        this.idleRaf = 0;
        return;
      }
      const wave = Math.sin(t * Math.PI);
      if (move === "bounce") {
        // squash and stretch, twice
        const k = Math.sin(t * Math.PI * 4) * (1 - t);
        sprite.scale.set(base * (1 + 0.12 * k), base * (1 - 0.12 * k));
        sprite.y = -24 * Math.abs(Math.sin(t * Math.PI * 2)) * (1 - t);
      } else if (move === "tip") {
        sprite.rotation = -0.32 * wave;
        sprite.y = -18 * wave;
      } else if (move === "flip") {
        sprite.scale.set(base * Math.cos(t * Math.PI * 2), base);
      } else {
        sprite.rotation = 0.14 * Math.sin(t * Math.PI * 6) * (1 - t);
        if (puff) {
          puff.clear();
          for (let i = 0; i < 3; i++) {
            const p = Math.min(Math.max(t * 1.6 - i * 0.2, 0), 1);
            if (p <= 0 || p >= 1) continue;
            puff.circle(40 + 20 * p, -60 - 110 * p, 16 + 26 * p).fill({ color: 0xe8eef2, alpha: 0.5 * (1 - p) });
          }
        }
      }
      if (t < 1) {
        this.idleRaf = requestAnimationFrame(tick);
        return;
      }
      this.resetSprite(sprite, base);
      puff?.destroy();
      this.idleRaf = 0;
    };
    this.idleRaf = requestAnimationFrame(tick);
  }

  private resetSprite(sprite: { scale: { set: (x: number, y?: number) => void }; rotation: number; y: number }, base: number): void {
    sprite.scale.set(base, base);
    sprite.rotation = 0;
    sprite.y = 0;
  }

  /** Draws one hidden frame with the spin blur and the win-box glow switched on, then switches them
   * off — call under the loading screen, so their shaders are built now and the first SPIN doesn't
   * stall while the device builds them. Never throws. */
  warmEffects(app: Application): void {
    try {
      if (SPIN_BLUR_ON) this.reelWindows.forEach((w, i) => (w.filters = [this.blurs[i]]));
      this.boxGlow.rect(0, 0, 4, 4).stroke({ color: BOX_COLOR, width: 1, alpha: 0.01 });
      app.renderer.render(app.stage);
    } catch {
      /* the effects are built on first use instead, as before */
    } finally {
      this.reelWindows.forEach((w) => (w.filters = []));
      this.boxGlow.clear();
    }
  }

  static async create(app: Application): Promise<PancncksGoldScene> {
    return new PancncksGoldScene(app, await loadSymbolTextures());
  }

  setPaylines(paylines: readonly PaylinePattern[]): void {
    this.paylines = paylines;
  }

  /** Spins every reel and lands on `landed[reel][row]` (WILDs as WILD): all reels scroll together
   * and stop left to right. `onReelLand(i)` fires as each reel reaches its stop. */
  /** The spin in progress, from startSpin (or spin) until its reels have landed. */
  private running: {
    speed: number;
    startTime: number;
    /** Each reel's result and phase-1 length — null until the result is known. */
    plan: ({ target: PGSymbol[]; spinCells: number } | null)[];
    onReelLand?: (index: number) => void;
    done: Promise<void>;
  } | null = null;

  /** SPIN was pressed: every reel starts scrolling now, while the result is on its way; spin() then
   * lands them on it (shared/pixi/freeScroll.ts). */
  startSpin(turbo = false): void {
    if (this.running) return;
    this.clearWinHighlights();
    this.spinning = true;
    const speed = SCROLL_SPEED * (turbo ? TURBO_SPEED_MULTIPLIER : 1);
    const startTime = performance.now();
    // Motion blur on every reel while it scrolls (not on touch screens); each one sharpens as it lands.
    if (SPIN_BLUR_ON) this.reelWindows.forEach((w, i) => (w.filters = [this.blurs[i]]));
    const run: NonNullable<PancncksGoldScene["running"]> = { speed, startTime, plan: this.reels.map(() => null), done: Promise.resolve() };
    run.done = Promise.all(
      this.reels.map((reel, i) =>
        reel.spinWhenKnown(() => run.plan[i], speed, DECEL_CELLS, startTime, () => {
          this.reelWindows[i].filters = [];
          run.onReelLand?.(i);
        })
      )
    )
      .then(() => undefined)
      .finally(() => {
        this.reelWindows.forEach((w) => (w.filters = []));
        this.spinning = false;
        this.lastSpinEnd = performance.now();
      });
    this.running = run;
  }

  /** The spin didn't happen: the reels land back on the board they showed before. */
  async cancelSpin(): Promise<void> {
    const run = this.running;
    if (!run) return;
    this.running = null;
    run.plan = this.reels.map((reel) => ({ target: reel.shownSymbols(), spinCells: 0 }));
    await run.done;
  }

  async spin(landed: ReelSymbol[][], turbo = false, onReelLand?: (index: number) => void): Promise<void> {
    if (!this.running) this.startSpin(turbo);
    const run = this.running!;
    this.running = null;
    // the result came after the first reel's usual stop: every reel scrolls that much longer, so they
    // still stop left to right
    const scrolled = ((performance.now() - run.startTime) * run.speed) / CELL_HEIGHT;
    const late = Math.max(0, Math.ceil(scrolled) + FILLER_AHEAD - MIN_SPIN_CELLS);
    run.onReelLand = onReelLand;
    run.plan = this.reels.map((_, i) => ({ target: landed[i], spinCells: MIN_SPIN_CELLS + i * STOP_STAGGER_CELLS + late }));
    await run.done;
  }

  /** A gold flash bursting out from behind the cell at (reel, row) and a big "×N" rising off it. */
  private wildFlash(r: number, row: number, multiplier: number): void {
    const cell = this.reels[r]?.cellAt(row);
    if (!cell) return;
    const glow = new Graphics()
      .circle(0, 0, CELL_WIDTH * 0.55)
      .fill({ color: 0xffc93c, alpha: 0.6 })
      .circle(0, 0, CELL_WIDTH * 0.32)
      .fill({ color: 0xfff6c8, alpha: 0.85 });
    glow.blendMode = "add";
    cell.content.addChildAt(glow, 0);
    const ring = new Graphics().circle(0, 0, CELL_WIDTH * 0.3).stroke({ color: 0xffe066, width: 10 });
    ring.blendMode = "add";
    cell.content.addChild(ring);
    const label = new Text({
      text: `×${multiplier}`,
      style: {
        fontFamily: "Arial Black, Arial, Helvetica, sans-serif",
        fontSize: 96,
        fontWeight: "900",
        fill: "#fff3b0",
        stroke: { color: "#5a2d00", width: 10 },
        dropShadow: { color: "#000000", alpha: 0.6, blur: 6, distance: 4, angle: Math.PI / 2 },
      },
    });
    label.anchor.set(0.5);
    label.x = CELL_WIDTH / 2;
    label.y = CELL_HEIGHT / 2;
    cell.view.addChild(label);

    const start = performance.now();
    const tick = (now: number) => {
      if (label.destroyed || glow.destroyed) return;
      const t = now - start;
      const f = Math.min(t / WILD_FLASH_MS, 1);
      glow.alpha = 1 - f;
      glow.scale.set(0.6 + 0.8 * f);
      ring.alpha = 1 - f;
      ring.scale.set(0.8 + 1.6 * f);
      const l = Math.min(t / WILD_LABEL_MS, 1);
      label.y = CELL_HEIGHT / 2 - WILD_LABEL_RISE_PX * (1 - Math.pow(1 - l, 2));
      label.scale.set(l < 0.15 ? 0.4 + (0.6 * l) / 0.15 : 1);
      label.alpha = l < 0.65 ? 1 : 1 - (l - 0.65) / 0.35;
      if (t < WILD_LABEL_MS) {
        this.flipFrames.push(requestAnimationFrame(tick));
        return;
      }
      glow.destroy();
      ring.destroy();
      label.destroy();
    };
    this.flipFrames.push(requestAnimationFrame(tick));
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
                  const value = MULTIPLIER_VALUE[grid[r][row] as MultiplierSymbol];
                  if (value) this.wildFlash(r, row, value);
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

  /** Ends a running line show early (the winners keep pulsing together). */
  skipLineShow(): void {
    this.stopLineShow?.();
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
    window.clearInterval(this.idleTimer);
    cancelAnimationFrame(this.idleRaf);
    this.blurs.forEach((b) => b.destroy());
    this.reels.forEach((r) => r.destroy());
    this.root.destroy({ children: true });
  }
}
