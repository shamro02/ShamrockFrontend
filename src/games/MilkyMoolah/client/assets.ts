import { Assets, type Texture } from 'pixi.js';
import { assetUrl, FILES, type AssetKey } from './files';

export type { AssetKey };
export type Textures = Record<AssetKey, Texture>;

const keys = Object.keys(FILES) as AssetKey[];
/** Loaded only while they're on screen. */
const RUN_KEYS = keys.filter((k) => k.startsWith('bonus_'));
const FREE_KEYS = keys.filter((k) => /^(char_|fs_|ui_freespin_|ui_arrow)/.test(k));
const GROUPS = { run: RUN_KEYS, free: FREE_KEYS, core: keys.filter((k) => !RUN_KEYS.includes(k) && !FREE_KEYS.includes(k)) };
export type Group = keyof typeof GROUPS;

/** The width of each file, for how much smaller than the drawing it is. */
const FILE_WIDTH: Record<AssetKey, number> = {
  bg_farm_front: 1600, bg_clouds: 1600, bg_lantern: 144, ui_reel_frame: 1500, ui_vines: 1440, ui_combo_banner: 640,
  wild: 320, bonus: 320, cow: 280, pig: 280, turkey: 280, grapes: 280, pepper: 280, watermelon: 280, strawberry: 280,
  dance_cow: 350, dance_pig: 350, dance_turkey: 350, dance_cow_bg: 256, dance_pig_bg: 256, dance_turkey_bg: 256,
  splat0: 256, splat1: 256, splat2: 256, splatHi0: 256, splatHi1: 256, splatHi2: 256,
  bonus_bg_farm_track: 1280, bonus_farmer_tractor: 399, bonus_farmer_parts: 410, bonus_arrow_btn: 144, bonus_scoreboard: 640, bonus_barrier: 225, bonus_fruit_pile: 1080,
  ui_freespin_bg: 1280, ui_arrow: 120, ui_freespin_header_sign: 560,
  char_pig: 290, char_scarecrow: 370, char_cow: 300, char_turkey: 480,
  fs_turkey_pose1: 440, fs_turkey_pose2: 428, fs_cow_pose1: 245, fs_cow_pose2: 306,
};

const FONTS = ['italic 900 64px "Exo 2"', '64px "Lilita One"', '900 64px Cinzel'];

export async function loadGroup(group: Group): Promise<Partial<Textures>> {
  const list = GROUPS[group];
  const [loaded] = await Promise.all([
    Assets.load<Texture>(list.map((key) => ({ alias: assetUrl(key), src: assetUrl(key), data: { resolution: FILE_WIDTH[key] / FILES[key][1] } }))),
    // a font that can't be had is drawn in another one: no reason to stop the game
    ...(group === 'core' ? FONTS.map((f) => document.fonts.load(f, 'COMBO $0123').catch(() => [])) : []),
  ]);
  return Object.fromEntries(list.map((key) => [key, (loaded as unknown as Record<string, Texture>)[assetUrl(key)]]));
}

export const unloadGroup = (group: Group) => Assets.unload(GROUPS[group].map(assetUrl));
