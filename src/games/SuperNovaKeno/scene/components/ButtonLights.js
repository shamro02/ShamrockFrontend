import { Container, Sprite } from 'pixi.js';
import { approach, lerpColor } from '../utils/tween.js';

const PITCH = 4.8; // distance between LED dots
const EDGE_GAP = 3; // from the panel's edge to the centre of the outermost dots: one dot radius and a hair
const STAR_GAP = 9; // the same for the larger star glints
const FADE_IN_MS = 220;
const FADE_OUT_MS = 500;
const MUTE_MS = 120;
const BURST_MS = 1300; // how long the lights run after a single press
const WAVE_MS = 1500; // time for the light wave to cross a button
const STAR_MS = 760;
const STAR_AREA = 1300; // one star glint per this much button area
const COLORS = { low: 0xe02808, mid: 0xff9a20, high: 0xfff3c4 };

/** True if a point lies at least `gap` inside the rounded area of a `w`×`h` button. */
function inside(x, y, w, h, { inset, radius }, gap) {
  const r = Math.max(0, radius - gap);
  const dx = Math.max(0, Math.abs(x - w / 2) - (w / 2 - inset - gap - r));
  const dy = Math.max(0, Math.abs(y - h / 2) - (h / 2 - inset - gap - r));
  return Math.hypot(dx, dy) <= r + 0.01;
}

/**
 * LED light panel filling the inside of a button: a fine dot grid, amber at the top fading to red,
 * with a light wave sweeping across it, twinkling dots and star glints.
 * Runs while `on`, or for a moment after `burst()`; otherwise hidden and idle.
 * Purely visual: it never receives pointer events.
 */
export class ButtonLights extends Container {
  constructor({ panel, led, star, width, height, area, phase = 0, glyph }) {
    super();
    this.eventMode = 'none';
    this.visible = false;
    this.w = width;
    this.running = false;
    this.muted = false;
    this.burstLeft = 0;
    this.level = 0;
    this.time = 0;
    this.phase = phase;

    const base = new Sprite(panel.texture);
    base.position.set(-panel.pad, -panel.pad);
    this.addChild(base);

    // the spacing is stretched slightly so the outer dots reach every edge
    const edge = area.inset + EDGE_GAP;
    const cols = Math.floor((width - edge * 2) / PITCH) + 1;
    const rows = Math.floor((height - edge * 2) / PITCH) + 1;
    const stepX = (width - edge * 2) / (cols - 1);
    const stepY = (height - edge * 2) / (rows - 1);
    this.dots = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const x = edge + col * stepX;
        const y = edge + row * stepY;
        if (!inside(x, y, width, height, area, EDGE_GAP)) continue;
        const s = new Sprite(led.texture);
        s.anchor.set(0.5);
        s.blendMode = 'add';
        s.position.set(x, y);
        s.u = x / width;
        s.v = row / (rows - 1);
        s.seed = Math.random() * Math.PI * 2;
        s.rate = 0.004 + Math.random() * 0.005;
        this.addChild(s);
        this.dots.push(s);
      }
    }

    // glints stay far enough from the edge to remain inside the button
    this.starSpots = this.dots.filter((d) => inside(d.x, d.y, width, height, area, STAR_GAP));
    this.stars = Array.from({ length: Math.max(1, Math.round((width * height) / STAR_AREA)) }, (_, i) => {
      const s = new Sprite(star.texture);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.tint = 0xffe9b0;
      s.age = -i * 180;
      this.placeStar(s);
      this.addChild(s);
      return s;
    });

    // a symbol that is part of the button art is repeated above the lights
    if (glyph) {
      this.glyph = new Sprite(glyph.texture);
      this.glyph.position.set(-glyph.pad, -glyph.pad);
      this.addChild(this.glyph);
    }
  }

  placeStar(star) {
    const spot = this.starSpots[Math.floor(Math.random() * this.starSpots.length)];
    star.position.set(spot.x, spot.y);
    star.size = 0.3 + Math.random() * 0.12;
  }

  setRunning(running) {
    this.running = running;
  }

  /** While muted the lights stay off, whatever else asks for them. */
  setMuted(muted) {
    this.muted = muted;
  }

  /** Runs the lights briefly, for a single press. */
  burst() {
    this.burstLeft = BURST_MS;
  }

  tick(deltaMS) {
    const lit = !this.muted && (this.running || this.burstLeft > 0);
    this.burstLeft = Math.max(0, this.burstLeft - deltaMS);
    this.level = approach(this.level, lit ? 1 : 0, deltaMS / (lit ? FADE_IN_MS : this.muted ? MUTE_MS : FADE_OUT_MS));
    this.visible = this.level > 0;
    if (!this.visible) {
      this.time = 0;
      return;
    }
    this.alpha = this.level;
    this.time += deltaMS;
    const t = this.time;

    this.dots.forEach((s) => {
      // wave sweeping left to right, leaning slightly with depth
      const wave = Math.max(0, Math.cos((s.u - t / WAVE_MS + s.v * 0.12 + this.phase) * Math.PI * 2)) ** 4;
      const twinkle = Math.max(0, Math.sin(t * s.rate + s.seed)) ** 6;
      const depth = 1 - s.v * 0.75; // brightest at the top, still clearly lit at the bottom
      const heat = Math.min(1, depth * 0.45 + wave * 0.45 * (0.4 + depth) + twinkle * 0.35);
      s.tint = heat < 0.5
        ? lerpColor(COLORS.low, COLORS.mid, heat * 2)
        : lerpColor(COLORS.mid, COLORS.high, heat * 2 - 1);
      s.alpha = Math.min(1, 0.22 + 0.4 * depth + 0.55 * wave + 0.4 * twinkle);
    });

    this.stars.forEach((s) => {
      s.age += deltaMS;
      if (s.age >= STAR_MS) {
        s.age = -Math.random() * 350;
        this.placeStar(s);
      }
      const k = s.age > 0 ? Math.sin((s.age / STAR_MS) * Math.PI) : 0;
      s.alpha = k;
      s.scale.set(s.size * (0.5 + 0.5 * k));
    });
  }
}
