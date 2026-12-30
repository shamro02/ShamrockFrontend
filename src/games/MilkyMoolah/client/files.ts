import type { SymbolId } from '../math';

/** Every picture: its file, and the width it was drawn at. The files are smaller than that (what the game
 * needs on screen, to spare the phone's graphics memory); the game's measures stay those of the drawings. */
export const FILES = {
  bg_farm_front: ['bg_farm_front', 2560], bg_clouds: ['bg_clouds', 2560], bg_lantern: ['bg_lantern', 230],
  ui_reel_frame: ['ui_reel_frame', 2325], ui_vines: ['ui_vines', 2880], ui_combo_banner: ['ui_combo_banner', 1240],
  wild: ['sym_wild_scarecrow', 512], bonus: ['sym_tractor_bonus', 512],
  cow: ['sym_cow', 448], pig: ['sym_pig', 448], turkey: ['sym_turkey', 448], grapes: ['sym_grapes', 448],
  pepper: ['sym_pepper', 448], watermelon: ['sym_watermelon', 448], strawberry: ['sym_strawberry', 448],
  dance_cow: ['dance_cow', 538], dance_pig: ['dance_pig', 538], dance_turkey: ['dance_turkey', 538],
  dance_cow_bg: ['dance_cow_bg', 448], dance_pig_bg: ['dance_pig_bg', 448], dance_turkey_bg: ['dance_turkey_bg', 448],
  splat0: ['fx_splat_0', 512], splat1: ['fx_splat_1', 512], splat2: ['fx_splat_2', 512],
  splatHi0: ['fx_splat_0_hi', 512], splatHi1: ['fx_splat_1_hi', 512], splatHi2: ['fx_splat_2_hi', 512],

  bonus_bg_farm_track: ['bonus_bg_farm_track', 1706], bonus_farmer_tractor: ['bonus_farmer_tractor', 797], bonus_farmer_parts: ['bonus_farmer_parts', 820],
  bonus_arrow_btn: ['bonus_arrow_btn', 262], bonus_scoreboard: ['bonus_scoreboard', 850], bonus_barrier: ['bonus_barrier', 300], bonus_fruit_pile: ['bonus_fruit_pile', 1440],

  ui_freespin_bg: ['ui_freespin_bg', 2560], ui_arrow: ['ui_arrow', 240], ui_freespin_header_sign: ['ui_freespin_header_sign', 1380],
  char_pig: ['char_pig', 523], char_scarecrow: ['char_scarecrow', 710], char_cow: ['char_cow', 589], char_turkey: ['char_turkey', 941],
  fs_turkey_pose1: ['fs_turkey_pose1', 685], fs_turkey_pose2: ['fs_turkey_pose2', 666], fs_cow_pose1: ['fs_cow_pose1', 436], fs_cow_pose2: ['fs_cow_pose2', 545],
} as const;
export type AssetKey = keyof typeof FILES;

export const assetUrl = (key: AssetKey) => `/symbols/milkyMoolah/${FILES[key][0]}.webp`;
export const symbolUrl = (id: SymbolId) => assetUrl(id);
