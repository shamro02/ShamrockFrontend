import { Container } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { centeredSprite } from '../utils/display.js';
import { approach } from '../utils/tween.js';

const FADE_OUT_MS = 350;
const EMBERS = 12;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (p) => 1 - (1 - p) ** 3;
const easeOutBack = (p) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;

function additive(baked) {
  const s = centeredSprite(baked);
  s.blendMode = 'add';
  return s;
}

/**
 * Small flaming x4 badge at the left end of the winning pay row. Pops up with a flash
 * and stays until hidden. Pointer events pass through.
 */
export class RowBadge extends Container {
  constructor(textures) {
    super();
    const t = textures;
    const { w: width, flames, glints } = LAYOUT.rowBadge;
    this.eventMode = 'none';
    this.visible = false;
    this.open = false;
    this.time = 0;

    this.badge = new Container();
    this.flames = flames.map(([x, y, h, w, dir], i) => {
      const s = centeredSprite(t.hit.flame, x, y);
      s.anchor.set(0.5, 1);
      s.home = { h: h / t.hit.flame.h, w: (w / t.hit.flame.w) * dir, seed: i * 1.9 };
      return s;
    });
    const plate = centeredSprite(t.hit.badge);
    plate.scale.set(width / t.hit.badge.w);
    this.glints = glints.map(([x, y]) => {
      const s = additive(t.fx.sparkle);
      s.position.set(x, y);
      return s;
    });
    this.badge.addChild(...this.flames, plate, ...this.glints);

    this.flash = additive(t.hit.flash);
    this.embers = Array.from({ length: EMBERS }, (_, i) => {
      const s = additive(t.fx.sparkle);
      s.tint = [0xffe27a, 0xff9a30, 0xfff3c4][i % 3];
      return s;
    });
    this.addChild(this.badge, this.flash, ...this.embers);
  }

  /** @param y centre of the winning pay row */
  show(y) {
    this.position.set(LAYOUT.rowBadge.x, y);
    this.time = 0;
    this.open = true;
    this.visible = true;
    this.alpha = 1;
    this.embers.forEach((s) => this.lightEmber(s, Math.random() * 600));
  }

  hide() {
    this.open = false;
  }

  lightEmber(s, delay) {
    s.age = -delay;
    s.life = 600 + Math.random() * 700;
    s.angle0 = Math.random() * Math.PI * 2;
    s.reach = 14 + Math.random() * 26;
    s.size = 0.15 + Math.random() * 0.25;
  }

  tick(deltaMS) {
    if (!this.visible) return;
    this.time += deltaMS;
    const t = this.time;
    if (!this.open) this.alpha = approach(this.alpha, 0, deltaMS / FADE_OUT_MS);
    this.visible = this.alpha > 0;
    if (!this.visible) return;

    const pop = clamp01(t / 380);
    this.badge.alpha = clamp01(pop * 4);
    this.badge.scale.set((0.4 + 0.6 * easeOutBack(pop)) * (1 + 0.015 * Math.sin(t * 0.006)));
    this.flames.forEach((s) => {
      const { h, w, seed } = s.home;
      const flicker = Math.sin(t * 0.011 + seed) * 0.09 + Math.sin(t * 0.023 + seed * 2.3) * 0.05;
      s.scale.set(w * (1 - flicker * 0.6), h * pop * (1 + flicker));
      s.skew.x = 0.1 * Math.sin(t * 0.006 + seed * 1.4);
    });
    this.glints.forEach((s, i) => {
      const k = Math.max(0, Math.sin(t * 0.003 + i * 2.4)) ** 3;
      s.alpha = k;
      s.scale.set(0.3 + 0.5 * k);
    });

    const f = clamp01(t / 420);
    this.flash.scale.set(0.5 + 0.9 * easeOut(f));
    this.flash.alpha = Math.sin(Math.PI * Math.sqrt(f)) * 0.9;

    this.embers.forEach((s) => {
      s.age += deltaMS;
      if (s.age >= s.life) this.lightEmber(s, Math.random() * 200);
      const p = clamp01(s.age / s.life);
      const d = LAYOUT.rowBadge.w / 2 + s.reach * easeOut(p);
      s.position.set(Math.cos(s.angle0) * d, Math.sin(s.angle0) * d - 14 * p);
      s.alpha = s.age > 0 ? Math.sin(p * Math.PI) : 0;
      s.scale.set(s.size);
    });
  }
}
