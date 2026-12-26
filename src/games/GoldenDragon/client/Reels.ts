// Reel motion and win highlights. The reels never choose an outcome: they spin until they are
// handed a grid (from the server), then land exactly on it.
//
// Each reel is an endless column of symbols addressed by integer index k. At scroll position
// `pos`, index k is drawn at row (k + pos), so as `pos` grows the symbols move down and new
// indices (smaller k) come in from above. Landing at integer position P shows indices
// -P, -P+1, -P+2 in rows 0, 1, 2; those three are set to the server's column before they scroll in.
import { Container, Graphics, Sprite, Text } from 'pixi.js';
import { symbolKey } from './manifest';
import type { AssetStore } from './loader';
import type { Cell, Grid, LineWin, SymbolId } from '../math';
import { sfx } from './audio';
import { THEME } from './config';
import { cellX, cellY, GRID, WINDOW } from './layout';
import { ease, type Tweens } from './tween';

const BLUR_SPEED = 9; // cells per second above which the motion-blur art is shown
const OVERSHOOT = 0.14; // cells the reel runs past its stop before settling back
const SETTLE = 0.16; // seconds to settle back

export interface SpinTiming {
  speed: number; // cells per second
  minSpin: number; // seconds before the first reel may stop
  stagger: number; // seconds between reel stops
}

export const NORMAL: SpinTiming = { speed: 26, minSpin: 0.55, stagger: 0.22 };
export const TURBO: SpinTiming = { speed: 36, minSpin: 0.2, stagger: 0.07 };

type Phase = 'idle' | 'spinning' | 'stopping' | 'settling';

class Reel {
  readonly view: Container;
  readonly slots: Sprite[];
  column: SymbolId[];
  phase: Phase = 'idle';
  private pos = 0;
  private velocity = 0;
  private readonly syms = new Map<number, SymbolId>();
  private target = 0;
  private from = 0;
  private t = 0;
  private duration = 0;
  private onLanded: (() => void) | null = null;

  constructor(
    readonly index: number,
    column: SymbolId[],
    private readonly store: AssetStore,
    private readonly filler: () => SymbolId,
    layer: Container,
  ) {
    this.column = column;
    this.view = new Container({ x: cellX(index) });
    layer.addChild(this.view);
    this.slots = Array.from({ length: 5 }, () => {
      const s = new Sprite();
      s.anchor.set(0.5);
      this.view.addChild(s);
      return s;
    });
    column.forEach((id, row) => this.syms.set(row, id));
    this.render();
  }

  start(): void {
    this.phase = 'spinning';
    this.velocity = 0;
  }

  /** Lands on `column` as soon as possible from the current motion. */
  stop(column: SymbolId[], speed: number): Promise<void> {
    if (this.phase === 'idle') this.start();
    const base = Math.floor(this.pos);
    // At least 4 cells of travel, so the server's symbols are placed above the window, unseen.
    const target = base + 4 + (this.velocity > speed * 0.5 ? 1 : 0);
    column.forEach((id, row) => this.syms.set(row - target, id));
    this.syms.set(-target - 1, this.filler());
    this.column = column;
    this.target = target;
    this.from = this.pos;
    this.t = 0;
    const distance = target + OVERSHOOT - this.pos;
    // outCubic starts at 3x the average speed: pick the duration that keeps the current speed.
    this.duration = (3 * distance) / Math.max(this.velocity, speed * 0.6);
    this.phase = 'stopping';
    return new Promise((resolve) => { this.onLanded = resolve; });
  }

  update(dt: number, speed: number): void {
    if (this.phase === 'idle') return;
    if (this.phase === 'spinning') {
      this.velocity = Math.min(speed, this.velocity + speed * dt * 5); // about 0.2 s to full speed
      this.pos += this.velocity * dt;
    } else if (this.phase === 'stopping') {
      this.t = Math.min(this.duration, this.t + dt);
      const k = this.t / this.duration;
      this.pos = this.from + (this.target + OVERSHOOT - this.from) * ease.outCubic(k);
      this.velocity = ((3 * (this.target + OVERSHOOT - this.from)) / this.duration) * (1 - k) ** 2;
      if (k >= 1) {
        this.phase = 'settling';
        this.t = 0;
      }
    } else if (this.phase === 'settling') {
      this.t = Math.min(SETTLE, this.t + dt);
      this.pos = this.target + OVERSHOOT * (1 - ease.outQuad(this.t / SETTLE));
      this.velocity = 0;
      if (this.t >= SETTLE) {
        this.pos = this.target;
        this.phase = 'idle';
        this.prune();
        const done = this.onLanded;
        this.onLanded = null;
        this.render();
        done?.();
        return;
      }
    }
    this.render();
  }

  render(): void {
    const whole = Math.floor(this.pos);
    const frac = this.pos - whole;
    const blur = this.velocity > BLUR_SPEED;
    this.slots.forEach((s, i) => {
      const row = i - 1; // one spare row above the window, one below
      const k = row - whole;
      let id = this.syms.get(k);
      if (id === undefined) {
        id = this.filler();
        this.syms.set(k, id);
      }
      s.texture = blur ? this.store.get(symbolKey(id, true), symbolKey(id)) : this.store.get(symbolKey(id));
      s.y = cellY(row + frac);
      s.visible = row < 3 || frac > 0.001;
    });
  }

  /** The sprite showing `row` once landed. */
  sprite(row: number): Sprite {
    return this.slots[row + 1]!;
  }

  private prune(): void {
    const top = -Math.floor(this.pos) - 2;
    for (const k of this.syms.keys()) if (k < top || k > top + 6) this.syms.delete(k);
  }
}

export class Reels extends Container {
  private readonly reels: Reel[];
  private readonly winLayer = new Container();
  private winTweens: { kill(): void }[] = [];
  private timing: SpinTiming = NORMAL;
  private spinTime = 0;
  private pending: { grid: Grid; resolve: () => void } | null = null;
  private slammed = false;
  private landed = 0;

  constructor(
    grid: Grid,
    store: AssetStore,
    private readonly tweens: Tweens,
    private readonly wild: SymbolId,
    fillers: SymbolId[],
    private readonly font: string[],
  ) {
    super();
    // No tiles or frame here: the symbols sit straight on the reel strips painted in the background.
    const mask = new Graphics().rect(WINDOW.x, WINDOW.y, WINDOW.w, WINDOW.h).fill(0xffffff);
    const strip = new Container();
    strip.mask = mask;
    const filler = () => fillers[Math.floor(Math.random() * fillers.length)]!; // cosmetic only: never an outcome
    this.reels = grid.map((column, i) => new Reel(i, [...column], store, filler, strip));
    this.addChild(mask, strip, this.winLayer);
  }

  get spinning(): boolean {
    return this.reels.some((r) => r.phase !== 'idle');
  }

  /** Starts all reels spinning with no outcome yet. */
  start(turbo: boolean): void {
    this.clearWins();
    this.timing = turbo ? TURBO : NORMAL;
    this.spinTime = 0;
    this.slammed = false;
    this.landed = 0;
    this.reels.forEach((r) => r.start());
  }

  /** Lands the reels on `grid`, reel by reel. Resolves when the last one has settled. */
  land(grid: Grid): Promise<void> {
    return new Promise((resolve) => { this.pending = { grid, resolve }; });
  }

  /** Player asked to stop: land every remaining reel now (once the result is known). */
  slam(): void {
    this.slammed = true;
  }

  update(dt: number): void {
    this.spinTime += dt;
    const p = this.pending;
    if (p) {
      const { minSpin, stagger } = this.timing;
      this.reels.forEach((reel, i) => {
        if (reel.phase !== 'spinning') return;
        if (!this.slammed && this.spinTime < minSpin + i * stagger) return;
        void reel.stop(p.grid[i]!, this.timing.speed).then(() => this.onReelLanded(reel));
      });
    }
    for (const r of this.reels) r.update(dt, this.timing.speed);
  }

  private onReelLanded(reel: Reel): void {
    sfx.stop();
    reel.column.forEach((id, row) => {
      if (id !== this.wild) return;
      sfx.wild();
      this.tweens.fromTo(reel.sprite(row).scale, { x: 1.2, y: 1.2 }, { x: 1, y: 1 }, { duration: 0.45, ease: ease.outElastic });
    });
    if (++this.landed === this.reels.length && this.pending) {
      const { resolve } = this.pending;
      this.pending = null;
      resolve();
    }
  }

  /** Pulses every symbol of the winning lines and dims the rest (no lines are drawn over the reels). */
  showWins(wins: LineWin[]): void {
    this.clearWins();
    this.pulse(wins.flatMap((w) => w.cells));
  }

  /**
   * Shows one pay line (`rows`: the row on each reel) across all five reels, with its number at
   * both ends, whatever the symbols on it. Cleared by the next spin or win.
   */
  showLine(line: number, rows: number[]): void {
    this.clearWins();
    const cells = rows.map((row, reel): Cell => [reel, row]);
    this.pulse(cells);
    const pts = linePoints(cells);
    pts[pts.length - 1] = [WINDOW.x + WINDOW.w - 6, cellY(rows[rows.length - 1]!)];
    this.drawPath(pts, 0);
    this.winLayer.addChild(
      badge(line, WINDOW.x + 22, cellY(rows[0]!), this.font),
      badge(line, WINDOW.x + WINDOW.w - 22, cellY(rows[rows.length - 1]!), this.font),
    );
  }

  /** Pulses the symbols in `cells` and dims every other one. */
  private pulse(cells: Cell[]): void {
    const hit = new Set(cells.map(([r, c]) => `${r},${c}`));
    this.reels.forEach((reel, r) => {
      for (let c = 0; c < 3; c++) {
        const s = reel.sprite(c);
        if (!hit.has(`${r},${c}`)) {
          s.tint = 0x6a7a99; // dimmed toward the navy palette
          continue;
        }
        this.winTweens.push(
          this.tweens.fromTo(s.scale, { x: 1, y: 1 }, { x: 1.1, y: 1.1 }, { duration: 0.4, yoyo: true, repeat: -1, ease: ease.inOutSine }),
        );
      }
    });
  }

  /** Draws a line along `pts`, growing from its start. */
  private drawPath(pts: [number, number][], delay: number): void {
    const g = new Graphics();
    const draw = { k: 0 };
    this.winLayer.addChildAt(g, 0); // under the badges
    this.winTweens.push(this.tweens.to(draw, { k: 1 }, {
      duration: 0.4,
      delay,
      onUpdate: () => drawLine(g.clear(), pts, draw.k),
    }));
  }

  clearWins(): void {
    this.winTweens.forEach((t) => t.kill());
    this.winTweens = [];
    this.winLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    for (const reel of this.reels) {
      for (const s of reel.slots) {
        s.tint = 0xffffff;
        s.scale.set(1);
      }
    }
  }

  /** Refreshes symbol textures, e.g. after deferred (blur) art finished loading. */
  refresh(): void {
    this.reels.forEach((r) => r.render());
  }
}

/** The polyline of a pay line: in from the window's left edge, through each cell, out to the right. */
function linePoints(cells: Cell[]): [number, number][] {
  const pts: [number, number][] = cells.map(([r, c]) => [cellX(r), cellY(c)]);
  const first = cells[0]!;
  const last = cells[cells.length - 1]!;
  pts.unshift([WINDOW.x + 6, cellY(first[1])]);
  pts.push([Math.min(WINDOW.x + WINDOW.w - 6, cellX(last[0]) + GRID.w / 2), cellY(last[1])]);
  return pts;
}

/** Draws the first fraction `k` of the polyline: glow, dark edge, gold body, bright core. */
function drawLine(g: Graphics, pts: [number, number][], k: number): void {
  const lengths = pts.slice(1).map(([x, y], i) => Math.hypot(x - pts[i]![0], y - pts[i]![1]));
  let left = lengths.reduce((a, b) => a + b, 0) * k;
  const part: [number, number][] = [pts[0]!];
  for (let i = 0; i < lengths.length && left > 0; i++) {
    const t = Math.min(1, left / lengths[i]!);
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    part.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    left -= lengths[i]!;
  }
  for (const [width, color, alpha] of [[26, THEME.amber, 0.3], [14, THEME.royal, 0.8], [10, THEME.gold, 1], [4, 0xfff3d1, 1]] as const) {
    g.moveTo(...part[0]!);
    for (const p of part.slice(1)) g.lineTo(...p);
    g.stroke({ width, color, alpha, cap: 'round', join: 'round' });
  }
}

function badge(line: number, x: number, y: number, font: string[]): Container {
  const c = new Container({ x, y });
  const text = new Text({ text: String(line), resolution: 2, style: { fontFamily: font, fontWeight: 'bold', fontSize: 16, fill: THEME.royal } });
  text.anchor.set(0.5);
  c.addChild(new Graphics().circle(0, 0, 16).fill(THEME.royal).circle(0, 0, 13.5).fill(THEME.amber), text);
  return c;
}
