// Where things sit on the background art.
//
// Every position is a FRACTION of the background image (0-1 across, 0-1 down), measured from the
// 2688 x 1512 blue-and-gold background. The background is drawn at exactly DESIGN size inside the
// scaled game root, together with the reels and controls, so they stay locked to the painted frame
// and buttons at any window size or orientation. If the artist moves the frame, update these numbers.
// The art's lower part is a painted control bar: it isn't shown (VIEW_H), as the site's shared one is used.
import { DESIGN } from './config';

/** A box as fractions of the background: left, top, width, height. */
export interface FracBox { left: number; top: number; width: number; height: number }

export const BG = {
  /** The inside of the gold reel frame: 5 equal columns (gold dividers between them) by 3 rows. */
  reels: { left: 0.15811, top: 0.16931, width: 0.68341, height: 0.59987 } satisfies FracBox,
  /** Centre points of the painted slots and buttons. */
  title: { x: 0.5007, y: 0.1071, w: 0.069, h: 0.046 }, // the cartouche between the dragons
  message: { x: 0.5, y: 0.7965 }, // strip under the reel frame
  // The animal card strip, centred between the right-hand dragon ornament (x 0.664) and the right
  // lantern (x 0.870): centre x, top y, outer width and height.
  cardBox: { x: 0.767, y: 0.008, w: 0.198, h: 0.112 },
  // The upright ALL WAYS text, where the gold chain ornaments were (removed from the art), in the
  // blue curve inside each gold ring beside the reel frame: centre x of the left one (the right one
  // mirrors it), centre y, and the area (width, height) it is centred in.
  sideText: { x: 0.1371, y: 0.4925, w: 0.025, h: 0.27 },
  // The painted lantern globes, for the background glow: centres, and the glow's diameter.
  lanterns: { x: [0.0841, 0.9156], y: [0.169, 0.297], glow: 0.15 },
} as const;

/** Fraction of the background width or height to design pixels. */
export const px = (f: number) => f * DESIGN.w;
export const py = (f: number) => f * DESIGN.h;

/** How much of the art is shown, from its top, in design pixels: down to where its painted control bar starts. */
export const VIEW_H = 627;

/** Reel window in design pixels: 5 columns of `w`, 3 rows of `h`, top-left at (x, y). */
export const GRID = {
  x: px(BG.reels.left),
  y: py(BG.reels.top),
  w: px(BG.reels.width) / 5,
  h: py(BG.reels.height) / 3,
} as const;
export const WINDOW = { x: GRID.x, y: GRID.y, w: GRID.w * 5, h: GRID.h * 3 } as const;

/**
 * Spacing of the symbol columns, as a fraction of the painted column width. Below 1 the symbols sit
 * slightly closer together than the painted columns (the middle reel stays centred), so the gaps
 * between neighbouring icons are smaller; the symbol size does not change.
 */
export const REEL_PITCH = 0.95;

export const cellX = (reel: number) => WINDOW.x + WINDOW.w / 2 + (reel - 2) * GRID.w * REEL_PITCH;
export const cellY = (row: number) => GRID.y + GRID.h * (row + 0.5);
