import { Application, Assets, Container, Graphics, type Texture } from 'pixi.js';
import { budgetResolution, gameRendererOptions } from '../../shared/pixi/appOptions';
import { keepRendering } from '../../shared/pixi/keepRendering';
import { BASE_REEL_COUNTS, buildStrips, REELS, type LineWin, type ReelStop } from '../math';
import { Backdrop } from './Backdrop';
import { BigWin, loadBannerFont } from './BigWin';
import { FrameLight } from './FrameLight';
import { Reel, WINDOW_CELLS } from './Reel';
import { ReelFrame } from './ReelFrame';
import { allPictures, BACKGROUND, blurredTextures, dotTexture, FRAME, loadPictures, symbolTextures, unloadPictures, type SymbolTextures } from './textures';
import { WinEffects } from './WinEffects';

/** Board units; the whole board is then scaled to the screen. */
const CELL_H = 184;
const WINDOW_H = CELL_H * WINDOW_CELLS;
/** Width of a reel: as wide as the screen allows, within `reelW`. `sides`: width of the frame's left and right
 * parts, 1 as drawn. Upright screens get slim ones, so the reels use the width. */
const WIDE = { reelW: [200, 240], sides: 1 };
const UPRIGHT = { reelW: [184, 184], sides: 0.5 };

const FIRST_STOP_S = 0.95;
const STOP_GAP_S = 0.3;
/** After quickStop(): the reels still land left to right, just close together. */
const QUICK_GAP_S = 0.07;
const TURBO_RATE = 2.2;

/** The canvas holds at most this many pixels (~12 bytes of graphics memory each). */
const MAX_BACKING_PIXELS = 1_500_000;

/** What rushes past on the reels (the delivered ones: the result comes from the server). */
const STRIPS = buildStrips(BASE_REEL_COUNTS);

/** Where the frame is on the screen, for what the page writes on it. */
export interface Placement {
  /** The arch on top of the frame (the title stands on it): its middle, lower edge and width. */
  arch: { x: number; bottom: number; width: number };
  /** The foot of the frame (the message line): its middle. */
  foot: number;
  /** Size of the board on the screen. */
  scale: number;
  upright: boolean;
}

export interface StageOptions {
  opening: readonly ReelStop[];
  /** The part of the screen's width the bar at the top is high. */
  topInset: number;
  onPlace: (at: Placement) => void;
  /** The Big Win banner comes (it covers the title) and goes. */
  onBanner: (on: boolean) => void;
}

/** Thrown to whoever waits on the stage when the player leaves. */
export class StageGone extends Error {}

/** StrictMode mounts twice: each mount waits until the previous teardown has finished. */
let lifecycle: Promise<unknown> = Promise.resolve();

interface Turn {
  elapsed: number;
  /** When each reel lands; unknown until the result is there. */
  landing: { stops: readonly ReelStop[]; at: number[]; done: () => void } | null;
  hurried: boolean;
}

/** The PixiJS side of the game: spins to a result it is given and shows the wins. It decides no outcomes. */
export class Stage {
  private readonly backdrop: Backdrop;
  private readonly board = new Container();
  private readonly frame: ReelFrame;
  private readonly window = new Container();
  private readonly windowMask = new Graphics();
  private readonly backing = new Graphics();
  private readonly shade = new Graphics();
  private readonly effects: WinEffects;
  private readonly light: FrameLight;
  private readonly bigWin: BigWin;
  private readonly reels: Reel[];
  private readonly blurred: SymbolTextures;
  private readonly dot: Texture;
  private cellW = 0;
  private sides = 0;
  private bottomInset = 0;
  private resting: readonly ReelStop[];
  private turbo = false;
  private turn: Turn | null = null;
  private onReelStop: () => void = () => {};
  /** A wait that quickStop() may cut short. */
  private pause: { left: number; done: () => void } | null = null;
  private dead = false;
  /** Rejects what is being waited for when the stage goes. */
  private leave: (gone: StageGone) => void = () => {};

  /** Creates the stage, or resolves to null if the player left while it was loading. */
  static mount(host: HTMLElement, options: StageOptions) {
    let cancelled = false;
    let stage: Stage | null = null;
    const ready = lifecycle.then(async () => {
      if (cancelled) return null;
      const app = new Application();
      try {
        const renderer = gameRendererOptions();
        const resolution = () => Math.min(renderer.resolution, budgetResolution(1, Math.max(1, host.clientWidth), Math.max(1, host.clientHeight), MAX_BACKING_PIXELS));
        await app.init({ ...renderer, resizeTo: host, background: 0x070a24, autoDensity: true, resolution: resolution(), preference: 'webgl' });
        keepRendering(app);
        await Promise.all([loadPictures(), loadBannerFont()]);
        if (cancelled) {
          app.destroy({ removeView: true }, { children: true });
          await unloadPictures();
          return null;
        }
        stage = new Stage(app, options, resolution);
        host.appendChild(app.canvas);
        app.render(); // the first picture is there before the loading screen goes
        return stage;
      } catch (e) {
        if (app.renderer) app.destroy({ removeView: true }, { children: true });
        throw e;
      }
    });
    lifecycle = ready.catch(() => {});
    const unmount = () => {
      cancelled = true;
      stage?.stop(); // whatever is playing stops at once
      lifecycle = lifecycle.then(async () => {
        if (!stage) return;
        stage.destroy();
        stage = null;
        await unloadPictures();
      });
    };
    return { ready, unmount };
  }

  private constructor(
    private readonly app: Application,
    private readonly options: StageOptions,
    private readonly resolution: () => number,
  ) {
    const sharp = symbolTextures();
    this.blurred = blurredTextures(app.renderer, sharp);
    this.dot = dotTexture();
    this.backdrop = new Backdrop(Assets.get<Texture>(BACKGROUND), this.dot);
    this.frame = new ReelFrame(Assets.get<Texture>(FRAME));
    this.effects = new WinEffects(this.dot);
    this.light = new FrameLight(this.dot);
    this.bigWin = new BigWin(this.light, options.onBanner);
    this.resting = options.opening;
    this.reels = STRIPS.map((strip, i) => new Reel({ sharp, blurred: this.blurred }, strip, options.opening[i], () => this.onReelStop()));
    this.window.addChild(this.backing, ...this.reels.map((r) => r.view), this.shade, this.effects.view, this.windowMask);
    this.window.mask = this.windowMask;
    this.board.addChild(this.window, this.frame.view, this.light.view);
    app.stage.addChild(this.backdrop.view, this.board, this.bigWin.view);
    // upload now rather than in the middle of the first spin
    for (const t of allPictures()) app.renderer.texture.initSource(t.source);
    app.ticker.add(this.update);
    app.renderer.on('resize', this.layout);
    this.layout();
  }

  /** Sets the reels running; `land` stops them once the result is there. */
  start(onReelStop: () => void): void {
    this.clearWins();
    this.onReelStop = onReelStop;
    this.turn = { elapsed: 0, landing: null, hurried: false };
    this.reels.forEach((reel) => reel.spin());
  }

  /** Resolves once all reels rest on `stops`. Without any: on what they showed before the spin. */
  land(stops: readonly ReelStop[] = this.resting): Promise<void> {
    const turn = this.turn!;
    this.resting = stops;
    const rate = this.turbo ? TURBO_RATE : 1;
    // the time spent waiting for the result counts
    const first = turn.hurried ? turn.elapsed : Math.max(turn.elapsed, FIRST_STOP_S / rate);
    const gap = turn.hurried ? QUICK_GAP_S : STOP_GAP_S / rate;
    return this.waiting((done) => {
      turn.landing = { stops, at: this.reels.map((_, i) => first + i * gap), done };
    });
  }

  /** A pause in the round, which quickStop() ends. */
  wait(seconds: number): Promise<void> {
    return this.waiting((done) => {
      this.pause = { left: seconds, done };
    });
  }

  endPause(): void {
    if (this.pause) this.pause.left = 0;
  }

  /** Lands the reels that are still turning right away (or as soon as the result is there), or ends a pause. */
  quickStop(): void {
    this.endPause();
    const { turn } = this;
    if (!turn || turn.hurried) return;
    turn.hurried = true;
    this.reels.forEach((reel) => (reel.rate = TURBO_RATE));
    if (!turn.landing) return;
    let next = turn.elapsed;
    const { at } = turn.landing;
    this.reels.forEach((reel, i) => {
      if (reel.phase !== 'spinning') return;
      at[i] = Math.min(at[i], next);
      next += QUICK_GAP_S;
    });
  }

  /** Counts from the next spin on. */
  setTurbo(on: boolean): void {
    this.turbo = on;
    if (!this.turn) this.setRate();
  }

  /** Runs until the next spin. A Big Win also gets the banner, the coins and the lights around the frame. */
  showWins(wins: readonly LineWin[], bigWin: boolean): void {
    if (bigWin) this.bigWin.start();
    this.effects.show(wins, this.resting, this.reels);
  }

  clearWins(): void {
    this.effects.clear();
    this.bigWin.stop();
  }

  /** The control bar at the bottom is this high. */
  setBottomInset(height: number): void {
    if (height === this.bottomInset) return;
    this.bottomInset = height;
    this.layout();
  }

  private setRate(): void {
    this.reels.forEach((reel) => (reel.rate = this.turbo ? TURBO_RATE : 1));
  }

  private waiting(begin: (done: () => void) => void): Promise<void> {
    if (this.dead) return Promise.reject(new StageGone());
    return new Promise((done, fail) => {
      this.leave = fail;
      begin(done);
    });
  }

  private stop(): void {
    if (this.dead) return;
    this.dead = true;
    this.app.ticker.remove(this.update);
    this.leave(new StageGone());
  }

  private destroy(): void {
    this.app.renderer.off('resize', this.layout);
    this.effects.clear();
    this.bigWin.destroy();
    this.app.destroy({ removeView: true }, { children: true });
    Object.values(this.blurred).forEach((t) => t.destroy(true));
    this.dot.destroy(true);
  }

  private update = ({ deltaMS }: { deltaMS: number }): void => {
    const dt = Math.min(deltaMS, 50) / 1000;
    this.backdrop.update(dt);
    const { turn, pause } = this;
    if (turn) {
      turn.elapsed += dt;
      const { landing } = turn;
      if (landing) {
        this.reels.forEach((reel, i) => {
          if (reel.phase === 'spinning' && turn.elapsed >= landing.at[i]) reel.land(landing.stops[i]);
        });
      }
    }
    this.reels.forEach((reel) => reel.update(dt));
    if (turn?.landing && this.reels.every((reel) => reel.phase === 'idle')) {
      this.turn = null;
      this.setRate();
      turn.landing.done();
    }
    if (pause && (pause.left -= dt) <= 0) {
      this.pause = null;
      pause.done();
    }
    this.effects.update(dt);
    this.light.update(dt);
    this.bigWin.update(dt);
  };

  private layout = (): void => {
    const { width: w, height: h } = this.app.screen;
    const resolution = this.resolution();
    if (Math.abs(this.app.renderer.resolution - resolution) > 0.01) {
      this.app.renderer.resize(w, h, resolution); // comes back here
      return;
    }
    const upright = h > w * 1.05;
    // the title stands above the frame on upright screens, on its arch on wide ones
    const top = w * this.options.topInset + (upright ? Math.min(84, Math.max(48, w * 0.13)) : 0);
    const height = h - this.bottomInset - top;
    if (w < 1 || height < 1) return;

    const { reelW: [minW, maxW], sides } = upright ? UPRIGHT : WIDE;
    const roomW = sides < 1 ? w + 4 : w - 8; // slim sides: the glow around the edge line may run off the screen
    const roomH = Math.max(1, height - 4);
    // cells as wide as fits when the frame takes the full height
    const widest = roomW / (roomH / ReelFrame.outerHeight(WINDOW_H));
    const free = (widest - ReelFrame.outerWidth(0, WINDOW_H, sides)) / REELS;
    const cellW = Math.round(Math.min(maxW, Math.max(minW, free)));
    const windowW = cellW * REELS;
    if (cellW !== this.cellW || sides !== this.sides) {
      this.cellW = cellW;
      this.sides = sides;
      this.clearWins();
      this.reels.forEach((reel, i) => {
        reel.view.x = i * cellW;
        reel.layout(cellW, CELL_H);
      });
      this.drawWindow(windowW, WINDOW_H);
      this.frame.fit(0, 0, windowW, WINDOW_H, sides);
      this.light.setPath(this.frame.edge);
    }

    const { outer, arch } = this.frame;
    const scale = Math.min(roomW / (outer.x1 - outer.x0), roomH / (outer.y1 - outer.y0), 2.5);
    const x = w / 2;
    const y = top + height / 2;
    this.board.scale.set(scale);
    this.board.position.set(x - ((outer.x0 + outer.x1) / 2) * scale, y - ((outer.y0 + outer.y1) / 2) * scale);
    this.backdrop.layout(w, h);
    const archBottom = this.board.y + arch.bottom * scale;
    this.bigWin.layout(w, h, { x, top: archBottom, width: (outer.x1 - outer.x0) * scale, height: (outer.y1 - outer.y0) * scale });
    this.options.onPlace({
      arch: { x: this.board.x + ((arch.x0 + arch.x1) / 2) * scale, bottom: archBottom, width: (arch.x1 - arch.x0) * scale },
      foot: this.board.y + this.frame.foot * scale,
      scale,
      upright,
    });
  };

  private drawWindow(w: number, h: number): void {
    this.windowMask.clear().rect(0, 0, w, h).fill(0xffffff);
    this.backing.clear().rect(0, 0, w, h).fill(0x04040c);

    // the reels curve away at the top and bottom
    const band = (h * 0.1) / 12;
    this.shade.clear();
    for (let i = 0; i < 12; i++) {
      const alpha = 0.5 * (1 - i / 12) ** 2;
      this.shade.rect(0, i * band, w, band).rect(0, h - (i + 1) * band, w, band).fill({ color: 0x030509, alpha });
    }
  }
}
