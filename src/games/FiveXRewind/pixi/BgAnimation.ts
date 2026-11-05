import { Application } from "pixi.js";

/**
 * The animated bg.webp played on a small canvas element of its own, which the game stretches over
 * the whole screen behind the (transparent) Pixi canvas — so the background fills any screen shape
 * while the reels stay at their fixed aspect ratio. An animated <img> is its own compositor layer
 * that Chrome re-rasters at screen size on every animation frame (~8 MB+ of GPU memory for a
 * full-screen layer); this canvas stays at the file's own size (960x540), and the browser just
 * scales it up.
 *
 * Frames are decoded one at a time, on demand, with the WebCodecs ImageDecoder — nothing is held
 * besides the current frame. Where ImageDecoder isn't available `create` returns null and the
 * game falls back to the <img> background (see FiveXRewindGame).
 */
export class BgAnimation {
  /** Attach this to the page to show the animation. Fills its parent, cropping rather than
   * stretching. */
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private frameIndex = 0;
  /** How long the current frame stays up, and how long it's been up (ms). */
  private frameDurationMs = 0;
  private elapsedMs = 0;
  private decoding = false;
  private destroyed = false;
  private readonly tick = () => this.update();

  private constructor(
    private readonly app: Application,
    private readonly decoder: ImageDecoder,
    private readonly frameCount: number,
    first: VideoFrame
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = first.displayWidth;
    this.canvas.height = first.displayHeight;
    Object.assign(this.canvas.style, { display: "block", width: "100%", height: "100%", objectFit: "cover" });
    // CPU canvas: it holds a single small frame, so it shouldn't also keep a GPU copy.
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true })!;
    this.showFrame(first);
    app.ticker.add(this.tick);
  }

  /** Loads `url` and starts playing it, or resolves null when the browser can't decode it
   * frame-by-frame (no ImageDecoder / unsupported type). */
  static async create(app: Application, url: string): Promise<BgAnimation | null> {
    if (typeof ImageDecoder === "undefined" || !(await ImageDecoder.isTypeSupported("image/webp"))) return null;
    const response = await fetch(url);
    if (!response.ok || !response.body) throw new Error(`Failed to load background: ${url}`);
    const decoder = new ImageDecoder({ data: response.body, type: "image/webp" });
    try {
      await decoder.completed;
      const frameCount = decoder.tracks.selectedTrack?.frameCount ?? 1;
      const { image } = await decoder.decode({ frameIndex: 0 });
      return new BgAnimation(app, decoder, frameCount, image);
    } catch (err) {
      decoder.close();
      throw err;
    }
  }

  /** Draws `frame` onto the canvas and frees it. */
  private showFrame(frame: VideoFrame): void {
    this.ctx.drawImage(frame, 0, 0);
    // VideoFrame.duration is in microseconds; fall back to ~30fps if the file doesn't say.
    this.frameDurationMs = frame.duration ? frame.duration / 1000 : 33;
    frame.close();
  }

  /** Advances on the app's ticker using each frame's own delay, decoding the next frame only when
   * it's due (and never two at once). */
  private update(): void {
    if (this.frameCount < 2 || this.decoding) return;
    this.elapsedMs += this.app.ticker.deltaMS;
    if (this.elapsedMs < this.frameDurationMs) return;
    this.elapsedMs -= this.frameDurationMs;
    // Skip the catch-up after a stall (e.g. a background tab) instead of fast-forwarding through it.
    if (this.elapsedMs > this.frameDurationMs) this.elapsedMs = 0;

    this.frameIndex = (this.frameIndex + 1) % this.frameCount;
    this.decoding = true;
    this.decoder
      .decode({ frameIndex: this.frameIndex })
      .then(({ image }) => {
        if (this.destroyed) image.close();
        else this.showFrame(image);
      })
      .catch(() => {
        /* a dropped frame — the next tick just tries the following one */
      })
      .finally(() => {
        this.decoding = false;
      });
  }

  destroy(): void {
    this.destroyed = true;
    this.app.ticker.remove(this.tick);
    this.decoder.close();
    this.canvas.remove();
  }
}
