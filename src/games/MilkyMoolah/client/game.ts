/**
 * Milky Moolah's round, start to end: asks for a spin (requestSpin), plays what came back on the stage and
 * reports what the control bar shows. It never decides anything itself.
 */
import { BASE_WEIGHTS, BET_LEVELS, METER_FULL, METER_PER_LINE, cents, evaluate, nextMeter, picker, randomGrid } from '../math';
import { meterOf, type Meters, type PlayedSpin, type SpinResponse } from '../api';
import { sfx } from './audio';
import { SlotStage } from './SlotStage';
import { StageDestroyed } from './tween';

export interface Controls {
  bet: number;
  balance: number;
  win: number;
  spinning: boolean;
  auto: boolean;
  turbo: boolean;
  /** A full-screen round is on: the control bar makes room for it. */
  covered: boolean;
  /** The Free Spins are being played (their music). */
  freeSpins: boolean;
  /** Treasure Run is being played (its music). */
  treasureRun: boolean;
}

export interface GameOptions {
  initialBet: number;
  balance: number;
  meters: Meters;
  /** Part of the screen's width the bar at the top is high. */
  topInset: number;
  signal: AbortSignal;
  onControls: (controls: Controls) => void;
  requestSpin: (bet: number) => Promise<SpinResponse>;
  /** Pays Treasure Run for the lanes picked; tries until it's done. Null: it was paid already, or can't be. */
  settleBonus: (bonusId: string, picks: number[]) => Promise<{ winAmount: number; balance: number } | null>;
  /** Shown to the player when a spin couldn't be played. */
  onError: (error: unknown) => void;
  onRound: (playing: boolean) => void;
}

const TURBO_SPEED = 2.2;
const QUICK_SPEED = 5;
const BIG_WIN_X = 10;
/** Pause between two spins on AUTO (ms of play time). */
const AUTO_PAUSE = 260;
const AUTO_PAUSE_WIN = 600;

export class MilkyMoolahClient {
  private controls: Controls;
  private meters: Meters;
  /** Waiting for the player to start Treasure Run. */
  private waiting = false;

  constructor(private stage: SlotStage, private options: GameOptions) {
    this.controls = { bet: options.initialBet, balance: options.balance, win: 0, spinning: false, auto: false, turbo: false, covered: false, freeSpins: false, treasureRun: false };
    this.meters = options.meters;
    // any board that wins nothing, until the first spin
    const pick = picker(BASE_WEIGHTS, false);
    let grid = randomGrid(pick, Math.random);
    while (evaluate(grid, 1).length) grid = randomGrid(pick, Math.random);
    stage.showGrid(grid);
    stage.setMeter(this.meter, false);
    this.set({});
  }

  private set(patch: Partial<Controls>) {
    this.controls = { ...this.controls, ...patch };
    if (!this.options.signal.aborted) this.options.onControls(this.controls);
  }
  private get meter() { return meterOf(this.meters, this.controls.bet); }

  setBottomInset(height: number) { this.stage.setBottomInset(height); }
  setBalance(balance: number) { if (!this.controls.spinning) this.set({ balance }); }

  changeBet(step: 1 | -1) {
    const bet = BET_LEVELS[BET_LEVELS.indexOf(this.controls.bet) + step];
    if (bet === undefined || this.controls.spinning || this.controls.auto) return;
    this.set({ bet });
    sfx.bet(step > 0);
    this.stage.setMeter(this.meter, false);
  }

  setTurbo(turbo: boolean) {
    sfx.press();
    this.set({ turbo });
    this.stage.tweens.speed = this.speed;
  }
  private get speed() { return this.controls.turbo ? TURBO_SPEED : 1; }

  toggleAuto() {
    const auto = !this.controls.auto;
    this.set({ auto });
    sfx.press();
    if (auto) this.spin();
  }

  /** SPIN while a round plays: starts Treasure Run if it's waiting, else hurries the reels. */
  quickStop() {
    if (this.waiting) this.stage.startBonusNow();
    else if (this.reelsRun) this.stage.tweens.speed = QUICK_SPEED;
  }
  private reelsRun = false;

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
        if (this.controls.auto) await this.stage.tweens.wait(this.controls.win > 0 ? AUTO_PAUSE_WIN : AUTO_PAUSE);
      } while (this.controls.auto);
    } catch (e) {
      if (!(e instanceof StageDestroyed)) {
        console.error('Milky Moolah: the round stopped', e);
        this.set({ auto: false });
      }
    } finally {
      this.set({ spinning: false, covered: false, freeSpins: false, treasureRun: false });
      this.options.onRound(false);
    }
  }

  /** One paid spin and all it starts. False: it couldn't be played. */
  private async round(): Promise<boolean> {
    const { stage } = this;
    const { bet, balance: before } = this.controls;
    if (before < bet - 1e-6) {
      this.options.onError(new Error('Insufficient balance'));
      return false;
    }
    const lastGrid = stage.shownGrid;
    this.set({ spinning: true, balance: cents(before - bet), win: 0 });
    stage.startSpin();
    this.reelsRun = true;
    let result: SpinResponse;
    try {
      result = await this.options.requestSpin(bet);
    } catch (error) {
      // it never happened (or can't be known yet): back to the board as it was
      await stage.land(lastGrid);
      this.reelsDone();
      this.set({ balance: before });
      this.options.onError(error);
      return false;
    }
    if (result.freeSpins.length) void stage.prepareFree().catch(() => {});
    if (result.bonus) void stage.prepareRun().catch(() => {});

    const wonLines = await this.playSpin(result, 0, true);
    this.meters = result.meters;
    if (!wonLines) stage.setMeter(0);
    let balance = cents(before - bet + result.win);
    this.set({ balance });

    let paid = result.balance;
    if (result.bonus && result.bonusId) {
      const { bonusId } = result;
      const auto = () => this.controls.auto;
      this.waiting = true;
      await stage.announceBonus(result.bonusCells, auto).finally(() => { this.waiting = false; });
      this.set({ covered: true, treasureRun: true });
      let won = 0;
      await stage.playBonus(result.bonus, auto, async (picks) => {
        const taken = await this.options.settleBonus(bonusId, picks);
        if (!taken) return 0;
        won = taken.winAmount;
        paid = taken.balance;
        return won;
      });
      await stage.hideBonus();
      balance = cents(balance + won);
      this.set({ covered: false, treasureRun: false, balance, win: cents(this.controls.win + won) });
      if (won >= bet * BIG_WIN_X) sfx.win(true);
      await stage.tweens.wait(1000);
    }

    if (result.freeSpins.length) {
      await this.playFreeSpins(result.freeSpins);
    } else if (result.win >= bet * BIG_WIN_X) sfx.win(true);
    // what's really on the account, whatever was counted on the way
    this.set({ balance: paid });
    return true;
  }

  private reelsDone() {
    this.reelsRun = false;
    this.stage.tweens.speed = this.speed;
  }

  /** Lands the reels and plays the combos. `carried`: what WIN shows already. Returns the lines that won. */
  private async playSpin(spin: PlayedSpin, carried: number, paid: boolean): Promise<number> {
    const { stage } = this;
    await stage.land(spin.grid);
    this.reelsDone();
    let win = carried;
    let lines = 0;
    let meter = this.meter;
    for (const cascade of spin.cascades) {
      await stage.playCascade(cascade, () => {
        win = cents(win + cascade.amount);
        lines += cascade.wins.length;
        this.set({ win });
        if (!paid) return;
        meter = nextMeter(meter, cascade.wins.length);
        stage.setMeter(meter);
        stage.showMeterGain(METER_PER_LINE * cascade.wins.length, cascade.wins.length);
      });
    }
    return lines;
  }

  private async playFreeSpins(spins: PlayedSpin[]) {
    const { stage } = this;
    const { win: before, balance } = this.controls;
    stage.setMeter(METER_FULL, false);
    this.set({ covered: true, freeSpins: true });
    await stage.freeSpinIntro();
    this.set({ covered: false });
    // one running total for the whole round
    let total = 0;
    for (let i = 0; i < spins.length; i++) {
      stage.setFreeSpins(spins.length - i); // the one being played included, so it ends on 1
      stage.startSpin();
      this.reelsRun = true;
      await this.playSpin(spins[i], cents(before + total), false);
      total = cents(total + spins[i].win);
      this.set({ balance: cents(balance + total) });
      await stage.tweens.wait(350);
    }
    this.set({ covered: true });
    await stage.freeSpinOutro(total);
    stage.setFreeSpins(null);
    stage.setMeter(this.meter);
    this.set({ covered: false, freeSpins: false });
    await stage.tweens.wait(600);
  }
}

/** Mounts the game inside `host`; everything it made goes when `signal` aborts. Null: left while loading. */
export async function startMilkyMoolah(host: HTMLElement, options: GameOptions): Promise<MilkyMoolahClient | null> {
  const { ready, unmount } = SlotStage.mount(host, options.topInset);
  options.signal.addEventListener('abort', unmount, { once: true });
  if (options.signal.aborted) unmount();
  const stage = await ready;
  if (!stage || options.signal.aborted) return null;
  return new MilkyMoolahClient(stage, options);
}
