import { Texture } from "pixi.js";
import type { PGSymbol } from "../engine";
import { makeFittedTexture } from "../../shared/pixi/scaledTexture";

export const ASSET_BASE = "/symbols/pancnckGold";

/** GPU-memory knob: longest side (px) each symbol texture is shrunk to on load (art is ~200px). */
const SYMBOL_TEXTURE_SIZE = 256;

/** Art for each symbol (also used by the info screen and the admin page). */
export const SYMBOL_FILES: Record<PGSymbol, string> = {
  BEER: "beer.webp",
  HAT: "hat.webp",
  HORSESHOE: "horseShoe.webp",
  PIPE: "pine.webp",
  A: "A.webp",
  K: "K.webp",
  Q: "Q.webp",
  J: "J.webp",
  TEN: "10.webp",
  WILD: "wild.webp",
  X2: "2x.webp",
  X3: "3x.webp",
  X4: "4x.webp",
  X5: "5x.webp",
};

export const symbolUrl = (symbol: PGSymbol) => `${ASSET_BASE}/${SYMBOL_FILES[symbol]}`;

async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    throw new Error(`Failed to load image: ${url}`);
  }
  return img;
}

export type SymbolTextures = Record<PGSymbol, Texture>;

export async function loadSymbolTextures(): Promise<SymbolTextures> {
  const entries = await Promise.all(
    (Object.keys(SYMBOL_FILES) as PGSymbol[]).map(
      async (symbol) => [symbol, makeFittedTexture(await loadImage(symbolUrl(symbol)), SYMBOL_TEXTURE_SIZE)] as const
    )
  );
  return Object.fromEntries(entries) as SymbolTextures;
}
