import { BlurFilter, Container, Graphics, Rectangle, Sprite, type Renderer, type Texture } from 'pixi.js';
import { BASE_REEL_COUNTS, buildStrips, REELS, ROWS, SYMBOL_IDS, type Grid, type Strips, type SymbolId } from '../math';
import { symbolScale, symbolTex } from './assets';
import { BOARD, CELL_H, CELL_W, SYMBOL_H, SYMBOL_W } from './layout';

const SPRITES = ROWS + 3;
const MAX_SPEED = 27; // rows per second
const LAND_ROWS = 4;
/** A reel in suspense spins this much faster and glides further to its stop. */
const SUSPENSE_SPEED = MAX_SPEED * 1.5, SUSPENSE_LAND_ROWS = 7;
const SUSPENSE_ACCEL = 45; // rows per second, per second
/** Seconds a suspense reel spins on once the reel before it has stopped; with the glide it adds about 2.4s. */
const SUSPENSE_SPIN = 1.9, SUSPENSE_TURBO = 0.45;
/** Overshoot of the landing curve; also fixes how fast it leaves t = 0. */
const BACK = 0.95;

/** The base game's reels, as they rush past (the delivered ones: the result comes from the server). */
export const BASE_STRIPS = buildStrips(BASE_REEL_COUNTS);

type Phase = 'idle' | 'windup' | 'cruise' | 'land';

class Reel {
  readonly view = new Container();
  private sharp: Sprite[] = [];
  private blurred: Sprite[] = [];
  private tape = new Map<number, SymbolId>();
  private pos = 0;
  private speed = 0;
  private phase: Phase = 'idle';
  private time = 0;
  private cruiseFor = 0;
  private from = 0;
  private target = 0;
  private landFor = 1;
  private result: SymbolId[] = [];
  private filler: number;
  private topSpeed = MAX_SPEED;
  private boosted = false;
  private blurTex: Map<SymbolId, Texture>;
  private onStop: () => void = () => {};
  /** Symbols that rush past before the result; free games use their own strips. */
  strip: readonly SymbolId[];
  readonly index: number;

  constructor(index: number, blurTex: Map<SymbolId, Texture>) {
    this.index = index;
    this.strip = BASE_STRIPS[index]!;
    this.blurTex = blurTex;
    this.filler = index * 7;
    this.view.x = (index + 0.5) * CELL_W;
    for (let i = 0; i < SPRITES; i++) {
      const s = new Sprite(), b = new Sprite();
      s.anchor.set(0.5); b.anchor.set(0.5);
      this.sharp.push(s); this.blurred.push(b);
      this.view.addChild(b, s);
    }
  }

  /** Sprite resting in a visible row; only meaningful while idle. */
  spriteAt(row: number) { return this.sharp[row + 1]!; }

  setGrid(col: SymbolId[]) {
    this.pos = 0;
    this.tape.clear();
    col.forEach((s, row) => this.tape.set(-row, s));
    this.draw();
  }

  /** Tape index n sits at row (pos - n); unknown cells are filled from the real strip. */
  private symbolAt(n: number): SymbolId {
    let s = this.tape.get(n);
    if (!s) {
      s = this.strip[this.filler++ % this.strip.length]!;
      this.tape.set(n, s);
    }
    return s;
  }

  /** Runs until `release`: the result isn't known yet. */
  start() {
    this.cruiseFor = Infinity;
    this.topSpeed = MAX_SPEED * (0.94 + Math.random() * 0.12);
    this.boosted = false;
    this.speed = 0;
    this.time = 0;
    this.phase = 'windup';
  }

  /** What it stops on, and who to tell. */
  setResult(result: SymbolId[], onStop: () => void) {
    this.result = result;
    this.onStop = onStop;
  }
  /** How long it has run (seconds, after the first tug). */
  get ranFor() { return this.phase === 'cruise' ? this.time : 0; }
  stopNow() { this.cruiseFor = 0; }
  /** Lets a held reel (cruiseFor = Infinity) go: it lands after this many more seconds. */
  release(sec: number) { this.cruiseFor = (this.phase === 'cruise' ? this.time : 0) + sec; }
  /** Speeds up smoothly for suspense until this spin ends. */
  boost() { this.boosted = true; this.topSpeed = SUSPENSE_SPEED; }

  update(dt: number) {
    if (this.phase === 'idle') return;
    this.time += dt;
    if (this.phase === 'windup') {
      // A short upward tug before the reel lets go.
      const p = Math.min(1, this.time / 0.13);
      this.pos = this.from - Math.sin(p * Math.PI * 0.5) * 0.2;
      if (p >= 1) { this.phase = 'cruise'; this.time = 0; }
    } else if (this.phase === 'cruise') {
      this.speed = Math.min(this.topSpeed, this.speed + (this.boosted ? SUSPENSE_ACCEL : this.topSpeed * 5.5) * dt);
      this.pos += this.speed * dt;
      if (this.time >= this.cruiseFor && this.speed >= this.topSpeed * 0.95) this.beginLanding();
    } else {
      const p = Math.min(1, this.time / this.landFor);
      const c3 = BACK + 1;
      const eased = 1 + c3 * (p - 1) ** 3 + BACK * (p - 1) ** 2;
      const prev = this.pos;
      this.pos = this.from + (this.target - this.from) * eased;
      this.speed = Math.abs(this.pos - prev) / Math.max(dt, 0.001);
      if (p >= 1) this.finish();
    }
    this.draw();
  }

  private beginLanding() {
    this.phase = 'land';
    this.time = 0;
    this.from = this.pos;
    this.target = Math.ceil(this.pos) + (this.boosted ? SUSPENSE_LAND_ROWS : LAND_ROWS);
    this.result.forEach((s, row) => this.tape.set(this.target - row, s));
    // Duration chosen so the curve starts at exactly the cruising speed.
    this.landFor = ((this.target - this.from) * (BACK + 3)) / this.speed;
  }

  private finish() {
    // Rebase so the numbers never grow between spins.
    this.phase = 'idle';
    this.speed = 0;
    this.from = 0;
    this.setGrid(this.result);
    this.onStop();
  }

  private draw() {
    const top = Math.floor(this.pos) + 1;
    const blur = Math.max(0, Math.min(1, (this.speed - 7) / 9));
    for (let i = 0; i < SPRITES; i++) {
      const n = top - i;
      const id = this.symbolAt(n);
      const y = (this.pos - n + 0.5) * CELL_H;
      const s = this.sharp[i]!, b = this.blurred[i]!;
      s.texture = symbolTex(id);
      s.scale.set(symbolScale(s.texture));
      s.y = b.y = y;
      s.alpha = 1 - blur;
      s.visible = blur < 1;
      b.visible = blur > 0;
      if (b.visible) { b.texture = this.blurTex.get(id)!; b.alpha = Math.min(1, blur * 1.6); }
    }
    for (const n of this.tape.keys()) if (n < top - SPRITES) this.tape.delete(n);
  }
}

/** `suspense` lists the reels, in order, that spin faster and longer; it starts when the reel before the first one stops. */
export interface Landing { grid: Grid; turbo: boolean; suspense: readonly number[]; onReelStop: (reel: number) => void }

export class ReelSet {
  readonly view = new Container();
  private readonly reels: Reel[];
  /** Reels in suspense right now. */
  readonly suspense = new Set<number>();
  private hurried = false;
  /** The result is there: the reels may stop. */
  private landing = false;
  private readonly blurTex: Map<SymbolId, Texture>;

  constructor(renderer: Renderer) {
    const blurTex = this.blurTex = new Map(SYMBOL_IDS.map((id) => [id, motionBlur(renderer, id)]));
    this.reels = Array.from({ length: REELS }, (_, i) => new Reel(i, blurTex));
    this.view.position.set(BOARD.x, BOARD.y);
    const mask = new Graphics().rect(0, 0, BOARD.w, BOARD.h).fill(0xffffff);
    this.view.addChild(...this.reels.map((r) => r.view), mask);
    this.view.mask = mask;
  }

  setGrid(grid: Grid) { this.reels.forEach((r, i) => r.setGrid(grid[i]!)); }
  /** Replaces the symbols of one resting reel; the others are left alone, spinning or not. */
  setReel(reel: number, col: SymbolId[]) { this.reels[reel]!.setGrid(col); }
  spriteAt(reel: number, row: number) { return this.reels[reel]!.spriteAt(row); }

  /** Sets all reels running; `land` stops them once the result is there. */
  start(strips: Strips) {
    this.hurried = this.landing = false;
    this.suspense.clear();
    this.reels.forEach((reel, i) => {
      reel.strip = strips[i]!;
      reel.start();
    });
  }

  /** Stops the reels one after the other on `grid`. */
  land({ grid, turbo, suspense, onReelStop }: Landing): Promise<void> {
    // From the first suspense reel on, each reel waits for the one before it, so they always stop in order.
    const first = suspense[0] ?? REELS;
    // the first reel runs at least this long, waiting for the result included
    const wait = Math.max(0, (turbo ? 0.12 : 0.55) - this.reels[0]!.ranFor);
    return new Promise((resolve) => {
      let stopped = 0;
      this.reels.forEach((reel, i) => {
        reel.setResult(grid[i]!, () => {
          this.suspense.delete(i);
          if (!this.hurried) {
            if (i === first - 1) for (const s of suspense) { this.suspense.add(s); this.reels[s]!.boost(); }
            const next = i + 1;
            if (next >= first && next < REELS) this.reels[next]!.release(suspense.includes(next) ? SUSPENSE_SPIN * (turbo ? SUSPENSE_TURBO : 1) : 0);
          }
          onReelStop(i);
          if (++stopped === REELS) resolve();
        });
        if (this.hurried) reel.stopNow();
        else if (i < first) reel.release(wait + i * (turbo ? 0.03 : 0.24));
      });
      this.landing = true;
    });
  }

  /** Stops at once; asked for before the result is there, as soon as it is. */
  quickStop() {
    this.hurried = true;
    this.suspense.clear();
    if (this.landing) this.reels.forEach((r) => r.stopNow());
  }

  update(dt: number) { for (const r of this.reels) r.update(dt); }
  destroy() { this.blurTex.forEach((t) => t.destroy(true)); }
}

/** Bakes a vertically blurred copy of a symbol once, so spinning needs no live filters. */
function motionBlur(renderer: Renderer, id: SymbolId): Texture {
  const pad = 60;
  const sprite = new Sprite(symbolTex(id));
  sprite.scale.set(symbolScale(sprite.texture));
  sprite.position.set((SYMBOL_W - sprite.width) / 2, pad + (SYMBOL_H - sprite.height) / 2);
  const blur = new BlurFilter({ strengthX: 0, strengthY: 26, quality: 5 });
  blur.padding = pad;
  sprite.filters = [blur];
  const holder = new Container();
  holder.addChild(sprite);
  const out = renderer.generateTexture({ target: holder, frame: new Rectangle(0, 0, SYMBOL_W, SYMBOL_H + pad * 2), resolution: 0.5 });
  holder.destroy({ children: true });
  return out;
}
