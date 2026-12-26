import './hot7.css';
import { sfx } from './audio';
import { loadPictures, type Pictures } from './assets';
import { buyDialog, type Dialog } from './dialogs';
import { Counter, Pacer, cents, h, money } from './dom';
import { Effects } from './Effects';
import { FEATURE_STAGE, FeatureView } from './FeatureView';
import { STAGE, Stage } from './Stage';
import { BASE_REEL_COUNTS, BUY_PRICE_X, FEATURES, SAFE_LOSS, TRIGGER_COUNT, buildStrips, featureCells, type Cell, type FeatureRound, type FeatureType, type Grid, type LineWin } from '../math';

/** A round's result, decided and paid by the server. The game only shows it. */
export interface SpinOutcome {
  /** null: a bought feature (the reels don't spin). */
  grid: Grid | null;
  wins: LineWin[];
  lineWin: number;
  /** The feature symbols that started the feature. */
  trigger: Cell[] | null;
  feature: FeatureRound | null;
  totalWin: number;
  /** The player's balance after the round. */
  balance: number;
}

export interface SpinRequest {
  bet: number;
  /** What the round costs. */
  cost: number;
  /** The feature bought, null: a spin. */
  buy: FeatureType | null;
}

/** Everything the site's control bar shows. */
export interface Controls {
  bet: number;
  /** The balance to show: without a win until it has been shown. */
  balance: number;
  win: number;
  spinning: boolean;
  auto: boolean;
  turbo: boolean;
  /** Something covers the game (the Fire Reels, the info screen): no control bar. */
  covered: boolean;
}

export type GameEvent = { type: 'roundStart' } | { type: 'roundComplete' } | { type: 'error'; error: unknown };

export interface GameOptions {
  bets: number[];
  initialBet: number;
  balance: number;
  /** Asks the server for a round. Reject to refuse it: the reels go back and the error's message is shown. */
  requestSpin: (request: SpinRequest) => Promise<SpinOutcome>;
  onControls: (controls: Controls) => void;
  onEvent: (event: GameEvent) => void;
  /** Kept free at the top (the site's jackpot bar), as a share of the width. */
  topInset: number;
  /** Aborting removes the game, even one still loading. */
  signal: AbortSignal;
}

// Winning lines: all together first, then one at a time.
const OVERVIEW_MS = { normal: 1800, turbo: 900 };
const LINE_MS = { normal: 1200, turbo: 600 };
const FEATURE_MESSAGE_MS = 2500;
// Reel 1 stops FIRST_STOP_MS after the start (or when the server has answered) and the others STOP_GAP_MS
// apart. A reel in suspense stops SUSPENSE_MS after the one before it, braking for the last BRAKE_MS.
const FIRST_STOP_MS = { normal: 700, turbo: 260 };
const STOP_GAP_MS = { normal: 400, turbo: 60 };
const SUSPENSE_MS = { normal: 2600, turbo: 600 };
const BRAKE_MS = { normal: 500, turbo: 200 };
const AUTO_GAP_MS = { normal: 600, turbo: 250 };
/** A round paying this many bets on the lines gets the banner. */
const BIG_WIN_X = 10;
const MEGA_WIN_X = 25;
/** The control bar's numbers are updated this often while they run. */
const COUNT_STEP_MS = 50;
/** Lower than this is a phone: dialogs are packed closer. */
const SMALL_HEIGHT = 480;

/** Loads the game and puts it in `host`. */
export async function startHot7(host: HTMLElement, options: GameOptions): Promise<Hot7Client> {
  const pictures = await loadPictures();
  if (options.signal.aborted) throw new Error('Left the game');
  const game = new Hot7Client(host, options, pictures);
  options.signal.addEventListener('abort', () => game.destroy(), { once: true });
  return game;
}

/** Connects the player's input, the server's results and the screen. */
export class Hot7Client {
  private readonly root = h('div.hot7', { tabindex: 0, 'aria-label': 'Hot 7' });
  private readonly pacer = new Pacer();
  private readonly effects: Effects;
  private readonly stage: Stage;
  private readonly feature: FeatureView;
  private readonly bigWin = h('div.big-win');
  private readonly bigWinAmount = h('b');
  private readonly bigWinCounter = new Counter((v) => (this.bigWinAmount.textContent = money(v)));
  private readonly winCounter: Counter;
  private readonly observer: ResizeObserver;

  private bet: number;
  /** The player's real balance, as far as the game knows. */
  private balance: number;
  /** What the control bar shows. */
  private shown: { balance: number; win: number };
  private busy = false;
  private auto = false;
  private turbo = false;
  private hurried = false;
  private bannerUp = false;
  private spinNext = false;
  private featureOpen = false;
  private dialog: Dialog | null = null;
  private infoOpen = false;
  private cycle = 0;
  private autoTimer = 0;
  private bottomInset = 0;
  private lastCount = 0;
  private destroyed = false;

  constructor(
    private readonly host: HTMLElement,
    private readonly options: GameOptions,
    pictures: Pictures
  ) {
    this.bet = options.initialBet;
    this.balance = options.balance;
    this.shown = { balance: options.balance, win: 0 };
    this.effects = new Effects(pictures);
    this.stage = new Stage(pictures, SAFE_LOSS);
    this.stage.reels.setFiller(buildStrips(BASE_REEL_COUNTS));
    this.feature = new FeatureView(pictures, this.pacer, this.effects);
    this.stage.el.append(this.bigWin);
    this.root.append(h('div.bg'), this.effects.back, this.stage.el, this.feature.el, this.effects.front);
    // win and balance run up together: the balance is what it was, plus the win so far
    let base = 0;
    this.winCounter = new Counter((win, last) => {
      if (win === 0) base = this.shown.balance;
      const now = performance.now();
      this.shown = { win, balance: cents(base + win) };
      if (!last && now - this.lastCount < COUNT_STEP_MS) return;
      this.lastCount = now;
      this.report();
    });
    this.host.append(this.root);
    this.observer = new ResizeObserver(() => this.fit());
    this.observer.observe(host);
    this.fit();
    this.effects.start();
    this.stage.setBet(this.bet);
    this.bind();
    this.report();
  }

  // --- The control bar ----------------------------------------------------------------------------------

  private report(): void {
    if (this.destroyed) return;
    this.options.onControls({ bet: this.bet, ...this.shown, spinning: this.busy, auto: this.auto, turbo: this.turbo, covered: this.featureOpen || this.dialog !== null });
  }

  /** SPIN: starts a round. */
  spin(): void {
    if (this.busy || this.auto || this.dialog) return;
    void this.play(null);
  }

  /** SPIN tapped during a round: shows the rest of it at once. */
  quickStop(): void {
    if (this.auto) this.stopAuto();
    if (!this.busy) return;
    // dismissing the big win banner goes straight on to the next spin
    if (this.bannerUp) this.spinNext = true;
    this.hurry();
  }

  setBet(bet: number): void {
    if (this.busy || this.auto || this.dialog || !this.options.bets.includes(bet) || bet === this.bet) return;
    sfx.click();
    this.bet = bet;
    this.clearWins();
    this.stage.setBet(bet);
    this.message(`Bet ${money(bet)}`);
    this.report();
  }

  setTurbo(on: boolean): void {
    sfx.click();
    this.turbo = on;
    this.report();
  }

  toggleAuto(): void {
    sfx.click();
    if (this.auto) {
      this.stopAuto();
      return;
    }
    if (this.dialog) return;
    this.auto = true;
    this.lock();
    if (!this.busy) void this.play(null);
  }

  private stopAuto(): void {
    if (!this.auto) return;
    this.auto = false;
    window.clearTimeout(this.autoTimer);
    this.lock();
  }

  /** The balance changed outside a round, or the round was refused. */
  setBalance(balance: number): void {
    const known = balance === this.balance;
    this.balance = balance;
    if (this.winCounter.running) {
      if (known) return; // it is still running up to this
      this.winCounter.stop();
    }
    this.shown = { ...this.shown, balance };
    this.report();
  }

  /** The info screen (InfoScreen.tsx) opens: autoplay stops and nothing can be played until it closes.
   * False: not now. */
  openInfo(): boolean {
    if (this.dialog || this.featureOpen) return false;
    this.stopAuto();
    this.infoOpen = true;
    return true;
  }

  closeInfo(): void {
    this.infoOpen = false;
    this.root.focus({ preventScroll: true });
  }

  private openBuy(): void {
    if (this.busy || this.auto || this.dialog || this.infoOpen) return;
    sfx.click();
    this.open(buyDialog(this.bet, this.balance, () => this.closed(), (type) => void this.play(type)));
  }

  private open(dialog: Dialog): void {
    this.dialog = dialog;
    dialog.el.style.paddingTop = `${this.topInset + 6}px`;
    this.root.append(dialog.el);
    dialog.el.querySelector<HTMLElement>('.close')?.focus({ preventScroll: true });
    this.report();
  }

  private closed(): void {
    this.dialog = null;
    this.root.focus({ preventScroll: true });
    this.report();
  }

  /** Height kept free at the bottom for the control bar, in the host's pixels. */
  setBottomInset(height: number): void {
    this.bottomInset = height;
    this.fit();
  }

  // --- Layout and input ---------------------------------------------------------------------------------

  private get topInset(): number {
    return this.options.topInset * this.host.clientWidth;
  }

  private fit(): void {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height || this.destroyed) return;
    const pixels = Math.min(2, window.devicePixelRatio || 1);
    const place = (el: HTMLElement, size: { width: number; height: number }, bottom: number): number => {
      const free = height - this.topInset - bottom;
      const scale = Math.min(width / size.width, free / size.height);
      el.style.transform = `translate(${(width - size.width * scale) / 2}px,${this.topInset + (free - size.height * scale) / 2}px) scale(${scale})`;
      return scale * pixels;
    };
    this.stage.reels.setPixelScale(place(this.stage.el, STAGE, this.bottomInset));
    this.feature.reels.setPixelScale(place(this.feature.stage, FEATURE_STAGE, 0));
    this.effects.resize(width, height);
    this.root.classList.toggle('small', height < SMALL_HEIGHT);
  }

  private bind(): void {
    this.stage.lever.onPull = () => this.spin();
    this.stage.buy.addEventListener('click', () => this.openBuy());
    this.feature.el.addEventListener('click', () => this.hurry());
    this.root.addEventListener('keydown', (e) => {
      if (e.code !== 'Space' || e.repeat || this.dialog || this.infoOpen || (e.target as Element).closest('button')) return;
      e.preventDefault();
      if (this.busy) this.quickStop();
      else this.spin();
    });
  }

  private lock(): void {
    this.stage.buy.disabled = this.busy || this.auto;
    this.stage.el.classList.toggle('busy', this.busy);
    this.report();
  }

  private message(text: string): void {
    this.stage.message.textContent = text;
  }

  private ms(times: { normal: number; turbo: number }): number {
    return this.turbo ? times.turbo : times.normal;
  }

  private hurry(): void {
    this.hurried = true;
    this.endSuspense();
    this.stage.reels.stopNow();
    this.feature.stopNow();
    this.pacer.skip();
  }

  private clearWins(): void {
    window.clearTimeout(this.cycle);
    this.stage.reels.clearMarks();
    this.stage.lightMeter(null);
  }

  // --- A round --------------------------------------------------------------------------------------------

  private async play(buy: FeatureType | null): Promise<void> {
    if (this.busy || this.destroyed) return;
    const cost = buy ? cents(BUY_PRICE_X[buy] * this.bet) : this.bet;
    if (this.balance < cost - 1e-6) {
      this.stopAuto();
      this.message('Not enough balance for this bet');
      return;
    }
    const { reels, lever } = this.stage;
    window.clearTimeout(this.autoTimer);
    this.clearWins();
    this.busy = true;
    this.hurried = false;
    this.shown = { balance: cents(this.balance - cost), win: 0 };
    this.winCounter.set(0);
    this.lock();
    this.options.onEvent({ type: 'roundStart' });
    this.message(buy ? `Buying ${FEATURES[buy].name}…` : 'Spinning…');
    if (!buy) {
      lever.pull();
      reels.start();
      sfx.spinStart();
    }

    let outcome: SpinOutcome;
    try {
      outcome = await this.options.requestSpin({ bet: this.bet, cost, buy });
    } catch (error) {
      if (this.destroyed) return;
      if (!buy) await reels.putBack();
      sfx.quiet();
      this.stopAuto();
      this.busy = false;
      this.lock();
      this.message(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
      this.options.onEvent({ type: 'error', error });
      return;
    }
    if (this.destroyed) return;
    this.balance = outcome.balance;
    this.shown = { balance: cents(outcome.balance - outcome.totalWin), win: 0 };
    this.winCounter.set(0);

    if (outcome.grid) {
      await this.landReels(outcome.grid);
      if (outcome.wins.length) await this.showOverview(outcome);
    }
    if (outcome.feature) {
      if (outcome.wins.length) await this.pacer.wait(this.ms(OVERVIEW_MS));
      if (outcome.trigger) reels.mark(outcome.trigger);
      await this.runFeature(outcome.feature, outcome.totalWin);
    }
    this.finish(outcome);
  }

  private async landReels(grid: Grid): Promise<void> {
    const { reels, suspense } = this.stage;
    const symbols = featureCells(grid);
    const rowOf = new Map(symbols);
    // the reel right after the second feature symbol, where a third would start the Fire Reels
    const second = symbols[TRIGGER_COUNT - 2];
    const tense = second && second[0] + 1 < grid.length ? second[0] + 1 : -1;
    let at = Math.max(this.ms(FIRST_STOP_MS), reels.elapsed);
    const stops = grid.map((_, r) => {
      if (r > 0) at += this.ms(r === tense ? SUSPENSE_MS : STOP_GAP_MS);
      const glide = r === tense ? this.ms(BRAKE_MS) : 0;
      return { at: at - glide, glide };
    });
    let landed = 0;
    const done = reels.land(grid, stops, (r) => {
      sfx.reelStop();
      if (suspense.active) {
        this.endSuspense();
        sfx.thud();
        this.stage.thud();
      }
      const row = rowOf.get(r);
      if (row !== undefined) {
        landed = Math.min(TRIGGER_COUNT, landed + 1);
        reels.cellAt(r, row).classList.add('landed');
        sfx.featureSymbol(landed);
      }
      if (r + 1 === tense && !this.hurried) {
        suspense.show(tense);
        reels.focus(tense);
        this.message('Good luck!');
        sfx.suspenseStart(this.ms(SUSPENSE_MS));
      }
    });
    if (this.hurried) reels.stopNow(); // tapped before the server had answered
    await done;
    sfx.spinStop();
  }

  private endSuspense(): void {
    if (!this.stage.suspense.active) return;
    this.stage.suspense.hide();
    this.stage.reels.focus(-1);
    this.message('Spinning…');
    sfx.suspenseStop();
  }

  /** Every winning cell at once, with the total. Only the big win banner makes this wait. */
  private async showOverview({ wins, lineWin }: SpinOutcome): Promise<void> {
    const { stage } = this;
    stage.reels.mark(wins.flatMap((w) => w.cells));
    if (wins.some((w) => w.symbol === 'purple7' && w.count === 4)) stage.lightMeter('fire');
    this.message(wins.length > 1 ? `You won ${money(lineWin)} on ${wins.length} lines` : `You won ${money(lineWin)}`);
    const big = lineWin >= this.bet * BIG_WIN_X;
    this.winCounter.set(lineWin, big ? 1800 : 600);
    sfx.win(big);
    if (!big) return;
    this.bigWin.replaceChildren(h('span', { text: lineWin >= this.bet * MEGA_WIN_X ? 'MEGA WIN' : 'BIG WIN' }), this.bigWinAmount);
    this.bigWin.classList.add('show');
    this.bannerUp = true;
    this.bigWinCounter.set(0);
    this.bigWinCounter.set(lineWin, 1600, () => sfx.tick());
    this.effects.burst(80);
    await this.pacer.wait(2800);
    this.bigWinCounter.set(lineWin);
    this.bigWin.classList.remove('show');
    this.bannerUp = false;
  }

  private async runFeature(feature: FeatureRound, totalWin: number): Promise<void> {
    const { name } = FEATURES[feature.type];
    this.stage.lightMeter(feature.type);
    this.message(`${name} feature!`);
    await this.pacer.wait(1100);
    this.featureOpen = true;
    this.report();
    await this.feature.play(feature, this.bet, () => this.turbo);
    this.featureOpen = false;
    this.winCounter.set(totalWin, 700);
    this.report();
    this.message(`You won ${money(feature.win)} in ${name}`);
    await this.pacer.wait(800);
  }

  private finish({ wins, feature, totalWin, balance }: SpinOutcome): void {
    // after a plain line win the numbers are still running up to these
    if (feature || !wins.length) {
      this.winCounter.stop();
      this.shown = { win: totalWin, balance };
    }
    this.busy = false;
    this.lock();
    this.options.onEvent({ type: 'roundComplete' });
    if (totalWin === 0) this.message(this.auto ? 'Auto play' : 'Press SPIN to play again');
    const again = this.spinNext && !feature;
    this.spinNext = false;
    if (again) void this.play(null);
    else if (this.auto) {
      const rest = feature ? FEATURE_MESSAGE_MS : wins.length ? this.ms(OVERVIEW_MS) : this.ms(AUTO_GAP_MS);
      this.autoTimer = window.setTimeout(() => this.auto && void this.play(null), rest);
    } else if (wins.length) {
      this.cycle = window.setTimeout(() => this.showLine(wins, 0), feature ? FEATURE_MESSAGE_MS : this.ms(OVERVIEW_MS));
    }
  }

  /** One winning line at a time, over and over until the next spin. */
  private showLine(wins: LineWin[], i: number): void {
    const win = wins[i];
    this.stage.reels.mark(win.cells);
    this.message(`You won ${money(win.amount)} on line ${win.line}`);
    if (wins.length > 1) this.cycle = window.setTimeout(() => this.showLine(wins, (i + 1) % wins.length), this.ms(LINE_MS));
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    window.clearTimeout(this.cycle);
    window.clearTimeout(this.autoTimer);
    this.pacer.stop();
    this.winCounter.stop();
    this.bigWinCounter.stop();
    this.observer.disconnect();
    this.stage.lever.destroy();
    this.stage.reels.destroy();
    this.feature.destroy();
    this.effects.destroy();
    sfx.quiet();
    this.root.remove();
  }
}
