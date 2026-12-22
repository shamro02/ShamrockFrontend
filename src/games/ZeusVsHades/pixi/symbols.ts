import { Assets, Rectangle, Texture } from "pixi.js";
import type { Profile } from "../engine";
import {
  BACKGROUNDS,
  COLUMN_BORDER,
  COLUMN_FX,
  COLUMN_STONE,
  LOGO,
  REEL_FRAMES,
  SYMBOL_IDS,
  WIN_FRAMES,
  CELEBRATION_FX,
  SYMBOL_ANIMS,
  SYMBOL_LIGHTNING,
  LETTER_FIRE_HADES,
  LETTER_LIGHTNING_OLYMPUS,
  symbolAnimUrl,
  type SymbolAnimMeta,
  WIN_WORDS,
  WILD_VIDEOS,
  DIGIT_SHEET,
  DIGIT_FRAMES,
  blurUrl,
  symbolUrl,
  type Frame,
  type WildClipId,
} from "../art";

/** Display names now live in art.ts (so non-Pixi code can use them without loading Pixi). */
export { SYMBOL_NAMES } from "../art";

export interface SymbolTextures {
  get(symbol: number, profile: Profile): Texture;
  /** Motion-blurred version shown while a reel spins. */
  blurred(symbol: number, profile: Profile): Texture;
}

export interface SceneArt {
  olympusSky: Texture;
  olympusTemple: Texture;
  hadesBg: Texture;
  reelFrames: Record<Profile, Texture>;
  /** Null if the logo file is missing — the game still runs without it. */
  logo: Texture | null;
  winFrames: Record<Profile, Texture[]>;
  columnFx: Record<Profile, Texture[]>;
  columnStone: Texture;
  columnBorder: Texture;
  words: { nice: Texture; mega: Texture; superb: Texture; sensational: Texture; bar: Texture };
  /** Object URLs of the downloaded expanding-wild clips (missing = not loaded). */
  wildVideos: Partial<Record<WildClipId, string>>;
  /** Gold digits "0"-"9" and "x" for relabelled wild multipliers. */
  digits: Record<string, Texture>;
  clouds: Texture;
  bolts: Texture[];
  /** Win-animation frames + layout, by animation name (missing = failed to load, use the pulse). */
  symbolAnims: Record<string, { frames: Texture[]; meta: SymbolAnimMeta }>;
  /** Behind winning Olympus symbols: lightning bolt frames + two smoky cloud puffs. */
  symbolLightning: { bolts: Texture[]; clouds: Texture[] };
  /** Hades letter-fire win animation parts by symbol (10, J, K); a sheet that fails is left out. */
  /** Olympus letter-lightning parts by symbol (A, K, J, Q, helmet). */
  letterLightning: Record<number, { glow: Texture; bolt: Texture; shine: Texture[] }>;
  letterFire: Record<number, { fire: { tex: Texture; rot: boolean }[]; fireTen: Texture | null }>;
}

/** The packed win animations one side uses (by name). */
const animNames = (p: Profile) => [...new Set(Object.values(SYMBOL_ANIMS[p]))] as string[];

/** Loads the given packed symbol win animations; one that fails is just left out. */
async function loadSymbolAnims(names: string[]): Promise<Record<string, { frames: Texture[]; meta: SymbolAnimMeta }>> {
  const entries = await Promise.all(
    names.map(async (name) => {
      try {
        const [meta, sheet] = await Promise.all([
          fetch(symbolAnimUrl(name, "json")).then((r) => r.json() as Promise<SymbolAnimMeta>),
          Assets.load<Texture>(symbolAnimUrl(name, "webp")),
        ]);
        const frames = Array.from({ length: meta.frames }, (_, i) =>
          crop(sheet, {
            x: (i % meta.cols) * meta.frameW,
            y: Math.floor(i / meta.cols) * meta.frameH,
            w: meta.frameW,
            h: meta.frameH,
          })
        );
        return [name, { frames, meta }] as const;
      } catch {
        return null;
      }
    })
  );
  return Object.fromEntries(entries.filter((e) => e !== null));
}

/** Loads the Olympus letter-lightning sheets. */
async function loadLetterLightning(): Promise<Record<number, { glow: Texture; bolt: Texture; shine: Texture[] }>> {
  const entries = await Promise.all(
    Object.entries(LETTER_LIGHTNING_OLYMPUS).map(async ([sym, spec]) => {
      try {
        const sheet = await Assets.load<Texture>(spec.src);
        return [
          Number(sym),
          { glow: crop(sheet, spec.glow), bolt: crop(sheet, spec.bolt), shine: spec.shine.map((fr) => crop(sheet, fr)) },
        ] as const;
      } catch {
        return null;
      }
    })
  );
  return Object.fromEntries(entries.filter((e) => e !== null));
}

/** Loads the Hades letter-fire sheets (10, J, K). */
async function loadLetterFire(): Promise<Record<number, { fire: { tex: Texture; rot: boolean }[]; fireTen: Texture | null }>> {
  const entries = await Promise.all(
    Object.entries(LETTER_FIRE_HADES).map(async ([sym, spec]) => {
      try {
        const sheet = await Assets.load<Texture>(spec.src);
        return [
          Number(sym),
          { fire: spec.fire.map(({ frame, rot }) => ({ tex: crop(sheet, frame), rot })), fireTen: spec.shape ? crop(sheet, spec.shape) : null },
        ] as const;
      } catch {
        return null;
      }
    })
  );
  return Object.fromEntries(entries.filter((e) => e !== null));
}

/** Downloads the wild videos up front so they start instantly; a failure just skips that video. */
async function loadWildVideos(): Promise<Partial<Record<WildClipId, string>>> {
  const entries = await Promise.all(
    (Object.entries(WILD_VIDEOS) as [WildClipId, (typeof WILD_VIDEOS)[WildClipId]][]).map(async ([clip, v]) => {
      try {
        const res = await fetch(v.src);
        if (!res.ok) return null;
        return [clip, URL.createObjectURL(await res.blob())] as const;
      } catch {
        return null;
      }
    })
  );
  return Object.fromEntries(entries.filter((e): e is readonly [WildClipId, string] => e !== null));
}

const crop = (sheet: Texture, fr: Frame) =>
  new Texture({ source: sheet.source, frame: new Rectangle(fr.x, fr.y, fr.w, fr.h) });

/**
 * Every image one side (Olympus or Hades) loads through Assets: its symbols, backgrounds, frames,
 * win effects and win animations. Only one side is kept in memory at a time; together both were
 * far more graphics memory than a budget phone gives a tab (blank reels, the page reloading
 * itself). Also what prefetchProfile() downloads ahead of a switch.
 */
function profileImageUrls(p: Profile): string[] {
  const olympus = p === "olympus";
  return [
    ...new Set([
      ...SYMBOL_IDS.flatMap((id) => [symbolUrl(id, p), blurUrl(id, p)]),
      ...(olympus ? [BACKGROUNDS.olympusSky, BACKGROUNDS.olympusTemple, SYMBOL_LIGHTNING.src] : [BACKGROUNDS.hades]),
      REEL_FRAMES[p].src,
      ...WIN_FRAMES[p].srcs,
      COLUMN_FX[p].src,
      ...animNames(p).map((n) => symbolAnimUrl(n, "webp")),
      ...Object.values(olympus ? LETTER_LIGHTNING_OLYMPUS : LETTER_FIRE_HADES).map((s) => s.src),
    ]),
  ];
}

/** One side's art, ready to swap into the scene. */
interface ProfileArt {
  sharp: Map<number, Texture>;
  blur: Map<number, Texture>;
  olympusSky: Texture;
  olympusTemple: Texture;
  hadesBg: Texture;
  reelFrame: Texture;
  winFrames: Texture[];
  columnFx: Texture[];
  symbolAnims: SceneArt["symbolAnims"];
  symbolLightning: SceneArt["symbolLightning"];
  letterLightning: SceneArt["letterLightning"];
  letterFire: SceneArt["letterFire"];
}

const load = (src: string) => Assets.load<Texture>(src);

async function loadProfileArt(p: Profile): Promise<ProfileArt> {
  const olympus = p === "olympus";
  const [symbolList, bgMain, bgTemple, reelFrame, winFrames, columnFxSheet, symbolAnims, letterLightning, letterFire, lightningSheet] =
    await Promise.all([
      Promise.all(SYMBOL_IDS.map(async (id) => [id, await load(symbolUrl(id, p)), await load(blurUrl(id, p))] as const)),
      load(olympus ? BACKGROUNDS.olympusSky : BACKGROUNDS.hades),
      olympus ? load(BACKGROUNDS.olympusTemple) : Promise.resolve(Texture.EMPTY),
      load(REEL_FRAMES[p].src),
      Promise.all(WIN_FRAMES[p].srcs.map(load)),
      load(COLUMN_FX[p].src),
      loadSymbolAnims(animNames(p)),
      olympus ? loadLetterLightning() : Promise.resolve({} as SceneArt["letterLightning"]),
      olympus ? Promise.resolve({} as SceneArt["letterFire"]) : loadLetterFire(),
      olympus ? load(SYMBOL_LIGHTNING.src) : Promise.resolve(null),
    ]);
  return {
    sharp: new Map(symbolList.map(([id, s]) => [id, s])),
    blur: new Map(symbolList.map(([id, , b]) => [id, b])),
    olympusSky: olympus ? bgMain : Texture.EMPTY,
    olympusTemple: bgTemple,
    hadesBg: olympus ? Texture.EMPTY : bgMain,
    reelFrame,
    winFrames,
    columnFx: COLUMN_FX[p].frames.map((fr) => crop(columnFxSheet, fr)),
    symbolAnims,
    symbolLightning: lightningSheet
      ? {
          bolts: SYMBOL_LIGHTNING.bolts.map((fr) => crop(lightningSheet, fr)),
          clouds: SYMBOL_LIGHTNING.clouds.map((fr) => crop(lightningSheet, fr)),
        }
      : { bolts: [], clouds: [] },
    letterLightning,
    letterFire,
  };
}

/** Art both sides use (big-win words and bolts, digits, the expanded-wild column, the logo,
 * the wild videos); loaded once and kept for the whole visit. */
async function loadSharedArt(): Promise<SceneArt> {
  const [clouds, bolts, wildVideos, digitSheet, logo, stone, border, ...words] = await Promise.all([
    load(CELEBRATION_FX.clouds),
    Promise.all(CELEBRATION_FX.bolts.map(load)),
    loadWildVideos(),
    load(DIGIT_SHEET),
    load(LOGO).catch(() => null),
    load(COLUMN_STONE),
    load(COLUMN_BORDER),
    load(WIN_WORDS.nice),
    load(WIN_WORDS.mega),
    load(WIN_WORDS.superb),
    load(WIN_WORDS.sensational),
    load(WIN_WORDS.bar),
  ]);
  return {
    // one side's fields are filled in by ZeusArt.apply()
    olympusSky: Texture.EMPTY,
    olympusTemple: Texture.EMPTY,
    hadesBg: Texture.EMPTY,
    reelFrames: { olympus: Texture.EMPTY, hades: Texture.EMPTY },
    winFrames: { olympus: [], hades: [] },
    columnFx: { olympus: [], hades: [] },
    symbolAnims: {},
    symbolLightning: { bolts: [], clouds: [] },
    letterLightning: {},
    letterFire: {},
    logo,
    columnStone: stone,
    columnBorder: border,
    words: { nice: words[0], mega: words[1], superb: words[2], sensational: words[3], bar: words[4] },
    wildVideos,
    clouds,
    bolts,
    digits: Object.fromEntries(Object.entries(DIGIT_FRAMES).map(([ch, fr]) => [ch, crop(digitSheet, fr)])),
  };
}

/**
 * The game's art with only ONE side loaded. `scene` and `symbols` are the live objects the scene
 * reads from: apply() swaps a side's textures into them in place, so nothing holds the old ones.
 */
export class ZeusArt {
  readonly symbols: SymbolTextures;
  private sharp = new Map<number, Texture>();
  private blur = new Map<number, Texture>();
  private current: Profile;

  private constructor(readonly scene: SceneArt, p: Profile, side: ProfileArt) {
    this.current = p;
    this.symbols = {
      // only the loaded side is ever drawn (the scene switches side only after apply())
      get: (symbol) => this.sharp.get(symbol) ?? Texture.EMPTY,
      blurred: (symbol) => this.blur.get(symbol) ?? this.sharp.get(symbol) ?? Texture.EMPTY,
    };
    this.apply(p, side);
  }

  static async create(p: Profile): Promise<ZeusArt> {
    const [shared, side] = await Promise.all([loadSharedArt(), loadProfileArt(p)]);
    return new ZeusArt(shared, p, side);
  }

  /** The side whose art is loaded (and shown). */
  get loaded(): Profile {
    return this.current;
  }

  /** Loads a side's art without showing it. */
  load(p: Profile): Promise<ProfileArt> {
    return loadProfileArt(p);
  }

  /** Swaps a loaded side's art in; the other side's fields are emptied. */
  apply(p: Profile, a: ProfileArt) {
    this.current = p;
    this.sharp = a.sharp;
    this.blur = a.blur;
    const s = this.scene;
    s.olympusSky = a.olympusSky;
    s.olympusTemple = a.olympusTemple;
    s.hadesBg = a.hadesBg;
    s.reelFrames = { olympus: Texture.EMPTY, hades: Texture.EMPTY, [p]: a.reelFrame };
    s.winFrames = { olympus: [], hades: [], [p]: a.winFrames };
    s.columnFx = { olympus: [], hades: [], [p]: a.columnFx };
    s.symbolAnims = a.symbolAnims;
    s.symbolLightning = a.symbolLightning;
    s.letterLightning = a.letterLightning;
    s.letterFire = a.letterFire;
  }

  /** Frees the images of the side that isn't shown (call once nothing on screen uses them). */
  async unloadOtherSide(): Promise<void> {
    const keep = new Set(profileImageUrls(this.current));
    const other: Profile = this.current === "olympus" ? "hades" : "olympus";
    const urls = profileImageUrls(other).filter((u) => !keep.has(u));
    await Assets.unload(urls).catch(() => {
      /* never loaded / already freed */
    });
  }
}

const prefetched = new Set<Profile>();
/**
 * Downloads a side's files into the browser's cache (no decoding, so no memory) so a later switch
 * to it only has to decode. Low priority and a few at a time, so it never slows the game down.
 * Costs no extra data compared with before, when both sides were downloaded up front.
 */
export function prefetchProfile(p: Profile) {
  if (prefetched.has(p)) return;
  prefetched.add(p);
  const urls = [...profileImageUrls(p), ...animNames(p).map((n) => symbolAnimUrl(n, "json"))];
  void (async () => {
    for (let i = 0; i < urls.length; i += 4) {
      await Promise.all(
        urls.slice(i, i + 4).map((u) =>
          fetch(u, { priority: "low" } as RequestInit)
            .then((r) => r.arrayBuffer())
            .catch(() => undefined)
        )
      );
    }
  })();
}
