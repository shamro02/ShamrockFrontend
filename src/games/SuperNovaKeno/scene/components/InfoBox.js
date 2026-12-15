import { Container } from 'pixi.js';
import { TEXT } from '../config/theme.js';
import { bakedSprite, makeText } from '../utils/display.js';

const POP_MS = 320;

/** Framed readout (entries, game win, total). Optional label along the top. The value pops when it changes. */
export class InfoBox extends Container {
  constructor({ x, y, w, h, label }, baked, valueStyle) {
    super();
    this.position.set(x, y);
    this.addChild(bakedSprite(baked));
    if (label) {
      const l = makeText(label, TEXT.infoLabel);
      l.position.set(w / 2, 17);
      this.addChild(l);
    }
    this.value = makeText('', valueStyle);
    this.value.position.set(w / 2, label ? h / 2 + 12 : h / 2);
    this.addChild(this.value);
    this.boxWidth = w;
    this.fit = 1;
    this.pop = 0;
    this.started = false;
  }

  setValue(text) {
    // no pop for the first value shown
    const first = !this.started;
    this.started = true;
    if (this.value.text === text) return;
    this.value.text = text;
    // long amounts shrink to fit the box
    this.value.scale.set(1);
    this.fit = Math.min(1, (this.boxWidth - 18) / Math.max(1, this.value.width));
    this.value.scale.set(this.fit);
    if (!first && text) this.pop = 1;
  }

  tick(deltaMS) {
    if (!this.pop) return;
    this.pop = Math.max(0, this.pop - deltaMS / POP_MS);
    const k = Math.sin(this.pop * Math.PI);
    this.value.scale.set(this.fit * (1 + 0.22 * k));
  }
}
