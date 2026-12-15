import type { CVSymbol } from "./engine";

export const ASSET_BASE = "/symbols/fortuneLuck";

type DrawnSymbol = Exclude<CVSymbol, "BLANK">;

/**
 * Art for each symbol (reels, info screen, admin page), in public/symbols/fortuneLuck/. The full-size
 * PNG originals are kept outside the site, in texasSlots/fortuneLuck-originals.
 */
export const SYMBOL_FILES: Record<DrawnSymbol, string> = {
  TOP1: "face.webp",
  TOP2: "golden-frog.webp",
  TOP3: "fish.webp",
  TOP4: "money.webp",
  TOP5: "bombs.webp",
  A: "letter-a.webp",
  K: "letter-k.webp",
  Q: "letter-q.webp",
  WILD: "wild.webp",
  RED: "coin-red.webp",
  GOLD: "coin-gold.webp",
  GREEN: "coin-green.webp",
  PLUS: "plus-spin.webp",
};

export const symbolUrl = (symbol: DrawnSymbol) => `${ASSET_BASE}/${SYMBOL_FILES[symbol]}`;

/** UI art. The doors use prepared copies of door.png (made 1920 tall) and door-logo.png (cleaned and
 * centred): a new door picture has to be prepared the same way. */
export const UI = {
  /** Around the game (desktop). */
  bg: `${ASSET_BASE}/bg.webp`,
  /** The game area itself. */
  bgGame: `${ASSET_BASE}/bg-game.svg`,
  /** A copy of farme.png with a taller reel section (FortuneLuckGame lays everything out on it). */
  frame: `${ASSET_BASE}/frame-game.webp`,
  logo: `${ASSET_BASE}/logo.svg`,
  doorLeaf: `${ASSET_BASE}/door-leaf.webp`,
  doorLogo: `${ASSET_BASE}/door-logo.webp`,
  pickTile: `${ASSET_BASE}/pick-tile.svg`,
};

/** Every image the game shows, for preloading behind the loading screen. */
export const ALL_IMAGES = [...Object.keys(SYMBOL_FILES).map((s) => symbolUrl(s as DrawnSymbol)), ...Object.values(UI)];

export function preloadImages(urls: string[]): Promise<void> {
  return Promise.all(
    urls.map(
      (url) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = img.onerror = () => resolve();
          img.src = url;
        })
    )
  ).then(() => undefined);
}
