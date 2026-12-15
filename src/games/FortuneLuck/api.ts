/**
 * Fortune Luck — RNG, paytable, features and balance are all computed in the browser, the same
 * way as Gold Bar 7s (see GoldBar7s/api.ts). The game math lives in engine.ts; this file adds the
 * admin's saved config (synced from the server before the game finishes loading), the feature state
 * between spins, the Buy Feature and the fire-and-forget spin log for the admin dashboard.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../shared/rtpRules";
import { solveByKnob } from "../shared/rtpSolve";
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { claimPlayerReward, planRewardRound, rewardWaiting, type RewardSample } from "../shared/playerReward";
import {
  baseSpin,
  cloneConfig,
  computeStats,
  defaultConfig,
  drawFreeGrid,
  isValidConfig,
  planBonusGame,
  planFreeGame,
  planVaultLock,
  triggerBoard,
  withNoWayWin,
  type BaseSpin,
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

export * from "./engine";

export const FORTUNE_LUCK_GAME_ID = "fortune-luck";
export const DEFAULT_CV_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/**
 * TESTING SWITCHES — only change what's played; the admin RTP numbers ignore them. Keep false live.
 *  - TEST_FORCE_FEATURE: every paid spin lands the red coins that start the Bonus Choice.
 *  - TEST_FORCE_BONUS_GAME: every paid spin starts the Vault Pick (jackpot pick).
 */
export const TEST_FORCE_FEATURE = false;
export const TEST_FORCE_BONUS_GAME = false;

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

interface RewardRound {
  rewardId: string;
  /** Per free spin: cents added so the round pays exactly the reward. */
  extraCents: number[];
}

/** A Bonus Choice waiting for the player's pick (both features already planned). */
let pending: {
  bet: number;
  plans: { free: FreeGamePlan; vault: VaultLockPlan };
  /** A Player Reward round: only the Free Spins, planned to pay the reward. */
  reward?: RewardRound;
} | null = null;

/** The feature in play — module-level so it survives between calls (lost on a page reload). */
let active: {
  kind: FeatureKind;
  plan: FreeGamePlan | VaultLockPlan;
  next: number;
  bet: number;
  totalWin: number;
  /** Spins shown so far: the award plus every extra spin that has landed. */
  shownSpins: number;
  reward?: RewardRound;
} | null = null;

/** Clears any feature state (the game unmounting mid-round). */
export function resetFortuneLuckRound(): void {
  pending = null;
  active = null;
}

// --- Player Rewards ---------------------------------------------------------------------------

/** A reward Free Spins spin for the pool: gold coins only (no ways win, no extra spins); its pay is
 * the gold coins' points, in whole x of the bet. */
function rewardSample(config: FortuneLuckRtpConfig): (rng: () => number) => RewardSample<FreeSpinPlan> {
  return (rng) => {
    const chance = rng() < 0.5 ? config.freeGame.goldChancePercent : config.freeGame.goldChancePercent * (1.5 + rng() * 2);
    const grid = withNoWayWin(drawFreeGrid(config, rng, chance), config, rng);
    if (!grid) return { outcome: null as unknown as FreeSpinPlan, payX: -1 };
    let golds = 0;
    let goldX = 0;
    grid.forEach((reel) => reel.forEach((c) => c.symbol === "GOLD" && (golds++, (goldX += c.value))));
    const spin: FreeSpinPlan = { grid, wayWins: [], waysX: 0, goldX, fullReelX: 0, winX: 0, addedSpins: 0, potAfterX: 0 };
    const payX = golds >= config.freeGame.retriggerCount ? -1 : Number.isInteger(Math.round(goldX * 1e6) / 1e6) ? Math.round(goldX) : -1;
    return { outcome: spin, payX };
  };
}

function planRewardFreeGame(config: FortuneLuckRtpConfig, bet: number, amount: number): { plan: FreeGamePlan; extraCents: number[] } {
  const planned = planRewardRound({
    spins: config.freeGame.spins,
    amountCents: Math.max(0, Math.round(amount * 100)),
    betCents: Math.round(bet * 100),
    sample: rewardSample(config),
    keyOf: (s) => (s.goldX > 0 ? "GOLD" : null),
  });
  let pot = 0;
  const spins = planned.map((p) => {
    pot += p.outcome.goldX;
    return { ...p.outcome, potAfterX: pot };
  });
  return { plan: { kind: "free", spins, potX: pot, totalX: pot }, extraCents: planned.map((p) => p.extraCents) };
}

// --- Base spin --------------------------------------------------------------------------------

export interface FeatureTrigger {
  /** The red coins' total (money), paid with the trigger. */
  redTotal: number;
  /** A Player Reward: only the Free Spins is offered. */
  forced: FeatureKind | null;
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

const featureWorst = (plans: { free: FreeGamePlan; vault: VaultLockPlan }) => Math.max(plans.free.totalX, plans.vault.totalX);

/** TEST_FORCE_FEATURE / reward: a board that starts the Bonus Choice. */
function forcedTrigger(config: FortuneLuckRtpConfig, bet: number): BaseSpin {
  return baseSpin(config, bet, Math.random, triggerBoard(config, Math.random));
}

/** One paid spin, decided locally. */
export async function spinRequest(bet: number, currentBalance: number): Promise<SpinResponse> {
  if (pending || active) throw new Error("Finish the feature first");
  const config = getFortuneLuckRtpConfig();

  // A Player Reward waiting: this spin lands the red coins that start its Free Spins.
  const reward = rewardWaiting() ? await claimPlayerReward(FORTUNE_LUCK_GAME_ID) : null;

  let spin: BaseSpin;
  let plans: { free: FreeGamePlan; vault: VaultLockPlan } | null = null;
  if (reward || TEST_FORCE_FEATURE) {
    spin = forcedTrigger(config, bet);
    spin = { ...spin, bonusGame: null };
  } else {
    // The Vendor's house hold (shared/houseHold.ts): a paid spin — together with the Vault Pick and
    // either feature it starts, planned right here — may never pay more than the hold; otherwise
    // it's drawn again.
    await ensureHold(FORTUNE_LUCK_GAME_ID);
    const chosen = drawWithinHold(
      FORTUNE_LUCK_GAME_ID,
      bet,
      () => {
        const s = baseSpin(config, bet, Math.random);
        const p = s.triggers ? { free: planFreeGame(config, Math.random), vault: planVaultLock(config, Math.random) } : null;
        const x = s.waysX + (s.bonusGame?.winX ?? 0) + s.triggerX + (p ? featureWorst(p) : 0);
        return { s, p, win: cents(x * bet) };
      },
      (c) => c.win,
      undefined,
      undefined,
      { isBonus: (c) => c.p !== null }
    );
    spin = chosen.s;
    plans = chosen.p;
  }
  if (TEST_FORCE_BONUS_GAME && !spin.bonusGame && !reward) {
    spin = { ...spin, bonusGame: planBonusGame(config, bet, Math.random) };
  }

  const waysWin = cents(spin.waysX * bet);
  const bonusGame: BonusGameResult | null = spin.bonusGame ? { ...spin.bonusGame, amount: cents(spin.bonusGame.winX * bet) } : null;
  let trigger: FeatureTrigger | null = null;
  if (spin.triggers) {
    const redTotal = cents(spin.triggerX * bet);
    if (reward) {
      const rewardPlan = planRewardFreeGame(config, bet, reward.amount - redTotal);
      pending = {
        bet,
        plans: { free: rewardPlan.plan, vault: planVaultLock(config, Math.random) },
        reward: { rewardId: reward.rewardId, extraCents: rewardPlan.extraCents },
      };
    } else {
      pending = { bet, plans: plans ?? { free: planFreeGame(config, Math.random), vault: planVaultLock(config, Math.random) } };
    }
    trigger = { redTotal, forced: reward ? "free" : null };
  }
  const winAmount = cents(waysWin + (bonusGame?.amount ?? 0) + (trigger?.redTotal ?? 0));
  return {
    grid: spin.grid,
    wayWins: spin.ev.wayWins,
    waysWin,
    bonusGame,
    trigger,
    winAmount,
    balance: cents(currentBalance - bet + winAmount),
  };
}

// --- Features ---------------------------------------------------------------------------------

export interface FeatureStart {
  kind: FeatureKind;
  spins: number;
  bet: number;
  /** A Player Reward round's id (sent with every spin log). */
  rewardId: string | null;
}

/** The player picked a feature after the trigger. */
export function chooseFeature(kind: FeatureKind): FeatureStart {
  if (!pending) throw new Error("No feature to choose");
  const p = pending;
  pending = null;
  const pick: FeatureKind = p.reward ? "free" : kind;
  const plan = pick === "free" ? p.plans.free : p.plans.vault;
  const config = getFortuneLuckRtpConfig();
  const spins = p.reward ? plan.spins.length : pick === "free" ? config.freeGame.spins : config.vaultLock.spins;
  active = { kind: pick, plan, next: 0, bet: p.bet, totalWin: 0, shownSpins: spins, ...(p.reward ? { reward: p.reward } : {}) };
  return { kind: pick, spins, bet: p.bet, rewardId: p.reward?.rewardId ?? null };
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
 * and start the Bonus Choice (chooseFeature). Both bonuses are planned here, within the house hold. */
export async function buyFeature(bet: number, currentBalance: number): Promise<BuyResponse> {
  if (pending || active) throw new Error("Finish the feature first");
  const config = getFortuneLuckRtpConfig();
  if (!(config.buyFeatureX > 0)) throw new Error("Special Feature is off");
  const cost = cents(bet * config.buyFeatureX);
  if (currentBalance < cost) throw new Error("Insufficient balance");
  await ensureHold(FORTUNE_LUCK_GAME_ID);
  const spin = forcedTrigger(config, bet);
  const redTotal = cents(spin.triggerX * bet);
  const plans = drawWithinHold(
    FORTUNE_LUCK_GAME_ID,
    cost,
    () => ({ free: planFreeGame(config, Math.random), vault: planVaultLock(config, Math.random) }),
    (p) => cents(redTotal + featureWorst(p) * bet)
  );
  pending = { bet, plans };
  return { grid: spin.grid, trigger: { redTotal, forced: null }, cost, balance: cents(currentBalance - cost + redTotal) };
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
  rewardId: string | null;
};

/** Plays the feature's next spin. */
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
    // A reward's extra cents ride on the pot (its whole pay), counted up across the round.
    const extraSoFar = round.reward ? round.reward.extraCents.slice(0, index + 1).reduce((s, c) => s + c, 0) / 100 : 0;
    const potPaid = last ? cents(pot + extraSoFar) : 0;
    base = { kind: "free", spin, spinWin, pot: cents(pot + extraSoFar), potPaid };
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
    rewardId: round.reward?.rewardId ?? null,
  };
  if (last) active = null;
  return result;
}

// --- Config / log -----------------------------------------------------------------------------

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

/** Fire-and-forget: records a finished spin for the admin dashboard (and the stored balance). */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  grid: Grid | string[][];
  balanceAfter: number;
  rewardId?: string | null;
}): Promise<void> {
  const reelSymbols = params.grid.length > 0 && typeof params.grid[0][0] === "string" ? (params.grid as string[][]) : gridForLog(params.grid as Grid);
  await apiClient.post(`/api/games/${FORTUNE_LUCK_GAME_ID}/spin-log`, {
    betAmount: params.betAmount,
    winAmount: params.winAmount,
    reelSymbols,
    balanceAfter: params.balanceAfter,
    tier: null,
    rewardId: params.rewardId ?? null,
  });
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
