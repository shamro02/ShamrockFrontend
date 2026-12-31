import type { SymbolId } from '../math';

/** Every picture's width: of its file, and as it was drawn. The files are smaller than the drawings (what the
 * game needs on screen, to spare the phone's graphics memory); the game's measures stay those of the drawings. */
export const FILES = {
  bg_leprechaun_forest: [1600, 2560], bg_free_game: [1600, 2560], reel_frame: [1400, 2240], reel_frame_free: [1400, 2240],
  char_leprechaun_standing: [160, 320], char_leprechaun_body: [160, 320], char_leprechaun_arm: [38, 76], char_leprechaun_forearm: [30, 60], fx_glow: [256, 256], fx_leprechaun_fall: [480, 960], fx_rainbow_beam: [320, 640],
  sym_wild_expanded_reel: [320, 600],
  fx_wild_plate: [320, 586], fx_wild_pot: [320, 586], fx_wild_text: [320, 586], fx_wild_white: [320, 586], fx_wild_glow: [320, 586],
  fx_youwin_title: [800, 1350], fx_youwin_pill: [800, 1200], fx_youwin_coin: [128, 160],
  sym_wild: [320, 586], sym_rainbow: [320, 586], sym_leprechaun: [320, 586], sym_clover: [320, 608], sym_beer: [320, 608],
  sym_horseshoe: [320, 608], sym_harp: [320, 608], sym_A: [320, 608], sym_K: [320, 608], sym_Q: [320, 608], sym_J: [320, 608], sym_10: [320, 608],
} as const;
export type AssetName = keyof typeof FILES;

export const SYMBOL_FILES: Readonly<Record<SymbolId, AssetName>> = {
  wild: 'sym_wild', scatter: 'sym_rainbow', leprechaun: 'sym_leprechaun', clover: 'sym_clover', beer: 'sym_beer',
  horseshoe: 'sym_horseshoe', harp: 'sym_harp', A: 'sym_A', K: 'sym_K', Q: 'sym_Q', J: 'sym_J', '10': 'sym_10',
};

export const assetUrl = (name: AssetName) => `/symbols/luckShamrock/${name}.webp`;
export const symbolUrl = (id: SymbolId) => assetUrl(SYMBOL_FILES[id]);
