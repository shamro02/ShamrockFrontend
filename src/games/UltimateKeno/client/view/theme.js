// Every colour the game draws with, in one place. The game renders to a canvas (PixiJS), so these are numeric
// colours rather than CSS variables; the comment on each gives its CSS-style name.
// Dialog and meter accents (cyan / magenta / gold) are in THEME in kit.js.

/**
 * The palette: every base colour of the game, named like CSS variables. Everything below is derived from it.
 * The board keeps white numbers and its own cyan drawn tiles (not yellow numbers / red hits).
 */
export const PALETTE = Object.freeze({
  bgDeepNavy: 0x0f0f2b, // --bg-deep-navy: main background
  cardAPurple: 0x7b1fa2, // --card-a-purple: card A tab, header and 'A' markers
  cardBGreen: 0x0a9b32, // --card-b-green
  cardCOrange: 0xe65d00, // --card-c-orange
  cardDPink: 0xe91e83, // --card-d-pink
  gridElectricBlue: 0x0047ff, // --grid-electric-blue: unhit board tiles
  uiBrightYellow: 0xffd600, // --ui-bright-yellow: controller buttons, hit balls, 2X-5X bonus badges
  panelCharcoal: 0x141414, // --panel-charcoal: card A-D status panels
  statusBarSlate: 0x1b1f30, // --status-bar-slate: bottom displays (win, balance, bet)
  watermarkIndigo: 0x3a2f8f, // --watermark-indigo: falling 2X-5X watermarks
  watermarkViolet: 0x5b2a9e, // --watermark-violet
});

/** Mixes a colour towards white (amount > 0) or black (amount < 0). */
export function shade(color, amount) {
  const target = amount > 0 ? 255 : 0, k = Math.abs(amount);
  const ch = (shift) => {
    const v = (color >> shift) & 255;
    return Math.round(v + (target - v) * k) << shift;
  };
  return ch(16) | ch(8) | ch(0);
}

const P = PALETTE;

export const COLORS = Object.freeze({
  // Background: deep navy, a touch lighter at the top, behind the falling multiplier watermarks (parts.js Backdrop)
  bgTop: shade(P.bgDeepNavy, 0.06), // --bg-top
  bgMid: P.bgDeepNavy, // --bg-mid: also the canvas clear colour
  bgBottom: shade(P.bgDeepNavy, -0.35), // --bg-bottom
  bgMain: P.bgDeepNavy, // --bg-main: dark navy used by panels and dialogs

  // Panels and console
  panelBg: P.panelCharcoal, // --panel-bg: card status panels, bottom
  panelBgTop: shade(P.panelCharcoal, 0.06), // --panel-bg-top: card status panels, top
  statusBarTop: 0x2b3039, // --status-bar-top: bottom console
  statusBarBg: P.statusBarSlate, // --status-bar-bg
  statusBarBottom: 0x16191f, // --status-bar-bottom
  statusTrimCyan: 0x3fd0e8, // --status-trim-cyan
  statusTrimPurple: 0x7a62e8, // --status-trim-purple
  wellBg: P.statusBarSlate, // --well-bg: sunken meter boxes
  wellEdge: 0x3a4452, // --well-edge
  textWhite: 0xffffff, // --text-white: labels and stats
  textBlack: 0x000000, // --text-black: ball numbers and button text

  // Number board
  boardTop: shade(P.bgDeepNavy, 0.08), // --board-top: behind each half of the board, top
  boardBg: shade(P.bgDeepNavy, -0.2), // --board-bg: behind each half of the board
  boardEdge: 0x3fd0e8, // --board-edge
  tileTop: shade(P.gridElectricBlue, 0.12), // --tile-top: number not drawn
  tileBottom: P.gridElectricBlue, // --tile-bottom
  tileEdge: shade(P.gridElectricBlue, 0.3), // --tile-edge
  tileDrawnTop: 0xb8fdff, // --tile-drawn-top: number drawn this round
  tileDrawnBottom: 0x22d0ec, // --tile-drawn-bottom
  tileDrawnEdge: 0xd8fbff, // --tile-drawn-edge
  tileDrawnInk: 0x03222e, // --tile-drawn-ink: number on a drawn tile

  // Balls
  ballWhiteBase: 0xf5f5f5, // --ball-white-base: unselected mini ball
  ballWhiteShadow: 0xb0b0b0, // --ball-white-shadow
  ballBoardTint: 0xe2ecff, // --ball-board-tint: marked balls on the board
  ballHitGold: P.uiBrightYellow, // --ball-hit-gold: hit ball
  ballHitAmber: shade(P.uiBrightYellow, -0.2), // --ball-hit-amber: hit ball shadow

  // Bottom controller buttons
  btnYellowBase: P.uiBrightYellow, // --btn-yellow-base
  btnYellowHighlight: shade(P.uiBrightYellow, 0.45), // --btn-yellow-highlight: top bevel
  btnYellowShadow: shade(P.uiBrightYellow, -0.3), // --btn-yellow-shadow: bottom bevel
  btnBorderDark: 0x0d0d14, // --btn-border-dark

  // Bet amount pill
  coinBtnYellow: P.uiBrightYellow, // --coin-btn-yellow
  coinBtnRim: shade(P.uiBrightYellow, -0.18), // --coin-btn-rim
});

/** Card A-D colours from the palette: base, highlight and shadow for the glossy fill, panel border and lit edge. */
const card = (base) => ({
  base, highlight: shade(base, 0.32), shadow: shade(base, -0.4), border: shade(base, 0.12), borderLight: shade(base, 0.6),
});
export const CARD_COLORS = Object.freeze([card(P.cardAPurple), card(P.cardBGreen), card(P.cardCOrange), card(P.cardDPink)]);

/** The falling 2X-5X multipliers: low-opacity indigo / violet watermarks over the navy background. */
export const BACKGROUND_CARD_COLORS = Object.freeze([
  { base: P.watermarkIndigo, highlight: shade(P.watermarkIndigo, 0.25), shadow: shade(P.watermarkIndigo, -0.3) }, // 2X
  { base: P.watermarkViolet, highlight: shade(P.watermarkViolet, 0.25), shadow: shade(P.watermarkViolet, -0.3) }, // 3X
  { base: P.watermarkIndigo, highlight: shade(P.watermarkIndigo, 0.35), shadow: shade(P.watermarkIndigo, -0.2) }, // 4X
  { base: P.watermarkViolet, highlight: shade(P.watermarkViolet, 0.35), shadow: shade(P.watermarkViolet, -0.2) }, // 5X
]);
/** Peak opacity of the falling watermarks (nearest ones; farther ones are fainter). */
export const WATERMARK_OPACITY = 0.55;
