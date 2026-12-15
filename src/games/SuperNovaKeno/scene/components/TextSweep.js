import { Container, Graphics } from 'pixi.js';
import { makeText } from '../utils/display.js';

const SLANT = 0.35;

/** A slanted band of light that passes over a text, lighting only its letters. */
export class TextSweep extends Container {
  constructor(source) {
    super();
    this.eventMode = 'none';
    this.source = source;
    this.copy = makeText(source.text, source.style);
    this.copy.blendMode = 'add';
    this.band = new Graphics();
    this.copy.mask = this.band;
    this.addChild(this.copy, this.band);
    this.visible = false;
    this.size = '';
  }

  /** @param progress 0..1 position of the band, @param level 0..1 strength */
  sweep(progress, level) {
    this.visible = level > 0;
    if (!this.visible) return;
    const { source, copy, band } = this;
    if (copy.text !== source.text) copy.text = source.text;
    copy.position.copyFrom(source.position);
    copy.rotation = source.rotation;
    copy.skew.copyFrom(source.skew);
    copy.alpha = level;

    const w = source.width;
    const h = source.height;
    const size = `${Math.round(w)}x${Math.round(h)}`;
    const bandW = Math.max(14, w * 0.42);
    const lean = h * SLANT;
    if (size !== this.size) {
      this.size = size;
      band.clear().poly([lean, -h, bandW + lean, -h, bandW - lean, h, -lean, h]).fill(0xffffff);
    }
    const reach = bandW + lean;
    band.position.set(source.x - w / 2 - reach + (w + reach + lean) * progress, source.y);
  }
}
