/** Stage geometry in design pixels (16:9). Everything scales from here. */
export const STAGE_W = 1920;
export const STAGE_H = 1080;
export const BOARD = { x: 156, y: 143, w: 1524, h: 720 } as const;
export const CELL_W = BOARD.w / 5;
export const CELL_H = BOARD.h / 3;
export const FRAME_POS = { x: 78, y: 99, w: 1680, h: 808 } as const;
/** The largest a symbol may be: the strip between two reel dividers, one full row high. */
export const SYMBOL_W = 293;
export const SYMBOL_H = CELL_H;
/** Where the mascot stands: on the ledge of the forest picture, wherever that is on this screen. */
export const LEPRECHAUN_FEET = { x: 1762, y: 446 } as const;

/** The part of the stage the game needs (the Free Games title down to the message line): the site's jackpot
 * bar and control bar cover the rest. */
export const PLAY_TOP = 34;
export const PLAY_BOTTOM = 936;

export interface Placement { scale: number; x: number; y: number }
/** Fits the play area between screen y `from` and `to`, centred. */
export const fitPlay = (w: number, from: number, to: number): Placement => {
  const height = PLAY_BOTTOM - PLAY_TOP;
  const scale = Math.max(0.01, Math.min(w / STAGE_W, (to - from) / height));
  return { scale, x: (w - STAGE_W * scale) / 2, y: from + (to - from - height * scale) / 2 - PLAY_TOP * scale };
};
/** Fills the whole screen with a stage-sized picture, whatever its shape. */
export const cover = (w: number, h: number): Placement => {
  const scale = Math.max(w / STAGE_W, h / STAGE_H);
  return { scale, x: (w - STAGE_W * scale) / 2, y: (h - STAGE_H * scale) / 2 };
};

export const cellCenter = (reel: number, row: number) => ({
  x: BOARD.x + (reel + 0.5) * CELL_W,
  y: BOARD.y + (row + 0.5) * CELL_H,
});
export const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
