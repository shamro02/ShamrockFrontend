/**
 * Lucky 777's round, start to end: asks for a spin (requestSpin), plays what came back on the stage and
 * reports what the page shows. It never decides anything itself. Sounds are the site's own, as on the other
 * slots.
 */
import { playCelebration, playWinChime, reelStopSounds, resumeAudio, startReelSpinLoop, stopReelSpinLoop } from '../../shared/sound/soundEngine';
import type { SpinResponse } from '../api';
import { BET_LEVELS, REELS, SAFE_LOSS, SYMBOL_NAMES, type LineWin } from '../math';
import { Stage, StageGone, type Placement } from './Stage';
import { BIG_WIN_X, winShowSeconds } from './winShow';

export interface Controls {
  bet: number;
  balance: number;
  win: number;
  spinning: boolean;
  auto: boolean;
  turbo: boolean;
  /** The line on the foot of the frame. */
  message: string;
  /** What it says is a win. */
  won: boolean;
}

export interface GameOptions {
  initialBet: number;
  balance: number;
  /** Part of the screen's width the bar at the top is high. */
  topInset: number;
  signal: AbortSignal;
  onControls: (controls: Controls) => void;
  onPlace: (at: Placement) => void;
  onBanner: (on: boolean) => void;
  requestSpin: (bet: number) => Promise<SpinResponse>;
  /** Shown to the player when a spin couldn't be played. */
  onError: (error: unknown) => void;
  onRound: (playing: boolean) => void;
}

export const IDLE_TEXT = 'Press SPIN to play';
/** Autoplay's pause after a spin that won nothing (a win stays as long as its show). */
const AUTO_PAUSE_S = 0.45;

const cents = (n: number) => Math.round(n * 100) / 100;
export const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function describe(wins: readonly LineWin[], win: number): string {
  if (wins.length === 1) return `Line ${wins[0].line + 1}: 3 × ${SYMBOL_NAMES[wins[0].symbol]} pays ${money(win)}`;
  return `Lines ${wins.map((w) => w.line + 1).join(', ')} pay ${money(win)}`;
}

export class Lucky777Client {
  private controls: Controls;

  constructor(private readonly stage: Stage, private readonly options: GameOptions) {
    this.controls = { bet: options.initialBet, balance: options.balance, win: 0, spinning: false, auto: false, turbo: false, message: IDLE_TEXT, won: false };
    this.set({});
  }

  private set(patch: Partial<Controls>) {
    this.controls = { ...this.controls, ...patch };
    if (!this.options.signal.aborted) this.options.onControls(this.controls);
  }

  setBottomInset(height: number) {
    this.stage.setBottomInset(height);
  }
  setBalance(balance: number) {
    if (!this.controls.spinning) this.set({ balance });
  }

  changeBet(step: 1 | -1) {
    const bet = BET_LEVELS[BET_LEVELS.indexOf(this.controls.bet) + step];
    if (bet === undefined || this.controls.spinning || this.controls.auto) return;
    this.set({ bet });
  }

  setTurbo(turbo: boolean) {
    this.stage.setTurbo(turbo);
    this.set({ turbo });
  }

  toggleAuto() {
    const auto = !this.controls.auto;
    this.set({ auto });
    if (auto) this.spin();
    // stopped while a win is being shown: no need to wait for its end
    else this.stage.endPause();
  }

  /** SPIN while a round plays: stops the reels, or goes on to autoplay's next spin. */
  quickStop() {
    this.stage.quickStop();
  }

  spin() {
    if (this.controls.spinning) return;
    void this.rounds();
  }

  private async rounds() {
    this.options.onRound(true);
    try {
      do {
        const shown = await this.round();
        if (shown === null) break;
        if (this.controls.auto) await this.stage.wait(shown / (this.controls.turbo ? 2 : 1));
      } while (this.controls.auto);
    } catch (e) {
      if (!(e instanceof StageGone)) console.error('Lucky 777: the round stopped', e);
      this.set({ auto: false });
    } finally {
      stopReelSpinLoop(); // the player may have left in the middle of a spin
      this.set({ spinning: false });
      this.options.onRound(false);
    }
  }

  /** One paid spin: how many seconds its result is worth looking at, or null if it couldn't be played. */
  private async round(): Promise<number | null> {
    const { stage } = this;
    const { bet, balance: before } = this.controls;
    if (before < bet - 1e-6) {
      this.set({ auto: false });
      this.options.onError(new Error('Insufficient balance'));
      return null;
    }
    this.set({ spinning: true, balance: cents(before - bet), win: 0, message: 'Good luck!', won: false });
    resumeAudio();
    startReelSpinLoop();
    stage.start(reelStopSounds(REELS));
    let result: SpinResponse;
    try {
      result = await this.options.requestSpin(bet);
    } catch (error) {
      // it never happened (or can't be known yet): back to the board as it was
      await stage.land();
      this.set({ balance: before, auto: false, message: IDLE_TEXT });
      this.options.onError(error);
      return null;
    }
    await stage.land(result.stops);
    const { wins, win } = result;
    // the win goes on showing after the round, until the next spin
    this.set({ balance: result.balance, win, message: win > 0 ? describe(wins, win) : IDLE_TEXT, won: win > 0 });
    if (win <= 0) return AUTO_PAUSE_S;
    const big = win >= bet * BIG_WIN_X - 1e-6;
    stage.showWins(wins, big);
    if (big) playCelebration('BIG WIN');
    else playWinChime();
    return winShowSeconds(wins.length, big);
  }
}

/** Mounts the game inside `host`; everything it made goes when `signal` aborts. Null: left while loading. */
export async function startLucky777(host: HTMLElement, options: GameOptions): Promise<Lucky777Client | null> {
  const { ready, unmount } = Stage.mount(host, { opening: SAFE_LOSS, topInset: options.topInset, onPlace: options.onPlace, onBanner: options.onBanner });
  options.signal.addEventListener('abort', unmount, { once: true });
  if (options.signal.aborted) unmount();
  const stage = await ready;
  if (!stage || options.signal.aborted) return null;
  return new Lucky777Client(stage, options);
}
