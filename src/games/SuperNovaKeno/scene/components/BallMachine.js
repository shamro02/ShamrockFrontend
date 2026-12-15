import { Container, Sprite } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { bakedSprite, centeredSprite } from '../utils/display.js';
import { approach } from '../utils/tween.js';

/**
 * Animated ball-machine structures. `back` sits behind the board (vents, beams,
 * neon borders); `front` sits above the balls (launcher orb and twinkling lights),
 * so a launched ball appears to come out of the orb.
 */
export class BallMachine {
  constructor(textures) {
    const m = LAYOUT.machine;
    const t = LAYOUT.tube;
    this.time = 0;
    this.activity = 0;

    this.back = new Container();
    this.front = new Container();

    // left conduit: glowing vent shroud plus a pulsing additive copy for the glow
    const vents = bakedSprite(textures.machine.vents, m.vents.x, m.vents.y);
    this.ventGlow = bakedSprite(textures.machine.vents, m.vents.x, m.vents.y);
    this.ventGlow.blendMode = 'add';

    // red-orange neon borders: left frame edge and around the tube channel
    this.neon = [
      bakedSprite(textures.machine.sideNeon, m.sideNeon.x - 3, m.sideNeon.y),
      bakedSprite(textures.machine.tubeNeon, t.x - 9, t.y - 9),
    ];

    // light beams falling onto each arch light
    this.beams = m.archLights.map(({ x, y }) => {
      const b = new Sprite(textures.fx.beam.texture);
      b.anchor.set(0.5, 1);
      b.position.set(x, y + 4);
      b.blendMode = 'add';
      return b;
    });
    // fiery electric outline on the launcher arm: smoulders, flares on every launch
    this.armFire = bakedSprite(textures.machine.armFire, 0, 0);
    this.armFire.blendMode = 'add';
    this.flare = 0;
    this.back.addChild(...this.neon, vents, this.ventGlow, ...this.beams, this.armFire);

    // twinkling lights: arch row and both sides of the tube
    this.lights = [...m.archLights, ...m.tubeLights].map(({ x, y }, i) => {
      const s = centeredSprite(textures.fx.sparkle, x, y);
      s.blendMode = 'add';
      s.phase = i * 1.7;
      return s;
    });

    // launcher orb with a flash that fires on every launch
    this.orbRings = centeredSprite(textures.machine.orbRings, m.orb.x, m.orb.y);
    this.orbRings.blendMode = 'add';
    this.orb = centeredSprite(textures.machine.orb, m.orb.x, m.orb.y);
    this.orbFlash = centeredSprite(textures.fx.sparkle, m.orb.x, m.orb.y);
    this.orbFlash.blendMode = 'add';
    this.orbFlash.alpha = 0;
    this.front.addChild(this.orbRings, this.orb, this.orbFlash, ...this.lights);
  }

  /** Called when a ball leaves the orb. */
  flash() {
    this.orbFlash.alpha = 1;
    this.orb.scale.set(1.08);
    this.flare = 1;
  }

  /**
   * @param dropping true while balls are travelling or dropping. The machine only
   * animates then: it fades in as a drop starts, and when the drop is over it eases
   * back to a still idle look and resets.
   */
  tick(deltaMS, dropping = false) {
    this.activity = approach(this.activity, dropping ? 1 : 0, deltaMS / (dropping ? 250 : 600));
    const a = this.activity;
    if (a > 0) this.time += deltaMS;
    else this.time = 0;
    const t = this.time;

    // each value = still idle level + activity × its animated swing
    this.lights.forEach((s) => {
      const k = 0.5 + 0.5 * Math.sin(t * 0.004 + s.phase);
      s.alpha = 0.7 + a * 0.55 * (k - 0.5);
      s.scale.set(0.92 + a * 0.35 * (k - 0.5));
      s.rotation = a * Math.sin(t * 0.001 + s.phase) * 0.2;
    });
    this.beams.forEach((b, i) => {
      b.alpha = 0.35 + a * 0.25 * Math.sin(t * 0.003 + i);
    });
    const neonPulse = 0.8 + a * 0.2 * Math.sin(t * 0.005);
    this.neon.forEach((n) => { n.alpha = neonPulse; });
    this.ventGlow.alpha = 0.15 + a * 0.2 * (0.5 + 0.5 * Math.sin(t * 0.006));

    // launcher: arm fire and lens rings smoulder during a drop, and flare with each launch
    this.flare = approach(this.flare, 0, deltaMS / 450);
    const flicker = 0.5 + 0.5 * Math.sin(t * 0.023) * Math.sin(t * 0.0071);
    this.armFire.alpha = 0.3 + a * 0.15 * flicker + 0.55 * this.flare;
    this.orbRings.alpha = 0.55 + a * 0.2 * flicker + 0.25 * this.flare;
    this.orbRings.scale.set(1 + 0.18 * this.flare + a * 0.03 * Math.sin(t * 0.004));

    this.orb.rotation = this.orb.rotation + a * deltaMS * 0.0008;
    this.orb.scale.set(approach(this.orb.scale.x, 1, deltaMS / 250));
    this.orbFlash.alpha = approach(this.orbFlash.alpha, 0, deltaMS / 300);
    this.orbFlash.scale.set(1.6 + this.orbFlash.alpha);
  }
}
