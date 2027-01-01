import type { SymbolId } from '../math';

/** The background and the frame were drawn this wide, and the frame's measures (ReelFrame.ts) are in those
 * pixels. Their files are smaller, to spare the phone's graphics memory. */
export const DRAWN_W = 2720;
export const PICTURE_W = 1600;

export const SYMBOL_FILES: Readonly<Record<SymbolId, string>> = {
  WILD: 'wild', RED7: 'seven_red', WHITE7: 'seven_silver', BLUE7: 'seven_blue', BAR3: 'bar_3', BAR2: 'bar_2', BAR1: 'bar_1',
};

export const assetUrl = (name: string) => `/symbols/lucky777/${name}.webp`;
export const symbolUrl = (id: SymbolId) => assetUrl(SYMBOL_FILES[id]);
