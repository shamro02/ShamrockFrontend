import { Texture } from "pixi.js";
import { President47Symbol } from "../api";
import { makeFittedTexture } from "../../shared/pixi/scaledTexture";

export const ASSET_BASE = "/symbols/president47";

/** GPU-memory knob: longest side (px) each symbol texture is shrunk to on load. A reel cell is
 * 246×238 design px, so the files' 500px art would mostly be pixels nobody sees. */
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
export const SYMBOL_FILES: Record<President47Symbol, string> = {
  LADY: "Lady.webp",
  USA: "usa.webp",
  AEROPLANE: "aroplane.webp",
  FAKE: "fake.webp",
  FORTY_SEVEN: "47.webp",
  K: "K.webp",
  Q: "Q.webp",
  J: "J.webp",
  TRUMP: "trump.webp",
  JOKER: "joker.webp",
  WILD: "wild.webp",
};

export const symbolUrl = (symbol: President47Symbol) => `${ASSET_BASE}/${SYMBOL_FILES[symbol]}`;

export async function loadSymbolTextures(): Promise<Record<President47Symbol, Texture>> {
  const entries = await Promise.all(
    (Object.keys(SYMBOL_FILES) as President47Symbol[]).map(
      async (symbol) => [symbol, makeFittedTexture(await loadImage(symbolUrl(symbol)), SYMBOL_TEXTURE_SIZE)] as const
    )
  );
  return Object.fromEntries(entries) as Record<President47Symbol, Texture>;
}

/** Burning win frame flipbook — a ring of flames, 12 frames that loop (320×310 each). */
const FIRE_FRAME_FILES = Array.from({ length: 12 }, (_, i) => `${ASSET_BASE}/fx/fireframe-${i + 1}.webp`);
/** Drawn about 300px wide in design px, so the files are used at their own size. */
const FIRE_FRAME_TEXTURE_SIZE = 320;

/** Loads the fire frames; a failure just means wins show without fire (never blocks the game). */
export async function loadFireFrameTextures(): Promise<Texture[]> {
  try {
    const images = await Promise.all(FIRE_FRAME_FILES.map(loadImage));
    return images.map((img) => makeFittedTexture(img, FIRE_FRAME_TEXTURE_SIZE));
  } catch {
    return [];
  }
}
