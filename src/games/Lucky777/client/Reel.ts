import { Container, Sprite } from 'pixi.js';
import type { ReelStop, SymbolId } from '../math';
import type { SymbolTextures } from './textures';

/** How far a staggered reel stops from a full one, in symbols: half of one shows at the top and at the bottom. */
const STOP_OFFSET = 0.5;
/** Cells a second at full speed. */
const SPEED = 24;
const RAMP_S = 0.18;
const BOUNCE_S = 0.16;
const BOUNCE = 0.07;
/** Whole symbols the window is high. */
export const WINDOW_CELLS = 2;
/** Two that can fill the window, one above (it slides in) and one below (it slides out). */
const CELLS = WINDOW_CELLS + 2;

type Phase = 'idle' | 'spinning' | 'landing' | 'bounce';

/** One column. Symbols move down: each step drops the bottom cell and brings the next one in on top. */
export class Reel {
  readonly view = new Container();
  phase: Phase = 'idle';
  /** Speed multiplier (turbo). */
  rate = 1;
  private readonly sharp: Sprite[] = [];
  private readonly blurred: Sprite[] = [];
  /** Top to bottom. At a full stop cells[1] and [2] fill the window, at a staggered one cells[0..2] show. */
  private cells: SymbolId[];
  /** 0 standing still, 1 at full speed. */
  private blur = 0;
  /** How far the column has slid towards the next step, 0 to 1. */
  private slide = 0;
  private staggered = false;
  /** Where `slide` ends at the stop: 0 full, STOP_OFFSET staggered. */
  private restSlide = 0;
  /** The symbols still to come in before the reel rests, in order. */
  private queue: SymbolId[] = [];
  private time = 0;
  private landing = { distance: 0, seconds: 1, done: 0 };
  private cellW = 1;
  private cellH = 1;

  constructor(
    private readonly textures: { sharp: SymbolTextures; blurred: SymbolTextures },
    private readonly strip: readonly SymbolId[],
    stop: ReelStop,
    private readonly onStop: () => void,
  ) {
    this.cells = stop.staggered ? [...stop.symbols, this.filler()] : [this.filler(), ...stop.symbols, this.filler()];
    this.staggered = stop.staggered;
    this.slide = this.restSlide = stop.staggered ? STOP_OFFSET : 0;
    for (let i = 0; i < CELLS; i++) {
      for (const list of [this.blurred, this.sharp]) {
        const sprite = new Sprite();
        sprite.anchor.set(0.5);
        this.view.addChild(sprite);
        list.push(sprite);
      }
    }
  }

  layout(cellW: number, cellH: number): void {
    this.cellW = cellW;
    this.cellH = cellH;
    this.draw();
  }

  /** The sprites of the stop's symbols, top to bottom. */
  restingSprites(): Sprite[] {
    return this.staggered ? this.sharp.slice(0, 3) : this.sharp.slice(1, 3);
  }

  spin(): void {
    this.phase = 'spinning';
    this.time = 0;
    this.queue = [];
  }

  /** Slow down and come to rest on `stop`. */
  land(stop: ReelStop): void {
    if (this.phase !== 'spinning') return;
    this.queue = [...stop.symbols].reverse();
    if (!stop.staggered) this.queue.push(this.filler()); // the one just above the window
    this.staggered = stop.staggered;
    this.restSlide = stop.staggered ? STOP_OFFSET : 0;
    const distance = this.queue.length + this.restSlide - this.slide;
    const speed = Math.max(this.speed(), SPEED * 0.6);
    // slowing evenly from `speed` to a crawl; starting at the same speed keeps the hand-over smooth
    this.landing = { distance, seconds: (2 * distance) / speed, done: 0 };
    this.phase = 'landing';
    this.time = 0;
  }

  update(dt: number): void {
    if (this.phase === 'idle') return;
    this.time += dt * (this.phase === 'spinning' ? 1 : this.rate);

    if (this.phase === 'spinning') {
      const speed = this.speed();
      this.advance(speed * this.rate * dt);
      this.blur = speed / SPEED;
    } else if (this.phase === 'landing') {
      const { distance, seconds, done } = this.landing;
      const u = Math.min(1, this.time / seconds);
      const now = distance * (1 - (1 - u) ** 2);
      this.advance(now - done);
      this.landing.done = now;
      this.blur = (1 - u) ** 2;
      if (u >= 1) this.rest();
    } else {
      const u = Math.min(1, this.time / BOUNCE_S);
      this.view.y = Math.sin(u * Math.PI) * BOUNCE * this.cellH;
      if (u >= 1) {
        this.view.y = 0;
        this.phase = 'idle';
      }
    }
    this.draw();
  }

  private speed(): number {
    return SPEED * Math.min(1, this.time / RAMP_S);
  }

  private advance(cells: number): void {
    this.slide += cells;
    while (this.slide >= 1) {
      this.slide -= 1;
      this.step();
    }
  }

  private step(): void {
    this.cells.pop();
    this.cells.unshift(this.queue.shift() ?? this.filler());
  }

  private rest(): void {
    while (this.queue.length) this.step(); // rounding can leave the last one waiting
    this.slide = this.restSlide;
    this.blur = 0;
    this.phase = 'bounce';
    this.time = 0;
    this.onStop();
  }

  private filler(): SymbolId {
    return this.strip[Math.floor(Math.random() * this.strip.length)];
  }

  private draw(): void {
    // the same box for every symbol, nearly filling the cell
    const boxW = this.cellW * 0.9;
    const boxH = this.cellH * 0.96;
    // the sharp symbol gives way to the blurred one well before full speed
    const blur = Math.max(0, Math.min(1, (this.blur - 0.15) / 0.45));
    for (let i = 0; i < CELLS; i++) {
      const sharp = this.sharp[i];
      const blurred = this.blurred[i];
      sharp.texture = this.textures.sharp[this.cells[i]];
      blurred.texture = this.textures.blurred[this.cells[i]];
      const scale = Math.min(boxW / sharp.texture.width, boxH / sharp.texture.height);
      for (const sprite of [sharp, blurred]) {
        sprite.scale.set(scale);
        sprite.position.set(this.cellW / 2, (i - 0.5 + this.slide) * this.cellH);
      }
      sharp.alpha = 1 - blur;
      sharp.visible = blur < 1;
      blurred.alpha = Math.min(1, blur * 1.6);
      blurred.visible = blur > 0;
    }
  }
}
