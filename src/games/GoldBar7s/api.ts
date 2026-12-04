/**
 * Gold Bar 7s — RNG, paytable, the Brick Bonus and balance are all computed in the browser, the
 * same way as Crazy 7 (see Crazy7/api.ts). The game math itself lives in engine.ts; this file adds
 * the admin's saved config (synced from the server before the game finishes loading), the bonus
 * round state between spins, and the fire-and-forget spin log for the admin dashboard.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../shared/rtpRules";
import { solveByKnob } from "../shared/rtpSolve";
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { claimPlayerReward, planRewardRound, rewardWaiting, type RewardSample } from "../shared/playerReward";
import {
  BRICK_TRIGGER_COUNT,
  LINE_COUNT,
  PAYLINES,
  baseSpin,
  cloneConfig,
  computeStats,
  defaultConfig,
  evaluate,
  drawGrid,
  isValidConfig,
  planBonus,
  type BonusPlan,
  type FreeSpinPlan,
  type Grid,
  type GoldBar7sRtpConfig,
  type GoldBar7sStats,
  type LineWin,
} from "./engine";

export * from "./engine";

export const GOLD_BAR_7S_GAME_ID = "gold-bar-7s";
export const DEFAULT_GB7_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/**
 * TESTING SWITCH — true: every paid spin lands exactly 5 Gold Bricks, so the Brick Bonus starts on
 * every spin. Only changes what's played; the admin RTP numbers ignore it. Keep false when live.
 */
export const TEST_FORCE_BONUS = false;

const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

// --- Saved config -----------------------------------------------------------------------------

const RTP_CONFIG_STORAGE_KEY = "texas-slots-goldbar7s-rtp-config";
/** Storage key the General RTP page reads the config from. */
export const GOLD_BAR_7S_RTP_STORAGE_KEY = RTP_CONFIG_STORAGE_KEY;

export function getGoldBar7sDefaultConfig(): GoldBar7sRtpConfig {
  return defaultConfig(DEFAULT_GB7_TARGET_RTP_PERCENT);
}

/** The admin's saved config (synced from the server), or the default when there's none / it
 * doesn't fit the rules (whole-number pays, target inside the RTP band). */
export function getGoldBar7sRtpConfig(): GoldBar7sRtpConfig {
  try {
    const raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
    if (raw === null) return getGoldBar7sDefaultConfig();
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidConfig(parsed) || !isTargetRtpInBand(parsed.targetRtpPercent)) return getGoldBar7sDefaultConfig();
    return cloneConfig(parsed);
  } catch {
    return getGoldBar7sDefaultConfig();
  }
}

export function setGoldBar7sRtpConfig(config: GoldBar7sRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable — the setting just won't persist */
  }
}

export function syncGoldBar7sRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer(GOLD_BAR_7S_GAME_ID, RTP_CONFIG_STORAGE_KEY);
}

export function saveGoldBar7sRtpConfigToServer(config: GoldBar7sRtpConfig): Promise<void> {
  return saveRtpConfigToServer(GOLD_BAR_7S_GAME_ID, config);
}

// --- Spin ---------------------------------------------------------------------------------------

/** What the Brick Bonus intro shows: the bricks collected and the Brick Value they add up to. */
export interface BonusStart {
  triggerValues: number[];
  collectDraws: number[];
  startValue: number;
  freeSpins: number;
}

export interface FreeSpinInfo {
  /** Brick Value each Gold Brick paid on this spin. */
  brickValue: number;
  /** Money paid by the bricks on this spin. */
  brickWin: number;
  /** Money paid by lines on this spin. */
  lineWin: number;
  /** Free spins this spin added (5+ bricks). */
  addedSpins: number;
  /** Brick Value from the next spin on. */
  brickValueAfter: number;
}

export interface RoundResult {
  /** Total won by the bonus (the trigger spin's own win not included). */
  totalWin: number;
  spinsPlayed: number;
  /** Paid at the end because no brick landed in the whole round (money), else 0. */
  consolation: number;
}

export interface SpinResponse {
  grid: Grid;
  lineWins: LineWin[];
  brickPositions: [number, number][];
  /** This spin's total win (money). On the last free spin it includes the round's consolation. */
  winAmount: number;
  /** Base spin only: the Brick Bonus it starts, else null. */
  bonusStart: BonusStart | null;
  /** Free spin only. */
  freeSpin: FreeSpinInfo | null;
  /** Present only on the free spin that ends the round. */
  roundResult: RoundResult | null;
  /** Free spins still to play after this spin (0 outside a round). */
  freeSpinsRemaining: number;
  balance: number;
  /** A Player Reward round's free spin: the reward it pays (sent with the spin log). */
  rewardId: string | null;
}

/** The bonus round in play — module-level so it survives between spinRequest calls (lost on a page
 * reload, like Crazy 7's). */
let activeRound: {
  plan: BonusPlan;
  next: number;
  bet: number;
  totalWin: number;
  /** Spins shown so far: the award plus every retrigger that has landed. */
  shownSpins: number;
  /** A Player Reward round: the reward, and per spin the cents added to its win so the round pays
   * exactly the reward (see shared/playerReward.ts). */
  reward?: { rewardId: string; extraCents: number[] };
} | null = null;

// --- Player Rewards ---------------------------------------------------------------------------

/** A reward round's free spin, for the pool: a free spin with fewer than 5 Gold Bricks (no
 * retrigger, so the Brick Value stays `brickValue` all round), or - half the time - one off richer
 * reels (few symbols, so the lines win more). Pay in x of the bet: lines + bricks x Brick Value. */
function rewardSample(config: GoldBar7sRtpConfig, brickValue: number): (rng: () => number) => RewardSample<FreeSpinPlan> {
  return (rng) => {
    let source = config;
    if (rng() < 0.5) {
      const few = [...config.tiers].sort(() => rng() - 0.5).slice(0, 1 + Math.floor(rng() * 3));
      source = { ...config, tiers: few.map((t) => ({ key: t.key, frequencyPercent: 1 + rng() * 9 })) };
    }
    const grid = drawGrid(source, rng, true);
    const ev = evaluate(grid, config);
    const bricks = ev.brickPositions.length;
    const brickWinX = bricks * brickValue;
    const winX = ev.lineWinX + brickWinX;
    const spin: FreeSpinPlan = { grid, brickValue, lineWinX: ev.lineWinX, brickWinX, winX, addedSpins: 0, brickValueAfter: brickValue };
    const payX = bricks >= BRICK_TRIGGER_COUNT ? -1 : Number.isInteger(Math.round(winX * 1e6) / 1e6) ? Math.round(winX) : -1;
    return { outcome: spin, payX };
  };
}

/** The Brick Bonus for a reward: the trigger's real collect (bricks + draws = Brick Value), then
 * free spins whose wins add up to exactly the reward - no retrigger, no consolation. */
function planRewardBonus(config: GoldBar7sRtpConfig, triggerGrid: Grid, bet: number, amount: number): { plan: BonusPlan; extraCents: number[] } {
  const base = planBonus(config, triggerGrid, Math.random);
  const planned = planRewardRound({
    spins: config.brick.freeSpins,
    amountCents: Math.round(amount * 100),
    betCents: Math.round(bet * 100),
    sample: rewardSample(config, base.startValue),
    keyOf: (s) => {
      const lines = evaluate(s.grid, config).lineWins;
      if (lines.length === 0) return s.brickWinX > 0 ? "BRICK" : null;
      return lines.reduce((a, b) => (b.multiplier > a.multiplier ? b : a)).payKey;
    },
  });
  const spins = planned.map((p) => p.outcome);
  return {
    plan: { ...base, spins, consolationX: 0, totalX: spins.reduce((s, x) => s + x.winX, 0) },
    extraCents: planned.map((p) => p.extraCents),
  };
}

const cents = (x: number) => Math.round(x * 100) / 100;

/** TEST_FORCE_BONUS: `grid` with exactly 5 Gold Bricks, one per reel. */
function withFiveBricks(config: GoldBar7sRtpConfig): Grid {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { grid } = baseSpin({ ...config, brick: { ...config.brick, baseChancePercent: 0 } }, Math.random);
    grid.forEach((reel) => {
      const rows = reel.map((c, row) => (c.symbol === "BLANK" ? -1 : row)).filter((r) => r >= 0);
      const row = rows[Math.floor(Math.random() * rows.length)];
      reel[row] = { symbol: "BRICK", value: [1, 1, 2, 3, 5][Math.floor(Math.random() * 5)] };
    });
    if (evaluate(grid, config).brickPositions.length === BRICK_TRIGGER_COUNT) return grid;
  }
  return baseSpin(config, Math.random).grid;
}

/** One spin, decided locally. `isFreeSpin` is a hint only — the module's own round state decides.
 * Returns the balance after the spin (bet taken, this spin's win added). */
export async function spinRequest(bet: number, isFreeSpin: boolean, currentBalance: number): Promise<SpinResponse> {
  const actuallyFree = activeRound !== null && activeRound.next < activeRound.plan.spins.length;
  if (isFreeSpin !== actuallyFree) {
    console.warn("GoldBar7s spinRequest: isFreeSpin disagreed with the round state — using the round state.");
  }
  const config = getGoldBar7sRtpConfig();

  if (actuallyFree && activeRound) {
    const round = activeRound;
    const extraCents = round.reward?.extraCents[round.next] ?? 0;
    const spin = round.plan.spins[round.next++];
    const ev = evaluate(spin.grid, config);
    // The reward's cents that don't divide by the bet ride on this spin's win (its lines first).
    const extra = extraCents / 100;
    const lineWin = cents(spin.lineWinX * round.bet + (spin.lineWinX > 0 ? extra : 0));
    const brickWin = cents(spin.brickWinX * round.bet + (spin.lineWinX <= 0 && spin.brickWinX > 0 ? extra : 0));
    let winAmount = cents(lineWin + brickWin);
    round.shownSpins += spin.addedSpins;
    let roundResult: RoundResult | null = null;
    if (round.next >= round.plan.spins.length) {
      const consolation = cents(round.plan.consolationX * round.bet);
      winAmount = cents(winAmount + consolation);
      round.totalWin = cents(round.totalWin + winAmount);
      roundResult = { totalWin: round.totalWin, spinsPlayed: round.plan.spins.length, consolation };
      activeRound = null;
    } else {
      round.totalWin = cents(round.totalWin + winAmount);
    }
    return {
      grid: spin.grid,
      lineWins: ev.lineWins,
      brickPositions: ev.brickPositions,
      winAmount,
      bonusStart: null,
      freeSpin: { brickValue: spin.brickValue, brickWin, lineWin, addedSpins: spin.addedSpins, brickValueAfter: spin.brickValueAfter },
      roundResult,
      freeSpinsRemaining: activeRound ? activeRound.shownSpins - activeRound.next : 0,
      balance: cents(currentBalance + winAmount),
      rewardId: round.reward?.rewardId ?? null,
    };
  }

  // A Player Reward waiting: this paid spin lands the Gold Bricks that start its Brick Bonus
  // (claimed on the server first).
  const reward = rewardWaiting() ? await claimPlayerReward(GOLD_BAR_7S_GAME_ID) : null;
  let grid = TEST_FORCE_BONUS || reward ? withFiveBricks(config) : baseSpin(config, Math.random).grid;
  // The Vendor's house hold (shared/houseHold.ts): a paid spin — together with the whole Brick
  // Bonus it triggers, planned right here — may never pay more than the hold; otherwise it's drawn
  // again. The bonus then plays its plan. Player Rewards aren't limited.
  let heldPlan: ReturnType<typeof planBonus> | null = null;
  if (!TEST_FORCE_BONUS && !reward) {
    await ensureHold(GOLD_BAR_7S_GAME_ID);
    const first = grid;
    let usedFirst = false;
    const chosen = drawWithinHold(
      GOLD_BAR_7S_GAME_ID,
      bet,
      () => {
        const g = usedFirst ? baseSpin(config, Math.random).grid : ((usedFirst = true), first);
        const e = evaluate(g, config);
        const plan = e.brickPositions.length >= BRICK_TRIGGER_COUNT ? planBonus(config, g, Math.random) : null;
        const roundX = plan ? plan.spins.reduce((sum, sp) => sum + sp.lineWinX + sp.brickWinX, 0) + plan.consolationX : 0;
        return { g, plan, win: cents((e.lineWinX + roundX) * bet) };
      },
      (c) => c.win,
      undefined,
      undefined,
      // a reward boost with a lot left: free-spins rounds land more often
      { isBonus: (c) => c.plan !== null }
    );
    grid = chosen.g;
    heldPlan = chosen.plan;
  }
  const ev = evaluate(grid, config);
  const winAmount = cents(ev.lineWinX * bet);
  let bonusStart: BonusStart | null = null;
  if (ev.brickPositions.length >= BRICK_TRIGGER_COUNT) {
    const rewardPlan = reward ? planRewardBonus(config, grid, bet, reward.amount) : null;
    const plan = rewardPlan ? rewardPlan.plan : heldPlan ?? planBonus(config, grid, Math.random);
    activeRound = {
      plan,
      next: 0,
      bet,
      totalWin: 0,
      shownSpins: rewardPlan ? plan.spins.length : config.brick.freeSpins,
      ...(reward && rewardPlan ? { reward: { rewardId: reward.rewardId, extraCents: rewardPlan.extraCents } } : {}),
    };
    bonusStart = {
      triggerValues: plan.triggerValues,
      collectDraws: plan.collectDraws,
      startValue: plan.startValue,
      freeSpins: activeRound.shownSpins,
    };
  }
  return {
    grid,
    lineWins: ev.lineWins,
    brickPositions: ev.brickPositions,
    winAmount,
    bonusStart,
    freeSpin: null,
    roundResult: null,
    freeSpinsRemaining: activeRound ? activeRound.shownSpins - activeRound.next : 0,
    balance: cents(currentBalance - bet + winAmount),
    rewardId: null,
  };
}

export interface GoldBar7sConfigResponse {
  lineCount: number;
  betLevels: number[];
  minBet: number;
  maxBet: number;
  paylines: typeof PAYLINES;
}

export async function getGoldBar7sConfig(): Promise<GoldBar7sConfigResponse> {
  return {
    lineCount: LINE_COUNT,
    betLevels: BET_LEVELS,
    minBet: BET_LEVELS[0],
    maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    paylines: PAYLINES,
  };
}

/** The grid as plain strings for the spin log: a Gold Brick carries its value ("BRICK:5"). */
export function gridForLog(grid: Grid): string[][] {
  return grid.map((reel) => reel.map((c) => (c.symbol === "BRICK" ? `BRICK:${c.value}` : c.symbol)));
}

/** Fire-and-forget: records a finished spin for the admin dashboard (and the stored balance). */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  grid: Grid;
  balanceAfter: number;
  /** A Player Reward round's free spin. */
  rewardId?: string | null;
}): Promise<void> {
  await apiClient.post(`/api/games/${GOLD_BAR_7S_GAME_ID}/spin-log`, {
    betAmount: params.betAmount,
    winAmount: params.winAmount,
    reelSymbols: gridForLog(params.grid),
    balanceAfter: params.balanceAfter,
    tier: null,
    rewardId: params.rewardId ?? null,
  });
}

// --- RTP measurement + solve (admin) ----------------------------------------------------------

/** Base spins per measurement (bonus rounds make wins heavy-tailed). */
export const GB7_SIMS = 2_000_000;
const SOLVE_STEP_SIMS = 400_000;

export function computeGoldBar7sStats(
  config: GoldBar7sRtpConfig,
  opts: { sims?: number; seed?: number; onProgress?: (fraction: number) => void } = {}
): Promise<GoldBar7sStats> {
  return computeStats(config, { sims: opts.sims ?? GB7_SIMS, seed: opts.seed, onProgress: opts.onProgress });
}

/**
 * Keeps the target RTP by changing only the losing share (forcedLossPercent) — symbol weights,
 * pays and the Gold Brick settings stay exactly as set. `reachable` is false when the game already
 * pays under the target with no forced losses at all (lower the losing share's sources instead:
 * raise pays, weights or the Gold Brick chance).
 */
export async function solveGoldBar7sLoss(
  config: GoldBar7sRtpConfig,
  targetRtpPercent: number,
  onProgress?: (fraction: number) => void
): Promise<{ config: GoldBar7sRtpConfig; stats: GoldBar7sStats; reachable: boolean }> {
  const solved = await solveByKnob({
    current: config,
    set: (c, value) => ({ ...c, forcedLossPercent: value }),
    lo: 0,
    hi: 100,
    measure: async (c, progress) => (await computeGoldBar7sStats(c, { sims: SOLVE_STEP_SIMS, onProgress: progress })).rtpPercent,
    target: targetRtpPercent,
    tolerance: 0.3,
    onProgress: (f) => onProgress?.(f * 0.75),
  });
  const result = { ...solved.config, targetRtpPercent };
  const stats = await computeGoldBar7sStats(result, {
    seed: Math.floor(Math.random() * 2 ** 31),
    onProgress: (f) => onProgress?.(0.75 + f * 0.25),
  });
  return { config: result, stats, reachable: solved.reachable };
}
