import { CanvasSource, Container, Rectangle, Sprite, Texture } from "pixi.js";

const LIFETIME_MS = 620;
const SIZE = 230; // canvas px, side of the whole picture: the ball is about 3/4 of it
const FRAMES = 16;
const COLS = 4;
const CELL = 112; // px per frame on the sheet

/** Heat (0–1) to colour: see-through, dark red, orange, yellow, white. */
const RAMP: [heat: number, r: number, g: number, b: number, a: number][] = [
  [0, 190, 25, 0, 0],
  [0.1, 225, 45, 0, 0.75],
  [0.24, 255, 105, 5, 1],
  [0.42, 255, 190, 30, 1],
  [0.6, 255, 236, 110, 1],
  [0.8, 255, 255, 235, 1],
  [1, 255, 255, 255, 1],
];

/** Draws the explosion once, for all of them: a small orange spark that swells into a yellow ball, turns
 * white-hot in the middle and burns away from its ragged edge. Destroy with destroyFireFrames. */
export function makeFireFrames(): Texture[] {
  const rows = Math.ceil(FRAMES / COLS);
  const canvas = document.createElement("canvas");
  canvas.width = COLS * CELL;
  canvas.height = rows * CELL;
  const ctx = canvas.getContext("2d")!;
  const noise = makeNoise();

  for (let f = 0; f < FRAMES; f++) {
    const t = f / (FRAMES - 1);
    const radius = 0.72 * (0.2 + 0.8 * easeOut(Math.min(1, t / 0.3)));
    const heatUp = 0.72 + 0.75 * Math.min(1, t / 0.45);
    const burnt = Math.max(0, (t - 0.55) / 0.45);
    const image = ctx.createImageData(CELL, CELL);
    for (let py = 0; py < CELL; py++) {
      for (let px = 0; px < CELL; px++) {
        const x = (px + 0.5) / (CELL / 2) - 1;
        const y = (py + 0.5) / (CELL / 2) - 1;
        const r = Math.hypot(x, y);
        // flames lick outward: the noise moves away from the middle as time passes
        const out = 1 - 0.35 * t;
        const n = 0.62 * noise(x * 4.5 * out + 9, y * 4.5 * out + 9) + 0.38 * noise(x * 11 * out + 30, y * 11 * out + 30);
        const ragged = (n - 0.5) * (0.55 + burnt * 0.9);
        const heat = (1 - r / radius + ragged * Math.min(1, (r / radius) * 1.3)) * heatUp - burnt * 0.45;
        const [red, green, blue, alpha] = colorOf(heat);
        const edge = Math.min(1, Math.max(0, (1 - r) / 0.12)); // nothing is cut off at the frame's side
        const i = (py * CELL + px) * 4;
        image.data[i] = red;
        image.data[i + 1] = green;
        image.data[i + 2] = blue;
        image.data[i + 3] = 255 * alpha * edge * (t > 0.85 ? (1 - t) / 0.15 : 1);
      }
    }
    ctx.putImageData(image, (f % COLS) * CELL, Math.floor(f / COLS) * CELL);
  }

  const source = new CanvasSource({ resource: canvas, label: "tiger-strike fire" });
  return Array.from(
    { length: FRAMES },
    (_, f) => new Texture({ source, frame: new Rectangle((f % COLS) * CELL, Math.floor(f / COLS) * CELL, CELL, CELL) })
  );
}

export function destroyFireFrames(frames: Texture[]): void {
  const source = frames[0].source;
  for (const frame of frames) frame.destroy(false);
  source.destroy();
}

/** The explosion where a bullet hits a creature. Driven like HitEffect: update(deltaMS) each tick, removed
 * once isFinished(). */
export class FireBurst extends Container {
  private elapsed = 0;
  private sprite: Sprite;

  constructor(private frames: Texture[], x: number, y: number, scale = 1, private lifeMs = LIFETIME_MS) {
    super();
    this.x = x;
    this.y = y;
    this.sprite = new Sprite(frames[0]);
    this.sprite.anchor.set(0.5);
    this.sprite.scale.set((SIZE / CELL) * scale * (0.92 + Math.random() * 0.16));
    this.sprite.rotation = Math.random() * Math.PI * 2; // no two look the same
    this.addChild(this.sprite);
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    const at = Math.floor((this.elapsed / this.lifeMs) * this.frames.length);
    this.sprite.texture = this.frames[Math.min(this.frames.length - 1, at)];
  }

  isFinished(): boolean {
    return this.elapsed >= this.lifeMs;
  }
}

function colorOf(heat: number): [number, number, number, number] {
  if (heat <= 0) return [0, 0, 0, 0];
  for (let i = 1; i < RAMP.length; i++) {
    const [to, r, g, b, a] = RAMP[i];
    if (heat > to) continue;
    const [from, r0, g0, b0, a0] = RAMP[i - 1];
    const k = (heat - from) / (to - from);
    return [r0 + (r - r0) * k, g0 + (g - g0) * k, b0 + (b - b0) * k, a0 + (a - a0) * k];
  }
  return [255, 255, 255, 1];
}

/** Smooth random hills between 0 and 1. */
export function makeNoise(): (x: number, y: number) => number {
  const size = 64;
  const grid = Float32Array.from({ length: size * size }, () => Math.random());
  const at = (x: number, y: number) => grid[(y & (size - 1)) * size + (x & (size - 1))];
  const smooth = (k: number) => k * k * (3 - 2 * k);
  return (x, y) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const kx = smooth(x - x0);
    const ky = smooth(y - y0);
    const top = at(x0, y0) * (1 - kx) + at(x0 + 1, y0) * kx;
    const bottom = at(x0, y0 + 1) * (1 - kx) + at(x0 + 1, y0 + 1) * kx;
    return top * (1 - ky) + bottom * ky;
  };
}

function easeOut(t: number): number {
  return 1 - (1 - t) * (1 - t);
}
