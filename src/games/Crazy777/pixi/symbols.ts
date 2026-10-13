import { Texture } from "pixi.js";
import { CrazySymbol, SpecialSymbol } from "../api";

// Note: the actual asset folder on disk is spelled "carzy777" (not "crazy777").
const ASSET_BASE = "/symbols/carzy777";

const SYMBOL_FILES: Record<CrazySymbol, string> = {
  SEVEN_LOW: "7.webp",
  SEVEN_MID: "77.webp",
  SEVEN_HIGH: "777.webp",
  SINGLE_BAR: "singleBar.webp",
  DOUBLE_BAR: "doubleBar.webp",
};

const SPECIAL_SYMBOL_FILES: Record<SpecialSymbol, string> = {
  MULT_2X: "2X.webp",
  MULT_5X: "5X.webp",
  MULT_10X: "10X.webp",
  DOLLAR_PLUS: "singleDollar.webp",
  DOUBLE_DOLLAR_PLUS: "doubleDollar.webp",
  RESPIN: "respin.webp",
};

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

export async function loadSymbolTextures(): Promise<Record<CrazySymbol, Texture>> {
  const entries = await Promise.all(
    (Object.entries(SYMBOL_FILES) as [CrazySymbol, string][]).map(
      async ([symbol, file]) => [symbol, await Texture.from(await loadImage(`${ASSET_BASE}/${file}`))] as const
    )
  );
  return Object.fromEntries(entries) as Record<CrazySymbol, Texture>;
}

export async function loadSpecialSymbolTextures(): Promise<Record<SpecialSymbol, Texture>> {
  const entries = await Promise.all(
    (Object.entries(SPECIAL_SYMBOL_FILES) as [SpecialSymbol, string][]).map(
      async ([symbol, file]) => [symbol, await Texture.from(await loadImage(`${ASSET_BASE}/${file}`))] as const
    )
  );
  return Object.fromEntries(entries) as Record<SpecialSymbol, Texture>;
}

export function loadBackgroundImage(): Promise<HTMLImageElement> {
  return loadImage(`${ASSET_BASE}/bg.webp`);
}

/** Background texture at `scale` of the art's own size (1 = full size). Below 1 it's drawn
 * through a canvas first, so only the smaller copy is ever uploaded to the GPU. */
export function makeBackgroundTexture(img: HTMLImageElement, scale: number): Texture {
  if (scale >= 1) return Texture.from(img);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return Texture.from(img);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return Texture.from(canvas);
}
