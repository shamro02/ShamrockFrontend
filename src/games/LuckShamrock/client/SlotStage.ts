import { Application, Container, FillGradient, Graphics, Sprite, Text } from 'pixi.js';
import { budgetResolution, gameRendererOptions } from '../../shared/pixi/appOptions';
import { keepRendering } from '../../shared/pixi/keepRendering';
import type { Grid, PlayedSpin, Strips } from '../math';
import { allTextures, FONT, loadAssets, tex, unloadAssets } from './assets';
import { Clock, inOutSine, outBack } from './clock';
import { CoinToss } from './CoinToss';
import { ExpandingWild } from './ExpandingWild';
import { BOARD, cover, fitPlay, FRAME_POS, STAGE_H, STAGE_W, type Placement } from './layout';
import { Leprechaun } from './Leprechaun';
import { ReelSet, type Landing } from './ReelSet';
import { Suspense } from './Suspense';
import { WinOverlay } from './WinOverlay';
import { YouWinCard } from './YouWinCard';

/** The canvas holds at most this many pixels (~12 bytes of graphics memory each). */
const MAX_BACKING_PIXELS = 1_500_000;

/** StrictMode mounts twice: each mount waits until the previous teardown has finished. */
let lifecycle: Promise<unknown> = Promise.resolve();

export interface StageOptions {
  /** The part of the screen's width the bar at the top is high. */
  topInset: number;
  /** Where the stage is on the screen, each time that changes (for what the page draws over it). */
  onPlace: (at: Placement) => void;
}

/** The whole PixiJS scene behind one small API. Knows nothing about balances, rules or React. */
export class SlotStage {
  readonly clock: Clock;
  private world = new Container();
  private reels: ReelSet;
  private wins: WinOverlay;
  private expanding: ExpandingWild;
  private coins = new CoinToss();
  private leprechaun = new Leprechaun((hand) => {
    this.coins.toss(this.world.toLocal(hand));
    this.onCoins();
  });
  /** Each time the Leprechaun lets go of a handful of coins. */
  onCoins: () => void = () => {};
  private card: YouWinCard;
  private suspense = new Suspense();
  private banner = new Container();
  private bannerTitle!: Text;
  private bannerNote!: Text;
  private bannerRays!: Sprite;
  private shade = new Graphics();
  private forest = new Sprite(tex('bg_leprechaun_forest'));
  private sky = new Sprite(tex('bg_free_game'));
  private frames = { base: new Sprite(tex('reel_frame')), free: new Sprite(tex('reel_frame_free')) };
  private bottomInset = 0;
  /** The board as it landed, to go back to if a spin can't be played. */
  private landed: Grid = [];

  /** Creates the stage, or resolves to null if the player left while it was loading. */
  static mount(host: HTMLElement, options: StageOptions) {
    let cancelled = false;
    let stage: SlotStage | null = null;
    const ready = lifecycle.then(async () => {
      if (cancelled) return null;
      const app = new Application();
      try {
        const renderer = gameRendererOptions();
        const resolution = () => Math.min(renderer.resolution, budgetResolution(1, Math.max(1, host.clientWidth), Math.max(1, host.clientHeight), MAX_BACKING_PIXELS));
        await app.init({ ...renderer, resizeTo: host, background: 0x0d3517, autoDensity: true, resolution: resolution(), preference: 'webgl' });
        keepRendering(app);
        await loadAssets();
        if (cancelled) { app.destroy({ removeView: true }, { children: true }); await unloadAssets(); return null; }
        stage = new SlotStage(app, options, resolution);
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
      stage?.clock.destroy(); // whatever is playing stops at once
      lifecycle = lifecycle.then(async () => {
        if (!stage) return;
        stage.destroy();
        stage = null;
        await unloadAssets();
      });
    };
    return { ready, unmount };
  }

  private constructor(private app: Application, private options: StageOptions, private resolution: () => number) {
    this.clock = new Clock(app.ticker);
    this.reels = new ReelSet(app.renderer);
    this.wins = new WinOverlay(this.reels);
    this.expanding = new ExpandingWild(this.clock);
    this.card = new YouWinCard(this.clock);
    for (const s of [this.forest, this.sky]) s.setSize(STAGE_W, STAGE_H);
    for (const f of [this.frames.base, this.frames.free]) {
      f.position.set(FRAME_POS.x, FRAME_POS.y);
      f.setSize(FRAME_POS.w, FRAME_POS.h);
    }
    this.buildBanner();
    this.world.addChild(this.frames.base, this.frames.free, this.reels.view, this.suspense.view, this.expanding.view, this.wins.view, this.coins.view, this.shade, this.banner, this.card.view);
    app.stage.addChild(this.forest, this.sky, this.leprechaun.view, this.world);
    this.blendTheme(0);
    // upload now rather than in the middle of the first spin
    for (const t of allTextures()) app.renderer.texture.initSource(t.source);

    this.clock.onUpdate((dt) => {
      this.reels.update(dt);
      this.wins.update(dt);
      this.expanding.update(dt);
      this.leprechaun.update(dt);
      this.coins.update(dt);
      this.card.update(dt);
      this.suspense.update(dt, this.reels.suspense);
      if (this.banner.visible) this.bannerRays.rotation += dt * 0.5;
    });
    app.renderer.on('resize', this.layout);
    this.layout();
  }

  private layout = () => {
    const { width: w, height: h } = this.app.screen;
    const resolution = this.resolution();
    if (Math.abs(this.app.renderer.resolution - resolution) > 0.01) { this.app.renderer.resize(w, h, resolution); return; } // comes back here
    const at = fitPlay(w, w * this.options.topInset, h - this.bottomInset);
    this.world.scale.set(at.scale);
    this.world.position.set(at.x, at.y);
    const behind = cover(w, h);
    for (const s of [this.forest, this.sky]) { s.setSize(STAGE_W * behind.scale, STAGE_H * behind.scale); s.position.set(behind.x, behind.y); }
    this.leprechaun.place(behind);
    this.options.onPlace(at);
  };

  /** The control bar at the bottom is this high. */
  setBottomInset(height: number) {
    if (height === this.bottomInset) return;
    this.bottomInset = height;
    this.layout();
  }

  /** 0 = forest and parchment reels, 1 = the Free Games' sky and see-through blue reels. */
  private blendTheme(k: number) {
    this.sky.alpha = this.frames.free.alpha = k;
    this.frames.base.alpha = this.leprechaun.view.alpha = 1 - k;
    this.sky.visible = this.frames.free.visible = k > 0;
    this.frames.base.visible = this.leprechaun.view.visible = k < 1;
  }
  /** Cross-fades the whole scene into or out of the Free Games' sky. */
  setTheme(free: boolean) { return this.clock.tween(0.9, (p) => this.blendTheme(free ? p : 1 - p), { ease: inOutSine }); }

  setGrid(grid: Grid) { this.landed = grid; this.reels.setGrid(grid); }
  startSpin(strips: Strips) { this.wins.clear(); this.leprechaun.stop(); this.expanding.hide(); this.reels.start(strips); }
  land(landing: Landing) { this.landed = landing.grid; return this.reels.land(landing); }
  /** Back to the board from before a spin that couldn't be played. */
  landBack(turbo: boolean) { return this.reels.land({ grid: this.landed, turbo, suspense: [], onReelStop: () => {} }); }
  /** Turns one stopped reel into the tall WILD, swapping in its wild symbols behind the rainbow. */
  expandWild(reel: number, shared: boolean, turbo: boolean) { return this.expanding.play(reel, shared, turbo, () => this.reels.setReel(reel, ['wild', 'wild', 'wild'])); }
  quickStop() { this.reels.quickStop(); }
  /** Lights the wins, and the Leprechaun throws coins over them: more of them for a big one. */
  showWins(spin: PlayedSpin, turbo: boolean, big: boolean) {
    this.wins.show(spin, turbo);
    this.leprechaun.throwCoins(big ? 4 : turbo ? 1 : 2, turbo);
  }
  /** The YOU WIN card with the exact amount. Skippable. */
  showYouWin(total: number, turbo: boolean) { return this.card.show(total, turbo); }
  clearWins() { this.wins.clear(); }

  private buildBanner() {
    const gold = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local', colorStops: [{ offset: 0, color: 0xfffbd0 }, { offset: 0.45, color: 0xffd23e }, { offset: 0.55, color: 0xd98a10 }, { offset: 1, color: 0xffe98a }] });
    const plate = new Graphics();
    plate.roundRect(-560, -170, 1120, 340, 60).fill({ color: 0x062b12, alpha: 0.93 }).stroke({ width: 12, color: 0xf5c83e });
    plate.roundRect(-544, -154, 1088, 308, 48).stroke({ width: 3, color: 0x7be05a });
    const make = (size: number, y: number) => {
      const t = new Text({ text: '', style: { fontFamily: FONT, fontSize: size, fill: gold, letterSpacing: 2, stroke: { color: 0x3b1d00, width: size * 0.12, join: 'round' }, dropShadow: { color: 0x000000, alpha: 0.6, blur: 8, distance: 5, angle: 1.2 } } });
      t.anchor.set(0.5);
      t.y = y;
      return t;
    };
    this.bannerTitle = make(104, -24);
    this.bannerNote = make(36, 82);
    this.bannerRays = new Sprite(tex('fx_glow'));
    this.bannerRays.anchor.set(0.5);
    this.bannerRays.setSize(1700, 1100);
    this.bannerRays.tint = 0xffc93a;
    this.bannerRays.blendMode = 'add';
    this.banner.addChild(this.bannerRays, plate, this.bannerTitle, this.bannerNote);
    this.banner.position.set(BOARD.x + BOARD.w / 2, BOARD.y + BOARD.h / 2);
    this.shade.rect(BOARD.x, BOARD.y, BOARD.w, BOARD.h).fill({ color: 0x03140a, alpha: 0.6 });
    this.banner.visible = this.shade.visible = false;
  }

  /** Announces awarded Free Games. Wins use showYouWin. Skippable. */
  async showBanner(title: string, note: string, hold: number) {
    this.bannerTitle.text = title;
    this.bannerTitle.scale.set(1);
    this.bannerTitle.scale.set(Math.min(1, 1020 / this.bannerTitle.width));
    this.bannerNote.text = note;
    this.banner.visible = this.shade.visible = true;
    this.banner.alpha = 1;
    await this.clock.tween(0.4, (p) => { this.banner.scale.set(0.3 + 0.7 * p); this.shade.alpha = Math.min(1, p); }, { ease: outBack, skippable: true });
    await this.clock.wait(hold, true);
    await this.clock.tween(0.25, (p) => { this.banner.alpha = this.shade.alpha = 1 - p; this.banner.scale.set(1 + p * 0.15); }, { skippable: true });
    this.banner.visible = this.shade.visible = false;
  }

  private destroy() {
    this.app.renderer.off('resize', this.layout);
    this.clock.destroy();
    this.app.destroy({ removeView: true }, { children: true });
    this.reels.destroy();
  }
}
