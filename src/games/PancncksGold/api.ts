/**
 * Pancnck's Gold — RNG, paytable and balance are all computed in the browser, the same way as
 * Gold Bar 7s (see GoldBar7s/api.ts). The game math lives in engine.ts; this file adds the admin's
 * saved config (synced from the server before the game finishes loading), the Player Reward free
 * spins (the game has no free spins feature of its own) and the fire-and-forget spin log.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../shared/rtpRules";
import { solveByKnob } from "../shared/rtpSolve";
import {
  LINE_COUNT,
  PAYLINES,
  cloneConfig,
  computeStats,
  defaultConfig,
  isValidConfig,
  type Grid,
  type LineWin,
  type PancncksGoldRtpConfig,
  type PancncksGoldStats,
  type ReelSymbol,
} from "./engine";
import { roundPlayer, type ServerSpin } from "../shared/serverPlay";

export * from "./engine";

export const PANCNCKS_GOLD_GAME_ID = "pancncks-gold";
export const DEFAULT_PG_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/** Total bets. Most don't split into whole cents over 30 lines, so a spin's win is worked out from
 * its total pay and rounded to the cent once (see resultOf). */
const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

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

/**
 * TESTING ONLY — set to true to make every paid spin a real board paying at least 10x the bet, so
 * the BIG / MEGA / EPIC WIN card can be checked quickly. Changes the odds completely: must be false
 * for real play.
 */
export const TEST_FORCE_BIG_WIN = false;



const rounds = roundPlayer<SpinResponse & ServerSpin>("pancncks-gold");

/** One spin, decided and paid on the server (backEnd src/games/PancncksGold/engine.ts). */
export async function spinRequest(bet: number, _currentBalance = 0): Promise<SpinResponse> {
  return rounds.paid(bet);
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
