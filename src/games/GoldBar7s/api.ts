/**
 * Gold Bar 7s — RNG, paytable, the Brick Bonus and balance are all computed in the browser, the
 * same way as Crazy 7 (see Crazy7/api.ts). The game math itself lives in engine.ts; this file adds
 * the admin's saved config (synced from the server before the game finishes loading), the bonus
 * round state between spins, and the fire-and-forget spin log for the admin dashboard.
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
  type GoldBar7sRtpConfig,
  type GoldBar7sStats,
  type LineWin,
} from "./engine";
import { roundPlayer, type ServerSpin } from "../shared/serverPlay";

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

// --- Player Rewards ---------------------------------------------------------------------------

const rounds = roundPlayer<SpinResponse & ServerSpin>("gold-bar-7s");

/** One spin, decided and paid on the server (backEnd src/games/GoldBar7s/engine.ts). A paid spin
 * plays its whole free-spins round there too, paid with it; the round's free spins are then shown one by
 * one from it (`currentBalance`: the balance shown before the spin). */
export async function spinRequest(bet: number, _isFreeSpin = false, currentBalance = 0): Promise<SpinResponse> {
  return rounds.left > 0 ? rounds.free(currentBalance) : rounds.paid(bet);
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
