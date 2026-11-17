import { Texture } from "pixi.js";
import { Crazy7Symbol } from "../api";
import { makeFittedTexture } from "../../shared/pixi/scaledTexture";

export const ASSET_BASE = "/symbols/crazy7";

/** GPU-memory knob: longest side (px) each symbol texture is shrunk to on load. Symbol art is
 * 500px square; a reel cell is a little over 200 design px. */
const SYMBOL_TEXTURE_SIZE = 320;

/** Loads and fully decodes an image (decode() runs off the main thread). */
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

/** Art for each symbol (also used by the info screen and the admin page). */
export const SYMBOL_FILES: Record<Crazy7Symbol, string> = {
  BAR: "bar.webp",
  CHERRY: "cherry.webp",
  LEMON: "lemon.webp",
  APPLE: "apple.webp",
  WATERMELON: "watermellon.webp",
  GRAPES: "graps.webp",
  ORANGE: "orange.webp",
  BONUS: "goodLuck.webp",
  SEVEN: "7.webp",
  WILD: "bell.webp",
};

export const symbolUrl = (symbol: Crazy7Symbol) => `${ASSET_BASE}/${SYMBOL_FILES[symbol]}`;

export async function loadSymbolTextures(): Promise<Record<Crazy7Symbol, Texture>> {
  const entries = await Promise.all(
    (Object.keys(SYMBOL_FILES) as Crazy7Symbol[]).map(
      async (symbol) => [symbol, makeFittedTexture(await loadImage(symbolUrl(symbol)), SYMBOL_TEXTURE_SIZE)] as const
    )
  );
  return Object.fromEntries(entries) as Record<Crazy7Symbol, Texture>;
}
