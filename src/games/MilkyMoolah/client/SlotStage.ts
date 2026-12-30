import { Application, CanvasSource, Container, FillGradient, Graphics, Sprite, Text, Texture, type Ticker } from 'pixi.js';
import { budgetResolution, gameRendererOptions } from '../../shared/pixi/appOptions';
import { keepRendering } from '../../shared/pixi/keepRendering';
import { fixPointerMappingWhenRotated } from '../../shared/pixi/rotatedPointer';
import { COLS, METER_FULL, ROWS, type Bonus, type Cascade, type Cell, type Grid, type SymbolId } from '../math';
import { loadGroup, unloadGroup, type Group, type Textures } from './assets';
import { sfx } from './audio';
import { Backdrop } from './Backdrop';
import { CharacterDance, isDancer } from './CharacterDance';
import { FreeSpinScreen } from './FreeSpinScreen';
import { BOARD_BOTTOM, BOARD_CX, BOARD_TOP, cellX, cellY, fit, money, PITCH, STAGE_H, STAGE_W, SYMBOL, SYMBOLS, WILD_SIZE, WINDOW } from './layout';
import { NeonFrames } from './NeonFrames';
import { Particles } from './Particles';
import { SideShow } from './SideShow';
import { TreasureRun } from './TreasureRun';
import { fire, inQuad, outBack, outCubic, Tweens, type Ease } from './tween';
import { type Fruit, isFruit, POP_MS, WinFx } from './WinFx';

/** The canvas holds at most this many pixels (~12 bytes of graphics memory each). */
const MAX_BACKING_PIXELS = 1_500_000;
const DIM = 0x595959; // 35% brightness
const WHITE = 0xffffff;
/** Symbols shown blurred while reels spin (the WILD lettering smears into stripes). */
const FILLER = SYMBOLS.filter((id) => id !== 'wild');
const BANNER_MS = 860;
/** Extra time the characters get to themselves before the banner covers the middle row. */
const DANCE_MS = 1100;
const GRAVITY = 0.0062; // px / ms²

/** Reels run at this speed (stage px per ms) until the result is there. */
const CRUISE = 3.7;
/** How long the first reel runs at least, and how much later each next one stops (ms). */
const MIN_SPIN_MS = 420;
const REEL_GAP_MS = 140;
/** The last stretch: slows down from CRUISE, goes a little too far and comes back. */
const landEase: Ease = (t) => (t < 0.86 ? 1.014 * (1 - (1 - t / 0.86) ** 2) : 1.014 - 0.014 * outCubic((t - 0.86) / 0.14));

/** One reel while it runs: the picture strip moves down and what leaves at the bottom comes back on top. */
interface Running { symbols: Sprite[]; blurs: Sprite[] }

/** A round's screens: `shown` once their loading was asked for, `made` once they're there. */
type Scene<T> = { shown: Promise<T> | null; made: T | null };

/** StrictMode mounts twice: each mount waits until the previous teardown has finished. */
let lifecycle: Promise<unknown> = Promise.resolve();

export class SlotStage {
  readonly tweens: Tweens;
  private world = new Container();
  private dimmer = new Graphics();
  private strips: Container[] = [];
  private cells: (Sprite | null)[][] = [];
  /** Symbol ids on the board, exactly as the engine evaluated them. */
  private grid: Grid = [];
  private frames: NeonFrames;
  private winFx: WinFx;
  private dance: CharacterDance;
  private backdrop: Backdrop;
  private banner = new Container();
  private comboText!: Text;
  private amountText!: Text;
  private particles: Particles;
  private blurred = new Map<SymbolId, Texture>();
  private meterFill = new Graphics();
  private meterText!: Text;
  private gem = new Graphics();
  private meterShown = 0;
  private meterGlow = new Graphics();
  private meterGainText!: Text;
  private meterGainRun = 0;
  /** Bumped on every meter change so a newer animation replaces an older one. */
  private meterRun = 0;
  private running: (Running | null)[] = Array(COLS).fill(null);
  /** Free Spins and Treasure Run: their pictures are only loaded for the round, and let go after it. */
  private overlay = new Container();
  private sideLayer = new Container();
  private free: Scene<{ side: SideShow; screen: FreeSpinScreen }> = { shown: null, made: null };
  private run: Scene<TreasureRun> = { shown: null, made: null };
  /** Loading and letting go of pictures, one after the other. */
  private pictures: Promise<unknown> = Promise.resolve();
  private insets = { top: 0, bottom: 0 };
  private glowing: Cell[] = [];
  private time = 0;

  /** Create the stage, or resolve to null if the caller unmounted while it was loading. `topInset`: the part
   * of the width the bar at the top is high. */
  static mount(host: HTMLElement, topInset: number) {
    let cancelled = false;
    let stage: SlotStage | null = null;
    const ready = lifecycle.then(async () => {
      if (cancelled) return null;
      const app = new Application();
      try {
        const options = gameRendererOptions();
        const resolution = () => Math.min(options.resolution, budgetResolution(1, Math.max(1, host.clientWidth), Math.max(1, host.clientHeight), MAX_BACKING_PIXELS));
        await app.init({ ...options, resizeTo: host, background: 0x8fc4f5, autoDensity: true, resolution: resolution(), preference: 'webgl' });
        keepRendering(app);
        fixPointerMappingWhenRotated(app, () => ({ width: app.screen.width, height: app.screen.height }));
        const tex = await loadGroup('core');
        if (cancelled) { app.destroy({ removeView: true }, { children: true }); await unloadGroup('core'); return null; }
        stage = new SlotStage(app, tex as Textures, topInset, resolution);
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
      if (stage) stage.tweens.destroy(); // whatever is playing stops at once
      lifecycle = lifecycle.then(async () => {
        if (!stage) return;
        await stage.destroy();
        stage = null;
        await unloadGroup('core');
      });
    };
    return { ready, unmount };
  }

  private constructor(private app: Application, private tex: Textures, private topInset: number, private resolution: () => number) {
    this.tweens = new Tweens(app.ticker);
    this.particles = new Particles(app.renderer);
    this.frames = new NeonFrames(app.renderer);
    this.winFx = new WinFx(tex, this.tweens, this.particles, app.renderer);
    // the dancers are drawn on a sheet of their own, as sharp as they show on this screen
    const sharpness = Math.min(1, Math.max(0.5, (app.screen.width / STAGE_W) * app.renderer.resolution));
    this.dance = new CharacterDance(tex, this.tweens, app.renderer, sharpness);
    this.backdrop = new Backdrop(tex);
    this.bakeBlur();
    app.stage.addChild(this.backdrop.view, this.world, this.overlay);

    const frame = new Sprite(tex.ui_reel_frame);
    frame.position.set(170, 60);
    frame.scale.set(2 / 3);
    this.dimmer.rect(WINDOW.x, WINDOW.y, WINDOW.w, WINDOW.h).fill(0x05070d);
    this.dimmer.alpha = 0;
    this.world.addChild(frame, this.dimmer);

    for (let col = 0; col < COLS; col++) {
      const column = new Container();
      const mask = new Graphics().rect(cellX(col) - PITCH / 2, WINDOW.y, PITCH, WINDOW.h).fill(WHITE);
      const strip = new Container();
      strip.x = cellX(col);
      column.addChild(mask, strip);
      strip.mask = mask;
      this.strips.push(strip);
      this.cells.push(Array(ROWS).fill(null));
      this.world.addChild(column);
    }

    const vines = new Sprite(tex.ui_vines);
    vines.scale.set(2 / 3);
    this.world.addChild(this.dance.view, vines, this.frames.view, this.winFx.view, this.sideLayer, this.particles.view);
    this.buildMeter();
    this.buildBanner();
    // Upload now rather than in the middle of the first spin.
    for (const t of [...Object.values(tex), ...this.blurred.values()]) app.renderer.texture.initSource(t.source);

    app.renderer.on('resize', this.layout);
    app.ticker.add(this.tick);
    this.layout();
  }

  // ---------------------------------------------------------------- set-up

  /** Each symbol smeared downwards, for the running reels: many see-through copies, a little apart. */
  private bakeBlur() {
    const w = 112, copies = 15, reach = 0.2;
    for (const id of FILLER) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = Math.round((w * PITCH) / SYMBOL);
      const g = c.getContext('2d', { willReadFrequently: true })!;
      const image = this.tex[id].source.resource as CanvasImageSource;
      for (let i = 0; i < copies; i++) {
        g.globalAlpha = 1 / (i + 1); // the average of all of them
        g.drawImage(image, 0, (c.height - w) / 2 + (i / (copies - 1) - 0.5) * 2 * reach * w, w, w);
      }
      this.blurred.set(id, new Texture({ source: new CanvasSource({ resource: c }) }));
    }
  }

  private makeBlur() {
    const s = new Sprite(this.randomBlur());
    s.anchor.set(0.5);
    s.width = SYMBOL;
    s.height = PITCH;
    return s;
  }
  private randomBlur = () => this.blurred.get(FILLER[Math.floor(Math.random() * FILLER.length)])!;

  private makeSymbol(id: SymbolId) {
    const s = new Sprite(this.tex[id]);
    s.anchor.set(0.5);
    s.width = s.height = id === 'wild' || id === 'bonus' ? WILD_SIZE : SYMBOL;
    return s;
  }

  private buildMeter() {
    const m = new Container();
    m.position.set(1604, 842);
    const back = new Graphics().roundRect(0, 0, 308, 54, 27).fill(0x2b1608).stroke({ color: 0x6d431c, width: 3 });
    const mask = new Graphics().roundRect(3, 3, 302, 48, 24).fill(WHITE);
    this.meterFill.mask = mask;
    this.gem.poly([-22, -8, -12, -20, 12, -20, 22, -8, 0, 20]).fill(0x2f9df4)
      .poly([-12, -20, 12, -20, 7, -8, -7, -8]).fill(0xbfeaff)
      .poly([-22, -8, -7, -8, 0, 20]).fill(0x66c3ff).poly([7, -8, 22, -8, 0, 20]).fill(0x1668c8)
      .poly([-22, -8, -12, -20, 12, -20, 22, -8, 0, 20]).stroke({ color: 0xe6f8ff, width: 1.5 });
    this.gem.position.set(34, 28);
    this.meterText = new Text({ text: '', style: { fontFamily: 'Lilita One', fontSize: 31, fill: WHITE, letterSpacing: 2, stroke: { color: 0x1a0d04, width: 4 } } });
    this.meterText.anchor.set(0.5);
    this.meterText.position.set(178, 28);
    for (const [width, alpha] of [[34, 0.14], [22, 0.25], [12, 0.5], [5, 1]]) {
      this.meterGlow.roundRect(0, 0, 308, 54, 27).stroke({ color: 0x38b6ff, width, alpha });
    }
    this.meterGlow.alpha = 0;
    m.addChild(this.meterGlow, back, mask, this.meterFill, this.gem, this.meterText);
    this.meterGainText = new Text({ text: '', style: { fontFamily: 'Lilita One', fontSize: 62, fill: WHITE, letterSpacing: 1, padding: 16, stroke: { color: 0x0a2a63, width: 9, join: 'round' }, dropShadow: { color: 0x2fa8ff, blur: 14, distance: 0, alpha: 0.9 } } });
    this.meterGainText.anchor.set(0.5);
    this.meterGainText.visible = false;
    m.addChild(this.meterGainText);
    this.world.addChild(m);
    this.drawMeter(0);
  }

  private drawMeter(percent: number) {
    this.meterShown = percent;
    this.meterFill.clear();
    if (percent > 0) {
      const w = (302 * percent) / METER_FULL;
      this.meterFill.rect(3, 3, w, 48).fill(0x1c74cf).rect(3, 3, w, 20).fill({ color: 0x7fd0ff, alpha: 0.45 });
    }
    this.meterText.text = `FREE ${Math.floor(percent)} %`;
  }

  private buildBanner() {
    const plate = new Sprite(this.tex.ui_combo_banner);
    plate.anchor.set(0.5);
    plate.width = 860;
    plate.height = 236;
    const blue = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local', colorStops: [
      { offset: 0, color: 0xbff1ff }, { offset: 0.45, color: 0x35b4ff }, { offset: 0.55, color: 0x1268e0 }, { offset: 1, color: 0x4fc6ff }] });
    const gold = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local', colorStops: [
      { offset: 0.2, color: 0xffffff }, { offset: 0.6, color: 0xfff6cf }, { offset: 1, color: 0xffcf5a }] });
    this.comboText = new Text({ text: 'COMBO 1', style: { fontFamily: 'Exo 2', fontWeight: '900', fontStyle: 'italic', fontSize: 108, fill: blue, letterSpacing: 2, padding: 24, stroke: { color: 0xe9f6ff, width: 5, join: 'round' }, dropShadow: { color: 0x04112e, blur: 4, distance: 6, angle: Math.PI / 2, alpha: 0.9 } } });
    this.comboText.anchor.set(0.5);
    this.amountText = new Text({ text: '', style: { fontFamily: 'Exo 2', fontWeight: '900', fontStyle: 'italic', fontSize: 92, fill: gold, padding: 28, stroke: { color: 0x7a3608, width: 9, join: 'round' }, dropShadow: { color: 0xffa21a, blur: 18, distance: 0, alpha: 0.9 } } });
    this.amountText.anchor.set(0.5);
    this.amountText.y = 168;
    this.banner.addChild(plate, this.comboText, this.amountText);
    this.banner.position.set(BOARD_CX, cellY(1) + 26);
    this.banner.visible = false;
    this.world.addChild(this.banner);
  }

  /** The control bar's height, in screen px: the board sits above it. */
  setBottomInset(height: number) {
    this.insets.bottom = height;
    this.layout();
  }

  private layout = () => {
    const { width, height } = this.app.screen;
    // a bigger window (the site's full screen): the canvas keeps within its pixels
    const resolution = this.resolution();
    if (Math.abs(this.app.renderer.resolution - resolution) > 0.01) this.app.renderer.resize(width, height, resolution);
    this.insets.top = width * this.topInset;
    const f = fit(width, this.insets.top, height - this.insets.bottom, BOARD_TOP, BOARD_BOTTOM);
    this.world.scale.set(f.scale);
    this.world.position.set(f.x, f.y);
    this.backdrop.cover(width, height);
    const o = fit(width, this.insets.top, height);
    this.overlay.scale.set(o.scale);
    this.overlay.position.set(o.x, o.y);
    this.coverOverlay();
  };

  /** The full-screen rounds reach every edge, wherever their stage sits. */
  private coverOverlay() {
    const { width, height } = this.app.screen;
    const { x: scale } = this.overlay.scale;
    const above = this.overlay.y / scale, below = height / scale - STAGE_H - above;
    const h = STAGE_H + 2 * Math.max(above, below) + 4;
    this.free.made?.screen.cover(width / scale, h);
    this.run.made?.cover(width / scale, h);
  }

  private tick = (ticker: Ticker) => {
    this.time += ticker.deltaMS;
    this.particles.update(ticker, Math.min(this.tweens.speed, 1.6));
    this.gem.scale.set(1 + 0.06 * Math.sin(this.time / 300));
    this.frames.update(this.time);
    this.backdrop.update(this.time);
    this.dance.update(ticker.deltaMS * Math.min(this.tweens.speed, 1.6));
    this.runReels(ticker.deltaMS * this.tweens.speed);
    if (this.glowing.length && Math.random() < 0.35) {
      const c = this.glowing[Math.floor(Math.random() * this.glowing.length)];
      this.particles.twinkle(cellX(c.col), cellY(c.row), 100);
    }
    this.free.made?.side.update(ticker.deltaMS * Math.min(this.tweens.speed, 1.6));
    this.free.made?.screen.update(this.time);
    this.run.made?.update(ticker);
  };

  // ------------------------------------------------------------ animations

  /** The board as it stands. */
  get shownGrid() { return this.grid; }

  showGrid(grid: Grid) {
    this.grid = grid;
    this.strips.forEach((strip, col) => {
      strip.removeChildren().forEach((c) => c.destroy());
      strip.y = 0;
      this.cells[col] = grid[col].map((id, row) => {
        const s = this.makeSymbol(id);
        s.y = cellY(row);
        strip.addChild(s);
        return s;
      });
    });
  }

  // -- spinning: the reels run until the result is there, then stop one by one

  /** Clock of the reels, in play time. */
  private reelTime = 0;

  startSpin() {
    sfx.spinStart();
    this.reelTime = 0;
    this.strips.forEach((strip, col) => {
      const blurs = Array.from({ length: ROWS + 2 }, (_, i) => {
        const s = this.makeBlur();
        s.y = cellY(-1 - i);
        strip.addChild(s);
        return s;
      });
      this.running[col] = { symbols: this.cells[col].filter((s): s is Sprite => !!s), blurs };
      this.cells[col] = Array(ROWS).fill(null);
    });
  }

  private runReels(ms: number) {
    this.reelTime += ms;
    const below = cellY(ROWS); // out of sight
    this.running.forEach((reel, col) => {
      if (!reel) return;
      const step = CRUISE * ms * Math.min(1, (this.reelTime + 40) / (160 + col * 25)); // gets going
      reel.symbols = reel.symbols.filter((s) => {
        s.y += step;
        if (s.y < below) return true;
        s.destroy();
        return false;
      });
      for (const s of reel.blurs) s.y += step;
      const span = reel.blurs.length * PITCH;
      for (const s of reel.blurs) {
        if (s.y < below) continue;
        s.y -= span;
        s.texture = this.randomBlur();
      }
    });
  }

  /** Stops the running reels on `grid`. */
  async land(grid: Grid) {
    this.grid = grid;
    let tractors = 0;
    const wait = Math.max(0, MIN_SPIN_MS - this.reelTime);
    await Promise.all(this.strips.map(async (strip, col) => {
      await this.tweens.wait(wait + col * REEL_GAP_MS);
      const reel = this.running[col]!;
      this.running[col] = null;
      const top = Math.min(...reel.blurs.map((s) => s.y), cellY(0));
      const landing = grid[col].map((id, row) => {
        const s = this.makeSymbol(id);
        s.y = top - (ROWS - row) * PITCH;
        strip.addChild(s);
        return s;
      });
      const moving = [...strip.children].map((s) => ({ s, y: s.y }));
      const distance = cellY(0) - landing[0].y;
      const ms = (2 * 0.86 * distance) / CRUISE;
      fire(this.tweens.wait(ms * 0.86).then(() => sfx.reelStop()));
      await this.tweens.to(ms, (v) => { for (const { s, y } of moving) s.y = y + v * distance; }, landEase);
      for (const { s } of moving) if (!landing.includes(s as Sprite)) s.destroy();
      landing.forEach((s, row) => { s.y = cellY(row); });
      this.cells[col] = landing;
      if (grid[col].includes('bonus')) sfx.tractor(tractors++);
    }));
    sfx.spinStop();
  }

  /** Stage 1: dim the losers, frame the winners. */
  private async highlight(cells: Cell[]) {
    const winners = new Set(cells.map((c) => this.cells[c.col][c.row]));
    this.cells.flat().forEach((s) => { if (s) s.tint = winners.has(s) ? WHITE : DIM; });
    this.dimmer.alpha = 0.55;
    this.frames.show(cells, this.time);
    // Characters dance instead of sparkling.
    this.glowing = cells.filter(({ col, row }) => !isDancer(this.grid[col][row]));
    await this.tweens.to(380, (v) => this.frames.scale(1 + 0.07 * Math.sin(v * Math.PI)));
  }

  private clearHighlight() {
    this.glowing = [];
    this.frames.clear();
    this.undim();
  }

  private undim() {
    this.dimmer.alpha = 0;
    this.cells.flat().forEach((s) => { if (s) s.tint = WHITE; });
  }

  /** Stage 2: COMBO banner with this combo's amount. */
  private async showBanner(c: Cascade) {
    this.comboText.text = `COMBO ${c.combo}`;
    this.amountText.text = money(c.amount);
    this.banner.visible = true;
    this.banner.alpha = 1;
    sfx.combo(c.combo);
    await this.tweens.to(340, (v) => this.banner.scale.set(0.2 + 0.8 * v), outBack);
    await this.tweens.wait(BANNER_MS - 340);
  }

  /** Stage 3: fruit is slashed, splatted and shattered, while characters burst at once. The frames stay lit until the cells are empty. */
  private async burst(cells: Cell[]) {
    fire(this.tweens.to(150, (v) => { this.banner.alpha = 1 - v; }).then(() => { this.banner.visible = false; }));
    if (!cells.some(({ col, row }) => isFruit(this.grid[col][row]))) fire(this.tweens.to(POP_MS, (v) => { this.frames.view.alpha = 1 - v; }));
    const pops: Promise<void>[] = [];
    const fruit: Promise<{ id: Fruit; x: number; y: number; splat: Container }>[] = [];
    cells.forEach(({ col, row }, i) => {
      const sym = this.cells[col][row]!;
      const id = this.grid[col][row];
      this.cells[col][row] = null;
      const x = cellX(col), y = cellY(row);
      if (!isFruit(id)) { pops.push(this.winFx.pop(sym, id, x, y)); return; }
      fruit.push(this.winFx.open(sym, id, x, y, col * 2 + row, i * 12).then((splat) => ({ id, x, y, splat })));
    });
    if (pops.length) sfx.burst();
    if (fruit.length) {
      fire(this.tweens.wait(80).then(() => { // as the blades come down
        sfx.slice();
        return this.tweens.wait(90).then(() => sfx.splat());
      }));
    }
    const shatter = Promise.all(fruit).then((opened) => {
      if (opened.length) sfx.crumble();
      this.glowing = [];
      this.undim();
      return Promise.all(opened.map(({ splat, id, x, y }) => this.winFx.shatter(splat, id, x, y)));
    });
    await Promise.all([shatter, ...pops]);
  }

  /** Stage 4 and 5: let gravity refill the cells. After a fruit burst the empty cells are held for a moment first. */
  private async drop(c: Cascade) {
    if (c.cells.some(({ col, row }) => isFruit(this.grid[col][row]))) {
      await this.tweens.to(300, (v) => { this.frames.view.alpha = Math.max(0, 1 - v * 1.6); });
    }
    this.clearHighlight();
    this.grid = c.next;

    const falls: Promise<void>[] = [];
    c.drops.forEach(({ moves, spawned }, col) => {
      const next: (Sprite | null)[] = Array(ROWS).fill(null);
      // one sound a reel, as its first symbol lands
      let landed = false;
      const onLand = () => {
        if (!landed) sfx.land(col);
        landed = true;
      };
      for (const { from, to } of moves) {
        const s = this.cells[col][from]!;
        next[to] = s;
        if (from !== to) falls.push(this.fall(s, cellY(to), (ROWS - 1 - to) * 45 + col * 22, onLand));
      }
      spawned.forEach((id, row) => {
        const s = this.makeSymbol(id);
        s.y = cellY(row - spawned.length);
        this.strips[col].addChild(s);
        next[row] = s;
        falls.push(this.fall(s, cellY(row), (ROWS - 1 - row) * 45 + col * 22, onLand));
      });
      this.cells[col] = next;
    });
    await Promise.all(falls);
  }

  private async fall(s: Sprite, y: number, delay: number, onLand: () => void) {
    const y0 = s.y, d = y - y0;
    const sx = s.scale.x, sy = s.scale.y;
    await this.tweens.to(Math.sqrt((2 * d) / GRAVITY), (v) => { s.y = y0 + d * v; }, inQuad, delay);
    onLand();
    await this.tweens.to(240, (v) => {
      const k = Math.sin(v * Math.PI * 2) * (1 - v);
      s.scale.set(sx * (1 + 0.05 * k), sy * (1 - 0.1 * k));
      s.y = y + 11 * k;
    });
    s.scale.set(sx, sy);
    s.y = y;
  }

  /** Set every character and tractor among these cells moving. Returns false if there are none. */
  private startDance(cells: Cell[]) {
    const dancers = cells.flatMap(({ col, row }) => {
      const id = this.grid[col][row];
      return isDancer(id) ? [{ id, symbol: this.cells[col][row]!, col, x: cellX(col), y: cellY(row) }] : [];
    });
    if (dancers.length) {
      fire(this.dance.start(dancers));
      sfx.dance(dancers.map((d) => d.id));
    }
    return dancers.length > 0;
  }

  /** One full combo. `onCombo` fires when the banner lands, so the WIN counter ticks with it. */
  async playCascade(c: Cascade, onCombo: () => void) {
    // Winning cells come from the payline evaluator, so every character on a winning line dances.
    const dancers = this.startDance(c.cells);
    if (dancers) sfx.win(false);
    await this.highlight(c.cells);
    if (dancers) await this.tweens.wait(DANCE_MS);
    onCombo();
    if (this.free.made?.side.cheer()) sfx.cheer();
    if (!dancers) sfx.win(false);
    await Promise.all([this.showBanner(c), dancers ? this.dance.stop(BANNER_MS - 160) : null]);
    await this.burst(c.cells);
    await this.drop(c);
  }

  setMeter(percent: number, animate = true) {
    const from = this.meterShown;
    const run = ++this.meterRun;
    this.meterGlow.alpha = 0;
    this.meterFill.alpha = this.meterText.alpha = 1;
    if (!animate || percent === from) { this.drawMeter(percent); return; }
    const rising = percent > from;
    if (!rising) sfx.meterEmpty();
    else {
      sfx.meterUp(percent);
      if (percent >= METER_FULL) sfx.meterFull();
    }
    fire(this.tweens.to(rising ? 600 : 500, (v) => {
      if (run !== this.meterRun) return;
      const dip = Math.sin(v * Math.PI);
      this.drawMeter(v === 1 ? percent : from + (percent - from) * outCubic(v));
      if (rising) this.meterGlow.alpha = dip; // blue flash
      else this.meterFill.alpha = this.meterText.alpha = 1 - 0.6 * dip; // fade while the bar drops
    }));
  }

  /** Float "+14%" up from the meter; double and triple wins are bigger and golden. */
  showMeterGain(percent: number, lines: number) {
    const run = ++this.meterGainRun;
    const t = this.meterGainText;
    t.text = `+${percent}%`;
    t.tint = lines > 1 ? 0xffd93b : 0x9fe4ff;
    t.visible = true;
    const size = Math.min(1 + 0.18 * (lines - 1), 1.5);
    if (lines > 1) this.particles.gold(1758, 800, 8 * Math.min(lines, 4));
    fire(this.tweens.to(1250, (v) => {
      if (run !== this.meterGainRun) return;
      const pop = v < 0.2 ? outBack(v / 0.2) : 1 + 0.07 * Math.sin((v - 0.2) * 24);
      t.scale.set(size * Math.max(0, pop));
      t.position.set(154, -30 - 58 * outCubic(v));
      t.alpha = Math.min(1, (1 - v) * 4);
      t.visible = v < 1;
    }));
  }

  // -- Free Spins and Treasure Run

  /** After everything asked for before (letting go of the same pictures, say). */
  private inTurn<T>(job: () => Promise<T>): Promise<T> {
    const done = this.pictures.then(job, job);
    this.pictures = done.catch(() => {});
    return done;
  }

  private loaded = new Set<Group>();
  private async unload(group: Group) {
    if (this.loaded.delete(group)) await unloadGroup(group);
  }

  private load(group: Group): Promise<Textures> {
    return this.inTurn(async () => {
      const tex = (await loadGroup(group)) as Textures;
      this.loaded.add(group);
      if (!this.tweens.stopped) for (const t of Object.values(tex)) this.app.renderer.texture.initSource(t.source);
      return tex;
    });
  }

  /** Gets the Free Spins ready (call it as soon as they're known; the screens wait for it). */
  prepareFree() {
    this.free.shown ??= this.load('free').then((tex) => {
      if (this.tweens.stopped) return new Promise(() => {}); // the player left
      const side = new SideShow(tex, this.tweens);
      const screen = new FreeSpinScreen(tex, this.tweens, this.particles.glow);
      this.sideLayer.addChild(side.view);
      this.overlay.addChild(screen.view);
      this.free.made = { side, screen };
      this.coverOverlay();
      return this.free.made;
    });
    return this.free.shown;
  }

  private releaseFree() {
    const made = this.free.made;
    if (!made) return;
    this.free = { shown: null, made: null };
    made.side.view.destroy({ children: true });
    made.screen.view.destroy({ children: true });
    fire(this.inTurn(() => this.unload('free')));
  }

  /** The same for Treasure Run. */
  prepareRun() {
    this.run.shown ??= this.load('run').then((tex) => {
      if (this.tweens.stopped) return new Promise(() => {});
      const run = new TreasureRun(tex, this.tweens, this.app.renderer);
      this.overlay.addChild(run.view);
      this.run.made = run;
      this.coverOverlay();
      return run;
    });
    return this.run.shown;
  }

  private releaseRun() {
    const run = this.run.made;
    if (!run) return;
    this.run = { shown: null, made: null };
    run.destroy();
    fire(this.inTurn(() => this.unload('run')));
  }

  /** Show how many free spins are left on the sign, or null to clear the stage. */
  setFreeSpins(left: number | null) {
    const side = this.free.made?.side;
    if (side && left !== null) sfx.spinsLeft();
    if (side) fire(left === null ? side.hide().then(() => this.releaseFree()) : side.show(left));
  }

  /** Frame the three tractors with their engines running, burst them, then bring up the TREASURE RUN title
   * over the reels. Resolves once the player starts it. */
  async announceBonus(cells: Cell[], auto: () => boolean) {
    const loading = this.prepareRun();
    sfx.bonus();
    this.startDance(cells);
    await this.highlight(cells);
    await this.tweens.wait(DANCE_MS);
    await this.dance.stop(0);
    await this.burst(cells);
    this.frames.clear();
    const run = await loading;
    await run.showTitle();
    await run.waitForStart(auto);
  }

  startBonusNow() { this.run.made?.startNow(); }

  async playBonus(bonus: Bonus, auto: () => boolean, settle: (picks: number[]) => Promise<number>) {
    fire(this.tweens.wait(600).then(() => this.refill())); // the farm track hides the board by then
    await this.run.made!.play(bonus, auto, settle);
    this.clearHighlight();
  }

  /** Put the burst tractors back, so the board is whole when the bonus ends. */
  private refill() {
    this.cells.forEach((column, col) => column.forEach((s, row) => {
      if (s) return;
      const fresh = this.makeSymbol(this.grid[col][row]);
      fresh.y = cellY(row);
      this.strips[col].addChild(fresh);
      column[row] = fresh;
    }));
  }

  async hideBonus() {
    await this.run.made?.hide();
    this.releaseRun();
  }

  async freeSpinIntro() {
    const { screen } = await this.prepareFree();
    sfx.feature();
    sfx.cast();
    await screen.intro();
  }
  async freeSpinOutro(total: number) {
    sfx.total();
    await this.free.made?.screen.outro(total);
  }

  private async destroy() {
    this.app.renderer.off('resize', this.layout);
    this.app.ticker.remove(this.tick);
    this.tweens.destroy();
    sfx.quiet();
    await this.pictures; // a round's pictures still on their way
    this.releaseRun();
    this.releaseFree();
    this.frames.destroy();
    this.app.destroy({ removeView: true }, { children: true });
    this.winFx.destroy();
    this.dance.destroy();
    this.particles.destroy();
    await this.pictures;
    await this.unload('run');
    await this.unload('free');
    this.blurred.forEach((t) => t.destroy(true));
  }
}
