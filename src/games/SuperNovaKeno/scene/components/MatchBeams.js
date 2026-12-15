import { Container, Sprite } from 'pixi.js';

const TRAVEL_MS = 280;
const BURST_MS = 360;
const TRAIL = 9;
const GOLD = 0xffd24a;

/**
 * When a matching ball lands in the tube, a gold light shoots from that ball
 * across to its number on the board and bursts there.
 */
export class MatchBeams extends Container {
  constructor(textures) {
    super();
    this.textures = textures;
    this.beams = [];
  }

  addSprite(baked, tint) {
    const s = new Sprite(baked.texture);
    s.anchor.set(0.5);
    s.blendMode = 'add';
    s.tint = tint;
    this.addChild(s);
    return s;
  }

  fire(from, to) {
    const head = this.addSprite(this.textures.fx.sparkle, GOLD);
    const trail = Array.from({ length: TRAIL }, () => this.addSprite(this.textures.fx.flow, GOLD));
    const burst = this.addSprite(this.textures.fx.sparkle, 0xfff0b0);
    burst.visible = false;
    this.beams.push({
      from, to, head, trail, burst, time: 0, angle: Math.atan2(to.y - from.y, to.x - from.x),
    });
  }

  tick(deltaMS) {
    this.beams = this.beams.filter((b) => {
      b.time += deltaMS;
      const p = Math.min(1, b.time / TRAVEL_MS);
      const ease = p * p * (3 - 2 * p);
      const at = (k) => ({ x: b.from.x + (b.to.x - b.from.x) * k, y: b.from.y + (b.to.y - b.from.y) * k });

      const h = at(ease);
      b.head.position.set(h.x, h.y);
      b.head.alpha = p < 1 ? 1 : 0;
      b.head.scale.set(0.8);
      b.trail.forEach((s, i) => {
        const k = Math.max(0, ease - (i + 1) * 0.045);
        const q = at(k);
        s.position.set(q.x, q.y);
        s.rotation = b.angle;
        s.alpha = p < 1 && k > 0 ? (1 - i / TRAIL) * 0.9 : 0;
        s.scale.set(1.6, 1.4);
      });

      if (p >= 1) {
        const q = Math.min(1, (b.time - TRAVEL_MS) / BURST_MS);
        b.burst.visible = true;
        b.burst.position.set(b.to.x, b.to.y);
        b.burst.scale.set(0.8 + 1.4 * q);
        b.burst.alpha = 1 - q;
        b.burst.rotation = q * 0.8;
        if (q >= 1) {
          [b.head, b.burst, ...b.trail].forEach((s) => s.destroy());
          return false;
        }
      }
      return true;
    });
  }
}
