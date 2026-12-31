import { SYMBOL_IDS, type PaySymbol } from '../math';

/** The symbols that pay on lines (all but the tractor). */
export const SYMBOLS = SYMBOL_IDS.filter((id): id is PaySymbol => id !== 'bonus');

/** Stage coordinates: a fixed 1920×1080 design space (2× the reference screenshots). */
export const STAGE_W = 1920;
export const STAGE_H = 1080;
export const PITCH = 260.6;
export const SYMBOL = 226;
export const WILD_SIZE = 256;
export const CELL_X0 = 419;
export const CELL_Y0 = 247;
export const WINDOW = { x: 290, y: 114, w: 1302, h: 784 };
export const BOARD_CX = CELL_X0 + PITCH * 2;
export const cellX = (col: number) => CELL_X0 + col * PITCH;
export const cellY = (row: number) => CELL_Y0 + row * PITCH;
/** The part of the stage the board needs: the site's jackpot bar and control bar cover the rest. */
export const BOARD_TOP = 62;
export const BOARD_BOTTOM = 962;
/** Fits stage rows `top` to `bottom` between screen y `from` and `to`, centred. */
export const fit = (w: number, from: number, to: number, top = 0, bottom = STAGE_H) => {
  const scale = Math.max(0.01, Math.min(w / STAGE_W, (to - from) / (bottom - top)));
  return { scale, x: (w - STAGE_W * scale) / 2, y: from + (to - from - (bottom - top) * scale) / 2 - top * scale };
};
export const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
