import { Container, Rectangle, Sprite } from 'pixi.js';
import { CELL_FADE_MS, CELL_TEXT_COLORS, TEXT } from '../config/theme.js';
import { centeredSprite, makeText } from '../utils/display.js';
import { approach, lerpColor } from '../utils/tween.js';

const OVERLAY_STATES = ['picked', 'hit'];
const PRESS_SCALE = 0.95;
const POP_MS = 200;
const FLARE_MS = 600;

/**
 * One numbered square of the board, anchored at its centre.
 * States: normal | picked | hit. Changes cross-fade over CELL_FADE_MS.
 */
export class NumberCell extends Container {
  constructor(number, textures, size, onSelect) {
    super();
    this.number = number;
    this.state = 'normal';

    this.glow = centeredSprite(textures.glow);
    this.glow.alpha = 0;
    this.base = new Sprite(textures.normal.texture);
    this.base.anchor.set(0.5);
    this.hover = centeredSprite(textures.hover);
    this.hover.visible = false;
    this.addChild(this.base, this.hover);

    // one sprite per state, faded in/out over the normal tile
    this.overlays = {};
    OVERLAY_STATES.forEach((state) => {
      const s = centeredSprite(textures[state]);
      s.alpha = 0;
      this.overlays[state] = s;
      this.addChild(s);
    });

    this.label = makeText(number, TEXT.cell);
    this.label.y = 1;
    this.label.tint = CELL_TEXT_COLORS.normal;
    this.fromColor = CELL_TEXT_COLORS.normal;
    this.colorT = 1;
    this.addChild(this.label);

    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.hitArea = new Rectangle(-size / 2, -size / 2, size, size);
    this.on('pointerover', (e) => { this.hover.visible = e.pointerType === 'mouse' && this.enabled; });
    this.on('pointerdown', () => { if (this.enabled) this.scale.set(PRESS_SCALE); });
    this.on('pointerup', () => this.scale.set(1));
    this.on('pointerupoutside', () => this.scale.set(1));
    this.on('pointerout', () => { this.hover.visible = false; this.scale.set(1); });
    this.on('pointertap', () => this.enabled && onSelect?.(number));
    this.enabled = true;
    this.pop = 0;
    this.popSize = 0.08;
    this.flare = 0;
    this.time = 0;
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.cursor = enabled ? 'pointer' : 'default';
    if (!enabled) this.hover.visible = false;
  }

  setState(state) {
    if (state === this.state) return;
    this.fromColor = this.label.tint;
    this.colorT = 0;
    this.state = state;
    if (state === 'picked') {
      // selection shows at once, then finishes with a short pop
      this.overlays.picked.alpha = Math.max(this.overlays.picked.alpha, 0.7);
      this.pop = 1;
      this.popSize = 0.08;
    } else if (state === 'hit') {
      // matched number: ignites with a flare and a bigger pop as its ball lands
      this.overlays.hit.alpha = Math.max(this.overlays.hit.alpha, 0.6);
      this.flare = 1;
      this.pop = 1;
      this.popSize = 0.16;
    }
  }

  /** @returns true while still animating */
  tick(deltaMS) {
    const step = deltaMS / CELL_FADE_MS;
    let animating = false;
    OVERLAY_STATES.forEach((state) => {
      const s = this.overlays[state];
      const target = state === this.state ? 1 : 0;
      if (s.alpha !== target) {
        s.alpha = approach(s.alpha, target, step);
        animating = true;
      }
    });
    // burning halo: flare on ignition, then an irregular fire flicker
    this.time += deltaMS;
    this.flare = Math.max(0, this.flare - deltaMS / FLARE_MS);
    const hit = this.overlays.hit.alpha;
    if (hit > 0) {
      const t = this.time + this.number * 97;
      const flicker = 0.5 + 0.25 * Math.sin(t * 0.017) + 0.25 * Math.sin(t * 0.041);
      this.glow.alpha = hit * (0.6 + 0.4 * flicker + 0.6 * this.flare);
      this.glow.scale.set(1 + 0.04 * flicker + 0.35 * this.flare);
      animating = true;
    } else {
      this.glow.alpha = 0;
    }

    if (this.colorT < 1) {
      this.colorT = Math.min(1, this.colorT + step);
      this.label.tint = lerpColor(this.fromColor, CELL_TEXT_COLORS[this.state], this.colorT);
      animating = true;
    }
    if (this.pop > 0) {
      this.pop = Math.max(0, this.pop - deltaMS / POP_MS);
      const t = 1 - this.pop;
      this.scale.set(1 + this.popSize * Math.sin(Math.PI * t));
      animating = true;
    }
    return animating;
  }
}
