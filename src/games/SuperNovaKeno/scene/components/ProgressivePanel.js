import { Container } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { TEXT } from '../config/theme.js';
import { bakedSprite, makeText } from '../utils/display.js';
import { approach } from '../utils/tween.js';
import { TextSweep } from './TextSweep.js';

const SWEEP_MS = 1100;
const PULSE_MS = 300;

/** Top prize box: the most the current picks can win at the current bet. While balls drop, light sweeps over its title and the box glows with each ball. */
export class ProgressivePanel extends Container {
  constructor(textures) {
    super();
    const { x, y, w } = LAYOUT.progressive;
    this.position.set(x, y);
    this.glow = bakedSprite(textures.progressive);
    this.glow.blendMode = 'add';
    this.glow.visible = false;
    this.addChild(bakedSprite(textures.progressive), this.glow);

    const title = makeText('TOP PRIZE', TEXT.progressiveTitle);
    title.position.set(w / 2, 22);
    const sub = makeText('ALL HITS + LAST BALL X4', TEXT.progressiveSub);
    sub.position.set(w / 2, 40);
    this.value = makeText('', TEXT.progressiveValue);
    this.value.position.set(w / 2, 78);
    this.titles = [title, sub];
    this.sweeps = this.titles.map((t) => new TextSweep(t));
    this.addChild(title, sub, ...this.sweeps, this.value);

    this.level = 0;
    this.heat = 0;
    this.time = 0;
  }

  update(value) {
    this.value.text = value;
    this.value.scale.set(1);
    this.value.scale.set(Math.min(1, (LAYOUT.progressive.w - 54) / this.value.width));
  }

  /** A ball has started to fall. */
  pulse() {
    this.heat = 1;
  }

  tick(deltaMS, falling = false) {
    this.level = approach(this.level, falling ? 1 : 0, deltaMS / (falling ? 180 : 450));
    this.heat = approach(this.heat, 0, deltaMS / PULSE_MS);
    this.time = this.level > 0 ? (this.time + deltaMS) % SWEEP_MS : 0;
    this.glow.visible = this.level > 0;
    this.glow.alpha = this.level * (0.15 + 0.45 * this.heat);
    // unlit letters darken so the passing light stands out
    this.titles.forEach((t) => { t.alpha = 1 - 0.45 * this.level; });
    this.sweeps.forEach((s) => s.sweep(this.time / SWEEP_MS, this.level));
  }
}
