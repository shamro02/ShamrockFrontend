// Loads manifest images for one game instance, with placeholder fallbacks.
// Textures are created directly (not through Pixi's global Assets cache), so this instance owns
// them and destroy() frees every GPU texture and decoded bitmap it made.
import { CanvasSource, ImageSource, Texture } from 'pixi.js';
import { ASSET_MANIFEST, type AssetEntry, type AssetGroup } from './manifest';
import { drawPlaceholder } from './placeholders';

export interface LoaderOptions {
  /** Base URL or path that manifest files are resolved against. */
  assetPath: string;
  /** Preferred file resolution: 1 loads @1x files, 2 loads @2x files. */
  resolution: 1 | 2;
  /** Build mipmaps (sharper when drawn smaller than the file; +33% memory). */
  mipmaps: boolean;
  /** Text for the title placeholder. */
  title: string;
}

type Decoded = ImageBitmap | HTMLImageElement;

const CONCURRENCY = 6;

export class AssetStore {
  private readonly textures = new Map<string, Texture>();
  private readonly bitmaps: ImageBitmap[] = [];
  private readonly abort = new AbortController();
  private readonly placeholderKeys = new Set<string>();
  private destroyed = false;

  constructor(private readonly opts: LoaderOptions) {}

  /** The texture for `key`, else the one for `fallback`, else an empty texture. */
  get(key: string, fallback?: string): Texture {
    return this.textures.get(key) ?? (fallback ? this.textures.get(fallback) : undefined) ?? Texture.EMPTY;
  }

  has(key: string): boolean {
    return this.textures.has(key);
  }

  /** Keys drawn as placeholders because their file could not be loaded. */
  get missing(): string[] {
    return [...this.placeholderKeys];
  }

  /** Loads every entry of `group`. Never rejects for a missing file: it falls back to a placeholder. */
  async load(group: AssetGroup): Promise<void> {
    const queue = ASSET_MANIFEST.filter((e) => e.group === group && !this.textures.has(e.key));
    const worker = async () => {
      for (let entry = queue.shift(); entry && !this.destroyed; entry = queue.shift()) {
        const texture = (await this.loadFile(entry)) ?? this.placeholder(entry);
        if (this.destroyed) {
          texture.destroy(true);
          return;
        }
        this.textures.set(entry.key, texture);
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  }

  /** Approximate GPU memory held by this instance's textures, in bytes (RGBA8, plus mipmaps). */
  estimateBytes(): number {
    let bytes = 0;
    for (const t of this.textures.values()) {
      const s = t.source;
      bytes += s.pixelWidth * s.pixelHeight * 4 * (s.autoGenerateMipmaps ? 4 / 3 : 1);
    }
    return Math.round(bytes);
  }

  destroy(): void {
    this.destroyed = true;
    this.abort.abort();
    for (const t of this.textures.values()) t.destroy(true);
    this.textures.clear();
    for (const b of this.bitmaps) b.close();
    this.bitmaps.length = 0;
  }

  private urls(entry: AssetEntry): string[] {
    const base = this.opts.assetPath.replace(/\/+$/, '');
    const ext = entry.ext ?? 'webp';
    if (entry.single) return [`${base}/${entry.file}.${ext}`];
    const order = this.opts.resolution === 2 ? [2, 1] : [1, 2];
    return order.map((r) => `${base}/${entry.file}@${r}x.${ext}`);
  }

  private async loadFile(entry: AssetEntry): Promise<Texture | null> {
    if (entry.drawn) return null;
    for (const url of this.urls(entry)) {
      // A single file larger than this screen needs is decoded smaller (less memory on phones).
      const box = entry.single ? entry.size.map((n) => Math.ceil(n * this.opts.resolution)) as [number, number] : null;
      const image = await this.fetchImage(url, box);
      if (!image) continue;
      // Fit the image inside the entry's design box, keeping its aspect ratio (object-fit: contain).
      const resolution = Math.max(image.width / entry.size[0], image.height / entry.size[1]);
      const source = new ImageSource({
        resource: image,
        resolution,
        alphaMode: 'premultiply-alpha-on-upload',
        autoGenerateMipmaps: this.opts.mipmaps,
        label: entry.key,
      });
      return new Texture({ source, label: entry.key });
    }
    return null;
  }

  /** Fetches and decodes `url`; if `box` is given and the image is bigger, decodes it scaled down to fit. */
  private async fetchImage(url: string, box: [number, number] | null = null): Promise<Decoded | null> {
    try {
      const res = await fetch(url, { signal: this.abort.signal });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (this.destroyed) return null;
      if (typeof createImageBitmap === 'function') {
        const bitmap = await this.decode(blob, box);
        this.bitmaps.push(bitmap);
        return bitmap;
      }
      // Older Safari: decode through an <img>.
      const objectUrl = URL.createObjectURL(blob);
      try {
        const img = new Image();
        img.src = objectUrl;
        await img.decode();
        return img;
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      return null; // network error, abort, or undecodable file: use the placeholder
    }
  }

  private async decode(blob: Blob, box: [number, number] | null): Promise<ImageBitmap> {
    const full = await createImageBitmap(blob);
    if (!box) return full;
    const k = Math.min(box[0] / full.width, box[1] / full.height);
    if (k >= 0.95) return full;
    try {
      const small = await createImageBitmap(full, {
        resizeWidth: Math.round(full.width * k),
        resizeHeight: Math.round(full.height * k),
        resizeQuality: 'high',
      });
      full.close();
      return small;
    } catch {
      return full; // resizing not supported (older browsers): use the full-size image
    }
  }

  private placeholder(entry: AssetEntry): Texture {
    if (!entry.drawn) this.placeholderKeys.add(entry.key);
    const [w, h] = entry.size;
    const res = this.opts.resolution;
    const canvas = drawPlaceholder(entry.key, w, h, res, this.opts.title);
    const source = new CanvasSource({ resource: canvas, resolution: res, autoGenerateMipmaps: this.opts.mipmaps, label: entry.key });
    return new Texture({ source, label: entry.key });
  }
}
