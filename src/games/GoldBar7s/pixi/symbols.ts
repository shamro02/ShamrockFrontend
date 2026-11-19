import { Texture } from "pixi.js";
import type { GB7Symbol } from "../engine";
import { makeFittedTexture } from "../../shared/pixi/scaledTexture";

export const ASSET_BASE = "/symbols/luckGoldBrick";

/** GPU-memory knob: longest side (px) each symbol texture is shrunk to on load. */
const SYMBOL_TEXTURE_SIZE = 320;

type DrawnSymbol = Exclude<GB7Symbol, "BLANK">;

/** Art for each symbol (also used by the info screen, the bonus overlays and the admin page). */
export const SYMBOL_FILES: Record<DrawnSymbol, string> = {
  GOLD_SEVEN: "golden7.webp",
  SILVER_SEVEN: "silver7.webp",
  BAR3: "tripleBar.webp",
  BAR2: "doubleBar.webp",
  BAR1: "singleBar.webp",
  WILD: "2xWild.webp",
  BRICK: "bonus.webp",
};

export const symbolUrl = (symbol: DrawnSymbol) => `${ASSET_BASE}/${SYMBOL_FILES[symbol]}`;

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

export type SymbolTextures = Record<DrawnSymbol, Texture>;

export async function loadSymbolTextures(): Promise<SymbolTextures> {
  const entries = await Promise.all(
    (Object.keys(SYMBOL_FILES) as DrawnSymbol[]).map(
      async (symbol) => [symbol, makeFittedTexture(await loadImage(symbolUrl(symbol)), SYMBOL_TEXTURE_SIZE)] as const
    )
  );
  return Object.fromEntries(entries) as SymbolTextures;
}
