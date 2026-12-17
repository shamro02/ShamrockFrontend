/**
 * Fortune Luck — every spin is decided and paid on the server (backEnd src/games/FortuneLuck/engine.ts,
 * which plays this game's maths, engine.ts). This file adds the admin's saved config (synced from the
 * server before the game finishes loading, for the info screen and the Buy Feature price), the feature
 * state between spins (played back from the server's plan) and the admin's RTP measurement.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../shared/rtpRules";
import { solveByKnob } from "../shared/rtpSolve";
import {
  cloneConfig,
  computeStats,
  defaultConfig,
  isValidConfig,
  type BonusGamePlan,
  type FeatureKind,
  type FreeGamePlan,
  type FreeSpinPlan,
  type Grid,
  type FortuneLuckRtpConfig,
  type FortuneLuckStats,
  type VaultLockPlan,
  type VaultSpinPlan,
  type WayWin,
} from "./engine";
import { roundPlayer, takeBonusOffer, type ServerSpin } from "../shared/serverPlay";

export * from "./engine";

export const FORTUNE_LUCK_GAME_ID = "fortune-luck";
export const DEFAULT_CV_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/** Bet list (money). Configurable here until the final list is agreed. */
export const BET_LEVELS = [0.2, 0.5, 1, 2, 5, 10];

// --- Saved config -----------------------------------------------------------------------------

const RTP_CONFIG_STORAGE_KEY = "texas-slots-fortuneluck-rtp-config";
/** Storage key the General RTP page reads the config from. */
export const FORTUNE_LUCK_RTP_STORAGE_KEY = RTP_CONFIG_STORAGE_KEY;

export function getFortuneLuckDefaultConfig(): FortuneLuckRtpConfig {
  return defaultConfig(DEFAULT_CV_TARGET_RTP_PERCENT);
}

/** The admin's saved config (synced from the server), or the default when there's none / it
 * doesn't fit the rules. */
export function getFortuneLuckRtpConfig(): FortuneLuckRtpConfig {
  try {
    const raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
    if (raw === null) return getFortuneLuckDefaultConfig();
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidConfig(parsed) || !isTargetRtpInBand(parsed.targetRtpPercent)) return getFortuneLuckDefaultConfig();
    return cloneConfig(parsed);
  } catch {
    return getFortuneLuckDefaultConfig();
  }
}

export function setFortuneLuckRtpConfig(config: FortuneLuckRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable — the setting just won't persist */
  }
}

export function syncFortuneLuckRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer(FORTUNE_LUCK_GAME_ID, RTP_CONFIG_STORAGE_KEY);
}

export function saveFortuneLuckRtpConfigToServer(config: FortuneLuckRtpConfig): Promise<void> {
  return saveRtpConfigToServer(FORTUNE_LUCK_GAME_ID, config);
}

// --- Round state ------------------------------------------------------------------------------

const cents = (x: number) => Math.round(x * 100) / 100;

/** A Bonus Choice waiting for the player's pick: the server planned both features with the spin. */
let pending: { bonusId: string; bet: number } | null = null;

/** The feature in play — module-level so it survives between calls (lost on a page reload; the server
 * paid it whole when it was picked). */
let active: {
  kind: FeatureKind;
  plan: FreeGamePlan | VaultLockPlan;
  next: number;
  bet: number;
  totalWin: number;
  /** Spins shown so far: the award plus every extra spin that has landed. */
  shownSpins: number;
} | null = null;

/** Clears any feature state (the game unmounting mid-round). */
export function resetFortuneLuckRound(): void {
  pending = null;
  active = null;
}

// --- Base spin --------------------------------------------------------------------------------

export interface FeatureTrigger {
  /** The red coins' total (money), paid with the trigger. */
  redTotal: number;
}

export interface BonusGameResult extends BonusGamePlan {
  /** What the pick pays (money). */
  amount: number;
}

export interface SpinResponse {
  grid: Grid;
  wayWins: WayWin[];
  /** Ways win (money). */
  waysWin: number;
  bonusGame: BonusGameResult | null;
  trigger: FeatureTrigger | null;
  /** The spin's whole pay: ways + Vault Pick + trigger coins (money). */
  winAmount: number;
  /** Balance after the spin (bet taken, the whole pay added). */
  balance: number;
}

/** What the server sends for a paid or bought spin (backEnd src/games/FortuneLuck/engine.ts). */
interface ServerSpinView extends ServerSpin {
  grid: Grid;
  wayWins: WayWin[];
  waysWin: number;
  bonusGame: BonusGameResult | null;
  trigger: FeatureTrigger | null;
  cost: number;
}

const rounds = roundPlayer<ServerSpinView>(FORTUNE_LUCK_GAME_ID);

/** A spin decided and paid on the server; red coins that start the Bonus Choice leave it waiting. */
async function playOne(bet: number, extra?: Record<string, unknown>) {
  if (pending || active) throw new Error("Finish the feature first");
  const spin = await rounds.paid(bet, extra);
  if (spin.trigger && spin.bonusId) pending = { bonusId: spin.bonusId, bet };
  return spin;
}

/** One paid spin. */
export async function spinRequest(bet: number, _currentBalance = 0): Promise<SpinResponse> {
  const spin = await playOne(bet);
  return {
    grid: spin.grid,
    wayWins: spin.wayWins,
    waysWin: spin.waysWin,
    bonusGame: spin.bonusGame,
    trigger: spin.trigger,
    winAmount: spin.paid,
    balance: spin.balance,
  };
}

// --- Features ---------------------------------------------------------------------------------

export interface FeatureStart {
  kind: FeatureKind;
  spins: number;
  bet: number;
}

/** What the server sends for the feature picked: its whole plan (already paid). */
interface PickedFeature {
  kind: FeatureKind;
  plan: FreeGamePlan | VaultLockPlan;
  spins: number;
}

/** The player picked a feature after the trigger: the server pays that one and sends its spins. */
export async function chooseFeature(kind: FeatureKind): Promise<FeatureStart> {
  if (!pending) throw new Error("No feature to choose");
  const { bonusId, bet } = pending;
  const picked = await takeBonusOffer<PickedFeature>(FORTUNE_LUCK_GAME_ID, bonusId, kind === "free" ? 0 : 1);
  pending = null;
  active = { kind: picked.kind, plan: picked.plan, next: 0, bet, totalWin: 0, shownSpins: picked.spins };
  return { kind: picked.kind, spins: picked.spins, bet };
}

export interface BuyResponse {
  /** The board the bought spin lands: exactly the red coins that start the Bonus Choice. */
  grid: Grid;
  trigger: FeatureTrigger;
  cost: number;
  /** Balance after the purchase (price taken, the red coins' total added). */
  balance: number;
}

/** Special Feature (bought for buyFeatureX x the bet): the next spin lands the red coins, which pay
 * and start the Bonus Choice (chooseFeature). The server plans both bonuses. The price on the player's
 * screen goes with it: refused if the admin changed it since. */
export async function buyFeature(bet: number, currentBalance: number): Promise<BuyResponse> {
  const config = getFortuneLuckRtpConfig();
  if (!(config.buyFeatureX > 0)) throw new Error("Special Feature is off");
  const cost = cents(bet * config.buyFeatureX);
  if (currentBalance < cost) throw new Error("Insufficient balance");
  const spin = await playOne(bet, { buy: true, cost });
  if (!spin.trigger) throw new Error("Special Feature failed");
  return { grid: spin.grid, trigger: spin.trigger, cost: spin.cost, balance: spin.balance };
}

export interface FreeSpinResult {
  kind: "free";
  spin: FreeSpinPlan;
  /** Paid on this spin (ways + Full Board Bonus), money. */
  spinWin: number;
  /** The gold pot after this spin (money). */
  pot: number;
  /** Last spin only: the gold pot paid at the end (money), else 0. */
  potPaid: number;
}

export interface VaultSpinResult {
  kind: "vault";
  spin: VaultSpinPlan;
  /** Full Board Bonus on this spin (money). */
  fullReel: number;
  /** The sticky coins' points after this spin (money). */
  sticky: number;
  /** Last spin only: the sticky coins paid at the end (money), else 0. */
  stickyPaid: number;
}

export type FeatureSpinResult = (FreeSpinResult | VaultSpinResult) & {
  /** Everything this spin pays (money) — what the spin log records. */
  winAmount: number;
  /** Spins left after this one. */
  remaining: number;
  /** Spins in the feature so far (award + extras landed). */
  totalSpins: number;
  /** The feature's whole pay so far (money). */
  featureWin: number;
  done: boolean;
};

/** Plays the feature's next spin (the server already paid the whole feature when it was picked). */
export function featureSpin(): FeatureSpinResult {
  if (!active || active.next >= active.plan.spins.length) throw new Error("No feature in play");
  const round = active;
  const index = round.next++;
  const last = round.next >= round.plan.spins.length;
  let base: FreeSpinResult | VaultSpinResult;
  let winAmount: number;
  if (round.plan.kind === "free") {
    const spin = round.plan.spins[index];
    const spinWin = cents(spin.winX * round.bet);
    round.shownSpins += spin.addedSpins;
    const pot = cents(spin.potAfterX * round.bet);
    const potPaid = last ? pot : 0;
    base = { kind: "free", spin, spinWin, pot, potPaid };
    winAmount = cents(spinWin + potPaid);
  } else {
    const spin = round.plan.spins[index];
    round.shownSpins += spin.addedSpins;
    const fullReel = cents(spin.fullReelX * round.bet);
    const sticky = cents(spin.stickyX * round.bet);
    const stickyPaid = last ? sticky : 0;
    base = { kind: "vault", spin, fullReel, sticky, stickyPaid };
    winAmount = cents(fullReel + stickyPaid);
  }
  round.totalWin = cents(round.totalWin + winAmount);
  const result: FeatureSpinResult = {
    ...base,
    winAmount,
    remaining: Math.max(0, round.shownSpins - round.next),
    totalSpins: round.shownSpins,
    featureWin: round.totalWin,
    done: last,
  };
  if (last) active = null;
  return result;
}

// --- Config -----------------------------------------------------------------------------

export interface FortuneLuckConfigResponse {
  betLevels: number[];
  minBet: number;
  maxBet: number;
}

export async function getFortuneLuckConfig(): Promise<FortuneLuckConfigResponse> {
  return { betLevels: BET_LEVELS, minBet: BET_LEVELS[0], maxBet: BET_LEVELS[BET_LEVELS.length - 1] };
}

/** The grid as plain strings for the spin log: a coin carries its points ("RED:2"). */
export function gridForLog(grid: Grid): string[][] {
  return grid.map((reel) => reel.map((c) => (c.value > 0 ? `${c.symbol}:${c.value}` : c.symbol)));
}



// --- RTP measurement + solve (admin) ----------------------------------------------------------

/** Base spins per measurement (features make wins heavy-tailed). */
export const CV_SIMS = 2_000_000;
const SOLVE_STEP_SIMS = 400_000;

export function computeFortuneLuckStats(
  config: FortuneLuckRtpConfig,
  opts: { sims?: number; seed?: number; onProgress?: (fraction: number) => void } = {}
): Promise<FortuneLuckStats> {
  return computeStats(config, { sims: opts.sims ?? CV_SIMS, seed: opts.seed, onProgress: opts.onProgress });
}

/**
 * Keeps the target RTP by changing only the losing share (forcedLossPercent) — symbol weights,
 * pays, coins and feature settings stay exactly as set. `reachable` is false when the game already
 * pays under the target with no forced losses at all.
 */
export async function solveFortuneLuckLoss(
  config: FortuneLuckRtpConfig,
  targetRtpPercent: number,
  onProgress?: (fraction: number) => void
): Promise<{ config: FortuneLuckRtpConfig; stats: FortuneLuckStats; reachable: boolean }> {
  const solved = await solveByKnob({
    current: config,
    set: (c, value) => ({ ...c, forcedLossPercent: value }),
    lo: 0,
    hi: 100,
    measure: async (c, progress) => (await computeFortuneLuckStats(c, { sims: SOLVE_STEP_SIMS, onProgress: progress })).rtpPercent,
    target: targetRtpPercent,
    tolerance: 0.3,
    onProgress: (f) => onProgress?.(f * 0.75),
  });
  const result = { ...solved.config, targetRtpPercent };
  const stats = await computeFortuneLuckStats(result, {
    seed: Math.floor(Math.random() * 2 ** 31),
    onProgress: (f) => onProgress?.(0.75 + f * 0.25),
  });
  return { config: result, stats, reachable: solved.reachable };
}
