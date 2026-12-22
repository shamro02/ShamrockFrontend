import { Sprite, Texture, Ticker } from "pixi.js";

/** Loads plain <img> elements (fully decoded) WITHOUT creating Pixi textures — frames kept this
 * way live in ordinary memory, never on the GPU. */
export function loadImages(urls: string[]): Promise<HTMLImageElement[]> {
  return Promise.all(
    urls.map(async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    })
  );
}

/**
 * Frames kept COMPRESSED (the downloaded .webp files, a few MB in all) and decoded one at a time,
 * just before each is shown — instead of every frame held decoded (the fairy's 119 frames were
 * ~60 MB of memory that way, the biggest share of the whole game on a phone). `order` is the play
 * order, as indexes into `blobs` (e.g. a ping-pong loop reuses the same frames backwards).
 */
export interface StreamedFrames {
  blobs: Blob[];
  order: number[];
  /** order[0], already decoded, so the first frame shows at once. */
  first: ImageBitmap;
}

/** Downloads `urls` for a StreamedFrames flipbook, or resolves null where this browser can't decode
 * them on demand (no createImageBitmap from a Blob) — the caller then loads plain images instead. */
export async function loadStreamedFrames(urls: string[], order: number[]): Promise<StreamedFrames | null> {
  if (typeof createImageBitmap !== "function") return null;
  const blobs = await Promise.all(
    urls.map(async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Failed to load image: ${url}`);
      return res.blob();
    })
  );
  try {
    return { blobs, order, first: await createImageBitmap(blobs[order[0]]) };
  } catch {
    return null;
  }
}

/**
 * A frame-by-frame animation that costs the GPU just ONE frame's worth of texture memory.
 *
 * A PIXI.AnimatedSprite uploads every frame as its own GPU texture (27 fairy frames ≈ 18MB+ of
 * GPU memory). Instead, this draws the current frame onto a single small 2D canvas (a software
 * canvas, so the frames themselves stay in ordinary memory) and re-uploads only that canvas when
 * the frame changes — a few hundred KB of GPU memory however many frames there are. Uploading one
 * small frame ~24-30 times a second is trivial for any GPU.
 *
 * Frames are either plain images (all held decoded) or StreamedFrames (held compressed, each
 * decoded off the main thread when it's due; if a decode runs late the animation simply shows the
 * frame that's due by then, so it keeps its speed).
 */
export class Flipbook {
  readonly sprite: Sprite;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: Texture;
  private readonly frameCount: number;
  private elapsedMs = 0;
  private current = -1;
  private playing = false;
  private decoding = false;
  private destroyed = false;

  constructor(
    private readonly frames: HTMLImageElement[] | StreamedFrames,
    private readonly fps: number
  ) {
    const streamed = !Array.isArray(frames);
    this.frameCount = streamed ? frames.order.length : frames.length;
    this.canvas = document.createElement("canvas");
    this.canvas.width = streamed ? frames.first.width : frames[0].naturalWidth;
    this.canvas.height = streamed ? frames.first.height : frames[0].naturalHeight;
    // willReadFrequently keeps this a CPU canvas — a GPU-accelerated 2D canvas would cache the
    // frames on the GPU itself and defeat the point.
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
    this.texture = Texture.from(this.canvas);
    this.sprite = new Sprite(this.texture);
    if (streamed) this.show(0, frames.first);
    else this.show(0, frames[0]);
  }

  get width(): number {
    return this.canvas.width;
  }

  play(): void {
    if (this.playing) return;
    this.playing = true;
    Ticker.shared.add(this.tick);
  }

  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    Ticker.shared.remove(this.tick);
  }

  destroy(): void {
    this.destroyed = true;
    this.stop();
    this.sprite.destroy();
    this.texture.destroy(true);
  }

  private tick = (ticker: Ticker): void => {
    this.elapsedMs += ticker.deltaMS;
    const index = Math.floor((this.elapsedMs * this.fps) / 1000) % this.frameCount;
    if (index === this.current) return;
    const frames = this.frames;
    if (Array.isArray(frames)) {
      this.show(index, frames[index]);
      return;
    }
    if (this.decoding) return;
    this.decoding = true;
    createImageBitmap(frames.blobs[frames.order[index]])
      .then((bitmap) => {
        if (!this.destroyed) this.show(index, bitmap);
        bitmap.close();
      })
      .catch(() => {
        /* a skipped frame — the next tick shows the one after */
      })
      .finally(() => {
        this.decoding = false;
      });
  };

  private show(index: number, frame: CanvasImageSource): void {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.drawImage(frame, 0, 0, this.canvas.width, this.canvas.height);
    this.texture.source.update();
    this.current = index;
  }
}
