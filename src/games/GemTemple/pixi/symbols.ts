import { Assets, Texture } from "pixi.js";
import { MULTIPLIERS, NUDGES, SYMBOLS, type Sym } from "../math";

/** The game's art: game-sized copies (public/symbols/gemTemple/game/) of the files in
 * public/symbols/gemTemple/ (those are 1-3 MB each, too big to decode on a phone). */
const BASE = "/symbols/gemTemple/game/";

/** The Wild sits on a plain stone tile (wild_tile.webp), so every cell is a tile. */
const SYMBOL_FILE: Record<Sym, string> = { WILD: "wild_tile", RED: "red", GREEN: "green", BLUE: "blue", A: "a", K: "k", Q: "q", J: "j" };

/** What each symbol is called on the info screen and the admin page. */
export const SYMBOL_LABEL: Record<Sym, string> = { WILD: "Wild", RED: "Red Gem", GREEN: "Green Gem", BLUE: "Blue Gem", A: "A", K: "K", Q: "Q", J: "J" };

export const symbolImageUrl = (sym: Sym) => `${BASE}${SYMBOL_FILE[sym]}.webp`;

/** A multiplier reel value's art: a lotus disc, or (negative) an Ex Nudge badge. */
export const reelValueImageUrl = (value: number) => (value > 0 ? `${BASE}x${value}.webp` : `${BASE}nudge${-value}.webp`);

export const ART = {
  background: `${BASE}bg.webp`,
  gameFrame: `${BASE}gameFrame.webp`,
  cellFrame: `${BASE}frame.webp`,
  /** For a winning Wild: it leaves its tile (the plain one stays in the cell) and pops out on its own. */
  blankTile: `${BASE}blank_tile.webp`,
  wildAlone: `${BASE}wild.webp`,
  /** The box the win counts up in, over the grid (winframe.webp). */
  winFrame: `${BASE}winframe.webp`,
};

export interface GemTempleArt {
  symbols: Record<Sym, Texture>;
  /** Multiplier reel values (negative: Ex Nudge). */
  reel: Map<number, Texture>;
  background: Texture;
  gameFrame: Texture;
  cellFrame: Texture;
  blankTile: Texture;
  wildAlone: Texture;
  winFrame: Texture;
}

const reelValues = (): number[] => [...MULTIPLIERS, ...NUDGES.map((n) => -n)];

/** Every image the game shows. */
export function allArtUrls(): string[] {
  return [...SYMBOLS.map(symbolImageUrl), ...reelValues().map(reelValueImageUrl), ART.background, ART.gameFrame, ART.cellFrame, ART.blankTile, ART.wildAlone, ART.winFrame];
}

/** Loads the art. Assets caches by url; trackGameTextures (the game's mount) frees it on exit. */
export async function loadArt(): Promise<GemTempleArt> {
  const tex = (await Assets.load(allArtUrls())) as Record<string, Texture>;
  return {
    symbols: Object.fromEntries(SYMBOLS.map((s) => [s, tex[symbolImageUrl(s)]])) as Record<Sym, Texture>,
    reel: new Map(reelValues().map((v) => [v, tex[reelValueImageUrl(v)]])),
    background: tex[ART.background],
    gameFrame: tex[ART.gameFrame],
    cellFrame: tex[ART.cellFrame],
    blankTile: tex[ART.blankTile],
    wildAlone: tex[ART.wildAlone],
    winFrame: tex[ART.winFrame],
  };
}
