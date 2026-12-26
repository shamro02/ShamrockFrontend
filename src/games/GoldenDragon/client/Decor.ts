import { BlurFilter, Container, FillGradient } from 'pixi.js';
import { THEME } from './config';
import { label } from './ui';

/** Heavy display face for the side strips. */
export const DISPLAY_FONT = ['Arial Black', 'Arial Bold', 'Helvetica Neue', 'Arial', 'sans-serif'];

/** Letter colours: a vertical gradient (top, bottom), an outline, and an optional inner light. */
export interface BannerStyle {
  top: string;
  bottom: string;
  outline: number;
  /**
   * A bright light filling every letter from the inside: each letter is lit near-white in its middle,
   * shading to `top`/`bottom` at its edges, inside the outline. Nothing glows outside the letters.
   */
  glow?: [string, string];
}

/** Warm metallic gold. */
export const GOLD_TEXT: BannerStyle = { top: THEME.goldLightCss, bottom: THEME.goldCss, outline: 0x2a0a12 };
/** Maroon, matching the side panels, lit white from inside, with a fine gold outline. */
export const MAROON_TEXT: BannerStyle = {
  top: '#A23A48',
  bottom: '#5E1622',
  outline: THEME.gold,
  glow: ['#FFFFFF', '#FFE6EA'],
};

const vertical = (stops: string[]) => new FillGradient({
  type: 'linear',
  start: { x: 0, y: 0 },
  end: { x: 0, y: 1 },
  colorStops: stops.map((color, i) => ({ offset: i / (stops.length - 1), color })),
  textureSpace: 'local',
});

/**
 * Text written top to bottom, one large letter under another (a space leaves a gap), with no box of
 * its own, stacked closely and centred, so it sits directly on the art behind it. Decorative only
 * (no input). `w`×`h` is the area the word is centred in; origin: its centre.
 */
export class VerticalBanner extends Container {
  constructor(text: string, w: number, h: number, style: BannerStyle = GOLD_TEXT, font: string[] = DISPLAY_FONT) {
    super();
    this.eventMode = 'none';
    // Letters stacked closely, one under another, with a short gap for a space; the whole word is
    // centred in the strip.
    const chars = [...text.toUpperCase()];
    const step = 1.08; // line spacing, in letter heights
    const space = 0.55; // a space's height, in letter heights
    const lines = chars.reduce((n, c) => n + (c === ' ' ? space : step), 0) - (step - 1);
    const size = Math.min(w * 0.82, (h - 12) / lines);
    const edge = Math.max(1.5, size * 0.1); // width of the coloured edge inside the outline
    const outline = Math.max(1.5, size * 0.08);
    let y = -(lines * size) / 2 + size / 2;
    chars.forEach((c) => {
      if (c === ' ') {
        y += space * size;
        return;
      }
      // The letter in its colour, with the outline (wide enough to show outside the lit layer) and shadow.
      const base = label(c, size, THEME.gold, font, {
        fill: vertical([style.top, style.bottom]),
        fontWeight: '900',
        stroke: { color: style.outline, width: (style.glow ? edge : 0) + outline * 2, join: 'round' },
      });
      base.position.set(0, y);
      this.addChild(base);
      if (style.glow) {
        // The light: the same letter, lit near-white, edged in the letter's colour, softened slightly.
        const lit = label(c, size, 0xffffff, font, {
          shadow: false,
          fill: vertical(style.glow),
          fontWeight: '900',
          stroke: { color: style.bottom, width: edge, join: 'round' },
        });
        lit.filters = [new BlurFilter({ strength: Math.max(0.6, size * 0.03), quality: 2 })];
        lit.position.set(0, y);
        this.addChild(lit);
      }
      y += step * size;
    });
    this.cacheAsTexture({ resolution: 2, antialias: true }); // static: drawn once
  }
}
