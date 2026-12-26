// The game's pictures: public/symbols/hot7/<name>.webp.
import { assetUrl } from './dom';
import type { FeatureType, SymbolId } from '../math';

export const SYMBOL_ASSETS: Record<SymbolId, string> = {
  purple7: 'sym_purple_7_fire',
  flaming7x2: 'sym_double_flaming_7',
  flaming7x3: 'sym_triple_flaming_7',
  red7: 'sym_red_7',
  bar3: 'sym_bar_triple_red',
  bar2: 'sym_bar_double_green',
  bar1: 'sym_bar_single_blue',
  bell: 'sym_bell',
  diamond: 'sym_diamond',
  cherry: 'sym_cherry',
  double: 'sym_double_badge',
  triple: 'sym_triple_badge',
  wildfire: 'sym_wild_fire',
  wheel: 'sym_jackpot_wheel',
  featureFire: 'sym_feature_fire',
  featureRuby: 'sym_feature_ruby_square',
  featureDouble: 'sym_feature_double',
  featureTriple: 'sym_feature_triple',
  featureWildfire: 'sym_feature_wild_fire',
};

/** Each feature's title picture and colours. */
export const FEATURE_LOOK: Record<FeatureType, { badge: string; accent: string; dark: string }> = {
  ruby: { badge: 'sym_ruby_square_badge', accent: '#ff3b4e', dark: '#6d1824' },
  double: { badge: 'sym_double_badge', accent: '#a45bff', dark: '#4b2467' },
  triple: { badge: 'sym_triple_badge', accent: '#39d64a', dark: '#225322' },
  wildfire: { badge: 'sym_wild_fire', accent: '#ff9a1f', dark: '#6d3c12' },
};

const OTHERS = [
  'game-bg', 'frame_cabinet', 'banner_50_lines', 'suspense_frame', 'spin-handle', 'logo_hot7',
  'jackpot_wheel_rim', 'btn_buy_bonus', 'icon_winning_coin', 'sym_fire_badge', 'sym_ruby_square_badge',
];
const FONTS = ["16px 'Michroma'", "800 16px 'Orbitron'", "16px 'Alfa Slab One'"];
/** The game starts without its fonts if they take longer than this. */
const FONT_WAIT_MS = 3000;

export type Pictures = Map<string, HTMLImageElement>;

async function load(name: string): Promise<HTMLImageElement> {
  const picture = new Image();
  picture.src = assetUrl(name);
  await picture.decode();
  return picture;
}

/** Loads every picture (each tried twice) and the fonts. Rejects if a picture can't be loaded. */
export async function loadPictures(): Promise<Pictures> {
  const names = [...new Set([...OTHERS, ...Object.values(SYMBOL_ASSETS)])];
  const fonts = Promise.race([Promise.allSettled(FONTS.map((f) => document.fonts.load(f))), new Promise((r) => window.setTimeout(r, FONT_WAIT_MS))]);
  const pictures = await Promise.all(names.map(async (name) => [name, await load(name).catch(() => load(name))] as const));
  await fonts;
  return new Map(pictures);
}
