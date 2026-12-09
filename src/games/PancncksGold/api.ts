/**
 * Pancnck's Gold — RNG, paytable and balance are all computed in the browser, the same way as
 * Gold Bar 7s (see GoldBar7s/api.ts). The game math lives in engine.ts; this file adds the admin's
 * saved config (synced from the server before the game finishes loading), the Player Reward free
 * spins (the game has no free spins feature of its own) and the fire-and-forget spin log.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../shared/rtpRules";
import { solveByKnob } from "../shared/rtpSolve";
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { RewardFreeSpins, claimPlayerReward, rewardWaiting, startRewardFreeSpins } from "../shared/playerReward";
import {
  LINE_COUNT,
  PAYLINES,
  cloneConfig,
  computeStats,
  defaultConfig,
  isValidConfig,
  playSpin,
  type Board,
  type Grid,
  type LineWin,
  type PancncksGoldRtpConfig,
  type PancncksGoldStats,
  type ReelSymbol,
} from "./engine";

export * from "./engine";

export const PANCNCKS_GOLD_GAME_ID = "pancncks-gold";
export const DEFAULT_PG_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/** Total bets. Most don't split into whole cents over 30 lines, so a spin's win is worked out from
 * its total pay and rounded to the cent once (see resultOf). */
const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

const cents = (x: number) => Math.round(x * 100) / 100;

// --- Saved config -----------------------------------------------------------------------------

const RTP_CONFIG_STORAGE_KEY = "texas-slots-pancncksgold-rtp-config";
/** Storage key the General RTP page reads the config from. */
export const PANCNCKS_GOLD_RTP_STORAGE_KEY = RTP_CONFIG_STORAGE_KEY;

export function getPancncksGoldDefaultConfig(): PancncksGoldRtpConfig {
  return defaultConfig(DEFAULT_PG_TARGET_RTP_PERCENT);
}

/** The admin's saved config (synced from the server), or the default when there's none / it
 * doesn't fit the rules (whole-number pays, target inside the RTP band). */
export function getPancncksGoldRtpConfig(): PancncksGoldRtpConfig {
  try {
    const raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
    if (raw === null) return getPancncksGoldDefaultConfig();
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidConfig(parsed) || !isTargetRtpInBand(parsed.targetRtpPercent)) return getPancncksGoldDefaultConfig();
    return cloneConfig(parsed);
  } catch {
    return getPancncksGoldDefaultConfig();
  }
}

export function setPancncksGoldRtpConfig(config: PancncksGoldRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable — the setting just won't persist */
  }
}

export function syncPancncksGoldRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer(PANCNCKS_GOLD_GAME_ID, RTP_CONFIG_STORAGE_KEY);
}

export function savePancncksGoldRtpConfigToServer(config: PancncksGoldRtpConfig): Promise<void> {
  return saveRtpConfigToServer(PANCNCKS_GOLD_GAME_ID, config);
}

// --- Spin ---------------------------------------------------------------------------------------

export interface SpinResponse {
  /** What the reels stop on (WILDs included). */
  landed: ReelSymbol[][];
  /** The same screen with each WILD turned into its multiplier — what pays. */
  grid: Grid;
  lineWins: LineWin[];
  /** Each line's win in money, in lineWins order. */
  lineWinAmounts: number[];
  winAmount: number;
  balance: number;
  /** A Player Reward free spin: the reward it pays (sent with the spin log), else null. */
  rewardId: string | null;
}

/** A spin's result at `bet` (money), the reward's odd cents (if any) on its biggest line. */
/** A spin's result at `bet` (money). The win is the spin's total pay x the line bet, rounded to the
 * cent once (rounding each line would add up the rounding on small bets); the per-line amounts are
 * for display. The reward's odd cents (if any) ride on the biggest line. */
function resultOf(board: Board, bet: number, lineWins: LineWin[], extraCents = 0): Omit<SpinResponse, "balance" | "rewardId"> {
  const lineBet = bet / LINE_COUNT;
  const totalX = lineWins.reduce((s, w) => s + w.winX, 0);
  const extra = lineWins.length > 0 ? extraCents / 100 : 0;
  const winAmount = cents(totalX * lineBet + extra);
  const lineWinAmounts = lineWins.map((w) => cents(w.winX * lineBet));
  if (extra !== 0) {
    const top = lineWinAmounts.indexOf(Math.max(...lineWinAmounts));
    lineWinAmounts[top] = cents(lineWinAmounts[top] + extra);
  }
  return { landed: board.landed, grid: board.grid, lineWins, lineWinAmounts, winAmount };
}

/**
 * TESTING ONLY — set to true to make every paid spin a real board paying at least 10x the bet, so
 * the BIG / MEGA / EPIC WIN card can be checked quickly. Changes the odds completely: must be false
 * for real play.
 */
export const TEST_FORCE_BIG_WIN = false;

type RewardOutcome = { board: Board; lineWins: LineWin[] };

/** A Player Reward being paid as free spins (this game has no free spins feature of its own): the
 * paid spin that claims it plays as normal, then REWARD_FREE_SPINS free spins whose wins add up to
 * exactly the reward. Lost on a page reload (the server keeps the unpaid part for later). */
let rewardRun: RewardFreeSpins<RewardOutcome> | null = null;

/** The reward free spins still to play ({ left, total }), or null when none. While some are left,
 * the next spin is one of them: free, at the bet the reward was claimed at. */
export function rewardFreeSpinsState(): { left: number; total: number } | null {
  return rewardRun && rewardRun.left > 0 ? { left: rewardRun.left, total: rewardRun.total } : null;
}

/** One spin, decided locally. Returns the balance after the spin (bet taken unless it's a reward
 * free spin, this spin's win added). */
export async function spinRequest(bet: number, currentBalance: number): Promise<SpinResponse> {
  // A reward free spin: no bet, its planned (real) result, the reward's odd cents on its win.
  if (rewardRun && rewardRun.left > 0) {
    const run = rewardRun;
    const spin = run.next()!;
    if (run.left <= 0) rewardRun = null;
    const result = resultOf(spin.outcome.board, run.bet, spin.outcome.lineWins, spin.outcome.lineWins.length > 0 ? spin.extraCents : 0);
    return { ...result, balance: cents(currentBalance + result.winAmount), rewardId: run.rewardId };
  }

  const config = getPancncksGoldRtpConfig();
  // The Vendor's house hold (shared/houseHold.ts): a spin may never pay more than the hold — one
  // that would is drawn again.
  await ensureHold(PANCNCKS_GOLD_GAME_ID);
  const result = drawWithinHold(
    PANCNCKS_GOLD_GAME_ID,
    bet,
    () => {
      const { board, ev } = playSpin(config, Math.random);
      if (TEST_FORCE_BIG_WIN) {
        // first real board that pays 10x the bet or more (see TEST_FORCE_BIG_WIN)
        for (let i = 0; i < 200_000; i++) {
          const s = playSpin({ ...config, forcedLossPercent: 0 }, Math.random);
          const r = resultOf(s.board, bet, s.ev.lineWins);
          if (r.winAmount >= bet * 10) return r;
        }
      }
      return resultOf(board, bet, ev.lineWins);
    },
    (r) => r.winAmount
  );

  // A Player Reward waiting: claimed now, paid by the free spins that follow this one.
  const reward = rewardWaiting() ? await claimPlayerReward(PANCNCKS_GOLD_GAME_ID) : null;
  if (reward) {
    const natural = { ...config, forcedLossPercent: 0 };
    rewardRun = startRewardFreeSpins<RewardOutcome>({
      reward,
      bet,
      sample: (rng) => {
        const s = playSpin(natural, rng);
        return { outcome: { board: s.board, lineWins: s.ev.lineWins }, winCents: Math.round(resultOf(s.board, bet, s.ev.lineWins).winAmount * 100) };
      },
      keyOf: (o) => (o.lineWins.length > 0 ? o.lineWins.reduce((a, b) => (b.winX > a.winX ? b : a)).payKey : null),
    });
  }

  return { ...result, balance: cents(currentBalance - bet + result.winAmount), rewardId: null };
}

export interface PancncksGoldConfigResponse {
  lineCount: number;
  betLevels: number[];
  minBet: number;
  maxBet: number;
  paylines: typeof PAYLINES;
}

export async function getPancncksGoldConfig(): Promise<PancncksGoldConfigResponse> {
  return {
    lineCount: LINE_COUNT,
    betLevels: BET_LEVELS,
    minBet: BET_LEVELS[0],
    maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    paylines: PAYLINES,
  };
}

/** Fire-and-forget: records a finished spin for the admin dashboard (and the stored balance). */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  grid: Grid;
  balanceAfter: number;
  /** A Player Reward free spin. */
  rewardId?: string | null;
}): Promise<void> {
  await apiClient.post(`/api/games/${PANCNCKS_GOLD_GAME_ID}/spin-log`, {
    betAmount: params.betAmount,
    winAmount: params.winAmount,
    reelSymbols: params.grid,
    balanceAfter: params.balanceAfter,
    tier: null,
    rewardId: params.rewardId ?? null,
  });
}

// --- RTP measurement + solve (admin) ----------------------------------------------------------

/** Spins per measurement. */
export const PG_SIMS = 1_000_000;
const SOLVE_STEP_SIMS = 300_000;

export function computePancncksGoldStats(
  config: PancncksGoldRtpConfig,
  opts: { sims?: number; seed?: number; onProgress?: (fraction: number) => void } = {}
): Promise<PancncksGoldStats> {
  return computeStats(config, { sims: opts.sims ?? PG_SIMS, seed: opts.seed, onProgress: opts.onProgress });
}

/**
 * Keeps the target RTP by changing only the losing share (forcedLossPercent) — symbol weights,
 * pays and the Wild multipliers stay exactly as set. `reachable` is false when the reels already
 * pay under the target with no forced losses at all (raise the weights of the paying symbols, the
 * Wild or the pays instead).
 */
export async function solvePancncksGoldLoss(
  config: PancncksGoldRtpConfig,
  targetRtpPercent: number,
  onProgress?: (fraction: number) => void
): Promise<{ config: PancncksGoldRtpConfig; stats: PancncksGoldStats; reachable: boolean }> {
  const solved = await solveByKnob({
    current: config,
    set: (c, value) => ({ ...c, forcedLossPercent: value }),
    lo: 0,
    hi: 100,
    measure: async (c, progress) => (await computePancncksGoldStats(c, { sims: SOLVE_STEP_SIMS, onProgress: progress })).rtpPercent,
    target: targetRtpPercent,
    tolerance: 0.3,
    onProgress: (f) => onProgress?.(f * 0.75),
  });
  const result = { ...solved.config, targetRtpPercent };
  const stats = await computePancncksGoldStats(result, {
    seed: Math.floor(Math.random() * 2 ** 31),
    onProgress: (f) => onProgress?.(0.75 + f * 0.25),
  });
  return { config: result, stats, reachable: solved.reachable };
}
