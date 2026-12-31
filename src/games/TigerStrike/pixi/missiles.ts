import { CanvasSource, Container, Graphics, Rectangle, Sprite, Texture } from "pixi.js";
import { makeNoise } from "./FireBurst";

/**
 * The missile strike: red marks close in on the targets (TargetLock), missiles shoot up out of the blast and
 * curve down onto them, burning and trailing smoke (GuidedMissile), and each hits with a flash, sparks and
 * a cloud (MissileImpact). Soft light and smoke come from pictures drawn once at the start; no live blur.
 * Driven like the other effects. All sizes in canvas px.
 */

type Point = { x: number; y: number };

export interface MissileArt {
  /** Clouds of smoke, each a bit different. */
  puffs: Texture[];
  /** A soft round light (electric.ts), not owned by this. */
  glow: Texture;
}

const PUFF_SIZE = 128;
const PUFFS = 4;

export function makeMissileArt(glow: Texture): MissileArt {
  const canvas = document.createElement("canvas");
  canvas.width = PUFFS * PUFF_SIZE;
  canvas.height = PUFF_SIZE;
  const ctx = canvas.getContext("2d")!;
  const noise = makeNoise();
  for (let i = 0; i < PUFFS; i++) {
    const image = ctx.createImageData(PUFF_SIZE, PUFF_SIZE);
    const billow = (x: number, y: number) => 0.6 * noise(x * 2.6 + i * 13, y * 2.6 + 5) + 0.4 * noise(x * 6 + i * 7, y * 6 + 31);
    for (let py = 0; py < PUFF_SIZE; py++) {
      for (let px = 0; px < PUFF_SIZE; px++) {
        const x = (px + 0.5) / (PUFF_SIZE / 2) - 1 + 4;
        const y = (py + 0.5) / (PUFF_SIZE / 2) - 1 + 4;
        const r = Math.hypot(x - 4, y - 4);
        const thick = Math.max(0, Math.min(1, (0.92 - r + (billow(x, y) - 0.5) * 0.9) * 1.7)) * Math.min(1, Math.max(0, (1 - r) / 0.15));
        // lit from above left, so it looks round and not like a stain
        const relief = (billow(x, y) - billow(x - 0.12, y - 0.14)) * 2.4 - (x - 4 + (y - 4) * 1.4) * 0.16;
        const shade = Math.max(0.35, Math.min(1, 0.74 + relief));
        const at = (py * PUFF_SIZE + px) * 4;
        image.data[at] = image.data[at + 1] = image.data[at + 2] = 255 * shade;
        image.data[at + 3] = 255 * thick * thick * (3 - 2 * thick);
      }
    }
    ctx.putImageData(image, i * PUFF_SIZE, 0);
  }
  const source = new CanvasSource({ resource: canvas, label: "tiger-strike smoke" });
  const puffs = Array.from({ length: PUFFS }, (_, i) => new Texture({ source, frame: new Rectangle(i * PUFF_SIZE, 0, PUFF_SIZE, PUFF_SIZE) }));
  return { puffs, glow };
}

export function destroyMissileArt({ puffs }: MissileArt): void {
  const { source } = puffs[0];
  for (const puff of puffs) puff.destroy(false);
  source.destroy();
}

const between = (min: number, max: number) => min + Math.random() * (max - min);
const easeOut = (t: number) => 1 - (1 - t) ** 3;

function light(glow: Texture, tint: number): Sprite {
  const sprite = new Sprite(glow);
  sprite.anchor.set(0.5);
  sprite.blendMode = "add";
  sprite.tint = tint;
  return sprite;
}

/** Between two colours, 0-1. */
function blend(a: number, b: number, k: number): number {
  const mix = (shift: number) => Math.round(((a >> shift) & 255) * (1 - k) + ((b >> shift) & 255) * k) << shift;
  return mix(16) | mix(8) | mix(0);
}

interface Puff {
  sprite: Sprite;
  vx: number;
  vy: number;
  spin: number;
  ageMs: number;
  lifeMs: number;
  /** Size across, when it starts and at its end. */
  from: number;
  to: number;
  alpha: number;
}

/** Smoke that starts lit by the fire, cools to grey, spreads and thins out. */
class Smoke extends Container {
  private list: Puff[] = [];
  constructor(private art: MissileArt) {
    super();
  }

  get empty(): boolean {
    return this.list.length === 0;
  }

  add(x: number, y: number, puff: Omit<Puff, "sprite" | "spin" | "ageMs">): void {
    const sprite = new Sprite(this.art.puffs[Math.floor(Math.random() * this.art.puffs.length)]);
    sprite.anchor.set(0.5);
    sprite.position.set(x, y);
    sprite.rotation = between(-0.5, 0.5); // little, so all are lit from the same side
    this.addChild(sprite);
    this.list.push({ ...puff, sprite, spin: between(-0.0006, 0.0006), ageMs: 0 });
    this.show(this.list[this.list.length - 1]);
  }

  update(deltaMS: number): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const puff = this.list[i];
      puff.ageMs += deltaMS;
      if (puff.ageMs >= puff.lifeMs) {
        puff.sprite.destroy();
        this.list.splice(i, 1);
        continue;
      }
      const slow = Math.exp(-puff.ageMs / 350);
      puff.sprite.x += (puff.vx * slow * deltaMS) / 1000;
      puff.sprite.y += ((puff.vy * slow - 14) * deltaMS) / 1000;
      puff.sprite.rotation += puff.spin * deltaMS;
      this.show(puff);
    }
  }

  private show({ sprite, ageMs, lifeMs, from, to, alpha }: Puff): void {
    const t = ageMs / lifeMs;
    sprite.scale.set((from + (to - from) * easeOut(t)) / PUFF_SIZE);
    const heat = Math.min(1, ageMs / 260);
    sprite.tint = heat < 0.4 ? blend(0xffe2a0, 0xff8a3a, heat / 0.4) : blend(0xff8a3a, 0xaeb4bf, (heat - 0.4) / 0.6);
    sprite.alpha = alpha * (1 - t) ** 1.4;
  }
}

/** A red mark that closes in on a target and stays on it, blinking, until the missile is there. */
export class TargetLock extends Container {
  private marks = new Graphics();
  private elapsed = 0;

  constructor(at: Point, private lifeMs: number) {
    super();
    this.position.set(at.x, at.y);
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2;
      const turn = (x: number, y: number): [number, number] => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
      const corner = () => this.marks.moveTo(...turn(26, 58)).lineTo(...turn(58, 58)).lineTo(...turn(58, 26));
      corner().stroke({ color: 0x3a0000, width: 12, alpha: 0.5, cap: "round", join: "round" });
      corner().stroke({ color: 0xff3524, width: 6, cap: "round", join: "round" });
      this.marks.moveTo(...turn(0, 14)).lineTo(...turn(0, 34)).stroke({ color: 0xff6a55, width: 4, cap: "round" });
    }
    this.marks.circle(0, 0, 4).fill(0xffd0c8);
    this.addChild(this.marks);
    this.update(0);
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    const close = easeOut(Math.min(1, this.elapsed / 340));
    this.scale.set(2.8 - 1.8 * close);
    this.rotation = (1 - close) * 1.9;
    const locked = this.elapsed > 340;
    this.alpha = locked ? (Math.floor(this.elapsed / 75) % 2 ? 0.5 : 1) : close;
  }

  isFinished(): boolean {
    return this.elapsed >= this.lifeMs;
  }
}

/** From the middle of the missile's picture to its engine, in px of the picture. */
const ENGINE = -108;
/** A puff of smoke every this many px. */
const TRAIL_GAP = 24;

/** Shoots out of the blast toward `kick`, rises over the pond and comes down on its target. */
export class GuidedMissile extends Container {
  private smoke: Smoke;
  private shadow: Sprite;
  private body: Sprite;
  private flare: Sprite;
  private halo: Sprite;
  private bend: [Point, Point];
  private last: Point;
  private elapsed = 0;
  private wobble = Math.random() * 6;

  constructor(art: MissileArt, private frames: Texture[], private from: Point, private to: Point, kick: number, private flightMs: number) {
    super();
    const out = between(300, 400);
    const p1 = { x: from.x + Math.cos(kick) * out, y: from.y + Math.sin(kick) * out };
    // comes in from the side it swung out to
    const p2 = { x: to.x + (p1.x - to.x) * 0.42 + Math.cos(kick) * 120, y: to.y + (p1.y - to.y) * 0.42 + Math.sin(kick) * 120 };
    this.bend = [p1, p2];
    this.last = from;
    this.smoke = new Smoke(art);
    this.shadow = new Sprite(frames[0]);
    this.shadow.anchor.set(0.5);
    this.shadow.tint = 0x000814;
    this.halo = light(art.glow, 0xff6a18);
    this.body = new Sprite(frames[0]);
    this.body.anchor.set(0.5);
    this.flare = light(art.glow, 0xffd9a0);
    this.addChild(this.shadow, this.smoke, this.halo, this.body, this.flare);
    this.update(0);
  }

  private at(k: number): Point {
    const [p1, p2] = this.bend;
    const j = 1 - k;
    const on = (a: number, b: number, c: number, d: number) => j * j * j * a + 3 * j * j * k * b + 3 * j * k * k * c + k * k * k * d;
    return { x: on(this.from.x, p1.x, p2.x, this.to.x), y: on(this.from.y, p1.y, p2.y, this.to.y) };
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    this.smoke.update(deltaMS);
    const t = this.elapsed / this.flightMs;
    if (t >= 1) {
      this.shadow.visible = this.body.visible = this.flare.visible = this.halo.visible = false;
      return;
    }
    const k = 0.42 * t + 0.58 * t ** 2.6; // thrown out, then its engine takes over
    const here = this.at(k);
    const ahead = this.at(Math.min(1, k + 0.012));
    const behind = this.at(Math.max(0, k - 0.012));
    const angle = Math.atan2(ahead.y - behind.y, ahead.x - behind.x) + Math.sin(this.elapsed / 45 + this.wobble) * 0.05 * (1 - t);
    const high = Math.sin(Math.PI * k ** 0.8); // closest to us in the middle of its flight
    const size = 0.36 + 0.24 * high;

    this.body.texture = this.shadow.texture = this.frames[Math.floor(this.elapsed / 40 + this.wobble) % this.frames.length];
    this.body.position.set(here.x, here.y);
    this.body.rotation = this.shadow.rotation = angle;
    this.body.scale.set(size);
    // seen from above it must not look upside down
    this.body.scale.y = Math.cos(angle) < 0 ? -size : size;
    this.shadow.scale.set(size * 0.92);
    this.shadow.position.set(here.x + 14 + 60 * high, here.y + 24 + 100 * high);
    this.shadow.alpha = 0.34 - 0.16 * high;

    const engine = { x: here.x + Math.cos(angle) * ENGINE * size, y: here.y + Math.sin(angle) * ENGINE * size };
    const flicker = between(0.82, 1.15);
    this.flare.position.set(engine.x, engine.y);
    this.flare.scale.set(size * 1.5 * flicker, size * 1.2 * flicker);
    this.flare.rotation = angle;
    this.halo.position.set(engine.x, engine.y);
    this.halo.scale.set(size * 6 * flicker);
    this.halo.alpha = 0.55;

    const gap = Math.hypot(engine.x - this.last.x, engine.y - this.last.y);
    const steps = Math.floor(gap / TRAIL_GAP);
    for (let i = 1; i <= steps; i++) {
      const f = (i * TRAIL_GAP) / gap;
      this.smoke.add(this.last.x + (engine.x - this.last.x) * f, this.last.y + (engine.y - this.last.y) * f, {
        vx: -Math.cos(angle) * 60 + between(-22, 22),
        vy: -Math.sin(angle) * 60 + between(-22, 22),
        lifeMs: between(750, 1150),
        from: 74 * size,
        to: between(190, 270) * size,
        alpha: 0.72,
      });
    }
    if (steps > 0) {
      const f = (steps * TRAIL_GAP) / gap;
      this.last = { x: this.last.x + (engine.x - this.last.x) * f, y: this.last.y + (engine.y - this.last.y) * f };
    }
  }

  isFinished(): boolean {
    return this.elapsed >= this.flightMs && this.smoke.empty;
  }
}

interface Spark {
  sprite: Sprite;
  vx: number;
  vy: number;
  lifeMs: number;
  size: number;
}

/** The flash, the sparks and the cloud where a missile hits (or, bigger, where they all come from). The fire
 * ball itself is a FireBurst. */
export class MissileImpact extends Container {
  private smoke: Smoke;
  private flash: Sprite;
  private warm: Sprite;
  private sparks: Spark[] = [];
  private elapsed = 0;

  constructor(art: MissileArt, at: Point, private power = 1) {
    super();
    this.position.set(at.x, at.y);
    this.smoke = new Smoke(art);
    this.warm = light(art.glow, 0xff6a18);
    this.flash = light(art.glow, 0xfff3dc);
    this.addChild(this.smoke, this.warm);
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + between(-0.4, 0.4);
      const far = 26 * power;
      this.smoke.add(Math.cos(angle) * far, Math.sin(angle) * far, {
        vx: Math.cos(angle) * 230 * power,
        vy: Math.sin(angle) * 230 * power,
        lifeMs: between(900, 1300),
        from: 90 * power,
        to: between(190, 260) * power,
        alpha: 0.62,
      });
    }
    for (let i = 0; i < 16; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = between(350, 1150) * power;
      const sprite = light(art.glow, Math.random() < 0.4 ? 0xfff0c0 : 0xffa030);
      this.addChild(sprite);
      this.sparks.push({ sprite, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, lifeMs: between(320, 760), size: between(0.07, 0.13) });
    }
    this.addChild(this.flash);
    this.update(0);
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    this.smoke.update(deltaMS);
    const flash = Math.min(1, this.elapsed / 170);
    this.flash.scale.set((2.2 + 2.6 * easeOut(flash)) * this.power);
    this.flash.alpha = 1 - flash;
    const warm = Math.min(1, this.elapsed / 750);
    this.warm.scale.set((4.5 + 1.5 * warm) * this.power);
    this.warm.alpha = 0.85 * (1 - warm) ** 1.5;

    for (const spark of this.sparks) {
      const t = this.elapsed / spark.lifeMs;
      spark.sprite.visible = t < 1;
      if (t >= 1) continue;
      const slow = Math.exp(-deltaMS / 330);
      spark.vx *= slow;
      spark.vy = spark.vy * slow + deltaMS * 0.55; // they fall
      spark.sprite.x += (spark.vx * deltaMS) / 1000;
      spark.sprite.y += (spark.vy * deltaMS) / 1000;
      spark.sprite.rotation = Math.atan2(spark.vy, spark.vx);
      const speed = Math.hypot(spark.vx, spark.vy);
      spark.sprite.scale.set(spark.size * (1.2 + speed / 170), spark.size); // the faster, the longer
      spark.sprite.alpha = 1 - t * t;
    }
  }

  isFinished(): boolean {
    return this.elapsed >= 800 && this.smoke.empty;
  }
}
