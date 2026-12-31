import { Assets, type Texture } from 'pixi.js';
import type { SymbolId } from '../math';
import { assetUrl, FILES, SYMBOL_FILES, type AssetName } from './files';
import { SYMBOL_H, SYMBOL_W } from './layout';

export type { AssetName };
const NAMES = Object.keys(FILES) as AssetName[];

export const FONT = "'Lilita One', 'Arial Black', Arial, sans-serif";

export async function loadAssets() {
  await Promise.all([
    Assets.load<Texture>(NAMES.map((name) => ({ alias: assetUrl(name), src: assetUrl(name), data: { resolution: FILES[name][0] / FILES[name][1] } }))),
    // a font that can't be had is drawn in another one: no reason to stop the game
    document.fonts.load('64px "Lilita One"', 'FREE GAME $0123').catch(() => []),
  ]);
}
export const unloadAssets = () => Assets.unload(NAMES.map(assetUrl));

export const tex = (name: AssetName): Texture => Assets.get(assetUrl(name));
/** Fits a symbol of any shape inside its cell. */
export const symbolScale = (t: Texture) => Math.min(SYMBOL_W / t.width, SYMBOL_H / t.height);
export const symbolTex = (id: SymbolId): Texture => tex(SYMBOL_FILES[id]);
export const allTextures = (): Texture[] => NAMES.map(tex);
