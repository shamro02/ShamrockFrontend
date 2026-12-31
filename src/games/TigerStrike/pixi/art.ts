import { ImageSource, Rectangle, Texture, type Application } from "pixi.js";

/**
 * Tiger Strike's images, as packed sheets (made by scripts/build-tiger-strike-sets.py from the full
 * frames): one per creature, in a small set for phones and a sharper one for computers. The full frames
 * took ~720 MB of graphics memory, which phones don't have.
 *
 * Every texture reports the size of the full, uncut frame it came from, whatever set it's in — so sizes,
 * anchors and hit areas in the game are the same on every device.
 */

export type ArtSetName = "phone" | "desktop";

interface SheetInfo {
  /** Stored px per px of the full frame. */
  scale: number;
  /** The full frame's size. */
  size: [number, number];
  sheet: [number, number];
  /** Per frame: x, y, w, h on the sheet, then where that piece sits in the full frame. */
  frames: [number, number, number, number, number, number][];
  /** Frames kept / frames drawn by the artist: the animation's fps is multiplied by it. */
  speed: number;
  fps?: number;
  /** Changes with the picture, so an old cached sheet is never used with new positions. */
  v: string;
}

/** One creature's (or the gun's, …) frames, ready to draw. */
export interface Art {
  frames: Texture[];
  speed: number;
  fps?: number;
  /** The same frames blurred, for the glow behind it (species.ts glowColor). */
  glow?: Texture[];
  /** Whether frame `i` is drawn at (x, y), in px of the full frame — false where it's see-through. */
  solidAt(i: number, x: number, y: number): boolean;
}

/** solidAt looks at a small copy of the sheet: one cell for this many stored px. */
const MASK_CELL = 4;
/** Alpha (0–255) from which a spot counts as part of the picture. */
const MASK_ALPHA = 70;

/** px drawn per design px (1920×1080) on phones: a 1280×720 canvas. */
const PHONE_RESOLUTION = 2 / 3;
const LOAD_TRIES = 3;
/** A creature's glow is its own small sheet, loaded and freed together with it. */
const glowName = (name: string) => `${name}Glow`;
/** Sheets loaded at the same time. */
const PARALLEL = 6;

/** Touch devices get the small set: phones, and tablets (iPads have the same memory limit per page). */
export function artSetForDevice(): ArtSetName {
  return window.matchMedia("(pointer: coarse)").matches ? "phone" : "desktop";
}

export function canvasResolution(set: ArtSetName): number {
  return set === "phone" ? PHONE_RESOLUTION : 1;
}

export class TigerStrikeArt {
  private readonly loaded = new Map<string, { art: Art; source: ImageSource; bitmap: ImageBitmap | null }>();
  private destroyed = false;

  private constructor(
    private readonly app: Application,
    readonly set: ArtSetName,
    private readonly sheets: Record<string, SheetInfo>
  ) {}

  static async open(app: Application, set: ArtSetName): Promise<TigerStrikeArt> {
    const sheets = set === "phone" ? await import("../art/phone.json") : await import("../art/desktop.json");
    return new TigerStrikeArt(app, set, sheets.default as unknown as Record<string, SheetInfo>);
  }

  /** On phones only one tiger and one crab are in memory at a time (species.ts rareGroup). */
  get oneVisitorAtATime(): boolean {
    return this.set === "phone";
  }

  get(name: string): Art {
    const entry = this.loaded.get(name);
    if (!entry) throw new Error(`Tiger Strike: "${name}" isn't loaded`);
    return entry.art;
  }

  async loadAll(names: string[]): Promise<void> {
    const queue = [...names];
    const worker = async () => {
      for (let name = queue.shift(); name; name = queue.shift()) await this.load(name);
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
  }

  /** Loads one sheet and puts it on the graphics card, so nothing stutters when it's first drawn. */
  async load(name: string): Promise<Art> {
    const known = this.loaded.get(name);
    if (known) return known.art;
    const info = this.sheets[name];
    if (!info) throw new Error(`Tiger Strike: no art for "${name}" (run scripts/build-tiger-strike-sets.py)`);
    const glow = this.sheets[glowName(name)] ? (await this.load(glowName(name))).frames : undefined;
    const image = await fetchImage(`/symbols/tigerStrike/sets/${this.set}/${name}.webp?v=${info.v}`);
    const bitmap = image instanceof HTMLImageElement ? null : image;
    if (this.destroyed) {
      bitmap?.close();
      throw new Error("Tiger Strike: closed while loading");
    }
    // `resolution` makes positions on the sheet count in px of the full frame
    const source = new ImageSource({
      resource: image,
      resolution: info.scale,
      alphaMode: "premultiply-alpha-on-upload",
      label: `tiger-strike ${name}`,
    });
    const k = 1 / info.scale;
    const [width, height] = info.size;
    const frames = info.frames.map(
      ([x, y, w, h, left, top]) =>
        new Texture({
          source,
          frame: new Rectangle(x * k, y * k, w * k, h * k),
          orig: new Rectangle(0, 0, width, height),
          trim: new Rectangle(left, top, w * k, h * k),
        })
    );
    const mask = readMask(image, info.sheet);
    const solidAt = (i: number, px: number, py: number) => {
      const [x, y, w, h, left, top] = info.frames[i];
      const sx = (px - left) * info.scale;
      const sy = (py - top) * info.scale;
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) return false;
      return mask.solid[Math.floor((y + sy) / MASK_CELL) * mask.width + Math.floor((x + sx) / MASK_CELL)] === 1;
    };
    const art: Art = { frames, speed: info.speed, fps: info.fps, glow, solidAt };
    this.loaded.set(name, { art, source, bitmap });
    this.app.renderer.texture.initSource(source);
    return art;
  }

  /** Frees one sheet. Nothing on screen may still be drawing it. */
  unload(name: string): void {
    if (this.loaded.has(glowName(name))) this.unload(glowName(name));
    const entry = this.loaded.get(name);
    if (!entry) return;
    this.loaded.delete(name);
    for (const t of entry.art.frames) t.destroy(false);
    entry.source.destroy();
    entry.bitmap?.close();
  }

  /** Graphics memory the loaded sheets take, in bytes. */
  bytes(): number {
    let sum = 0;
    for (const { source } of this.loaded.values()) sum += source.pixelWidth * source.pixelHeight * 4;
    return sum;
  }

  destroy(): void {
    this.destroyed = true;
    for (const name of [...this.loaded.keys()]) this.unload(name);
  }
}

/** Which cells of a sheet have something drawn in them. */
function readMask(image: ImageBitmap | HTMLImageElement, sheet: [number, number]): { solid: Uint8Array; width: number } {
  const width = Math.ceil(sheet[0] / MASK_CELL);
  const height = Math.ceil(sheet[1] / MASK_CELL);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0, sheet[0] / MASK_CELL, sheet[1] / MASK_CELL);
  const { data } = ctx.getImageData(0, 0, width, height);
  canvas.width = canvas.height = 0; // iPhones free its memory right away then
  const solid = new Uint8Array(width * height);
  for (let i = 0; i < solid.length; i++) solid[i] = data[i * 4 + 3] >= MASK_ALPHA ? 1 : 0;
  return { solid, width };
}

async function fetchImage(url: string): Promise<ImageBitmap | HTMLImageElement> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} for ${url}`);
      const blob = await res.blob();
      if (typeof createImageBitmap === "function") return await createImageBitmap(blob);
      const objectUrl = URL.createObjectURL(blob); // older Safari
      try {
        const img = new Image();
        img.src = objectUrl;
        await img.decode();
        return img;
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch (err) {
      if (attempt >= LOAD_TRIES) throw err;
      await new Promise((resolve) => window.setTimeout(resolve, 500 * attempt));
    }
  }
}
