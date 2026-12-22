import { Texture } from "pixi.js";
import { FruitySymbol } from "../api";
import { loadImages, loadStreamedFrames, type StreamedFrames } from "./flipbook";
import { makeFittedTexture } from "../../shared/pixi/scaledTexture";

const ASSET_BASE = "/symbols/fruity777";

/** GPU-memory knob: longest side (px) the 300px symbol art is shrunk to on load. Reel symbols draw
 * at ~220px and the canvas renders at <= ~0.94x (see RENDER_QUALITY), so 224 loses nothing visible. */
const SYMBOL_TEXTURE_SIZE = 224;

// On-disk filenames as provided (kept as-is rather than renamed — note the two typos:
// "graps.webp"/"watermellon.webp").
const SYMBOL_FILES: Record<FruitySymbol, string> = {
  APPLE: "apple.webp",
  LEMON: "lemon.webp",
  ORANGE: "orange.webp",
  PEACH: "peach.webp",
  PINEAPPLE: "pineapple.webp",
  GRAPE: "graps.webp",
  WATERMELON: "watermellon.webp",
  DRAGON_FRUIT: "dragonFruit.webp",
  SEVEN: "7.webp",
  BAR: "bar.webp",
  STAR: "luckyStar.webp",
  BONUS: "bonus.webp",
};

/** Plain image URL for a symbol — used by the DOM rules/info screen (not Pixi). */
export function symbolUrl(symbol: FruitySymbol): string {
  return `${ASSET_BASE}/${SYMBOL_FILES[symbol]}`;
}

export async function loadSymbolTextures(): Promise<Record<FruitySymbol, Texture>> {
  const entries = await Promise.all(
    (Object.entries(SYMBOL_FILES) as [FruitySymbol, string][]).map(
      async ([symbol, file]) => {
        const [img] = await loadImages([`${ASSET_BASE}/${file}`]);
        return [symbol, makeFittedTexture(img, SYMBOL_TEXTURE_SIZE)] as const;
      }
    )
  );
  return Object.fromEntries(entries) as Record<FruitySymbol, Texture>;
}

/** The fairy's fly animation — 119 frames (fairy3/fairy3_000…118.webp, 313x410 = 0.8 of the
 * original art to save memory, see FAIRY_FILE_SCALE in FruityScene), cut out of a
 * black-background clip. Not textures — see Flipbook. */
/** Which frames the fairy plays: from FAIRY_FIRST_FRAME up to FAIRY_LAST_FRAME, then back down
 * (ping-pong). Files exist for 0…118 — e.g. 10 and 60 plays 10→60→10. */
const FAIRY_FIRST_FRAME = 0;
const FAIRY_LAST_FRAME = 118;

/** Returns the frames in ping-pong order — first…last then back — so the loop plays forward and
 * back with no jump at the seam. The turn-point frames aren't repeated, and the same frames are
 * reused, so it costs no extra memory.
 *
 * Kept compressed and decoded one at a time as she plays (StreamedFrames, ~4 MB instead of ~60 MB
 * held decoded); plain decoded images only where the browser can't do that. */
export async function loadFairyFrames(): Promise<StreamedFrames | HTMLImageElement[]> {
  const urls = Array.from(
    { length: FAIRY_LAST_FRAME - FAIRY_FIRST_FRAME + 1 },
    (_, i) => `${ASSET_BASE}/fairy3/fairy3_${String(FAIRY_FIRST_FRAME + i).padStart(3, "0")}.webp`
  );
  const pingPong = [...urls.keys(), ...[...urls.keys()].slice(1, -1).reverse()];
  const streamed = await loadStreamedFrames(urls, pingPong);
  if (streamed) return streamed;
  const frames = await loadImages(urls);
  return pingPong.map((i) => frames[i]);
}

/** The BONUS bell's swing animation — 30 frames (300x234: bonus.webp's 300px square canvas with the
 * empty rows cut off, evenly top and bottom, so the bell stays centred the same), played on
 * the payline cells when 3 BONUS trigger free spins (see Reel.startBellEffect). Plain images,
 * not textures — see Flipbook. */
const BELL_FRAME_COUNT = 30;

export function loadBellFrames(): Promise<HTMLImageElement[]> {
  return loadImages(
    Array.from({ length: BELL_FRAME_COUNT }, (_, i) => `${ASSET_BASE}/bell/bell_${String(i).padStart(3, "0")}.webp`)
  );
}

/** Backgrounds — drawn as an HTML <img> under the (transparent) Pixi canvas, not as a texture. */
export const BG_URL = `${ASSET_BASE}/bg.webp`;
export const FREE_GAME_BG_URL = `${ASSET_BASE}/FreeGameBg.webp`;
