import { CARD_COLORS } from './theme.js';

// Presentation settings: name, card colours, speeds. No money and no odds live here: the math is in src/engine,
// and wallet, bets and purchases belong to the host platform.

/** Placeholder product name. Override per deployment with options.gameName. */
export const GAME_NAME = { title: 'ULTIMATE', subtitle: 'KENO' };

/** Card slots: id and colours only. Pay tables and ALL CARDS bonus levels come from the math profile. */
export const CARDS = CARD_COLORS.map((c, i) => ({
  id: 'ABCD'[i], face: c.base, light: c.highlight, dark: c.shadow, border: c.border, borderLight: c.borderLight,
}));

export const DEFAULT_PICKS = 7; // numbers QUICK PICK gives an empty card
export const ALL_CARDS_PICKS = 5; // numbers ALL CARDS gives each empty card

/** Default bet steps per card in minor units, used when the host does not pass options.bets. */
export const DEFAULT_BETS = [10, 20, 50, 100, 200, 500, 1000];

/** A NEXT GAME bonus win only gets the big celebration when it pays at least this many times the card's bet. */
export const CELEBRATE_TIMES = 10;

export const SPEED_MS = 85; // delay between balls
export const INTRO_MS = 700; // start animation before the first ball
export const AUTO_PAUSE_MS = 900; // Auto Play: pause between rounds
export const AUTO_WIN_PAUSE_MS = 3000; // Auto Play: pause after a celebrated win
