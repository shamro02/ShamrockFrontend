import { Container, Sprite, type Texture } from "pixi.js";
import type { MissileArt } from "./missiles";

/**
 * The fire whirl at full size, after its creature was caught: a burning funnel from the sea floor up, with
 * flames and embers racing round it, smoke off its top and its light on the ground. Its fish circle in the same
 * layer, in front of it and behind it (TigerStrikeScene.updateWhirled). The funnel itself is drawn by
 * scripts/draw-tiger-strike-specials.py, the rest the soft lights and smoke the missiles use.
 */

/** In px of the picture: where its foot is, and how tall the funnel is. */
const PICTURE_FOOT = 382 / 400;
const PICTURE_TALL = 368;
/** Drawn this many times the picture's size. */
const SIZE = 2;
export const WHIRL_TALL = PICTURE_TALL * SIZE;
/** How flat a circle around it looks: the sea floor is seen at a slant. */
export const WHIRL_TILT = 0.36;

/** Half its width at a height (0 its foot, 1 its top). The same funnel as in the picture. */
export function whirlRadius(up: number): number {
  return (13 + 118 * Math.max(0, up) ** 1.45) * SIZE;
}

const GROW_MS = 520;
const BURST_MS = 340;
const TONGUES = 46;
const EMBERS = 54;
const GROUND_FLAMES = 12;
const SMOKE_EVERY_MS = 70;

const between = (min: number, max: number) => min + Math.random() * (max - min);

interface Rider {
  sprite: Sprite;
  angle: number;
  up: number;
  /** Heights per second. */
  climb: number;
  spin: number;
  /** Distance from the middle, × the funnel's own half width. */
  out: number;
  size: number;
}

interface SmokePuff {
  sprite: Sprite;
  ageMs: number;
  lifeMs: number;
  vx: number;
  size: number;
}

export class FireWhirl extends Container {
  private elapsed = 0;
  private smokeDueMs = GROW_MS;
  private smoke: SmokePuff[] = [];
  private smokeLayer = new Container();
  /** The burning ring it was: it lies down on the sea floor and the funnel rises out of it. */
  private ring: Sprite;
  private funnel: Sprite;
  private shine: Sprite;
  private floor: Sprite;
  private halo: Sprite;
  private tongues: Rider[] = [];
  private embers: Rider[] = [];
  private ground: { sprite: Sprite; angle: number; size: number; beat: number }[] = [];

  /** Starts where its creature was, settles on `foot` while it grows, burns for `burnMs` in all, then bursts. */
  constructor(private art: MissileArt, private frames: Texture[], private ringFrames: Texture[], private from: { x: number; y: number }, private foot: { x: number; y: number }, private burnMs: number) {
    super();
    const lit = (texture: Texture, tint: number) => {
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      sprite.blendMode = "add";
      sprite.tint = tint;
      return sprite;
    };
    const puff = () => art.puffs[Math.floor(Math.random() * art.puffs.length)];
    this.floor = lit(art.glow, 0xff5a10);
    this.halo = lit(art.glow, 0xff4a08);
    this.halo.y = -WHIRL_TALL * 0.5;
    this.ring = new Sprite(ringFrames[0]);
    this.ring.anchor.set(0.5);
    this.funnel = new Sprite(frames[0]);
    this.funnel.anchor.set(0.5, PICTURE_FOOT);
    this.shine = lit(frames[0], 0xffa860);
    this.shine.anchor.set(0.5, PICTURE_FOOT);
    this.addChild(this.floor, this.halo, this.smokeLayer, this.ring, this.funnel, this.shine);

    for (let i = 0; i < GROUND_FLAMES; i++) {
      const sprite = lit(puff(), i % 3 ? 0xff6a14 : 0xffb040);
      this.ground.push({ sprite, angle: (i / GROUND_FLAMES) * Math.PI * 2, size: between(0.5, 0.95), beat: between(0, 9) });
      this.addChild(sprite);
    }
    for (let i = 0; i < TONGUES; i++) {
      const sprite = lit(puff(), 0xffffff);
      this.tongues.push({ sprite, angle: between(0, 6.28), up: Math.random(), climb: between(0.45, 0.85), spin: between(6, 9), out: between(0.85, 1.15), size: between(0.7, 1.25) });
      this.addChild(sprite);
    }
    for (let i = 0; i < EMBERS; i++) {
      const sprite = lit(art.glow, Math.random() < 0.35 ? 0xfff0b0 : 0xff9a30);
      this.embers.push({ sprite, angle: between(0, 6.28), up: Math.random(), climb: between(0.3, 0.9), spin: between(3, 7), out: between(1.15, 2.4), size: between(0.05, 0.12) });
      this.addChild(sprite);
    }
    this.update(0);
  }

  /** How it leans at a height, in px: its top wanders more than its foot. */
  private lean(up: number): number {
    return Math.sin(this.elapsed / 260 + up * 2.2) * 34 * up + Math.sin(this.elapsed / 97 + up * 5) * 8 * up;
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    const s = deltaMS / 1000;
    const grown = 1 - (1 - Math.min(1, this.elapsed / GROW_MS)) ** 3;
    this.position.set(this.from.x + (this.foot.x - this.from.x) * grown, this.from.y + (this.foot.y - this.from.y) * grown);
    const burst = Math.max(0, Math.min(1, (this.elapsed - this.burnMs) / BURST_MS));
    const strength = (0.25 + 0.75 * grown) * (1 - burst);
    const tall = 0.3 + 0.7 * grown + 0.2 * burst;
    const wide = 0.35 + 0.65 * grown + 1.1 * burst;
    const flicker = between(0.9, 1.1);

    this.floor.scale.set(9 * wide * flicker, 3.1 * wide * flicker);
    this.floor.alpha = 0.8 * strength;
    this.halo.scale.set(6.5 * wide * flicker, 8 * tall * flicker);
    this.halo.alpha = 0.34 * strength;

    const frame = Math.floor(this.elapsed / 30);
    const lying = 1 + (WHIRL_TILT - 1) * grown;
    const ringSize = 0.78 + 0.82 * grown + 1.6 * burst;
    this.ring.texture = this.ringFrames[frame % this.ringFrames.length];
    this.ring.scale.set(ringSize, ringSize * lying);
    this.ring.alpha = 1 - burst;
    const throb = 1 + 0.035 * Math.sin(this.elapsed / 60);
    this.funnel.texture = this.frames[frame % this.frames.length];
    this.funnel.scale.set(SIZE * wide * throb, SIZE * tall);
    this.funnel.skew.x = -this.lean(1) / WHIRL_TALL;
    this.funnel.alpha = 1 - burst;
    // the same fire as light on top, a little out of step: it looks white-hot and never quite repeats
    this.shine.texture = this.frames[(frame + 7) % this.frames.length];
    this.shine.scale.set(SIZE * wide * 1.08, SIZE * tall * 1.02);
    this.shine.skew.x = this.funnel.skew.x;
    this.shine.alpha = 0.2 * flicker * (1 - burst);

    for (const { sprite, angle, size, beat } of this.ground) {
      const turned = angle + this.elapsed / 210;
      const lick = 0.75 + 0.4 * Math.sin(this.elapsed / 55 + beat);
      const far = 62 + 20 * Math.sin(this.elapsed / 130 + beat);
      sprite.position.set(Math.cos(turned) * far * wide, Math.sin(turned) * far * WHIRL_TILT * wide - 16 * lick);
      sprite.scale.set(size * wide, size * lick * 0.8);
      sprite.alpha = 0.55 * strength;
    }

    for (const r of this.tongues) {
      this.ride(r, s, wide, tall);
      const { sprite, up, angle, size } = r;
      const near = Math.sin(angle);
      // stretched along the way it flies: round the funnel and up
      sprite.rotation = Math.atan2(Math.cos(angle) * WHIRL_TILT - 0.42, -near);
      sprite.scale.set(size * (0.55 + 0.9 * up), size * (0.14 + 0.16 * up));
      sprite.tint = up < 0.35 ? 0xffc860 : up < 0.7 ? 0xff8a28 : 0xf0480c;
      sprite.alpha = Math.sin(Math.PI * Math.min(1, up)) ** 0.6 * (near > 0 ? 0.62 : 0.22) * strength;
    }
    for (const r of this.embers) {
      if (burst > 0) r.out += s * 9;
      this.ride(r, s, wide, tall);
      r.sprite.scale.set(r.size * between(0.7, 1.3));
      r.sprite.alpha = Math.min(1, (1.15 - r.up) * 2) * strength;
    }

    this.smokeDueMs -= deltaMS;
    while (this.smokeDueMs <= 0 && this.elapsed < this.burnMs) {
      this.smokeDueMs += SMOKE_EVERY_MS;
      const sprite = new Sprite(this.art.puffs[Math.floor(Math.random() * this.art.puffs.length)]);
      sprite.anchor.set(0.5);
      sprite.tint = 0x3a2a26;
      sprite.position.set(this.lean(1) + between(-130, 130), -WHIRL_TALL * between(0.84, 0.98));
      this.smokeLayer.addChild(sprite);
      this.smoke.push({ sprite, ageMs: 0, lifeMs: between(700, 1100), vx: between(-90, 90), size: between(1, 1.7) });
    }
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const puff = this.smoke[i];
      puff.ageMs += deltaMS;
      const t = puff.ageMs / puff.lifeMs;
      if (t >= 1) {
        puff.sprite.destroy();
        this.smoke.splice(i, 1);
        continue;
      }
      puff.sprite.x += puff.vx * s;
      puff.sprite.y -= 170 * s;
      puff.sprite.rotation += s;
      puff.sprite.scale.set(puff.size * (0.7 + 1.1 * t));
      puff.sprite.alpha = 0.5 * Math.sin(Math.PI * t) * (1 - burst);
    }
  }

  private ride(r: Rider, s: number, wide: number, tall: number): void {
    r.angle += r.spin * s * (1.35 - 0.5 * r.up); // faster where it's narrow
    r.up += r.climb * s;
    if (r.up > 1.1) {
      r.up = 0;
      r.angle = between(0, 6.28);
    }
    const far = (whirlRadius(r.up) + 14) * r.out * wide;
    r.sprite.position.set(this.lean(r.up) + Math.cos(r.angle) * far, -r.up * WHIRL_TALL * tall + Math.sin(r.angle) * far * WHIRL_TILT);
  }

  isFinished(): boolean {
    return this.elapsed >= this.burnMs + BURST_MS;
  }
}
