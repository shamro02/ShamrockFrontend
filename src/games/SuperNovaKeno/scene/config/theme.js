export const FONT_UI = ['Oswald', 'Arial Narrow', 'sans-serif'];
export const FONT_DISPLAY = ['Russo One', 'Impact', 'sans-serif'];

/** Font faces that must be loaded before textures/text are generated. */
export const FONT_FACES = [
  '400 20px Oswald',
  '500 20px Oswald',
  '600 20px Oswald',
  '700 20px Oswald',
  '400 20px "Russo One"',
];

const shadow = (color = '#000000', distance = 2, blur = 2, alpha = 0.8) => ({
  color, distance, blur, alpha, angle: Math.PI / 2,
});

export const TEXT = {
  /** White text tinted per state (see CELL_TEXT_COLORS) so the colour can fade smoothly. */
  cell: { fontFamily: FONT_UI, fontSize: 30, fontWeight: '500', fill: '#ffffff', dropShadow: shadow('#000', 2, 2, 0.9) },
  ball: {
    normal: { fontFamily: FONT_UI, fontSize: 18, fontWeight: '600', fill: '#10305c' },
    hit: { fontFamily: FONT_UI, fontSize: 18, fontWeight: '600', fill: '#5a1000' },
  },
  winTitle: {
    fontFamily: FONT_DISPLAY, fontSize: 34, fill: '#ffffff', letterSpacing: 1,
    stroke: { color: '#7a0c3c', width: 6 }, dropShadow: shadow('#000', 3, 3, 0.8),
  },
  winAmount: {
    fontFamily: FONT_DISPLAY, fontSize: 48, fill: '#ffe14a',
    stroke: { color: '#8a2a00', width: 7 }, dropShadow: shadow('#000', 3, 4, 0.85),
  },
  hitPrize: {
    fontFamily: FONT_DISPLAY, fontSize: 36, fill: '#ffe14a',
    stroke: { color: '#5c0714', width: 6, join: 'round' }, dropShadow: shadow('#000', 2, 3, 0.8),
  },
  progressiveTitle: {
    fontFamily: FONT_UI, fontSize: 19, fontWeight: '700', letterSpacing: 0.5,
    fill: '#d9cbaa', stroke: { color: '#2a1a06', width: 3 }, dropShadow: shadow('#000', 2, 1, 0.8),
  },
  progressiveSub: { fontFamily: FONT_UI, fontSize: 9.5, fontWeight: '600', fill: '#ff6a4e', letterSpacing: 0.6 },
  progressiveValue: { fontFamily: FONT_UI, fontSize: 22, fontWeight: '400', fill: '#cfcfcf', dropShadow: shadow('#000', 1, 1, 0.9) },
  payHeader: { fontFamily: FONT_UI, fontSize: 15, fontWeight: '700', fill: '#ffffff', dropShadow: shadow('#5a0010', 1, 1, 0.9) },
  payRow: { fontFamily: FONT_UI, fontSize: 18, fontWeight: '400', fill: '#ffffff', dropShadow: shadow('#000', 1, 1, 0.8) },
  payRowActive: { fontFamily: FONT_UI, fontSize: 18, fontWeight: '500', fill: '#3a1a00' },
  message: { fontFamily: FONT_UI, fontSize: 24, fontWeight: '400', fill: '#ffffff', letterSpacing: 0.5, dropShadow: shadow('#000', 2, 2, 0.9) },
  matchedTag: { fontFamily: FONT_UI, fontSize: 13, fontWeight: '600', fill: '#ffffff', align: 'center', lineHeight: 15, dropShadow: shadow('#4a0018', 1, 1, 0.9) },
  matchedValue: { fontFamily: FONT_UI, fontSize: 22, fontWeight: '400', fill: '#ffffff', dropShadow: shadow('#000', 2, 2, 0.9) },
  entriesLabel: {
    fontFamily: FONT_UI, fontSize: 21, fontWeight: '700', fill: '#ffffff', letterSpacing: 0.5,
    stroke: { color: '#6a0a2c', width: 3 }, dropShadow: shadow('#3a0012', 2, 1, 0.8),
  },
  infoLabel: { fontFamily: FONT_UI, fontSize: 15, fontWeight: '600', fill: '#ff9cc6', letterSpacing: 0.3 },
  entriesValue: { fontFamily: FONT_UI, fontSize: 25, fontWeight: '400', fill: '#ffd94a', dropShadow: shadow('#000', 1, 1, 0.9) },
  infoValue: { fontFamily: FONT_UI, fontSize: 20, fontWeight: '400', fill: '#ffffff', dropShadow: shadow('#000', 1, 1, 0.9) },
  button: {
    fontFamily: FONT_UI, fontSize: 19, fontWeight: '500', fill: '#ffd6e0', letterSpacing: 0.4,
    dropShadow: shadow('#4a0016', 2, 1, 0.9),
  },
  reveal: {
    fontFamily: FONT_DISPLAY, fontSize: 21, fill: '#fff56e',
    stroke: { color: '#1f5205', width: 5, join: 'round' }, dropShadow: shadow('#0b2a00', 3, 2, 0.8),
  },
};

/** Number colour for each cell state. */
export const CELL_TEXT_COLORS = {
  normal: 0xebc48e,
  picked: 0xffffff,
  hit: 0x3a2000,
};

/** Duration of cell state cross-fades, in ms. */
export const CELL_FADE_MS = 160;
