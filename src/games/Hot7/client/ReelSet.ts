import { SYMBOL_ASSETS, type Pictures } from './assets';
import { h, img } from './dom';
import { ROWS, SYMBOL_NAMES, type Cell, type Grid, type SymbolId } from '../math';

/** Time for one symbol to pass at full speed. */
const SYMBOL_MS = 36;
const SPEED = 1 / SYMBOL_MS;
/** The start: a small wind-up, then up to full speed. */
const WIND_MS = 80;
const WIND = 0.18;
const ACCELERATE_MS = 150;
/** The stop: past the symbol a little, then back. */
const OVERSHOOT = 0.16;
const SETTLE_MS = 130;
/** Symbols still to pass when a reel is told to stop, so the result comes in from above. */
const RUN_IN = 3;

type Phase = 'rest' | 'run' | 'glide' | 'snap' | 'settle';

interface Reel {
  el: HTMLDivElement;
  cells: HTMLDivElement[];
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  phase: Phase;
  /** What was in view as the reel started. */
  from: SymbolId[];
  /** What passes by. */
  filler: SymbolId[];
  offset: number;
  /** Symbols passed since the start. */
  pos: number;
  /** The result, and the `pos` it stops at. */
  target: SymbolId[] | null;
  stopPos: number;
  /** ms after the start; Infinity: not known yet. */
  stopAt: number;
  /** ms of heavy braking (suspense), 0: the usual snappy stop. */
  glide: number;
  /** When the phase began, and from where. */
  phaseAt: number;
  phasePos: number;
  phaseMs: number;
  /** Frames until the resting cells show again. */
  cover: number;
}

export interface Stop {
  /** ms after the spin started. */
  at: number;
  glide?: number;
}

/**
 * A row of reels, for the main game and the Fire Reels. A turning reel is drawn on a canvas for as long as
 * it takes the server to answer; at rest it is three plain cells, which the win effects (CSS) work on.
 */
export class ReelSet {
  readonly el: HTMLDivElement;
  private reels: Reel[] = [];
  private sprites = new Map<SymbolId, HTMLCanvasElement>();
  private pixelScale = 1;
  private raf = 0;
  private warmTimer = 0;
  private startedAt = 0;
  private blurred = -1;
  private onStop: ((reel: number) => void) | null = null;
  private finish: (() => void) | null = null;

  constructor(
    private readonly pictures: Pictures,
    private readonly cellWidth: number,
    private readonly cellHeight: number,
    private readonly pad: readonly [y: number, x: number],
    grid: Grid
  ) {
    this.el = h('div.reels', { style: `--cw:${cellWidth}px;--ch:${cellHeight}px;--n:${grid.length}` });
    this.reels = grid.map((column) => {
      const cells = column.map(() => h('div.cell', {}, img(SYMBOL_ASSETS.bar1)));
      const canvas = h('canvas');
      return {
        el: h('div.reel', {}, ...cells, canvas),
        cells,
        canvas,
        ctx: canvas.getContext('2d', { alpha: false }),
        phase: 'rest',
        from: [...column],
        filler: [...column],
        offset: 0,
        pos: 0,
        target: null,
        stopPos: 0,
        stopAt: Infinity,
        glide: 0,
        phaseAt: 0,
        phasePos: 0,
        phaseMs: 0,
        cover: 0,
      };
    });
    this.el.append(...this.reels.map((r) => r.el));
    this.show(grid);
  }

  /** The symbols that pass by while the reels turn. */
  setFiller(strips: SymbolId[][]): void {
    this.reels.forEach((r, i) => (r.filler = strips[i]));
    this.warm();
  }

  /** Puts a window on the resting reels. */
  show(grid: Grid): void {
    this.clearMarks();
    this.reels.forEach((r, i) => this.fill(r, grid[i]));
  }

  private fill(r: Reel, symbols: SymbolId[]): void {
    r.from = [...symbols];
    symbols.forEach((id, row) => {
      const cell = r.cells[row];
      cell.classList.remove('landed');
      if (cell.dataset.symbol === id) return;
      cell.dataset.symbol = id;
      const picture = cell.firstElementChild as HTMLImageElement;
      picture.src = this.pictures.get(SYMBOL_ASSETS[id])?.src ?? '';
      picture.alt = SYMBOL_NAMES[id];
    });
  }

  /** Screen pixels per design pixel. */
  setPixelScale(scale: number): void {
    if (scale === this.pixelScale && this.reels[0].canvas.width === Math.round(this.cellWidth * scale)) return;
    this.pixelScale = scale;
    this.sprites.clear();
    for (const r of this.reels) {
      r.canvas.width = Math.round(this.cellWidth * scale);
      r.canvas.height = Math.round(this.cellHeight * scale) * ROWS;
      if (r.phase !== 'rest') this.draw(r, false);
    }
    this.warm();
  }

  /** Draws the cells of every symbol a moment later, so the first spin doesn't have to. */
  private warm(): void {
    window.clearTimeout(this.warmTimer);
    this.warmTimer = window.setTimeout(() => {
      for (const r of this.reels) for (const id of new Set(r.filler)) this.sprite(id);
    }, 200);
  }

  /** A whole cell, drawn once at the size it is shown. */
  private sprite(id: SymbolId): HTMLCanvasElement {
    let s = this.sprites.get(id);
    if (s) return s;
    const k = this.pixelScale;
    s = document.createElement('canvas');
    s.width = Math.round(this.cellWidth * k);
    s.height = Math.round(this.cellHeight * k);
    const ctx = s.getContext('2d', { alpha: false });
    const picture = this.pictures.get(SYMBOL_ASSETS[id]);
    if (ctx) {
      ctx.fillStyle = '#fbfbfd';
      ctx.fillRect(0, 0, s.width, s.height);
      if (picture) {
        // as hot7.css .cell
        const [py, px] = id.startsWith('feature') ? [4, 10] : this.pad;
        const fit = Math.min((s.width - 2 * px * k) / picture.naturalWidth, (s.height - 2 * py * k) / picture.naturalHeight);
        const [w, hgt] = [picture.naturalWidth * fit, picture.naturalHeight * fit];
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(picture, (s.width - w) / 2, (s.height - hgt) / 2, w, hgt);
      }
    }
    this.sprites.set(id, s);
    return s;
  }

  cellAt(reel: number, row: number): HTMLElement {
    return this.reels[reel].cells[row];
  }

  mark(cells: Cell[]): void {
    const lit = new Set(cells.map(([c, r]) => this.cellAt(c, r)));
    this.el.classList.toggle('marked', lit.size > 0);
    for (const r of this.reels) for (const cell of r.cells) cell.classList.toggle('win', lit.has(cell));
  }

  clearMarks(): void {
    this.mark([]);
  }

  // --- Spinning ---------------------------------------------------------------------------------------

  /** Sets every reel turning; `land` stops them. */
  start(): void {
    this.clearMarks();
    this.startedAt = performance.now();
    for (const r of this.reels) {
      for (const cell of r.cells) cell.classList.remove('landed');
      Object.assign(r, { phase: 'run', pos: 0, target: null, stopAt: Infinity, glide: 0, cover: 0 });
      r.offset = Math.floor(Math.random() * r.filler.length);
      this.draw(r, false);
      r.canvas.classList.add('on');
      r.el.classList.add('spinning');
    }
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.frame);
  }

  /** ms since the reels started. */
  get elapsed(): number {
    return performance.now() - this.startedAt;
  }

  /** Stops each reel on its symbols. Resolves once all have stopped. */
  land(grid: Grid, stops: Stop[], onStop?: (reel: number) => void): Promise<void> {
    return new Promise((resolve) => {
      this.onStop = onStop ?? null;
      this.finish = resolve;
      this.reels.forEach((r, i) => {
        r.target = grid[i];
        r.stopAt = stops[i].at;
        r.glide = stops[i].glide ?? 0;
      });
    });
  }

  /** The spin was refused: back to what was in view. */
  putBack(): Promise<void> {
    return this.land(this.reels.map((r) => r.from), this.reels.map(() => ({ at: 0 })));
  }

  /** Quick stop: every reel that knows its symbols lands now. */
  stopNow(): void {
    const now = this.elapsed;
    this.reels
      .filter((r) => r.phase === 'run' || r.phase === 'glide')
      .forEach((r, k) => {
        if (r.phase === 'run') {
          r.stopAt = Math.min(r.stopAt, r.target ? now + k * 45 : Infinity);
          r.glide = 0;
        } else {
          const done = (now - r.phaseAt) / r.phaseMs;
          r.phaseMs = Math.min(r.phaseMs, 240);
          r.phaseAt = now - done * r.phaseMs;
        }
      });
  }

  /** Suspense: this reel shakes and blurs, the stopped ones go darker. -1: none. */
  focus(reel: number): void {
    this.blurred = reel;
    this.el.classList.toggle('focus', reel >= 0);
    this.reels.forEach((r, i) => r.el.classList.toggle('tense', i === reel));
  }

  private frame = (): void => {
    const t = this.elapsed;
    let busy = false;
    const landed: number[] = [];
    this.reels.forEach((r, i) => {
      if (r.phase === 'rest') {
        // the cells under it have had time to show their new pictures
        if (r.cover > 0 && --r.cover === 0) r.canvas.classList.remove('on');
        busy ||= r.cover > 0;
        return;
      }
      this.move(r, t);
      if ((r.phase as Phase) === 'rest') landed.push(i);
      this.draw(r, i === this.blurred && r.phase === 'run');
      busy = true;
    });
    if (busy) this.raf = requestAnimationFrame(this.frame);
    for (const i of landed) this.onStop?.(i);
    if (landed.length && this.reels.every((r) => r.phase === 'rest')) {
      this.focus(-1);
      const done = this.finish;
      this.finish = null;
      this.onStop = null;
      done?.();
    }
  };

  private enter(r: Reel, phase: Phase, t: number, ms = 0): void {
    r.phase = phase;
    r.phaseAt = t;
    r.phasePos = r.pos;
    r.phaseMs = ms;
  }

  private move(r: Reel, t: number): void {
    if (r.phase === 'run') {
      if (t < WIND_MS) r.pos = -WIND * Math.sin((t / WIND_MS) * (Math.PI / 2));
      else {
        const s = t - WIND_MS;
        r.pos = -WIND + (s < ACCELERATE_MS ? (SPEED * s * s) / (2 * ACCELERATE_MS) : SPEED * (s - ACCELERATE_MS / 2));
      }
      if (!r.target || t < Math.max(r.stopAt, WIND_MS + ACCELERATE_MS)) return;
      const far = r.glide ? Math.max(RUN_IN, (SPEED * r.glide) / 2) : RUN_IN;
      r.stopPos = Math.ceil(r.pos + far);
      // braking evenly from full speed takes twice as long as passing by
      if (r.glide) this.enter(r, 'glide', t, (2 * (r.stopPos - r.pos)) / SPEED);
      else this.enter(r, 'snap', t);
      return;
    }
    if (r.phase === 'glide') {
      const u = Math.min(1, (t - r.phaseAt) / r.phaseMs);
      r.pos = r.phasePos + (r.stopPos - r.phasePos) * (2 * u - u * u);
      if (u === 1) this.rest(r);
      return;
    }
    if (r.phase === 'snap') {
      r.pos = Math.min(r.stopPos + OVERSHOOT, r.phasePos + SPEED * (t - r.phaseAt));
      if (r.pos >= r.stopPos + OVERSHOOT) this.enter(r, 'settle', t, SETTLE_MS);
      return;
    }
    const u = Math.min(1, (t - r.phaseAt) / r.phaseMs);
    r.pos = r.stopPos + OVERSHOOT * (1 - u) * (1 - u);
    if (u === 1) this.rest(r);
  }

  private rest(r: Reel): void {
    r.pos = r.stopPos;
    r.phase = 'rest';
    r.cover = 3;
    if (r.target) this.fill(r, r.target);
    r.el.classList.remove('spinning');
  }

  /** The symbol `j` places below the top of the window the reel started with (negative: above it). */
  private symbolAt(r: Reel, j: number): SymbolId {
    if (r.target && (r.phase !== 'run')) {
      const row = j + r.stopPos;
      if (row >= 0 && row < ROWS) return r.target[row];
    }
    if (j >= 0 && j < ROWS) return r.from[j];
    const n = r.filler.length;
    return r.filler[(((j + r.offset) % n) + n) % n];
  }

  private draw(r: Reel, blur: boolean): void {
    const { ctx, canvas } = r;
    if (!ctx) return;
    const cell = canvas.height / ROWS;
    const first = Math.floor(-r.pos);
    for (let j = first; j <= first + ROWS; j++) {
      const sprite = this.sprite(this.symbolAt(r, j));
      const y = Math.round((j + r.pos) * cell);
      ctx.drawImage(sprite, 0, y);
      if (!blur) continue;
      ctx.globalAlpha = 0.35;
      for (const shift of [-0.09, 0.09, -0.17]) ctx.drawImage(sprite, 0, y + shift * cell);
      ctx.globalAlpha = 1;
    }
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.warmTimer);
    this.onStop = this.finish = null;
    for (const r of this.reels) r.canvas.width = r.canvas.height = 0; // gives its memory back at once
    this.sprites.clear();
  }
}
