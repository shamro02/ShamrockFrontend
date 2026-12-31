/**
 * Luck Shamrock's round, start to end: asks for a spin (requestSpin), plays what came back on the stage and
 * reports what the page shows. It never decides anything itself.
 */
import { BET_LEVELS, cents, expandWilds, freeGames, freeStrips, SPECIAL_SYMBOLS, type Grid, type PlayedSpin, type RegularSymbol, type Strips } from '../math';
import type { SpinResponse } from '../api';
import { sfx } from './audio';
import { StageDestroyed } from './clock';
import { money, type Placement } from './layout';
import { BASE_STRIPS } from './ReelSet';
import { SlotStage } from './SlotStage';

export interface Controls {
  bet: number;
  balance: number;
  win: number;
  spinning: boolean;
  auto: boolean;
  turbo: boolean;
  /** The line under the reels. */
  message: string;
  /** From the Free Games' award until they have been paid out; null outside them. */
  free: { played: number; total: number; /** Turned over so far. */ specials: readonly RegularSymbol[] } | null;
}

export interface GameOptions {
  initialBet: number;
  balance: number;
  /** Part of the screen's width the bar at the top is high. */
  topInset: number;
  signal: AbortSignal;
  onControls: (controls: Controls) => void;
  onPlace: (at: Placement) => void;
  requestSpin: (bet: number) => Promise<SpinResponse>;
  /** Shown to the player when a spin couldn't be played. */
  onError: (error: unknown) => void;
  onRound: (playing: boolean) => void;
}

const OPENING: Grid = [
  ['beer', 'K', 'K'], ['wild', 'beer', 'horseshoe'], ['horseshoe', 'beer', 'beer'],
  ['K', 'wild', 'Q'], ['horseshoe', 'A', 'scatter'],
];
const IDLE_TEXT = 'Press SPIN to start';
/** x the bet: a longer count and jig from here. */
const BIG_WIN_X = 10;

export class LuckShamrockClient {
  private controls: Controls;
  private phase: 'idle' | 'spinning' | 'presenting' = 'idle';

  constructor(private stage: SlotStage, private options: GameOptions) {
    this.controls = { bet: options.initialBet, balance: options.balance, win: 0, spinning: false, auto: false, turbo: false, message: IDLE_TEXT, free: null };
    stage.setGrid(OPENING);
    stage.onCoins = () => sfx.coins(6);
    this.set({});
  }

  private set(patch: Partial<Controls>) {
    this.controls = { ...this.controls, ...patch };
    if (!this.options.signal.aborted) this.options.onControls(this.controls);
  }
  private get turbo() { return this.controls.turbo; }

  setBottomInset(height: number) { this.stage.setBottomInset(height); }
  setBalance(balance: number) { if (!this.controls.spinning) this.set({ balance }); }

  changeBet(step: 1 | -1) {
    const bet = BET_LEVELS[BET_LEVELS.indexOf(this.controls.bet) + step];
    if (bet === undefined || this.controls.spinning || this.controls.auto) return;
    sfx.click();
    this.set({ bet });
  }

  setTurbo(turbo: boolean) {
    sfx.click();
    this.set({ turbo });
  }

  toggleAuto() {
    const auto = !this.controls.auto;
    sfx.click();
    this.set({ auto });
    if (auto) this.spin();
  }

  /** SPIN while a round plays: stops the reels, or skips to the end of what's being shown. */
  quickStop() {
    if (this.phase === 'spinning') this.stage.quickStop();
    else if (this.phase === 'presenting') this.stage.clock.skip();
  }

  spin() {
    if (this.controls.spinning) return;
    void this.rounds();
  }

  private async rounds() {
    this.options.onRound(true);
    try {
      do {
        if (!(await this.round())) {
          this.set({ auto: false });
          break;
        }
        if (this.controls.auto) await this.pause();
      } while (this.controls.auto);
    } catch (e) {
      if (!(e instanceof StageDestroyed)) {
        console.error('Luck Shamrock: the round stopped', e);
        this.set({ auto: false });
      }
    } finally {
      this.phase = 'idle';
      this.set({ spinning: false, free: null });
      this.options.onRound(false);
    }
  }
  private pause() { return this.stage.clock.wait(this.turbo ? 0.2 : 0.55, true); }

  /** One paid spin and the Free Games it starts. False: it couldn't be played. */
  private async round(): Promise<boolean> {
    const { stage } = this;
    const { bet, balance: before } = this.controls;
    if (before < bet - 1e-6) {
      this.options.onError(new Error('Insufficient balance'));
      return false;
    }
    this.set({ spinning: true, balance: cents(before - bet), win: 0, message: 'Good luck!' });
    this.startReels(BASE_STRIPS);
    let result: SpinResponse;
    try {
      result = await this.options.requestSpin(bet);
    } catch (error) {
      // it never happened (or can't be known yet): back to the board as it was
      await stage.landBack(this.turbo);
      this.set({ balance: before, message: IDLE_TEXT });
      this.options.onError(error);
      return false;
    }
    await this.playSpin(result, bet, 0);
    if (result.win === 0) this.set({ message: IDLE_TEXT });
    this.set({ balance: cents(before - bet + result.win) });
    if (result.free.length) await this.playFreeGames(result, bet);
    // what's really on the account, whatever was counted on the way
    this.set({ balance: result.balance });
    return true;
  }

  private startReels(strips: Strips) {
    this.phase = 'spinning';
    this.stage.startSpin(strips);
    sfx.spin();
  }

  /** Lands the running reels and shows what they pay. `carried`: what WIN shows already. */
  private async playSpin(spin: PlayedSpin, bet: number, carried: number) {
    const { stage } = this;
    let rainbows = 0;
    const expansions: Promise<void>[] = [];
    await stage.land({
      grid: spin.landed, turbo: this.turbo, suspense: suspenseReels(spin.expanded),
      onReelStop: (reel) => {
        sfx.reelStop(reel);
        if (spin.landed[reel].includes('scatter')) sfx.scatter(rainbows++);
        // a reel that lands a Rainbow turns wild the moment it stops; the rest keep spinning to their normal stops
        if (!spin.expanded.includes(reel)) return;
        if (!expansions.length) sfx.expand(this.turbo ? 0.45 : 1);
        const turning = stage.expandWild(reel, spin.expanded.length > 1, this.turbo);
        turning.catch(() => {}); // the player left: waiting for it below says so
        expansions.push(turning);
      },
    });
    this.phase = 'presenting';
    await Promise.all(expansions);
    await this.present(spin, bet, carried);
    if (wildReels(spin) >= 2) await this.celebrate(spin.win);
  }

  private async present(spin: PlayedSpin, bet: number, carried: number) {
    const { stage } = this;
    const paid = cents(spin.win - spin.pot);
    if (paid > 0) {
      const ratio = paid / bet;
      const big = ratio >= BIG_WIN_X;
      stage.showWins(spin, this.turbo, big);
      this.set({ message: `You won ${money(paid)}` });
      sfx.win(big ? 3 : ratio >= 4 ? 2 : ratio >= 1 ? 1 : 0);
      await this.countTo(carried, cents(carried + paid), big ? Math.min(3, 1 + ratio / 20) : Math.min(1.4, 0.35 + ratio * 0.18));
      if (big) await stage.clock.wait(0.8, true);
    }
    if (spin.pot > 0) {
      sfx.fanfare();
      this.set({ message: `Pot of Gold pays ${money(spin.pot)}` });
      await this.countTo(cents(carried + paid), cents(carried + spin.win), 0.8);
      await stage.clock.wait(0.7, true);
    }
  }

  private async playFreeGames({ free, specials, scatter, win }: SpinResponse, bet: number) {
    const { stage } = this;
    let total = freeGames(scatter?.count ?? 0);
    sfx.fanfare();
    await stage.showBanner(`${total} FREE GAMES`, `PLAYED WITH ${SPECIAL_SYMBOLS} SPECIAL SYMBOLS`, 1.4);
    // fades to the sky, then turns the question marks over one at a time, the best one last
    stage.clearWins();
    const show = (played: number, shown: readonly RegularSymbol[] = order) => this.set({ free: { played, total, specials: shown } });
    const order = [...specials].reverse();
    show(0, []);
    this.set({ message: 'Special Symbols' });
    await stage.setTheme(true);
    for (let i = 1; i <= order.length; i++) {
      await stage.clock.wait(this.turbo ? 0.15 : 0.45, true);
      sfx.scatter(i - 1);
      show(0, order.slice(0, i));
    }
    await stage.clock.wait(0.6, true);

    const strips = freeStrips(specials);
    let won = 0;
    for (const [i, spin] of free.entries()) {
      show(i + 1);
      this.set({ message: 'Good luck!' });
      this.startReels(strips);
      await this.playSpin(spin, bet, cents(win + won));
      won = cents(won + spin.win);
      const more = freeGames(spin.scatter?.count ?? 0);
      if (more) {
        sfx.fanfare();
        await stage.showBanner(`${more} FREE GAMES`, 'MORE FREE GAMES ADDED', 1.4);
        total += more;
        show(i + 1);
      }
      await this.pause();
    }

    sfx.win(3);
    this.set({ message: `Free Games won ${money(won)}` });
    if (won > 0) await this.celebrate(won);
    else await stage.clock.wait(1.3, true);
    stage.clearWins();
    this.set({ free: null });
    await stage.setTheme(false);
  }

  /** YOU WIN card, after a short look at the winning symbols. */
  private async celebrate(total: number) {
    await this.stage.clock.wait(this.turbo ? 0.2 : 0.5, true);
    sfx.coins(26);
    await this.stage.showYouWin(total, this.turbo);
  }

  private countTo(from: number, to: number, seconds: number) {
    let last = from;
    let ticks = 0;
    return this.stage.clock.tween(seconds, (p) => {
      const v = p < 1 ? cents(from + (to - from) * p) : to;
      if (v === last) return;
      last = v;
      if (ticks++ % 3 === 0) sfx.tick(p);
      this.set({ win: v });
    }, { skippable: true });
  }
}

/** How many reels have a wild that is part of a winning line. */
function wildReels({ landed, expanded, lines }: PlayedSpin) {
  const grid = expandWilds(landed, expanded);
  return new Set(lines.flatMap((l) => l.cells.filter((c) => grid[c.reel][c.row] === 'wild').map((c) => c.reel))).size;
}

/** Reels that build suspense: a Rainbow on reel 2 excites reels 3 and 4, one on reel 3 excites reel 4. */
function suspenseReels(expanded: readonly number[]): readonly number[] {
  if (expanded.includes(1)) return [2, 3];
  return expanded.includes(2) ? [3] : [];
}

/** Mounts the game inside `host`; everything it made goes when `signal` aborts. Null: left while loading. */
export async function startLuckShamrock(host: HTMLElement, options: GameOptions): Promise<LuckShamrockClient | null> {
  const { ready, unmount } = SlotStage.mount(host, options);
  options.signal.addEventListener('abort', unmount, { once: true });
  if (options.signal.aborted) unmount();
  const stage = await ready;
  if (!stage || options.signal.aborted) return null;
  return new LuckShamrockClient(stage, options);
}
