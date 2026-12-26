// The presentation layer. It never decides an outcome and never calculates a win: it asks the
// host for a SpinOutcome (options.requestSpin) or is handed one (presentOutcome), then animates
// the reels onto that grid and shows the wins and total exactly as given.
import { Application, CanvasSource, Container, Rectangle, Sprite, type Text, Texture } from 'pixi.js';
import { AssetStore } from './loader';
import { DESIGN, GAME, THEME } from './config';
import { LINES, SAFE_LOSS, SYMBOLS, SYMBOL_IDS, WILD, type Grid, type LineWin } from '../math';
import type { Controls, GameEvent, GameHandle, GameOptions, GameStats, SpinOutcome } from './types';
import { sfx } from './audio';
import { Ambience } from './Ambience';
import { CardBox } from './CardBox';
import { MAROON_TEXT, VerticalBanner } from './Decor';
import { BG, px, py, VIEW_H } from './layout';
import { validateOutcome } from './outcome';
import { Panels, type PanelHost } from './Panels';
import { Reels } from './Reels';
import { Tweens, type TweenHandle } from './tween';
import { DEFAULT_FONT, defaultFormat, glowCanvas, label } from './ui';
import { BIG_HOLD, WinFx } from './WinFx';

type Phase = 'loading' | 'idle' | 'spinning' | 'destroyed';

export class SlotGame implements GameHandle, PanelHost {
  private readonly opts: GameOptions;
  private readonly bets: number[];
  private readonly font: string[];
  private readonly title: string;
  private readonly tweens = new Tweens();
  private readonly wrapper: HTMLDivElement;
  private readonly cleanup: (() => void)[] = [];

  private app: Application | null = null;
  private store: AssetStore | null = null;
  private glow: Texture | null = null;
  private ambience!: Ambience;
  private phase: Phase = 'loading';
  private betIndex: number;
  private enabled = true;
  private auto = false;
  turbo: boolean;
  private grid: Grid;
  private resolution: 1 | 2 = 1;

  // scene
  private backdrop!: Sprite;
  /** Stretched edge pixels of the background: fill the screen outside the design area. */
  private skin!: { left: Sprite; right: Sprite; top: Sprite; topLeft: Sprite; topRight: Sprite };
  private skinTextures: Texture[] = [];
  private root!: Container;
  private reels!: Reels;
  private panels!: Panels;
  private fx!: WinFx;
  private message!: Text;
  /** The latest balance reported by the host (options.balance, setBalance, outcome.balance); null if unknown. */
  private balance: number | null = null;
  /** What the control bar shows right now (without a win until it is shown). */
  private shownBalance: number | null = null;
  /** The win the control bar shows. */
  private shownWin = 0;
  /** The controls as last reported (onControls). */
  private reported = '';
  private bottomInset = 0;
  private winCycle: TweenHandle | null = null;
  private autoTimer: TweenHandle | null = null;
  /** Runs while a win is being shown. */
  private countUp: TweenHandle | null = null;
  private countDone: (() => void) | null = null;
  /** Increments every round, so a round that was cut short cannot act after the next one began. */
  private round = 0;

  constructor(container: HTMLElement, options: GameOptions) {
    if (!(container instanceof HTMLElement)) throw new Error('start(): container must be an HTMLElement');
    this.opts = options;
    this.bets = [...options.bets];
    if (!this.bets.length || this.bets.some((b) => !(b > 0))) throw new Error('start(): options.bets must be positive numbers');
    this.betIndex = Math.max(0, this.bets.indexOf(options.initialBet ?? this.bets[0]!));
    if (options.balance !== undefined) this.balance = this.shownBalance = checkBalance(options.balance);
    const f = options.fontFamily;
    this.font = f ? (Array.isArray(f) ? f : [f]) : DEFAULT_FONT;
    this.title = options.title ?? GAME.title;
    this.turbo = options.turbo ?? false;
    this.grid = validateOutcome({ grid: options.initialGrid ?? SAFE_LOSS, bet: 1, wins: [], totalWin: 0 }).grid;

    // Everything lives inside this wrapper, styled inline: no global CSS, no page-level changes.
    this.wrapper = document.createElement('div');
    this.wrapper.tabIndex = 0;
    this.wrapper.setAttribute('role', 'application');
    this.wrapper.setAttribute('aria-label', this.title);
    Object.assign(this.wrapper.style, {
      position: 'relative', width: '100%', height: '100%', overflow: 'hidden', outline: 'none',
      touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', webkitTapHighlightColor: 'transparent',
    });
    (this.wrapper.style as unknown as Record<string, string>).webkitTouchCallout = 'none';
    container.appendChild(this.wrapper);
  }

  // ---------- public API ----------

  get bet(): number { return this.bets[this.betIndex]!; }

  async init(): Promise<void> {
    const coarse = matchMedia('(pointer: coarse)').matches;
    const dpr = Math.min(window.devicePixelRatio || 1, this.opts.maxPixelRatio ?? 2);
    const { w, h } = this.size();
    this.resolution = this.pickTextureResolution(w, h, dpr);

    const app = new Application();
    await app.init({
      width: w,
      height: h,
      resolution: dpr,
      autoDensity: true,
      antialias: !coarse, // MSAA costs memory and fill rate on phones; art is pre-smoothed
      background: THEME.night,
      preference: 'webgl',
      powerPreference: 'low-power',
    });
    if (this.isDestroyed) {
      app.destroy({ removeView: true }, { children: true, texture: true, textureSource: true });
      return;
    }
    this.app = app;
    this.opts.onRenderer?.(app);
    Object.assign(app.canvas.style, { display: 'block', width: '100%', height: '100%' });
    this.wrapper.appendChild(app.canvas);

    this.store = new AssetStore({
      assetPath: this.opts.assetPath,
      resolution: this.resolution,
      mipmaps: false,
      title: this.title,
    });
    await this.store.load('core');
    if (this.isDestroyed) return;

    this.glow = new Texture({ source: new CanvasSource({ resource: glowCanvas(), resolution: 1 }) });
    this.build(coarse);
    this.layout();
    app.ticker.add((t) => {
      const dt = Math.min(t.deltaMS / 1000, 0.1); // a long pause (background tab) must not jump animations
      this.tweens.update(dt);
      this.reels.update(dt);
      this.ambience.update(dt);
    });
    this.listen();
    this.phase = 'idle';
    this.refresh();
    this.say('');
    this.emit({ type: 'ready', missingAssets: this.store.missing });

    // Deferred art (spin blur, coins) after the first frame; the still art stands in meanwhile.
    void this.store.load('deferred').then(() => { if (!this.isDestroyed) this.reels.refresh(); });
  }

  async spin(): Promise<void> {
    if (this.phase !== 'idle' || !this.enabled) return;
    this.beginRound();
    this.emit({ type: 'spinStart', bet: this.bet });
    let outcome: SpinOutcome;
    try {
      outcome = await this.opts.requestSpin({ bet: this.bet });
    } catch (error) {
      if (this.isDestroyed) return;
      this.emit({ type: 'error', stage: 'request', error });
      return this.abortRound(error instanceof Error && error.message ? error.message : 'Spin unavailable. Please try again.');
    }
    if (this.isDestroyed) return;
    try {
      outcome = validateOutcome(outcome);
    } catch (error) {
      this.emit({ type: 'error', stage: 'outcome', error });
      return this.abortRound('This round could not be displayed.');
    }
    await this.finishRound(outcome);
  }

  async presentOutcome(outcome: SpinOutcome): Promise<void> {
    if (this.phase !== 'idle') throw new Error('presentOutcome(): a round is already on screen');
    const valid = validateOutcome(outcome);
    this.beginRound();
    await this.finishRound(valid);
  }

  setBet(bet: number): void {
    const i = this.bets.indexOf(bet);
    if (i < 0) throw new Error(`setBet(): ${bet} is not one of the configured bets`);
    this.click();
    this.changeBet(i - this.betIndex);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.stopAutoPlay();
    this.refresh();
  }

  /** Reports the player's current available balance (the host owns it). Shown at once. */
  setBalance(balance: number): void {
    this.balance = checkBalance(balance);
    this.shownBalance = this.balance;
    this.report();
  }

  openInfo(): void {
    if (this.phase !== 'loading' && this.phase !== 'destroyed') this.panels.info();
  }

  setTurbo(turbo: boolean): void {
    this.turbo = turbo;
    this.click();
    this.report();
  }

  toggleAutoPlay(): void {
    this.click();
    if (this.auto) this.stopAutoPlay();
    else this.startAutoPlay();
  }

  quickStop(): void {
    if (this.phase === 'spinning') this.reels.slam();
  }

  setBottomInset(height: number): void {
    this.bottomInset = height;
    if (this.root) this.layout();
  }

  stopAutoPlay(): void {
    this.autoTimer?.kill();
    if (!this.auto) return;
    this.auto = false;
    this.emit({ type: 'autoPlay', on: false });
    this.refresh();
  }

  getStats(): GameStats {
    const r = this.app?.renderer;
    return {
      textureBytes: (this.store?.estimateBytes() ?? 0) + 128 * 128 * 4,
      canvasBytes: r ? r.width * r.height * r.resolution ** 2 * 4 * 3 : 0, // front, back and depth/stencil
      textureResolution: this.resolution,
      missingAssets: this.store?.missing ?? [],
    };
  }

  destroy(): void {
    if (this.phase === 'destroyed') return;
    this.phase = 'destroyed';
    this.tweens.clear();
    this.cleanup.splice(0).forEach((fn) => fn());
    // Textures are owned here (not by Pixi's global cache): free them while the renderer is still
    // alive so their GPU memory is released, then destroy the scene, renderer and WebGL context.
    this.store?.destroy();
    this.store = null;
    this.glow?.destroy(true);
    this.glow = null;
    this.skinTextures.splice(0).forEach((t) => t.destroy(false)); // views of the backdrop, which the store frees
    this.app?.destroy({ removeView: true }, { children: true, texture: false, textureSource: false });
    this.app = null;
    sfx.quiet();
    this.wrapper.remove();
  }

  // ---------- PanelHost ----------

  click(): void { sfx.click(); }

  /** Shows pay line `index` (0-based) on the reels, e.g. picked on the LINES screen. */
  showLine(index: number): void {
    const rows = LINES[index];
    if (!rows || this.phase !== 'idle') return;
    this.endWin();
    this.reels.showLine(index + 1, rows);
    this.say(`Line ${index + 1}`);
  }
  format = (n: number): string => (this.opts.formatAmount ?? defaultFormat)(n);

  // ---------- scene ----------

  private build(lowPower: boolean): void {
    const app = this.app!;
    const store = this.store!;
    const tw = this.tweens;
    const art = store.get('backdrop');
    // The artwork above its painted control bar, at the design size inside the scaled root: the reels
    // are positioned in the same space, so they stay locked to the painted frame.
    this.root = new Container();
    app.stage.addChild(this.root);

    // Outside the design area (any screen that is not 16:9), the background's own outermost pixels
    // are stretched to the screen edge. The art fades to a plain gradient at its edges, so this is
    // seamless and never repeats the lanterns or title.
    const bw = art.source.width;
    const bh = Math.round((art.source.height * VIEW_H) / DESIGN.h);
    const view = (x: number, y: number, w: number, h: number) => {
      const t = new Texture({ source: art.source, frame: new Rectangle(x, y, w, h) });
      this.skinTextures.push(t);
      return new Sprite(t);
    };
    this.backdrop = view(0, 0, bw, bh);
    this.backdrop.setSize(DESIGN.w, VIEW_H);
    this.skin = {
      left: view(0, 0, 1, bh),
      right: view(bw - 1, 0, 1, bh),
      top: view(0, 0, bw, 1),
      topLeft: view(0, 0, 1, 1),
      topRight: view(bw - 1, 0, 1, 1),
    };
    const { left, right, top, topLeft, topRight } = this.skin;
    this.root.addChild(left, right, top, topLeft, topRight, this.backdrop);
    // An upright text plaque over each chain ornament beside the reels (mirrored).
    for (const side of [0, 1]) {
      const mx = (x: number) => (side ? 1 - x : x);
      const banner = new VerticalBanner(GAME.sideText, px(BG.sideText.w), py(BG.sideText.h), MAROON_TEXT);
      banner.position.set(px(mx(BG.sideText.x)), py(BG.sideText.y));
      this.root.addChild(banner);
    }
    // Glowing lanterns and drifting gold sparkles, over the art and behind the reels.
    this.ambience = new Ambience(this.glow!, lowPower);
    this.root.addChild(this.ambience);

    const fillers = SYMBOL_IDS.filter((id) => id !== WILD);
    this.reels = new Reels(this.grid, store, tw, WILD, fillers, this.font);
    const title = new Sprite(store.get('title'));
    title.anchor.set(0.5);
    title.position.set(px(BG.title.x), py(BG.title.y));
    const fit = Math.min(px(BG.title.w * 2.6) / title.texture.width, py(BG.title.h * 1.6) / title.texture.height);
    title.scale.set(Math.min(1, fit));
    // The four animal cards, hanging from the right-hand lantern cord.
    const cards = new CardBox(store, px(BG.cardBox.w), py(BG.cardBox.h), this.font);
    cards.position.set(px(BG.cardBox.x - BG.cardBox.w / 2), py(BG.cardBox.y));
    this.root.addChild(this.reels, title, cards);
    this.message = label('', 18, THEME.text, this.font);
    this.message.position.set(px(BG.message.x), py(BG.message.y));
    this.root.addChild(this.message);

    this.fx = new WinFx(store, tw, this.glow!, this.font, this.format, lowPower);
    this.panels = new Panels(this, store, tw, this.font);
    this.panels.onToggle = () => this.report();
    this.root.addChild(this.fx, this.panels);
  }

  private listen(): void {
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void, opt?: AddEventListenerOptions) => {
      el.addEventListener(type, fn, opt);
      this.cleanup.push(() => el.removeEventListener(type, fn, opt));
    };
    on(this.wrapper, 'keydown', (e) => {
      if (e.code === 'Escape') this.panels.close();
      if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat && !this.panels.isOpen) {
        e.preventDefault();
        this.pressSpin();
      }
    });
    const onVisibility = () => {
      if (!document.hidden) return;
      this.stopAutoPlay();
    };
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanup.push(() => document.removeEventListener('visibilitychange', onVisibility));

    const observer = new ResizeObserver(() => {
      if (!this.app) return;
      const { w, h } = this.size();
      this.app.renderer.resize(w, h);
      this.layout();
    });
    observer.observe(this.wrapper);
    this.cleanup.push(() => observer.disconnect());
  }

  private size(): { w: number; h: number } {
    return { w: Math.max(1, this.wrapper.clientWidth), h: Math.max(1, this.wrapper.clientHeight) };
  }

  /** Scales the design (and the background with it) to fit between the jackpot bar and the control bar. */
  private layout(): void {
    const { width: w, height: h } = this.app!.screen;
    const top0 = w * (this.opts.topInset ?? 0);
    const free = Math.max(1, h - top0 - this.bottomInset);
    const s = Math.min(w / DESIGN.w, free / VIEW_H);
    const x = (w - DESIGN.w * s) / 2;
    const y = h - this.bottomInset - VIEW_H * s; // on the control bar; any extra height goes above
    this.root.scale.set(s);
    this.root.position.set(x, y);

    // The visible area in design units (a little extra so no hairline gap shows at the edges).
    const l = -x / s - 2;
    const t = -y / s - 2;
    const r = (w - x) / s + 2;
    const { left, right, top, topLeft, topRight } = this.skin;
    left.position.set(l, 0);
    left.setSize(Math.max(0, -l) + 1, VIEW_H);
    right.position.set(DESIGN.w - 1, 0);
    right.setSize(Math.max(0, r - DESIGN.w) + 1, VIEW_H);
    top.position.set(0, t);
    top.setSize(DESIGN.w, Math.max(0, -t) + 1);
    topLeft.position.set(l, t);
    topLeft.setSize(Math.max(0, -l) + 1, Math.max(0, -t) + 1);
    topRight.position.set(DESIGN.w - 1, t);
    topRight.setSize(Math.max(0, r - DESIGN.w) + 1, Math.max(0, -t) + 1);
    // the paytable also covers the control bar's place (the bar is hidden meanwhile)
    this.panels.fit((w / 2 - x) / s, ((top0 + h) / 2 - y) / s, w / s, (h - top0) / s);
  }

  /** @1x art when the design is shown at about its own size or smaller (most phones), else @2x. */
  private pickTextureResolution(w: number, h: number, dpr: number): 1 | 2 {
    const choice = this.opts.textureResolution ?? 'auto';
    if (choice !== 'auto') return choice;
    const long = Math.max(w, h);
    const short = Math.min(w, h);
    const fit = Math.min(long / DESIGN.w, short / DESIGN.h) * dpr;
    return fit > 1.25 ? 2 : 1;
  }

  // ---------- controls ----------

  private refresh(): void {
    if (this.phase === 'loading' || this.phase === 'destroyed') return;
    this.report();
  }

  /** Tells the control bar what to show, if anything of it changed. */
  private report(): void {
    if (this.phase === 'loading' || this.phase === 'destroyed') return;
    const controls: Controls = {
      bet: this.bet,
      balance: this.shownBalance ?? 0,
      win: this.shownWin,
      spinning: this.phase === 'spinning',
      auto: this.auto,
      turbo: this.turbo,
      panelOpen: this.panels.isOpen,
    };
    const key = JSON.stringify(controls);
    if (key === this.reported) return;
    this.reported = key;
    this.opts.onControls(controls);
  }

  private say(text: string): void {
    this.message.text = text;
  }

  private changeBet(step: number): void {
    const next = Math.min(this.bets.length - 1, Math.max(0, this.betIndex + step));
    if (next === this.betIndex || this.phase === 'spinning') return;
    this.betIndex = next;
    this.endWin();
    this.refresh();
    this.emit({ type: 'betChange', bet: this.bet });
  }

  private pressSpin(): void {
    if (this.auto) this.stopAutoPlay();
    else if (this.phase === 'spinning') this.reels.slam();
    else void this.spin();
  }

  private startAutoPlay(): void {
    if (this.auto || !this.enabled) return;
    this.auto = true;
    this.emit({ type: 'autoPlay', on: true });
    this.refresh();
    if (this.phase === 'idle') void this.spin();
  }

  // ---------- a round ----------

  private beginRound(): void {
    this.autoTimer?.kill();
    this.panels.close();
    this.endWin();
    this.round++;
    this.phase = 'spinning';
    this.shownWin = 0;
    this.say('Good luck!');
    this.refresh();
    sfx.spin();
    this.reels.start(this.turbo);
  }

  private async abortRound(message: string): Promise<void> {
    sfx.error();
    await this.reels.land(this.grid); // back onto the grid that was showing
    if (this.isDestroyed) return;
    this.phase = 'idle';
    this.stopAutoPlay();
    this.say(message);
    this.refresh();
  }

  private async finishRound(outcome: SpinOutcome): Promise<void> {
    await this.reels.land(outcome.grid);
    if (this.isDestroyed) return;
    const round = this.round;
    this.grid = outcome.grid;
    this.phase = 'idle';
    if (outcome.balance !== undefined) {
      // The server's balance after the round. Until the win has counted in, show it without the win.
      this.balance = outcome.balance;
      this.shownBalance = outcome.balance - outcome.totalWin;
    }
    this.refresh();
    this.emit({ type: 'reelsStopped', outcome });
    let pause = 0.35;
    if (outcome.totalWin > 0) {
      const level = this.bigLevel(outcome.totalWin / outcome.bet);
      pause = level >= 0 ? BIG_HOLD[level]! : 1.6;
      await this.showWin(outcome, level, outcome.balance !== undefined);
      if (this.isDestroyed) return;
    } else {
      this.say(this.auto ? 'Auto play' : '');
    }
    this.emit({ type: 'roundComplete', outcome });
    if (round !== this.round) return; // a new round started while this one's win was showing
    if (this.auto && this.enabled) this.autoTimer = this.tweens.after(pause, () => { if (this.auto) void this.spin(); });
  }

  private bigLevel(ratio: number): number {
    const [big, sup, mega] = GAME.bigWinAt;
    return ratio >= mega ? 2 : ratio >= sup ? 1 : ratio >= big ? 0 : -1;
  }

  /** Shows the server's wins: highlights, per-line messages, and the total.
   * `settled`: the outcome carries the host's new balance, so the balance shown takes the win in. */
  private showWin(outcome: SpinOutcome, level: number, settled: boolean): Promise<void> {
    const { wins, totalWin, bet } = outcome;
    const tier = level >= 0 ? 2 : totalWin >= bet * 3 ? 1 : 0;
    sfx.win(tier);
    this.reels.showWins(wins);
    this.fx.burst(DESIGN.w / 2, VIEW_H, tier); // coins rise from the control bar's WIN
    if (level >= 0) this.fx.big(level, totalWin);

    const lineText = (w: LineWin) => this.lineText(w);
    this.say(wins.length === 1 ? lineText(wins[0]!) : `You win ${this.format(totalWin)}!`);
    if (wins.length > 1) {
      let i = 0;
      this.winCycle = this.tweens.every(1.5, () => {
        const w = wins[i++ % wins.length]!;
        this.say(lineText(w));
      });
    }

    this.shownWin = totalWin;
    if (settled) this.shownBalance = this.balance; // the control bar counts it up
    this.report();
    // Resolves once the win has been on screen a while, or straight away if endWin() cuts it short.
    return new Promise((resolve) => {
      this.countDone = () => {
        this.countDone = null;
        this.countUp = null;
        resolve();
      };
      this.countUp = this.tweens.after(level >= 0 ? 1.6 + level * 0.6 : [0.7, 1.2, 2][tier]!, () => this.countDone?.());
    });
  }

  private lineText(w: LineWin): string {
    const { name } = SYMBOLS[w.symbol];
    return `Line ${w.line}: ${w.count} x ${name} pays ${this.format(w.amount)}`;
  }

  private endWin(): void {
    this.winCycle?.kill();
    this.winCycle = null;
    this.countUp?.kill();
    this.countDone?.();
    this.reels.clearWins();
    this.fx.clear();
  }

  private emit(event: GameEvent): void {
    try {
      this.opts.onEvent?.(event);
    } catch (e) {
      console.error('onEvent handler threw', e);
    }
  }

  private get isDestroyed(): boolean {
    return this.phase === 'destroyed';
  }
}

function checkBalance(balance: unknown): number {
  if (typeof balance !== 'number' || !Number.isFinite(balance)) throw new Error(`balance must be a finite number, got ${String(balance)}`);
  return balance;
}

