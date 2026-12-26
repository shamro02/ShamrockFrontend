// Presentation defaults and the palette.

export const GAME = {
  /** On the title plaque and the accessibility label. */
  title: 'Golden Dragon',
  /** Currency for bet, win and balance amounts (ISO 4217), used by the default formatter. */
  currency: 'USD',
  /** Win sizes, as multiples of the bet: BIG WIN from 10x, SUPER WIN from 25x, MEGA WIN from 50x. */
  bigWinAt: [10, 25, 50],
  /** Written top to bottom on the two upright plaques beside the reels. */
  sideText: 'ALL WAYS',
} as const;

/** Design canvas. The layout is drawn at this size and scaled to fit the container. */
export const DESIGN = { w: 1366, h: 768 } as const;

/** Blue-and-gold palette, matched to the background art. Numbers for Pixi, strings for Canvas 2D. */
export const THEME = {
  royal: 0x0b2545, // Deep Royal Blue: letterbox, panel bodies, shades
  slate: 0x13345c, // Navy Slate: panel headers, empty cells
  gold: 0xd4a037, // Rich Gold Trim: borders, dividers
  amber: 0xf5b742, // Warm Amber Glow: highlights, active states, win lines
  night: 0x062348, // Midnight Blue: the outer background (the art's edges use the same gradient)
  goldLightCss: '#F5D27B', // top of the gold text gradient
  royalCss: '#0B2545',
  slateCss: '#13345C',
  goldCss: '#D4A037',
  amberCss: '#F5B742',
  goldDarkCss: '#7A5A1C',
  // Symbol placeholder accents (only used until the artist's symbols arrive).
  jadeLight: '#4fd39f',
  jadeDark: '#0e6b4c',
  jadeDeep: '#053a28',
  crimson: '#b3122b',
  text: 0xfff4dc,
  textDim: 0xe8cf94,
} as const;
