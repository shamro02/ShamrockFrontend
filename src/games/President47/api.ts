/**
 * President 47 — RNG, paytable, free games and balance are all computed in the browser, the same
 * way as Life of Luxury / Final Thing (see LifeOfLuxury/api.ts). The admin's RTP config is synced
 * from the server before the game finishes loading (shared/serverRtpConfig.ts), and every finished
 * spin is reported to the backend's spin-log route for the admin dashboard.
 *
 * The game: 5 reels × 3 rows, 20 fixed paylines, 8 paying symbols and a WILD.
 *  - WILD substitutes for every paying symbol (not Trump / Joker), lands on reels 2–5 only (so a
 *    line always starts with a real symbol) and pays nothing of its own.
 *  - Each winning line pays bet × its x value (x of the whole bet, whole numbers, at least 1x),
 *    left to right from reel 1, 3/4/5 of a kind; every winning line is added together.
 *  - Trump (scatter, anywhere): 3+ on the screen start TRUMP_FREE_GAMES free games.
 *  - Joker (scatter, anywhere): 3 / 4 / 5+ on the screen start 20 / 50 / 100 free games.
 *    (Both on one spin: the free games add up.) Neither pays a prize of its own.
 *  - During free games every Trump that lands adds +1 free game (one Trump = one more free game;
 *    no multiplier). Jokers never appear during free games.
 *  - Every free games round pays at least a random 4x–10x of the bet in total
 *    (shared/bonusRoundMinimum.ts) — the whole round is decided up front when it starts.
 */

import { BONUS_ROUND_MIN_LOW_X, minimumWeights, planBonusRound, type MinRange } from "../shared/bonusRoundMinimum";
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../shared/rtpRules";
import { blendFrequencies, solveByBlend, solveByKnob } from "../shared/rtpSolve";
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { claimPlayerReward, planRewardRound, rewardWaiting, type RewardSample } from "../shared/playerReward";

export const PRESIDENT47_GAME_ID = "president-45";

/**
 * TESTING SWITCH — true: every normal (non-free) spin lands exactly 3 Trumps (on 3 different
 * reels), so the free games start on the very next spin. false: normal play.
 * Only changes what's played; the admin RTP numbers ignore it. Set back to false before going live.
 */
export const TEST_FORCE_3_TRUMPS = false;

export type President47Symbol =
  | "LADY"
  | "USA"
  | "AEROPLANE"
  | "FAKE"
  | "FORTY_SEVEN"
  | "K"
  | "Q"
  | "J"
  | "TRUMP"
  | "JOKER"
  | "WILD";

export type RegularSymbol = Exclude<President47Symbol, "TRUMP" | "JOKER" | "WILD">;
/** A row of the weight table: the 8 paying symbols plus WILD. */
export type TierKey = RegularSymbol | "WILD";
/** 0-indexed reels WILD can land on (reels 2–5). */
const WILD_REELS: readonly number[] = [1, 2, 3, 4];

/** Paying symbols, highest pay first. */
export const REGULAR_SYMBOLS: RegularSymbol[] = ["LADY", "USA", "AEROPLANE", "FAKE", "FORTY_SEVEN", "K", "Q", "J"];

/** grid[reelIndex][rowIndex] — row 0 = TOP, 1 = MIDDLE, 2 = BOTTOM. */
export type Grid = President47Symbol[][];

export const REEL_COUNT = 5;
export const ROW_COUNT = 3;
export const LINE_COUNT = 20;
const SCATTER_TRIGGER_COUNT = 3;
/** Safety cap on one round's length (Trumps keep adding +1). */
const MAX_FREE_GAMES_PER_ROUND = 500;

const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

/**
 * The 20 fixed paylines (row per reel), index = line number - 1. Laid out to match the number
 * badges on the frame art (forground.webp): the left column's badges (6 2 4 8 / 1 9 19 / 5 3 17)
 * sit at the row each of those lines STARTS on, the right column's (12 14 18 16 / 10 11 20 /
 * 7 15 13) at the row each of those lines ENDS on.
 */
export const PAYLINES: [number, number, number, number, number][] = [
  [1, 1, 1, 1, 1], // 1
  [0, 0, 0, 0, 0], // 2
  [2, 2, 2, 2, 2], // 3
  [0, 1, 2, 1, 0], // 4
  [2, 1, 0, 1, 2], // 5
  [0, 0, 1, 0, 0], // 6
  [2, 2, 1, 2, 2], // 7
  [0, 1, 1, 1, 0], // 8
  [1, 2, 2, 2, 1], // 9
  [1, 0, 0, 0, 1], // 10
  [1, 0, 1, 0, 1], // 11
  [2, 1, 0, 0, 0], // 12
  [0, 1, 2, 2, 2], // 13
  [1, 1, 1, 1, 0], // 14
  [1, 2, 2, 2, 2], // 15
  [2, 2, 1, 0, 0], // 16
  [2, 1, 2, 1, 2], // 17
  [1, 0, 0, 0, 0], // 18
  [1, 2, 1, 2, 1], // 19
  [0, 1, 1, 1, 1], // 20
];

// --- Types ------------------------------------------------------------------------------------

export interface LineWin {
  lineNumber: number;
  symbol: RegularSymbol;
  count: 3 | 4 | 5;
  /** x of the whole bet. */
  multiplier: number;
  finalWin: number;
  positions: [number, number][];
}

export interface ScatterResult {
  trumpCount: number;
  jokerCount: number;
  trumpPositions: [number, number][];
  jokerPositions: [number, number][];
  /** Positions to highlight: the scatters that triggered (or, in free games, every Trump). */
  positions: [number, number][];
  /** Base game only: free games this spin starts (Trump + Joker awards added up), else 0. */
  freeGamesAwarded: number;
}

export interface SpinEvaluation {
  lineWins: LineWin[];
  scatter: ScatterResult;
  finalWin: number;
  winningPositions: [number, number][];
}

export interface FreeRoundResult {
  /** Total won by the round's free games (the triggering spin's own win not included). */
  totalWin: number;
  /** Free games actually played (awarded + every Trump's +1). */
  gamesPlayed: number;
}

export interface SpinResponse {
  grid: Grid;
  evaluation: SpinEvaluation;
  winAmount: number;
  /** Base spin only: free games it starts, else null. */
  freeSpinsAwarded: number | null;
  /** Free spin only: extra free games this spin's Trumps added (0 if none). */
  extraFreeSpins: number;
  /** Present only on the free spin that ends the round. */
  freeSpinRoundResult: FreeRoundResult | null;
  /** Free games still to play in the current round after this spin (0 outside a round). */
  freeSpinsRemaining: number;
  /** A Player Reward round's free spin: the reward it pays (sent with the spin log). */
  rewardId: string | null;
  balance: number;
}

export interface SymbolPayoutRow {
  symbol: RegularSymbol;
  x3: number;
  x4: number;
  x5: number;
}

export interface ScatterRules {
  /** Each cell's own chance (0-100) of being a Trump — separate from the symbol weights. */
  trumpChancePercent: number;
  /** Each cell's own chance (0-100) of being a Joker. */
  jokerChancePercent: number;
  /** Free games from 3+ Trumps. */
  trumpFreeGames: number;
  /** Free games from 3 / 4 / 5+ Jokers. */
  jokerFreeGames: { x3: number; x4: number; x5: number };
  /** Free games each Trump adds during free games. */
  trumpExtraFreeGames: number;
}

export interface President47RtpConfig {
  targetRtpPercent: number;
  /** Draw weights of the 8 paying symbols and WILD, summing to 100 (Trump/Joker have their own
   * chances). On reel 1 the WILD row is left out (the others share its weight). */
  tiers: { key: TierKey; frequencyPercent: number }[];
  /** x of the whole bet (win = bet × x). */
  symbolPayouts: Record<RegularSymbol, { x3: number; x4: number; x5: number }>;
  scatterRules: ScatterRules;
  /** Free games round minimum range (x of the bet), set on the admin RTP page — default 4x-10x. */
  freeSpinMinRange?: MinRange;
  /** Share (%) of paid spins whose only win is a line win that are turned into a losing board —
   * raises the losing spins without touching the symbol weights, the pays or the Trump / Joker
   * chances. Default 0. */
  forcedLossPercent?: number;
}

export interface President47ConfigResponse {
  lineCount: number;
  betLevels: number[];
  minBet: number;
  maxBet: number;
  paylines: [number, number, number, number, number][];
  symbolPayouts: SymbolPayoutRow[];
  scatterRules: ScatterRules;
}

// --- Default config ---------------------------------------------------------------------------

const RTP_CONFIG_STORAGE_KEY = "texas-slots-president45-rtp-config";
export const DEFAULT_P47_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/** x of the whole bet (win = bet × x) — whole numbers, every win at least 1x. */
const DEFAULT_SYMBOL_PAYOUTS: Record<RegularSymbol, { x3: number; x4: number; x5: number }> = {
  LADY: { x3: 3, x4: 10, x5: 30 },
  USA: { x3: 3, x4: 8, x5: 25 },
  AEROPLANE: { x3: 2, x4: 6, x5: 20 },
  FAKE: { x3: 2, x4: 5, x5: 15 },
  FORTY_SEVEN: { x3: 1, x4: 3, x5: 10 },
  K: { x3: 1, x4: 2, x5: 8 },
  Q: { x3: 1, x4: 2, x5: 6 },
  J: { x3: 1, x4: 2, x5: 5 },
};

/** Default weights (table 1) — found by a simulation search for the pays above and confirmed
 * over 3M spins: 85.3% RTP, 74.7% of base spins losing, free games on 0.8% of spins. */
const BASE_TIERS: { key: TierKey; frequencyPercent: number }[] = [
  { key: "LADY", frequencyPercent: 1.802 },
  { key: "USA", frequencyPercent: 3.2783 },
  { key: "AEROPLANE", frequencyPercent: 11.1259 },
  { key: "FAKE", frequencyPercent: 9.0317 },
  { key: "FORTY_SEVEN", frequencyPercent: 16.8666 },
  { key: "K", frequencyPercent: 18.4078 },
  { key: "Q", frequencyPercent: 19.0094 },
  { key: "J", frequencyPercent: 20.0227 },
  { key: "WILD", frequencyPercent: 0.4554 },
];

const DEFAULT_SCATTER_RULES: ScatterRules = {
  trumpChancePercent: 2.592,
  jokerChancePercent: 1.5,
  trumpFreeGames: 5,
  jokerFreeGames: { x3: 20, x4: 50, x5: 100 },
  trumpExtraFreeGames: 1,
};

function cloneConfig(c: President47RtpConfig): President47RtpConfig {
  return {
    targetRtpPercent: c.targetRtpPercent,
    tiers: c.tiers.map((t) => ({ ...t })),
    symbolPayouts: Object.fromEntries(REGULAR_SYMBOLS.map((s) => [s, { ...c.symbolPayouts[s] }])) as President47RtpConfig["symbolPayouts"],
    scatterRules: { ...c.scatterRules, jokerFreeGames: { ...c.scatterRules.jokerFreeGames } },
    ...(c.freeSpinMinRange ? { freeSpinMinRange: { ...c.freeSpinMinRange } } : {}),
    ...(typeof c.forcedLossPercent === "number" ? { forcedLossPercent: c.forcedLossPercent } : {}),
  };
}

export function getPresident47DefaultConfig(): President47RtpConfig {
  return cloneConfig({
    targetRtpPercent: DEFAULT_P47_TARGET_RTP_PERCENT,
    tiers: BASE_TIERS,
    symbolPayouts: DEFAULT_SYMBOL_PAYOUTS,
    scatterRules: DEFAULT_SCATTER_RULES,
  });
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isWhole = (v: unknown): v is number => isNum(v) && Number.isInteger(v);

/** The game was President 45 until 2026-12-05 and its "47th" symbol was keyed FORTY_FIVE — configs
 * the admin saved before then still use that key, so it's renamed here instead of dropping them. */
function migrateLegacySymbolKey(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const v = value as { tiers?: unknown; symbolPayouts?: Record<string, unknown> };
  if (Array.isArray(v.tiers)) {
    v.tiers = v.tiers.map((t) => (t && typeof t === "object" && (t as { key?: unknown }).key === "FORTY_FIVE" ? { ...t, key: "FORTY_SEVEN" } : t));
  }
  if (v.symbolPayouts && typeof v.symbolPayouts === "object" && "FORTY_FIVE" in v.symbolPayouts && !("FORTY_SEVEN" in v.symbolPayouts)) {
    const { FORTY_FIVE, ...rest } = v.symbolPayouts;
    v.symbolPayouts = { ...rest, FORTY_SEVEN: FORTY_FIVE };
  }
  return value;
}

function isValidConfig(value: unknown): value is President47RtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Partial<President47RtpConfig>;
  if (!isNum(v.targetRtpPercent) || !Array.isArray(v.tiers) || !v.symbolPayouts || !v.scatterRules) return false;
  const tiersOk =
    REGULAR_SYMBOLS.every((s) => v.tiers!.some((t) => t && t.key === s && isNum(t.frequencyPercent))) &&
    v.tiers.every((t) => t && (t.key === "WILD" || REGULAR_SYMBOLS.includes(t.key as RegularSymbol)) && isNum(t.frequencyPercent)) &&
    v.tiers.reduce((sum, t) => sum + t.frequencyPercent, 0) > 0;
  const paysOk = REGULAR_SYMBOLS.every((s) => {
    const p = v.symbolPayouts![s];
    return !!p && isWhole(p.x3) && isWhole(p.x4) && isWhole(p.x5);
  });
  const r = v.scatterRules;
  const scatterOk =
    isNum(r.trumpChancePercent) &&
    r.trumpChancePercent < 30 &&
    isNum(r.jokerChancePercent) &&
    r.jokerChancePercent < 30 &&
    isWhole(r.trumpFreeGames) &&
    isWhole(r.trumpExtraFreeGames) &&
    !!r.jokerFreeGames &&
    isWhole(r.jokerFreeGames.x3) &&
    isWhole(r.jokerFreeGames.x4) &&
    isWhole(r.jokerFreeGames.x5);
  return tiersOk && paysOk && scatterOk;
}

/** The admin's saved config (synced from the server), or the default when there's none / it
 * doesn't fit the rules (whole-number pays, target inside the 50–92% band). */
export function getPresident47RtpConfig(): President47RtpConfig {
  try {
    const raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
    if (raw === null) return getPresident47DefaultConfig();
    const parsed = migrateLegacySymbolKey(JSON.parse(raw) as unknown);
    if (!isValidConfig(parsed) || !isTargetRtpInBand(parsed.targetRtpPercent)) return getPresident47DefaultConfig();
    const config = cloneConfig(parsed);
    // Saved before the WILD existed: it just never lands.
    if (!config.tiers.some((t) => t.key === "WILD")) config.tiers.push({ key: "WILD", frequencyPercent: 0 });
    return config;
  } catch {
    return getPresident47DefaultConfig();
  }
}

export function setPresident47RtpConfig(config: President47RtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable — the setting just won't persist */
  }
}

/** Storage key the table-2 builder reads table 1 from (admin/rtpTable2.ts). */
export const PRESIDENT47_RTP_STORAGE_KEY = RTP_CONFIG_STORAGE_KEY;

export function syncPresident47RtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer(PRESIDENT47_GAME_ID, RTP_CONFIG_STORAGE_KEY);
}

export function savePresident47RtpConfigToServer(config: President47RtpConfig): Promise<void> {
  return saveRtpConfigToServer(PRESIDENT47_GAME_ID, config);
}

// --- Win calculation --------------------------------------------------------------------------

const isScatter = (s: President47Symbol) => s === "TRUMP" || s === "JOKER";
const WILD = "WILD";

function evaluatePayline(
  grid: Grid,
  line: readonly number[],
  lineNumber: number,
  payouts: President47RtpConfig["symbolPayouts"],
  bet: number
): LineWin | null {
  const first = grid[0][line[0]];
  if (isScatter(first) || first === WILD) return null;
  let count = 1;
  while (count < REEL_COUNT && (grid[count][line[count]] === first || grid[count][line[count]] === WILD)) count++;
  if (count < 3) return null;
  const symbol = first as RegularSymbol;
  const runLength = count as 3 | 4 | 5;
  const multiplier = payouts[symbol][`x${runLength}`];
  if (!(multiplier > 0)) return null;
  return {
    lineNumber,
    symbol,
    count: runLength,
    multiplier,
    finalWin: multiplier * bet,
    positions: line.slice(0, runLength).map((row, reel): [number, number] => [reel, row]),
  };
}

function jokerAward(count: number, rules: ScatterRules): number {
  if (count < SCATTER_TRIGGER_COUNT) return 0;
  return count === 3 ? rules.jokerFreeGames.x3 : count === 4 ? rules.jokerFreeGames.x4 : rules.jokerFreeGames.x5;
}

function evaluateScatters(grid: Grid, rules: ScatterRules, isFreeSpin: boolean): ScatterResult {
  const trumpPositions: [number, number][] = [];
  const jokerPositions: [number, number][] = [];
  grid.forEach((reel, r) =>
    reel.forEach((s, row) => {
      if (s === "TRUMP") trumpPositions.push([r, row]);
      else if (s === "JOKER") jokerPositions.push([r, row]);
    })
  );
  const trumpCount = trumpPositions.length;
  const jokerCount = jokerPositions.length;
  if (isFreeSpin) {
    // Every Trump adds free games; Jokers do nothing during free games.
    return { trumpCount, jokerCount, trumpPositions, jokerPositions, positions: rules.trumpExtraFreeGames > 0 ? trumpPositions : [], freeGamesAwarded: 0 };
  }
  const trumpGames = trumpCount >= SCATTER_TRIGGER_COUNT ? rules.trumpFreeGames : 0;
  const jokerGames = jokerAward(jokerCount, rules);
  const positions = [...(trumpGames > 0 ? trumpPositions : []), ...(jokerGames > 0 ? jokerPositions : [])];
  return { trumpCount, jokerCount, trumpPositions, jokerPositions, positions, freeGamesAwarded: trumpGames + jokerGames };
}

/** `bet` is the total bet; each winning line pays bet × its x. finalWin is NOT rounded here (the
 * simulator works in x of the bet) — spinRequest rounds the money to cents. */
export function calculateSpinWin(grid: Grid, config: President47RtpConfig, bet: number, isFreeSpin: boolean): SpinEvaluation {
  const lineWins: LineWin[] = [];
  PAYLINES.forEach((line, i) => {
    const w = evaluatePayline(grid, line, i + 1, config.symbolPayouts, bet);
    if (w) lineWins.push(w);
  });
  const scatter = evaluateScatters(grid, config.scatterRules, isFreeSpin);
  const finalWin = lineWins.reduce((s, w) => s + w.finalWin, 0);
  const seen = new Set<string>();
  const winningPositions: [number, number][] = [];
  for (const [r, row] of [...lineWins.flatMap((w) => w.positions), ...scatter.positions]) {
    const k = `${r},${row}`;
    if (!seen.has(k)) {
      seen.add(k);
      winningPositions.push([r, row]);
    }
  }
  return { lineWins, scatter, finalWin, winningPositions };
}

// --- Grid drawing -----------------------------------------------------------------------------

function weightedSymbol(tiers: President47RtpConfig["tiers"], rng: () => number): TierKey {
  const total = tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = rng() * total;
  for (const tier of tiers) {
    roll -= tier.frequencyPercent;
    if (roll < 0) return tier.key;
  }
  return tiers[tiers.length - 1].key;
}

/** The weight rows a reel draws from — WILD only on WILD_REELS. */
function reelTiers(config: President47RtpConfig, reel: number): President47RtpConfig["tiers"] {
  return WILD_REELS.includes(reel) ? config.tiers : config.tiers.filter((t) => t.key !== WILD);
}

/** Every cell rolls on its own: Trump (its chance), else Joker (its chance — none during free
 * games, where Jokers never appear), else a paying symbol / WILD by weight. */
function drawGrid(config: President47RtpConfig, rng: () => number = Math.random, freeGame = false): Grid {
  const { trumpChancePercent } = config.scatterRules;
  const jokerChancePercent = freeGame ? 0 : config.scatterRules.jokerChancePercent;
  const grid: Grid = [];
  for (let reel = 0; reel < REEL_COUNT; reel++) {
    const tiers = reelTiers(config, reel);
    const column: President47Symbol[] = [];
    for (let row = 0; row < ROW_COUNT; row++) {
      const roll = rng() * 100;
      column.push(
        roll < trumpChancePercent ? "TRUMP" : roll < trumpChancePercent + jokerChancePercent ? "JOKER" : weightedSymbol(tiers, rng)
      );
    }
    grid.push(column);
  }
  return grid;
}

const countOf = (grid: Grid, symbol: President47Symbol) => grid.reduce((n, reel) => n + reel.filter((s) => s === symbol).length, 0);

/** forcedLossPercent: a paid spin whose only win is a line win (no free games started) is, that
 * share of the time, redrawn as a losing board — Trumps and Jokers stay where they landed, so the
 * free games chance never changes. */
function withForcedLoss(grid: Grid, config: President47RtpConfig, rng: () => number = Math.random): Grid {
  const pct = config.forcedLossPercent ?? 0;
  if (!(pct > 0)) return grid;
  const evaluation = calculateSpinWin(grid, config, 1, false);
  if (evaluation.lineWins.length === 0 || evaluation.scatter.freeGamesAwarded > 0) return grid;
  if (rng() * 100 >= pct) return grid;
  for (let attempt = 0; attempt < 40; attempt++) {
    const next: Grid = grid.map((reel, r) => reel.map((s): President47Symbol => (isScatter(s) ? s : weightedSymbol(reelTiers(config, r), rng))));
    if (calculateSpinWin(next, config, 1, false).lineWins.length === 0) return next;
  }
  return grid;
}

// --- Free games round ---------------------------------------------------------------------------

/** Lowest round minimum, in x of the bet (for the info screen). */
export const FREE_GAMES_ROUND_MIN_WIN_X = BONUS_ROUND_MIN_LOW_X;

/** Single-line pays in x of the TOTAL bet — what the round minimum can top a round up with. */
function topUpPays(config: President47RtpConfig): number[] {
  return REGULAR_SYMBOLS.flatMap((s) => {
    const p = config.symbolPayouts[s];
    return [p.x3, p.x4, p.x5].filter((x) => x > 0);
  });
}

/** A grid that pays exactly `payX` (x of the total bet) as one line win, built on the losing grid
 * it replaces. Tries every payline (several lines share their first cells, so a run on one of
 * them can also pay on another); if none fits, the other cells are re-drawn and it tries again. */
function gridPaying(config: President47RtpConfig, payX: number, replaced: Grid, rng: () => number, symbol?: RegularSymbol): Grid {
  const target = REGULAR_SYMBOLS.filter((s) => !symbol || s === symbol)
    .flatMap((s) => ([3, 4, 5] as const).map((count) => ({ symbol: s, count, x: config.symbolPayouts[s][`x${count}`] })))
    .find((c) => Math.abs(c.x - payX) < 1e-9);
  if (!target) return replaced;

  const buildOnLine = (base: Grid, line: readonly number[]): Grid => {
    const next = base.map((reel) => [...reel]);
    for (let reel = 0; reel < target.count; reel++) next[reel][line[reel]] = target.symbol;
    const after = target.count < REEL_COUNT ? next[target.count][line[target.count]] : null;
    if (after === target.symbol || after === WILD) {
      next[target.count][line[target.count]] = REGULAR_SYMBOLS.find((s) => s !== target.symbol)!;
    }
    return next;
  };
  const exact = (g: Grid) => Math.abs(calculateSpinWin(g, config, 1, true).finalWin - payX) <= 1e-9;
  const lineOrder = PAYLINES.map((_, i) => i);

  for (let attempt = 0; attempt < 30; attempt++) {
    // Re-draws use paying symbols only, so the round's Trump count (and length) never changes.
    const base =
      attempt === 0 ? replaced : replaced.map((reel, r) => reel.map((s) => (isScatter(s) ? s : weightedSymbol(reelTiers(config, r), rng))));
    for (let i = lineOrder.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [lineOrder[i], lineOrder[j]] = [lineOrder[j], lineOrder[i]];
    }
    for (const li of lineOrder) {
      const candidate = buildOnLine(base, PAYLINES[li]);
      if (exact(candidate)) return candidate;
    }
  }
  return replaced;
}

/**
 * Decides a whole free games round up front, in play order: spins are drawn until the free games
 * run out (each Trump adds trumpExtraFreeGames), then the random 4x–10x round minimum is applied
 * (shared/bonusRoundMinimum.ts) — only to spins without a Trump, so the round's length stays
 * exactly as drawn.
 */
function planFreeRound(config: President47RtpConfig, awarded: number, rng: () => number = Math.random): Grid[] {
  const grids: Grid[] = [];
  let remaining = awarded;
  while (remaining > 0 && grids.length < MAX_FREE_GAMES_PER_ROUND) {
    const grid = drawGrid(config, rng, true);
    grids.push(grid);
    remaining += countOf(grid, "TRUMP") * config.scatterRules.trumpExtraFreeGames - 1;
  }
  return planBonusRound(
    grids,
    (g) => calculateSpinWin(g, config, 1, true).finalWin,
    topUpPays(config),
    (payX, replaced) => gridPaying(config, payX, replaced, rng),
    (g) => countOf(g, "TRUMP") === 0,
    rng,
    minimumWeights(config.freeSpinMinRange),
    {
      // Varied top-ups: any symbol's 3/4/5-of-a-kind, never the same symbol twice in one top-up.
      wins: REGULAR_SYMBOLS.flatMap((symbol) =>
        ([3, 4, 5] as const).map((count) => ({ pay: config.symbolPayouts[symbol][`x${count}`], id: symbol }))
      ).filter((w) => w.pay > 0),
      build: (win, replaced) => gridPaying(config, win.pay, replaced, rng, win.id as RegularSymbol),
      keyOf: (g) => topWinSymbol(calculateSpinWin(g, config, 1, true).lineWins),
      // Trump spins may move too (to break a streak), as long as the round still lasts exactly as
      // long: the free games left must never run out before the last spin.
      canMove: () => true,
      validOrder: (plan) => {
        let left = awarded;
        for (let k = 0; k < plan.length - 1; k++) {
          left += countOf(plan[k], "TRUMP") * config.scatterRules.trumpExtraFreeGames - 1;
          if (left <= 0) return false;
        }
        return true;
      },
    }
  );
}

/** The symbol of a spin's biggest line win (null if it has none) — what the player sees it win with. */
function topWinSymbol(lineWins: LineWin[]): string | null {
  let best: LineWin | null = null;
  for (const w of lineWins) if (!best || w.finalWin > best.finalWin) best = w;
  return best?.symbol ?? null;
}

// --- Spin -------------------------------------------------------------------------------------

/** TEST_FORCE_3_TRUMPS: `grid` with exactly 3 Trumps, one on each of 3 random reels (any other
 * Trump becomes a paying symbol). */
function withThreeTrumps(grid: Grid, config: President47RtpConfig): Grid {
  const next: Grid = grid.map((reel, r) => reel.map((s): President47Symbol => (s === "TRUMP" ? weightedSymbol(reelTiers(config, r), Math.random) : s)));
  const reels = [0, 1, 2, 3, 4].sort(() => Math.random() - 0.5).slice(0, 3);
  for (const r of reels) next[r][Math.floor(Math.random() * ROW_COUNT)] = "TRUMP";
  return next;
}

// --- Player Rewards -------------------------------------------------------------------------------

/** A reward round's free spin, for the pool: a normal free spin (no Trump, so the round's length
 * is exactly the award) or — half the time — one off richer reels (few symbols, so several lines
 * win at once), which is what lets big rewards fit in the round. */
function rewardSample(config: President47RtpConfig): (rng: () => number) => RewardSample<Grid> {
  const quiet: President47RtpConfig = { ...config, scatterRules: { ...config.scatterRules, trumpChancePercent: 0, jokerChancePercent: 0 } };
  return (rng) => {
    let source = quiet;
    if (rng() < 0.5) {
      const few = [...REGULAR_SYMBOLS].sort(() => rng() - 0.5).slice(0, 1 + Math.floor(rng() * 4));
      source = {
        ...quiet,
        tiers: [...few.map((key) => ({ key: key as TierKey, frequencyPercent: 1 + rng() * 9 })), { key: "WILD" as TierKey, frequencyPercent: rng() * 2 }],
      };
    }
    const grid = drawGrid(source, rng, true);
    return { outcome: grid, payX: Math.round(calculateSpinWin(grid, config, 1, true).finalWin) };
  };
}

/** The spin that starts a reward round: no line win, and exactly the free games symbols needed — 3
 * Trumps (trumpFreeGames), or 3 / 4 / 5 Jokers when a big reward needs a longer round. */
function rewardTrigger(config: President47RtpConfig, targetX: number): { grid: Grid; games: number } {
  const r = config.scatterRules;
  // Roughly what a richer reward spin can pay; a longer round when the reward needs it.
  const needed = Math.ceil(targetX / 120);
  const options = [
    { games: r.trumpFreeGames, symbol: "TRUMP" as const, count: 3 },
    { games: r.jokerFreeGames.x3, symbol: "JOKER" as const, count: 3 },
    { games: r.jokerFreeGames.x4, symbol: "JOKER" as const, count: 4 },
    { games: r.jokerFreeGames.x5, symbol: "JOKER" as const, count: 5 },
  ].filter((o) => o.games > 0);
  const pick = options.find((o) => o.games >= needed) ?? options.reduce((a, b) => (b.games > a.games ? b : a));
  const sample = rewardSample(config);
  for (let attempt = 0; attempt < 200; attempt++) {
    const grid = sample(Math.random).outcome.map((reel) => [...reel]);
    const reels = [0, 1, 2, 3, 4].sort(() => Math.random() - 0.5);
    const cells = reels.flatMap((reel) => [0, 1, 2].map((row): [number, number] => [reel, row])).sort(() => Math.random() - 0.5);
    // One per reel first (random reels), then the rest anywhere on those reels.
    const chosen: [number, number][] = [];
    for (const reel of reels) chosen.push(cells.find(([rr]) => rr === reel)!);
    for (const c of cells) if (chosen.length < pick.count && !chosen.includes(c)) chosen.push(c);
    for (const [reel, row] of chosen.slice(0, pick.count)) grid[reel][row] = pick.symbol;
    const ev = calculateSpinWin(grid, config, 1, false);
    if (ev.lineWins.length === 0 && ev.scatter.freeGamesAwarded === pick.games) return { grid, games: pick.games };
  }
  // Practically unreachable: plain 3 Trumps.
  const grid = withThreeTrumps(drawGrid({ ...config, scatterRules: { ...r, jokerChancePercent: 0 } }), config);
  return { grid, games: calculateSpinWin(grid, config, 1, false).scatter.freeGamesAwarded };
}

/** The current free games round — module-level so it survives between spinRequest calls (lost on
 * a page reload, like Life of Luxury's). */
let activeRound: {
  plan: Grid[];
  /** A Player Reward round: the reward, and per spin the cents added to its win so the round pays
   * exactly the reward (see shared/playerReward.ts). */
  reward?: { rewardId: string; extraCents: number[] };
  totalWin: number;
  gamesPlayed: number;
  /** Free games the player has been shown so far: the award plus every extra that has LANDED.
   * (The plan already holds the whole round, extras still to come included — the counter must
   * only grow as they land, +1 per symbol, never jump ahead.) */
  shownGames: number;
} | null = null;

const cents = (x: number) => Math.round(x * 100) / 100;

/** One spin, decided locally. `isFreeSpin` is a hint only — the module's own round state decides.
 * Returns the balance after the spin (bet taken, this spin's win added). */
export async function spinRequest(bet: number, isFreeSpin: boolean, currentBalance: number): Promise<SpinResponse> {
  const actuallyFree = activeRound !== null && activeRound.plan.length > 0;
  if (isFreeSpin !== actuallyFree) {
    console.warn("President47 spinRequest: isFreeSpin disagreed with the round state — using the round state.");
  }
  const config = getPresident47RtpConfig();
  // A Player Reward waiting: this paid spin starts its round (claimed on the server first).
  const reward = !actuallyFree && rewardWaiting() ? await claimPlayerReward(PRESIDENT47_GAME_ID) : null;
  const betCents = Math.round(bet * 100);
  const trigger = reward ? rewardTrigger(config, Math.floor(Math.round(reward.amount * 100) / betCents)) : null;
  const rewardRound = actuallyFree && activeRound?.reward ? activeRound.reward : null;
  const extraCents = rewardRound ? rewardRound.extraCents.shift() ?? 0 : 0;
  let grid =
    actuallyFree && activeRound
      ? activeRound.plan.shift()!
      : trigger
        ? trigger.grid
        : TEST_FORCE_3_TRUMPS
          ? withThreeTrumps(drawGrid(config), config)
          : withForcedLoss(drawGrid(config), config);
  // The Vendor's house hold (shared/houseHold.ts): a paid spin — together with the whole free-games
  // round it triggers, planned right here — may never pay more than the hold; otherwise it's drawn
  // again. The round's free games then play their plan. Player Rewards aren't limited.
  let heldPlan: Grid[] | null = null;
  if (!actuallyFree && !trigger && !TEST_FORCE_3_TRUMPS) {
    await ensureHold(PRESIDENT47_GAME_ID);
    const lineTotal = (g: Grid, free: boolean) => calculateSpinWin(g, config, bet, free).lineWins.reduce((s, w) => s + w.finalWin, 0);
    const first = grid;
    let usedFirst = false;
    const chosen = drawWithinHold(
      PRESIDENT47_GAME_ID,
      bet,
      () => {
        const g = usedFirst ? withForcedLoss(drawGrid(config), config) : ((usedFirst = true), first);
        const awarded = calculateSpinWin(g, config, bet, false).scatter.freeGamesAwarded;
        const plan = awarded > 0 ? planFreeRound(config, awarded) : null;
        const win = lineTotal(g, false) + (plan ? plan.reduce((s, pg) => s + lineTotal(pg, true), 0) : 0);
        return { g, plan, win: cents(win) };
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
  const evaluation = calculateSpinWin(grid, config, bet, actuallyFree);
  evaluation.lineWins.forEach((w) => (w.finalWin = cents(w.finalWin)));
  // The reward's cents that don't divide by the bet ride on this spin's biggest line.
  if (extraCents !== 0 && evaluation.lineWins.length > 0) {
    const top = evaluation.lineWins.reduce((a, b) => (b.finalWin > a.finalWin ? b : a));
    top.finalWin = cents(Math.max(0, top.finalWin + extraCents / 100));
  }
  const winAmount = cents(evaluation.lineWins.reduce((s, w) => s + w.finalWin, 0));
  evaluation.finalWin = winAmount;

  let freeSpinsAwarded: number | null = null;
  let extraFreeSpins = 0;
  let freeSpinRoundResult: FreeRoundResult | null = null;

  const rewardId = rewardRound && activeRound?.reward ? activeRound.reward.rewardId : null;
  if (actuallyFree && activeRound) {
    extraFreeSpins = evaluation.scatter.trumpCount * config.scatterRules.trumpExtraFreeGames;
    activeRound.totalWin = cents(activeRound.totalWin + winAmount);
    activeRound.gamesPlayed += 1;
    activeRound.shownGames += extraFreeSpins;
    if (activeRound.plan.length === 0) {
      freeSpinRoundResult = { totalWin: activeRound.totalWin, gamesPlayed: activeRound.gamesPlayed };
      activeRound = null;
    }
  } else if (reward && trigger && evaluation.scatter.freeGamesAwarded > 0) {
    // The reward round: its free spins' wins add up to exactly the reward.
    const plan = planRewardRound({
      spins: evaluation.scatter.freeGamesAwarded,
      amountCents: Math.round(reward.amount * 100),
      betCents,
      sample: rewardSample(config),
      keyOf: (g) => topWinSymbol(calculateSpinWin(g, config, 1, true).lineWins),
    });
    activeRound = {
      plan: plan.map((p) => p.outcome),
      reward: { rewardId: reward.rewardId, extraCents: plan.map((p) => p.extraCents) },
      totalWin: 0,
      gamesPlayed: 0,
      shownGames: plan.length,
    };
    freeSpinsAwarded = plan.length;
  } else if (evaluation.scatter.freeGamesAwarded > 0) {
    freeSpinsAwarded = evaluation.scatter.freeGamesAwarded;
    activeRound = { plan: heldPlan ?? planFreeRound(config, freeSpinsAwarded), totalWin: 0, gamesPlayed: 0, shownGames: freeSpinsAwarded };
  }

  const staked = actuallyFree ? 0 : bet;
  return {
    grid,
    evaluation,
    winAmount,
    freeSpinsAwarded,
    extraFreeSpins,
    freeSpinRoundResult,
    freeSpinsRemaining: activeRound ? activeRound.shownGames - activeRound.gamesPlayed : 0,
    rewardId,
    balance: cents(currentBalance - staked + winAmount),
  };
}

export async function getPresident47Config(): Promise<President47ConfigResponse> {
  const config = getPresident47RtpConfig();
  return {
    lineCount: LINE_COUNT,
    betLevels: BET_LEVELS,
    minBet: BET_LEVELS[0],
    maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    paylines: PAYLINES,
    symbolPayouts: REGULAR_SYMBOLS.map((symbol) => ({ symbol, ...config.symbolPayouts[symbol] })),
    scatterRules: config.scatterRules,
  };
}

/** Fire-and-forget: records a finished spin for the admin dashboard (and the stored balance). */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  reelSymbols: President47Symbol[][];
  balanceAfter: number;
  /** A Player Reward round's free spin. */
  rewardId?: string | null;
}): Promise<void> {
  await apiClient.post(`/api/games/${PRESIDENT47_GAME_ID}/spin-log`, { ...params, tier: null });
}

// --- RTP measurement + solve (admin) ----------------------------------------------------------

/** Base spins per measurement — the 100-game Joker rounds make wins heavy-tailed. */
export const P47_SIMS = 2_000_000;
const CHUNK = 25_000;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface President47Stats {
  rtpPercent: number;
  /** % of base spins with no win and no free games. */
  lossPercent: number;
  /** % of base spins that start free games. */
  freeGamesPercent: number;
  /** Share of the RTP paid by free games, in RTP points. */
  freeGamesRtpPercent: number;
}

/** Simulates `sims` base spins at a 1-unit bet, each with the whole free games round it starts,
 * exactly as spinRequest plays them. Seeded, so (config, seed) always gives the same numbers. */
export async function computePresident47Stats(
  config: President47RtpConfig,
  opts: { sims?: number; seed?: number; onProgress?: (fraction: number) => void } = {}
): Promise<President47Stats> {
  const sims = opts.sims ?? P47_SIMS;
  const rng = mulberry32(opts.seed ?? 0xc0ffee);
  let total = 0;
  let fgTotal = 0;
  let losses = 0;
  let triggers = 0;
  for (let i = 0; i < sims; i++) {
    if (opts.onProgress && i > 0 && i % CHUNK === 0) {
      opts.onProgress(i / sims);
      await new Promise((r) => setTimeout(r, 0));
    }
    const base = calculateSpinWin(withForcedLoss(drawGrid(config, rng), config, rng), config, 1, false);
    total += base.finalWin;
    const awarded = base.scatter.freeGamesAwarded;
    if (base.finalWin === 0 && awarded === 0) losses++;
    if (awarded === 0) continue;
    triggers++;
    for (const grid of planFreeRound(config, awarded, rng)) fgTotal += calculateSpinWin(grid, config, 1, true).finalWin;
  }
  opts.onProgress?.(1);
  return {
    rtpPercent: ((total + fgTotal) / sims) * 100,
    lossPercent: (losses / sims) * 100,
    freeGamesPercent: (triggers / sims) * 100,
    freeGamesRtpPercent: (fgTotal / sims) * 100,
  };
}

/** Solver shapes (pays never change): `lean` leans on J/Q, `rich` on the picture symbols. The
 * Trump/Joker chances stay as set — they're the free games frequency the admin chose. */
const LEAN_WEIGHTS: Record<TierKey, number> = { LADY: 2, USA: 2.5, AEROPLANE: 3, FAKE: 3.5, FORTY_SEVEN: 9, K: 15, Q: 30, J: 34, WILD: 1 };
const RICH_WEIGHTS: Record<TierKey, number> = { LADY: 10, USA: 10, AEROPLANE: 11, FAKE: 12, FORTY_SEVEN: 13, K: 13, Q: 13, J: 13, WILD: 5 };

function withWeights(config: President47RtpConfig, weights: Record<TierKey, number>): President47RtpConfig {
  return { ...cloneConfig(config), tiers: config.tiers.map((t) => ({ ...t, frequencyPercent: weights[t.key] })) };
}

const SOLVE_STEP_SIMS = 400_000;

/** Finds symbol weights that return `targetRtpPercent` (pays and the Trump/Joker chances stay
 * as set), then re-measures the result on a fresh seed. */
export async function solvePresident47Weights(
  config: President47RtpConfig,
  targetRtpPercent: number,
  onProgress?: (fraction: number) => void
): Promise<{ config: President47RtpConfig; stats: President47Stats; reachable: boolean }> {
  const solved = await solveByBlend({
    current: config,
    lean: withWeights(config, LEAN_WEIGHTS),
    rich: withWeights(config, RICH_WEIGHTS),
    blend: (a, b, t) => ({ ...cloneConfig(a), tiers: blendFrequencies(a.tiers, b.tiers, t) }),
    measure: async (c, progress) => (await computePresident47Stats(c, { sims: SOLVE_STEP_SIMS, onProgress: progress })).rtpPercent,
    target: targetRtpPercent,
    tolerance: 0.3,
    onProgress: (f) => onProgress?.(f * 0.75),
  });
  const result = { ...solved.config, targetRtpPercent };
  const stats = await computePresident47Stats(result, {
    seed: Math.floor(Math.random() * 2 ** 31),
    onProgress: (f) => onProgress?.(0.75 + f * 0.25),
  });
  return { config: result, stats, reachable: solved.reachable };
}

/**
 * Keeps the target RTP by changing only the losing share (forcedLossPercent) — symbol weights,
 * pays and the free spins chance stay exactly as set. Used when the free spins minimum range (or
 * anything else) moves the RTP. `reachable` is false when the game already pays under the target
 * with no forced losses at all (its weights need "Solve for target" instead).
 */
export async function solvePresident47Loss(
  config: President47RtpConfig,
  targetRtpPercent: number,
  onProgress?: (fraction: number) => void
): Promise<{ config: President47RtpConfig; stats: President47Stats; reachable: boolean }> {
  const solved = await solveByKnob({
    current: config,
    set: (c, value) => ({ ...c, forcedLossPercent: value }),
    lo: 0,
    hi: 100,
    measure: async (c, progress) => (await computePresident47Stats(c, { sims: SOLVE_STEP_SIMS, onProgress: progress })).rtpPercent,
    target: targetRtpPercent,
    tolerance: 0.3,
    onProgress: (f) => onProgress?.(f * 0.75),
  });
  const result = { ...solved.config, targetRtpPercent };
  const stats = await computePresident47Stats(result, {
    seed: Math.floor(Math.random() * 2 ** 31),
    onProgress: (f) => onProgress?.(0.75 + f * 0.25),
  });
  return { config: result, stats, reachable: solved.reachable };
}
