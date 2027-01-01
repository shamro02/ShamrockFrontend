import { Container, Sprite, type Texture } from 'pixi.js';

/** One lap around the frame. */
const LAP_S = 1.15;
/** Tail length, as a part of the lap. */
const TAIL = 0.24;
const DOTS = 90;
const FADE_IN_S = 0.2;
const FADE_OUT_S = 0.8;
/** Two comets, half a lap apart: bloom colour and hot centre. */
const COMETS = [
  { bloom: 0x35d6ff, core: 0xf2fdff },
  { bloom: 0xffc23d, core: 0xfffbe8 },
];

interface Point { x: number; y: number }

/** The Big Win light: comets racing clockwise along the outer edge of the reel frame. */
export class FrameLight {
  readonly view = new Container();
  private readonly dots: { bloom: Sprite; core: Sprite; back: number; comet: number }[] = [];
  private path: Point[] = [];
  /** Distance from the start to each corner, and the whole way round at the end. */
  private marks: number[] = [];
  private time = 0;
  private ending = false;

  constructor(dot: Texture) {
    this.view.visible = false;
    const make = (tint: number) => {
      const sprite = new Sprite(dot);
      sprite.anchor.set(0.5);
      sprite.tint = tint;
      sprite.blendMode = 'add';
      this.view.addChild(sprite);
      return sprite;
    };
    COMETS.forEach(({ bloom, core }, comet) => {
      for (let i = 0; i < DOTS; i++) {
        const back = i / DOTS;
        const near = (1 - back) ** 2;
        const dotPair = { bloom: make(bloom), core: make(core), back, comet };
        dotPair.bloom.scale.set(0.35 + 0.95 * near);
        dotPair.bloom.alpha = 0.34 * near;
        dotPair.core.scale.set(0.26 + 0.14 * near);
        dotPair.core.alpha = 0.7 * near;
        this.dots.push(dotPair);
      }
    });
  }

  /** The closed outline to follow, clockwise. */
  setPath(path: Point[]): void {
    this.path = path;
    this.marks = [0];
    path.forEach((p, i) => {
      const next = path[(i + 1) % path.length];
      this.marks.push(this.marks[i] + Math.hypot(next.x - p.x, next.y - p.y));
    });
  }

  start(): void {
    this.time = 0;
    this.ending = false;
    this.view.alpha = 0;
    this.view.visible = true;
  }

  /** Fades out, still racing. */
  finish(): void {
    this.ending = true;
  }

  /** Gone at once. */
  stop(): void {
    this.view.visible = false;
  }

  update(dt: number): void {
    if (!this.view.visible) return;
    this.time += dt;
    this.view.alpha = this.ending ? this.view.alpha - dt / FADE_OUT_S : Math.min(1, this.time / FADE_IN_S);
    if (this.view.alpha <= 0 && this.ending) return this.stop();
    for (const { bloom, core, back, comet } of this.dots) {
      const at = this.pointAt(this.time / LAP_S + comet / COMETS.length - back * TAIL);
      bloom.position.copyFrom(at);
      core.position.copyFrom(at);
    }
  }

  /** `lap` counts laps; only its fraction matters. */
  private pointAt(lap: number): Point {
    const way = (lap - Math.floor(lap)) * this.marks[this.marks.length - 1];
    let i = this.path.length - 1;
    while (i > 0 && this.marks[i] > way) i--;
    const a = this.path[i];
    const b = this.path[(i + 1) % this.path.length];
    const t = (way - this.marks[i]) / (this.marks[i + 1] - this.marks[i]);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
}
