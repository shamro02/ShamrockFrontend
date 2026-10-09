import { Assets, Texture } from "pixi.js";
import { FruitySymbol } from "../api";

const ASSET_BASE = "/symbols/fruity777";

// On-disk filenames as provided (kept as-is rather than renamed — note the two typos:
// "graps.png"/"watermellon.png").
const SYMBOL_FILES: Record<FruitySymbol, string> = {
  APPLE: "apple.png",
  LEMON: "lemon.png",
  ORANGE: "orange.png",
  PEACH: "peach.png",
  PINEAPPLE: "pineapple.png",
  GRAPE: "graps.png",
  WATERMELON: "watermellon.png",
  DRAGON_FRUIT: "dragonFruit.png",
  SEVEN: "7.png",
  BAR: "bar.png",
  STAR: "luckyStar.png",
  BONUS: "bonus.png",
};

/** Plain image URL for a symbol — used by the DOM rules/info screen (not Pixi). */
export function symbolUrl(symbol: FruitySymbol): string {
  return `${ASSET_BASE}/${SYMBOL_FILES[symbol]}`;
}

export async function loadSymbolTextures(): Promise<Record<FruitySymbol, Texture>> {
  const entries = await Promise.all(
    (Object.entries(SYMBOL_FILES) as [FruitySymbol, string][]).map(
      async ([symbol, file]) => [symbol, await Assets.load<Texture>(`${ASSET_BASE}/${file}`)] as const
    )
  );
  return Object.fromEntries(entries) as Record<FruitySymbol, Texture>;
}

/** The fairy's looping fly animation — 27 frames. `fairy-opt/` holds cropped + downscaled
 * webp copies of the original 1640x2144 PNGs in `fairy/` (50MB of PNGs, ~380MB of GPU memory at
 * full size) — regenerate them if the source frames change. */
const FAIRY_FRAME_COUNT = 27;

export async function loadFairyFrames(): Promise<Texture[]> {
  return Promise.all(
    Array.from({ length: FAIRY_FRAME_COUNT }, (_, i) =>
      Assets.load<Texture>(`${ASSET_BASE}/fairy-opt/fairy_${String(i).padStart(3, "0")}.webp`)
    )
  );
}

/** The BONUS bell's swing animation — 30 frames (500x500, same canvas as bonus.png), played on
 * the payline cells when 3 BONUS trigger free spins (see Reel.startBellEffect). */
const BELL_FRAME_COUNT = 30;

export async function loadBellFrames(): Promise<Texture[]> {
  return Promise.all(
    Array.from({ length: BELL_FRAME_COUNT }, (_, i) =>
      Assets.load<Texture>(`${ASSET_BASE}/bell/bell_${String(i).padStart(3, "0")}.webp`)
    )
  );
}

/** Background shown behind the reels during the free games round (swapped in for bg.png). */
export async function loadFreeGameBackgroundTexture(): Promise<Texture> {
  return Assets.load<Texture>(`${ASSET_BASE}/FreeGameBg.png`);
}

export async function loadBackgroundTexture(): Promise<Texture> {
  return Assets.load<Texture>(`${ASSET_BASE}/bg.png`);
}
