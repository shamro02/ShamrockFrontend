import { Container, Sprite, type Texture } from 'pixi.js';
import { THEME } from './config';
import { BG, px, py } from './layout';

/** One drifting sparkle. */
interface Mote {
  s: Sprite;
  x: number;
  y: number;
  speed: number;
  sway: number;
  phase: number;
  life: number;
  age: number;
  peak: number;
}

/**
 * Background ambience, drawn between the backdrop and the reels: the painted lanterns glow and
 * breathe, and fine gold sparkles drift slowly upward. It is purely decorative (no input, no
 * effect on play), costs one shared glow texture, and is driven by `update(dt)` from the game's
 * ticker so it pauses and stops with the game.
 *
 * Low-power devices get half the sparkles; with the system's "reduce motion" setting the lanterns
 * keep a steady glow and nothing moves.
 */
export class Ambience extends Container {
  private readonly glows: { s: Sprite; base: number; phase: number }[] = [];
  private readonly motes: Mote[] = [];
  private time = 0;
  private readonly still: boolean;

  constructor(glow: Texture, lowPower: boolean) {
    super();
    this.eventMode = 'none';
    this.still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    // A warm halo over each lantern globe (two per lantern), each breathing on its own phase.
    let i = 0;
    for (const x of BG.lanterns.x) {
      for (const y of BG.lanterns.y) {
        const s = new Sprite(glow);
        s.anchor.set(0.5);
        s.position.set(px(x), py(y));
        s.setSize(px(BG.lanterns.glow), px(BG.lanterns.glow));
        s.tint = THEME.amber;
        s.blendMode = 'add';
        s.alpha = 0.3;
        this.addChild(s);
        this.glows.push({ s, base: 0.3, phase: i++ * 1.7 });
      }
    }

    if (this.still) return;
    const count = lowPower ? 18 : 36;
    for (let n = 0; n < count; n++) {
      const s = new Sprite(glow);
      s.anchor.set(0.5);
      s.tint = n % 3 === 0 ? 0xfff1c4 : THEME.amber;
      s.blendMode = 'add';
      this.addChild(s);
      const m: Mote = { s, x: 0, y: 0, speed: 0, sway: 0, phase: 0, life: 1, age: 0, peak: 0 };
      this.spawn(m);
      m.age = Math.random() * m.life; // start mid-flight, so the screen is not empty at first
      this.motes.push(m);
    }
  }

  private spawn(m: Mote): void {
    const r = BG.reels;
    m.x = px(0.02 + Math.random() * 0.96);
    m.y = py(r.top + r.height * (0.4 + Math.random() * 0.6));
    m.speed = 10 + Math.random() * 16; // design px per second
    m.sway = 6 + Math.random() * 12;
    m.phase = Math.random() * Math.PI * 2;
    m.life = 7 + Math.random() * 7;
    m.age = 0;
    m.peak = 0.5 + Math.random() * 0.45;
    const size = 7 + Math.random() * 11;
    m.s.setSize(size, size);
  }

  update(dt: number): void {
    if (this.still) return;
    this.time += dt;
    for (const g of this.glows) g.s.alpha = g.base + 0.14 * Math.sin(this.time * 1.3 + g.phase);
    for (const m of this.motes) {
      m.age += dt;
      if (m.age >= m.life) this.spawn(m);
      const t = m.age / m.life;
      m.s.position.set(m.x + Math.sin(this.time * 0.8 + m.phase) * m.sway, m.y - m.age * m.speed);
      // Fade in, hold, fade out, with a gentle twinkle.
      const fade = Math.min(1, t * 5, (1 - t) * 4);
      m.s.alpha = m.peak * fade * (0.75 + 0.25 * Math.sin(this.time * 4 + m.phase));
    }
  }
}
