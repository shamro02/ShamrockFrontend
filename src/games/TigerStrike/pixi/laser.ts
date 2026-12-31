import { CanvasSource, Container, Sprite, Texture, TilingSprite } from "pixi.js";
import type { ElectricArt } from "./electric";

/**
 * The laser shot: energy gathers at the gun (LaserCharge), then the beam tears across the pond (LaserBeam)
 * while the pond itself goes dark (Dusk), so the beam is the light. All soft light from pictures drawn once at
 * the start; no live blur, which costs phones too much graphics memory. Driven like the other effects.
 */

type Point = { x: number; y: number };

export interface LaserArt {
  /** A soft stripe: bright along its middle, fading to nothing above and below. */
  stripe: Texture;
  /** Streaks of energy that repeat sideways, to run along the beam. */
  streaks: Texture;
}

const STRIPE_HEIGHT = 64;
const STREAKS = { width: 512, height: 128 };

export function makeLaserArt(): LaserArt {
  const stripe = document.createElement("canvas");
  stripe.width = 4;
  stripe.height = STRIPE_HEIGHT;
  const a = stripe.getContext("2d")!;
  const fade = a.createLinearGradient(0, 0, 0, STRIPE_HEIGHT);
  for (let i = 0; i <= 16; i++) {
    const off = Math.abs(i / 8 - 1);
    fade.addColorStop(i / 16, `rgba(255,255,255,${((1 - off) ** 2 * (1 + 2 * off)).toFixed(3)})`);
  }
  a.fillStyle = fade;
  a.fillRect(0, 0, 4, STRIPE_HEIGHT);

  const streaks = document.createElement("canvas");
  streaks.width = STREAKS.width;
  streaks.height = STREAKS.height;
  const b = streaks.getContext("2d")!;
  const image = b.createImageData(STREAKS.width, STREAKS.height);
  // long, thin and wavy: few hills along the beam, many across it
  const layers = [
    { noise: hills(6, 14), strength: 0.5 },
    { noise: hills(13, 30), strength: 0.32 },
    { noise: hills(32, 44), strength: 0.18 },
  ];
  for (let y = 0; y < STREAKS.height; y++) {
    const off = Math.abs((y + 0.5) / (STREAKS.height / 2) - 1);
    for (let x = 0; x < STREAKS.width; x++) {
      const u = x / STREAKS.width;
      const v = y / STREAKS.height + 0.035 * Math.sin(u * Math.PI * 4) + 0.02 * Math.sin(u * Math.PI * 10 + 1);
      let n = 0;
      for (const { noise, strength } of layers) n += noise(u, v) * strength;
      const bright = Math.min(1, Math.max(0, (n - 0.46) * 4.2)) * (1 - off * off) ** 1.5;
      const i = (y * STREAKS.width + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
      image.data[i + 3] = 255 * bright;
    }
  }
  b.putImageData(image, 0, 0);

  return {
    stripe: new Texture({ source: new CanvasSource({ resource: stripe, label: "tiger-strike laser stripe" }) }),
    streaks: new Texture({ source: new CanvasSource({ resource: streaks, addressMode: "repeat", label: "tiger-strike laser streaks" }) }),
  };
}

export function destroyLaserArt({ stripe, streaks }: LaserArt): void {
  stripe.destroy(true);
  streaks.destroy(true);
}

/** Smooth random hills (0-1) over 0-1 × 0-1, that repeat sideways. */
function hills(columns: number, rows: number): (u: number, v: number) => number {
  const grid = Float32Array.from({ length: columns * (rows + 1) }, () => Math.random());
  const smooth = (k: number) => k * k * (3 - 2 * k);
  return (u, v) => {
    const x = u * columns;
    const y = Math.min(rows - 0.001, Math.max(0, v * rows));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const at = (cx: number, cy: number) => grid[cy * columns + (cx % columns)];
    const kx = smooth(x - x0);
    const ky = smooth(y - y0);
    return (at(x0, y0) * (1 - kx) + at(x0 + 1, y0) * kx) * (1 - ky) + (at(x0, y0 + 1) * (1 - kx) + at(x0 + 1, y0 + 1) * kx) * ky;
  };
}

function glowing(texture: Texture, tint: number): Sprite {
  const sprite = new Sprite(texture);
  sprite.anchor.set(0.5);
  sprite.blendMode = "add";
  sprite.tint = tint;
  return sprite;
}

const between = (min: number, max: number) => min + Math.random() * (max - min);

/** The pond goes dark until lift() is called. */
export class Dusk extends Container {
  private sheet = new Sprite(Texture.WHITE);
  private lifting = false;

  constructor(width: number, height: number, private depth = 0.62) {
    super();
    this.sheet.tint = 0x07021c;
    this.sheet.position.set(-60, -60); // the shaking screen shows no edge
    this.sheet.setSize(width + 120, height + 120);
    this.sheet.alpha = 0;
    this.addChild(this.sheet);
  }

  lift(): void {
    this.lifting = true;
  }

  update(deltaMS: number): void {
    const goal = this.lifting ? 0 : this.depth;
    this.sheet.alpha += (goal - this.sheet.alpha) * Math.min(1, deltaMS / (this.lifting ? 260 : 150));
  }

  isFinished(): boolean {
    return this.lifting && this.sheet.alpha < 0.01;
  }
}

interface Mote {
  sprite: Sprite;
  angle: number;
  far: number;
  ageMs: number;
  lifeMs: number;
}

/** Energy streaming into the gun's mouth from all around, until release() is called. */
export class LaserCharge extends Container {
  private halo: Sprite;
  private heart: Sprite;
  private arcs: Sprite[];
  private motes: Mote[] = [];
  private elapsed = 0;
  private flickerMs = 0;
  private releasedMs = -1;

  constructor(private electric: ElectricArt, at: Point, private fullMs: number) {
    super();
    this.position.set(at.x, at.y);
    this.halo = glowing(electric.glow, 0x8a2bff);
    this.heart = glowing(electric.glow, 0xf6dcff);
    this.arcs = [0, 1, 2, 3].map(() => glowing(electric.arcs[0], 0xe3a0ff));
    this.addChild(this.halo, ...this.arcs, this.heart);
    this.update(0);
  }

  release(): void {
    if (this.releasedMs < 0) this.releasedMs = this.elapsed;
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    const t = Math.min(1, this.elapsed / this.fullMs);
    const gone = this.releasedMs < 0 ? 0 : Math.min(1, (this.elapsed - this.releasedMs) / 160);
    const throb = 1 + 0.12 * Math.sin(this.elapsed / 22) * t;
    this.halo.scale.set((1.2 + 5.2 * t * t) * throb);
    this.halo.alpha = (0.35 + 0.6 * t) * (1 - gone);
    this.heart.scale.set((0.25 + 1.75 * t * t) * throb);
    this.heart.alpha = t * (1 - gone);

    this.flickerMs -= deltaMS;
    if (this.flickerMs <= 0) {
      this.flickerMs = 45;
      for (const arc of this.arcs) {
        arc.texture = this.electric.arcs[Math.floor(Math.random() * this.electric.arcs.length)];
        const angle = Math.random() * Math.PI * 2;
        const far = 50 + 70 * t;
        arc.position.set(Math.cos(angle) * far, Math.sin(angle) * far);
        arc.rotation = angle + Math.PI / 2;
        arc.scale.set((0.45 + 0.75 * t) * between(0.8, 1.2));
        arc.alpha = t * between(0.4, 1) * (1 - gone);
      }
    }

    if (gone === 0 && this.motes.length < 60) {
      for (let i = 0; i < 2; i++) {
        const sprite = glowing(this.electric.glow, Math.random() < 0.3 ? 0xffffff : 0xc46bff);
        this.addChildAt(sprite, 1);
        this.motes.push({ sprite, angle: Math.random() * Math.PI * 2, far: between(170, 430), ageMs: 0, lifeMs: between(260, 430) });
      }
    }
    for (let i = this.motes.length - 1; i >= 0; i--) {
      const mote = this.motes[i];
      mote.ageMs += deltaMS;
      const k = mote.ageMs / mote.lifeMs;
      if (k >= 1) {
        mote.sprite.destroy();
        this.motes.splice(i, 1);
        continue;
      }
      // pulled in faster and faster on a slight curve, stretched along its way
      const far = mote.far * (1 - k * k);
      const angle = mote.angle + k * k * 1.1;
      mote.sprite.position.set(Math.cos(angle) * far, Math.sin(angle) * far);
      mote.sprite.rotation = angle;
      mote.sprite.scale.set(0.22 + 0.6 * k, 0.1);
      mote.sprite.alpha = Math.min(1, k * 4) * (1 - gone);
    }
  }

  isFinished(): boolean {
    return this.releasedMs >= 0 && this.elapsed - this.releasedMs >= 160;
  }
}

interface Spark {
  sprite: Sprite;
  vx: number;
  vy: number;
  ageMs: number;
  lifeMs: number;
  size: number;
}

const HEAD_SPEED = 26; // px the beam's front moves per ms
const CLOSE_MS = 260;
const EMBERS_MS = 750;
const MAX_SPARKS = 90;

/** The beam. Its own x axis runs along it, from the gun's mouth. */
export class LaserBeam extends Container {
  private elapsed = 0;
  private length: number;
  private stripes: { sprite: Sprite; width: number; alpha: number; jitter: number }[] = [];
  private flows: { sprite: TilingSprite; width: number; speed: number; alpha: number }[] = [];
  private bolts: Sprite[];
  private pulses: Sprite[];
  private flare: Sprite[] = [];
  private exit: Sprite[] = [];
  private sparks: Spark[] = [];
  private flickerMs = 0;
  private flicker = 1;

  /** `to`: the pond's size; the beam ends just past its edge, `lifeMs` after it started. */
  constructor(art: LaserArt, private electric: ElectricArt, from: Point, direction: Point, to: { width: number; height: number }, private lifeMs: number) {
    super();
    this.position.set(from.x, from.y);
    this.rotation = Math.atan2(direction.y, direction.x);
    const reach = (d: number, at: number, size: number) => (d > 0.0001 ? (size - at) / d : d < -0.0001 ? -at / d : Infinity);
    this.length = Math.max(200, Math.min(reach(direction.x, from.x, to.width), reach(direction.y, from.y, to.height))) + 60;

    const stripe = (tint: number, width: number, alpha: number, jitter: number, add = true) => {
      const sprite = new Sprite(art.stripe);
      sprite.anchor.set(0, 0.5);
      sprite.tint = tint;
      if (add) sprite.blendMode = "add";
      this.stripes.push({ sprite, width, alpha, jitter });
      this.addChild(sprite);
    };
    const flow = (tint: number, width: number, speed: number, alpha: number, stretch: number) => {
      const sprite = new TilingSprite({ texture: art.streaks, width: this.length, height: STREAKS.height });
      sprite.anchor.set(0, 0.5);
      sprite.tint = tint;
      sprite.blendMode = "add";
      sprite.tileScale.set(stretch, 1);
      sprite.tilePosition.x = Math.random() * STREAKS.width;
      this.flows.push({ sprite, width, speed, alpha });
      this.addChild(sprite);
    };

    stripe(0x2b0085, 520, 0.75, 0.04, false); // colours the water, however bright it is
    stripe(0x6a14ff, 430, 0.8, 0.1);
    stripe(0xb02bff, 230, 0.9, 0.08);
    flow(0xb45cff, 270, 2.6, 0.95, 1.7);
    flow(0xff9bf5, 170, 4.4, 1, 1.1);
    this.bolts = [0, 1, 2, 3, 4].map(() => glowing(electric.bolts[0], 0xe9b0ff));
    this.addChild(...this.bolts);
    stripe(0xff7bf0, 104, 1, 0.1);
    stripe(0xffffff, 62, 1, 0.16, false);
    flow(0xffffff, 74, 6.5, 0.9, 2.2);
    this.pulses = [0, 1, 2].map(() => glowing(electric.glow, 0xffe6ff));
    this.addChild(...this.pulses);

    // the mouth of the gun, and where the beam leaves the screen: a ball of light with rays
    for (const [list, x, size] of [
      [this.flare, 0, 1],
      [this.exit, this.length - 60, 0.8],
    ] as const) {
      const ball = glowing(electric.glow, 0xa43dff);
      ball.scale.set(5.2 * size);
      const heart = glowing(electric.glow, 0xffffff);
      heart.scale.set(1.9 * size);
      list.push(ball);
      for (let i = 0; i < 5; i++) list.push(glowing(electric.glow, 0xf0c2ff));
      list.push(heart);
      for (const sprite of list) sprite.x = x;
      this.addChild(...list);
    }
    this.update(0);
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    const { elapsed } = this;
    const head = Math.min(this.length, elapsed * HEAD_SPEED + 40);
    // it kicks in too wide, settles, and at the end closes to a thin bright line
    const kick = 1 + 0.75 * Math.exp(-elapsed / 90);
    const closing = Math.min(1, Math.max(0, elapsed - (this.lifeMs - CLOSE_MS)) / CLOSE_MS);
    const open = Math.min(1, elapsed / 50) * kick * (1 - closing) ** 1.6;
    const lit = closing >= 1 ? 0 : 1;

    this.flickerMs -= deltaMS;
    const redraw = this.flickerMs <= 0;
    if (redraw) {
      this.flickerMs = 38;
      this.flicker = Math.random() * 2 - 1;
    }
    const breathe = Math.sin(elapsed / 31) * 0.05;

    for (const { sprite, width, alpha, jitter } of this.stripes) {
      sprite.setSize(head, Math.max(0.5, width * open * (1 + jitter * this.flicker + breathe)));
      sprite.alpha = alpha * lit;
    }
    for (const { sprite, width, speed, alpha } of this.flows) {
      sprite.width = head;
      sprite.tilePosition.x += speed * deltaMS;
      sprite.scale.y = Math.max(0.01, (width / STREAKS.height) * open);
      sprite.alpha = alpha * lit;
    }

    if (redraw) {
      for (const bolt of this.bolts) {
        bolt.texture = this.electric.bolts[Math.floor(Math.random() * this.electric.bolts.length)];
        const long = between(260, 620);
        bolt.position.set(Math.random() * Math.max(1, head - long * 0.5) + long * 0.25, between(-58, 58) * open);
        bolt.rotation = between(-0.09, 0.09);
        bolt.scale.set(long / 464, between(0.7, 1.35) * (Math.random() < 0.5 ? -1 : 1));
        bolt.alpha = between(0.45, 1) * lit * (1 - closing);
      }
    }

    this.pulses.forEach((pulse, i) => {
      const x = (elapsed * 3.6 + (i * this.length) / this.pulses.length) % this.length;
      pulse.position.set(x, 0);
      pulse.scale.set(3.4, 0.95 * open);
      pulse.alpha = x < head ? 0.75 * lit * (1 - closing) : 0;
    });

    this.shine(this.flare, open, redraw, lit);
    this.shine(this.exit, head >= this.length ? open : 0, redraw, lit);
    this.updateSparks(deltaMS, head, closing);
  }

  private shine(parts: Sprite[], open: number, redraw: boolean, lit: number): void {
    parts.forEach((part, i) => {
      part.alpha = lit * Math.min(1, open);
      if (i === 0 || i === parts.length - 1) {
        const size = (i === 0 ? 4.6 : 1.7) * Math.max(0.01, open) * (1 + 0.1 * this.flicker);
        part.scale.set(size);
      } else if (redraw) {
        part.rotation = Math.random() * Math.PI;
        part.scale.set(between(2.2, 4.6) * Math.max(0.01, open), between(0.05, 0.13));
      }
    });
  }

  /** Sparks thrown off along the beam, and more where it leaves; the last ones glow on after it. */
  private updateSparks(deltaMS: number, head: number, closing: number): void {
    if (closing < 1 && this.elapsed > 0) {
      for (let i = 0; i < 3 && this.sparks.length < MAX_SPARKS; i++) {
        const back = i === 2 && head >= this.length;
        const side = Math.random() < 0.5 ? -1 : 1;
        const sprite = glowing(this.electric.glow, Math.random() < 0.35 ? 0xffffff : 0xe07bff);
        sprite.position.set(back ? this.length - 70 : Math.random() * head, side * between(6, 30));
        this.addChild(sprite);
        this.sparks.push({
          sprite,
          vx: back ? -between(0.2, 0.9) : between(0.1, 0.8),
          vy: side * between(0.12, 0.62),
          ageMs: 0,
          lifeMs: between(300, EMBERS_MS),
          size: between(0.06, 0.13),
        });
      }
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const spark = this.sparks[i];
      spark.ageMs += deltaMS;
      const k = spark.ageMs / spark.lifeMs;
      if (k >= 1) {
        spark.sprite.destroy();
        this.sparks.splice(i, 1);
        continue;
      }
      const slow = Math.exp(-deltaMS / 320); // the water stops them
      spark.vx *= slow;
      spark.vy *= slow;
      spark.sprite.x += spark.vx * deltaMS;
      spark.sprite.y += spark.vy * deltaMS;
      spark.sprite.rotation = Math.atan2(spark.vy, spark.vx);
      spark.sprite.scale.set(spark.size * (1 + 5 * Math.hypot(spark.vx, spark.vy)), spark.size);
      spark.sprite.alpha = (1 - k) * between(0.65, 1);
    }
  }

  isFinished(): boolean {
    return this.elapsed >= this.lifeMs + EMBERS_MS;
  }
}
