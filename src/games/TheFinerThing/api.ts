/**
 * Final Thing's RNG, paytable, and balance are all computed entirely in the browser — RTP and
 * odds are configured client-side (see the RTP control below) and every spin resolves locally, on
 * the same tick, instead of over the network. Everything below (other than `logSpinResult`) is a
 * faithful port of what used to live in `backEnd/src/games/TheFinerThing/{config,winCalc,engine}.ts`
 * and `backEnd/src/games/TheFinerThing/routes.ts`'s free-spin-round bookkeeping — this game is a
 * replica of Life of Luxury under a new name/id (same tier keys, same math), so this file mirrors
 * `frontEnd/src/games/LifeOfLuxury/api.ts` closely; see that file for the fuller derivation
 * comments on the RTP formula. Kept as the same exported function names/signatures as the old
 * network calls (`getTheFinerThingConfig`, `spinRequest`) so `TheFinerThingGame.tsx` didn't need
 * type changes — `spinRequest` gains one new parameter (`currentBalance`), the same shape Life of
 * Luxury's already-offline `spinRequest` uses, since this game's `SpinResponse` already carries a
 * `balance` field.
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/TheFinerThing/routes.ts`) that just records the already-decided
 * result into the same `SpinHistory` collection every other game uses, so Final Thing spins
 * show up in the admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It
 * never influences gameplay — the spin itself is fully decided above before this is called.
 */

import {
  BONUS_ROUND_MIN_LOW_X,
  breakStreaks,
  distinctPays,
  minimumWeights,
  rollBonusRoundMinimum,
  splitTopUp,
  type MinRange,
  type TopUpWin,
} from "../shared/bonusRoundMinimum";
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, isTargetRtpInBand, wholeX } from "../shared/rtpRules";
import { blendFrequencies, solveByBlend, solveByKnob } from "../shared/rtpSolve";
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { claimPlayerReward, planRewardRound, rewardWaiting, type RewardSample } from "../shared/playerReward";

export type TheFinerThingSymbol =
  | "AEROPLANE"
  | "BOAT"
  | "CAR"
  | "RING"
  | "MONEY"
  | "WATCH"
  | "GOLD_BAR"
  | "SILVER_BAR"
  | "BRONZE_BAR"
  | "WILD"
  | "COIN";

/** grid[reelIndex][rowIndex] — row 0 = TOP, 1 = MIDDLE, 2 = BOTTOM. Every cell is always
 * filled (plain classic 5x3 grid). */
export type Grid = TheFinerThingSymbol[][];

export interface LineWin {
  lineNumber: number;
  symbol: Exclude<TheFinerThingSymbol, "COIN" | "WILD">;
  count: 3 | 4 | 5;
  multiplier: number;
  finalWin: number;
  positions: [number, number][];
}

export interface ScatterResult {
  count: number;
  win: number;
  positions: [number, number][];
  triggered: boolean;
}

export interface SpinEvaluation {
  lineWins: LineWin[];
  scatter: ScatterResult;
  finalWin: number;
  winningPositions: [number, number][];
}

export interface SpinResponse {
  grid: Grid;
  evaluation: SpinEvaluation;
  winAmount: number;
  /** Present only for a base (non-free) spin's Coin trigger — a coin during an already-active
   * free-spins round still pays its scatter cash prize but never re-awards more free spins. */
  freeSpinsAwarded: number | null;
  /** Present only on the free spin that finishes the round — "total win × (wilds seen across the
   * round + 1)" bonus (see the module-level `activeRound` bookkeeping below). bonusWin is already
   * folded into `balance` above; totalWin is the round's pre-bonus sum for display. */
  freeSpinRoundResult: {
    totalWin: number;
    wildCount: number;
    multiplier: number;
    bonusWin: number;
    finalWin: number;
  } | null;
  balance: number;
  meta: { forced: boolean };
  /** A Player Reward round's free spin: the reward it pays (sent with the spin log). */
  rewardId: string | null;
}

export interface SymbolPayoutRow {
  symbol: Exclude<TheFinerThingSymbol, "COIN" | "WILD">;
  x3: number;
  x4: number;
  x5: number;
}

export interface ScatterConfig {
  symbol: "COIN";
  triggerCount: number;
  /** Coin's own independent per-cell chance (0-100) — separate from the reel-strip weights. */
  chancePercent: number;
  x3: number;
  x4: number;
  x5: number;
  freeSpinsAwarded: number;
}

export interface TheFinerThingConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  lineCount: number;
  betLevels: number[];
  minBet: number;
  maxBet: number;
  paylines: [number, number, number, number, number][];
  symbolPayouts: SymbolPayoutRow[];
  symbolWeights: Partial<Record<TheFinerThingSymbol, number>>;
  scatter: ScatterConfig;
}

// --- Game shape — ported verbatim from backEnd/src/games/TheFinerThing/config.ts -------------

type RegularSymbol = Exclude<TheFinerThingSymbol, "COIN" | "WILD">;

const REGULAR_SYMBOLS: RegularSymbol[] = [
  "AEROPLANE",
  "BOAT",
  "CAR",
  "RING",
  "MONEY",
  "WATCH",
  "GOLD_BAR",
  "SILVER_BAR",
  "BRONZE_BAR",
];

const WILD_SYMBOL: TheFinerThingSymbol = "WILD";
const SCATTER_SYMBOL: TheFinerThingSymbol = "COIN";

/** 0-indexed reels the wild is allowed to land on — reels 2/3/4 in player-facing (1-indexed)
 * terms, never reel 1 or reel 5. */
const WILD_ALLOWED_REELS: readonly number[] = [1, 2, 3];

const REEL_COUNT = 5;
const ROW_COUNT = 3;
const LINE_COUNT = 15;
const SCATTER_TRIGGER_COUNT = 3;

const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

/** The 15 fixed payline patterns — one row index (0=top/1=mid/2=bottom) per reel. */
const PAYLINES: [number, number, number, number, number][] = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [2, 1, 0, 1, 2],
  [0, 1, 2, 1, 0],
  [0, 0, 1, 2, 2],
  [2, 2, 1, 0, 0],
  [1, 2, 1, 0, 1],
  [1, 0, 1, 2, 1],
  [0, 1, 0, 1, 0],
  [2, 1, 2, 1, 2],
  [0, 1, 1, 1, 0],
  [2, 1, 1, 1, 2],
  [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1],
];

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ------------

export interface TheFinerThingRtpConfig {
  targetRtpPercent: number;
  /** 9 regular symbols + WILD, summing to 100% — reel-strip draw weight only. COIN is
   * deliberately not a row here: it's rolled as its own independent per-cell chance
   * (scatterRules.chancePercent), never a share of this table. */
  tiers: { key: TheFinerThingSymbol; frequencyPercent: number }[];
  symbolPayouts: Record<RegularSymbol, { x3: number; x4: number; x5: number }>;
  scatterRules: { chancePercent: number; x3: number; x4: number; x5: number; freeSpinsAwarded: number };
  /** Free spins round minimum range (x of the bet), set on the admin RTP page — default 4x-10x. */
  freeSpinMinRange?: MinRange;
  /** Share (%) of paid spins whose only win is a plain line win that are turned into a losing
   * board — raises the losing spins to pay for a bigger free spins minimum without touching the
   * symbol weights, the pays or the free spins (Coin) chance. Default 0. */
  forcedLossPercent?: number;
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-thefinerthing-rtp-config";

/** Default reel-strip weights (9 symbols + WILD), summing to 100 — same shape as Life of
 * Luxury's (this game is its replica). */
const BASE_TIERS: { key: TheFinerThingSymbol; frequencyPercent: number }[] = [
  // Fitted by solveTheFinerThingWeights to the pays below (~79.5% of spins lose), with the Coin
  // chance below, so the default config returns the 85% target (random 4x-10x free-spin round
  // minimum included) — measured by simulation: 85.16% over 4M rounds.
  { key: "AEROPLANE", frequencyPercent: 4.066 },
  { key: "BOAT", frequencyPercent: 6.0989 },
  { key: "CAR", frequencyPercent: 8.6031 },
  { key: "RING", frequencyPercent: 10.6361 },
  { key: "MONEY", frequencyPercent: 12.1979 },
  { key: "WATCH", frequencyPercent: 12.7432 },
  { key: "GOLD_BAR", frequencyPercent: 13.7597 },
  { key: "SILVER_BAR", frequencyPercent: 14.8503 },
  { key: "BRONZE_BAR", frequencyPercent: 15.1229 },
  { key: "WILD", frequencyPercent: 1.9217 },
];

const DEFAULT_SYMBOL_PAYOUTS: Record<RegularSymbol, { x3: number; x4: number; x5: number }> = {
  // Whole-number x of the bet per line (house rule, see shared/rtpRules.ts). Every 3-of-a-kind
  // pays at least 2x so a line win is always a real profit, never just the bet back.
  AEROPLANE: { x3: 4, x4: 20, x5: 150 },
  BOAT: { x3: 3, x4: 10, x5: 50 },
  CAR: { x3: 2, x4: 6, x5: 25 },
  RING: { x3: 2, x4: 5, x5: 12 },
  MONEY: { x3: 2, x4: 4, x5: 10 },
  WATCH: { x3: 2, x4: 3, x5: 8 },
  GOLD_BAR: { x3: 2, x4: 3, x5: 8 },
  SILVER_BAR: { x3: 2, x4: 3, x5: 6 },
  BRONZE_BAR: { x3: 2, x4: 3, x5: 5 },
};

// 3 Coins pay no cash prize — they just award the free games (a 1x "prize" only gave the bet back).
// Coin chance re-measured at 3.1% with the 2x round minimum below so the default returns ~90%.
const DEFAULT_SCATTER_RULES = { chancePercent: 2.96, x3: 0, x4: 3, x5: 19, freeSpinsAwarded: 10 };

export function getTheFinerThingDefaultConfig(): TheFinerThingRtpConfig {
  return {
    targetRtpPercent: DEFAULT_TFT_TARGET_RTP_PERCENT,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
    symbolPayouts: Object.fromEntries(
      Object.entries(DEFAULT_SYMBOL_PAYOUTS).map(([k, v]) => [k, { ...v }])
    ) as Record<RegularSymbol, { x3: number; x4: number; x5: number }>,
    scatterRules: { ...DEFAULT_SCATTER_RULES },
  };
}

function isValidConfig(value: unknown): value is TheFinerThingRtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.targetRtpPercent === "number" &&
    Array.isArray(v.tiers) &&
    v.tiers.length > 0 &&
    typeof v.symbolPayouts === "object" &&
    v.symbolPayouts !== null &&
    typeof v.scatterRules === "object" &&
    v.scatterRules !== null
  );
}

/** Reads the admin's saved RTP config from localStorage — falls back to the fresh default if
 * nothing's been saved yet, the stored value is corrupt/malformed, or localStorage itself is
 * unavailable (private browsing, etc.). */
export function getTheFinerThingRtpConfig(): TheFinerThingRtpConfig {
  try {
    const raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
    if (raw === null) return getTheFinerThingDefaultConfig();
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidConfig(parsed)) return getTheFinerThingDefaultConfig();
    return applyHouseRules(parsed);
  } catch {
    return getTheFinerThingDefaultConfig();
  }
}

/** House rules (see shared/rtpRules.ts): every pay a whole-number x of the bet and a target inside the 50-92% band.
 * RTP here can only be measured by simulation (too slow to re-fit on every load), so a
 * saved config that breaks these rules is replaced by the default — which already follows them —
 * until the admin re-tunes it (Solve on the RTP page) and saves again. */
function applyHouseRules(config: TheFinerThingRtpConfig): TheFinerThingRtpConfig {
  const whole = (x: number) => wholeX(x) === x;
  const pays = Object.values(config.symbolPayouts).flatMap((p) => [p.x3, p.x4, p.x5]);
  const { x3, x4, x5 } = config.scatterRules;
  const compliant = isTargetRtpInBand(config.targetRtpPercent) && [...pays, x3, x4, x5].every(whole);
  return compliant ? config : getTheFinerThingDefaultConfig();
}

/** Persists a new RTP config — takes effect on the very next spin (spinRequest re-reads this on
 * every call, see below), no reload or cross-tab wiring needed. Silently no-ops if localStorage
 * isn't available. */
export function setTheFinerThingRtpConfig(config: TheFinerThingRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads, before its loading screen finishes. */
export function syncTheFinerThingRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer("the-finer-thing", RTP_CONFIG_STORAGE_KEY);
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveTheFinerThingRtpConfigToServer(config: TheFinerThingRtpConfig): Promise<void> {
  return saveRtpConfigToServer("the-finer-thing", config);
}

// --- RTP measurement + solve ----------------------------------------------------------------
//
// RTP is measured by simulating whole rounds with the game's own drawGrid/calculateSpinWin: a
// closed form can't capture the round-end wild bonus exactly (bonus = round total × wilds seen,
// and the wilds that raise the multiplier also create the line wins it multiplies).

/** The default config's own target — the default weights are solved to return it. */
export const DEFAULT_TFT_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/** Rounds per measurement. The wild bonus multiplies a whole free-spins round by ~10x, so wins
 * are heavy-tailed and ~2M rounds is what ~1% accuracy costs (run in chunks so the page stays
 * responsive). */
export const TFT_SIMS = 2_000_000;
const CHUNK = 25_000;

/** Deterministic seeded PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface TheFinerThingStats {
  rtpPercent: number;
  /** Percent of base spins that pay nothing at all — informational. */
  lossPercent: number;
  /** Percent of base spins that start free spins. */
  freeGamesPercent: number;
  /** RTP (%) paid by the free spins rounds alone (the rest of rtpPercent is regular wins). */
  freeGamesRtpPercent: number;
}

/** Simulates `sims` base spins at a 1-unit bet, each with the full free-spins round (and its
 * round-end wild bonus) it triggers, exactly as spinRequest plays them. Seeded, so a given
 * (config, seed) always gives the same numbers. */
export async function computeTheFinerThingStats(
  config: TheFinerThingRtpConfig,
  opts: { sims?: number; seed?: number; onProgress?: (fraction: number) => void } = {}
): Promise<TheFinerThingStats> {
  const sims = opts.sims ?? TFT_SIMS;
  const rng = mulberry32(opts.seed ?? 0xc0ffee);
  const { tiers, symbolPayouts, scatterRules } = config;
  let total = 0;
  let losses = 0;
  let triggers = 0;
  let fgTotal = 0;
  for (let i = 0; i < sims; i++) {
    if (i > 0 && i % CHUNK === 0) {
      opts.onProgress?.(i / sims);
      await new Promise((r) => setTimeout(r, 0));
    }
    const base = calculateSpinWin(withForcedLoss(drawGrid(tiers, scatterRules.chancePercent, rng), config, rng), symbolPayouts, 1, scatterRules);
    total += base.finalWin;
    if (base.finalWin === 0) losses++;
    if (!base.scatter.triggered) continue;
    triggers++;

    let roundWin = 0;
    let wilds = 0;
    for (const grid of planFreeRound(config, scatterRules.freeSpinsAwarded, rng)) {
      wilds += countWilds(grid);
      roundWin += calculateSpinWin(grid, symbolPayouts, 1, scatterRules).finalWin;
    }
    total += roundWin + roundWin * wilds;
    fgTotal += roundWin + roundWin * wilds;
  }
  opts.onProgress?.(1);
  return { rtpPercent: (total / sims) * 100, lossPercent: (losses / sims) * 100, freeGamesPercent: (triggers / sims) * 100, freeGamesRtpPercent: (fgTotal / sims) * 100 };
}

/** Weight shapes the solver slides toward (pays never change — house rule, see
 * shared/rtpRules.ts): `lean` puts the weight on the cheap symbols with few Wilds and fewer Coins;
 * `rich` leans on the big symbols and Wilds. */
const LEAN_WEIGHTS: Record<TheFinerThingSymbol, number> = {
  AEROPLANE: 4, BOAT: 6, CAR: 8, RING: 10, MONEY: 12, WATCH: 13, GOLD_BAR: 14, SILVER_BAR: 16, BRONZE_BAR: 16.5, WILD: 0.5,
  COIN: 0,
};
const LEAN_COIN_PERCENT = 2;
const RICH_WEIGHTS: Record<TheFinerThingSymbol, number> = {
  AEROPLANE: 3, BOAT: 6, CAR: 8, RING: 12, MONEY: 12, WATCH: 12, GOLD_BAR: 12, SILVER_BAR: 12, BRONZE_BAR: 12, WILD: 11,
  COIN: 0,
};
const RICH_COIN_PERCENT = 4;

function withShape(config: TheFinerThingRtpConfig, weights: Record<TheFinerThingSymbol, number>, coinPercent: number): TheFinerThingRtpConfig {
  return {
    ...config,
    tiers: config.tiers.map((t) => ({ ...t, frequencyPercent: weights[t.key] ?? t.frequencyPercent })),
    scatterRules: { ...config.scatterRules, chancePercent: coinPercent },
  };
}

function blendShapes(a: TheFinerThingRtpConfig, b: TheFinerThingRtpConfig, t: number): TheFinerThingRtpConfig {
  const coin = a.scatterRules.chancePercent * (1 - t) + b.scatterRules.chancePercent * t;
  return {
    ...a,
    tiers: blendFrequencies(a.tiers, b.tiers, t),
    scatterRules: { ...a.scatterRules, chancePercent: Math.round(coin * 100) / 100 },
  };
}

/** Rounds per solver step — each bisection step only needs to tell "above / below target". */
const SOLVE_STEP_SIMS = 400_000;

/**
 * Finds reel weights (and the Coin chance) that make the game return `targetRtpPercent` — every
 * pay stays exactly as set. Slides the weights from the current config toward the lean or rich
 * shape above and bisects on a fixed seed; the result is then re-measured on a fresh seed for an
 * honest estimate. `reachable` is false when even the lean/rich end can't get there.
 */
export async function solveTheFinerThingWeights(
  config: TheFinerThingRtpConfig,
  targetRtpPercent: number,
  onProgress?: (fraction: number) => void
): Promise<{ config: TheFinerThingRtpConfig; stats: TheFinerThingStats; reachable: boolean }> {
  const solved = await solveByBlend({
    current: config,
    lean: withShape(config, LEAN_WEIGHTS, LEAN_COIN_PERCENT),
    rich: withShape(config, RICH_WEIGHTS, RICH_COIN_PERCENT),
    blend: blendShapes,
    measure: async (c, progress) => (await computeTheFinerThingStats(c, { sims: SOLVE_STEP_SIMS, onProgress: progress })).rtpPercent,
    target: targetRtpPercent,
    tolerance: 0.3,
    onProgress: (f) => onProgress?.(f * 0.75),
  });
  const result = { ...solved.config, targetRtpPercent };
  const stats = await computeTheFinerThingStats(result, {
    seed: Math.floor(Math.random() * 2 ** 31),
    onProgress: (f) => onProgress?.(0.75 + f * 0.25),
  });
  return { config: result, stats, reachable: solved.reachable };
}

// --- Win-calc — ported verbatim from backEnd/src/games/TheFinerThing/winCalc.ts --------------

type SymbolPayoutTable = Record<RegularSymbol, { x3: number; x4: number; x5: number }>;

function symbolsOnLine(grid: Grid, line: readonly [number, number, number, number, number]): TheFinerThingSymbol[] {
  return line.map((row, reel) => grid[reel][row]);
}

/**
 * Evaluates a single payline: the longest run of one regular symbol starting at reel 1
 * (left-to-right), minimum 3, with WILD substituting for whatever symbol the run started with.
 * COIN (the scatter) breaks a run exactly like a mismatched symbol would.
 */
function evaluatePayline(
  grid: Grid,
  line: readonly [number, number, number, number, number],
  lineNumber: number,
  paytable: SymbolPayoutTable,
  bet: number
): LineWin | null {
  const symbols = symbolsOnLine(grid, line);
  const first = symbols[0];
  if (first === SCATTER_SYMBOL || first === WILD_SYMBOL) return null;

  let count = 1;
  while (count < symbols.length && (symbols[count] === first || symbols[count] === WILD_SYMBOL)) count++;
  if (count < 3) return null;

  const matched = first as RegularSymbol;
  const runLength = count as 3 | 4 | 5;
  const multiplier = runLength === 3 ? paytable[matched].x3 : runLength === 4 ? paytable[matched].x4 : paytable[matched].x5;
  const positions: [number, number][] = line.slice(0, runLength).map((row, reel) => [reel, row]);

  return {
    lineNumber,
    symbol: matched,
    count: runLength,
    multiplier,
    finalWin: multiplier * bet,
    positions,
  };
}

function evaluateAllPaylines(grid: Grid, paytable: SymbolPayoutTable, bet: number): LineWin[] {
  return PAYLINES.map((line, i) => evaluatePayline(grid, line, i + 1, paytable, bet)).filter(
    (w): w is LineWin => w !== null
  );
}

/** COIN can land anywhere on the 5x3 grid, doesn't need a payline. 3+ anywhere pays a multiple of
 * the bet and — on a base spin only — triggers free spins. "5" means 5 or more. */
function calculateScatterWin(grid: Grid, bet: number, scatterRules: TheFinerThingRtpConfig["scatterRules"]): ScatterResult {
  const positions: [number, number][] = [];
  grid.forEach((reel, reelIndex) => {
    reel.forEach((symbol, rowIndex) => {
      if (symbol === SCATTER_SYMBOL) positions.push([reelIndex, rowIndex]);
    });
  });

  const count = positions.length;
  if (count < SCATTER_TRIGGER_COUNT) return { count, win: 0, positions, triggered: false };

  const multiplier = count === 3 ? scatterRules.x3 : count === 4 ? scatterRules.x4 : scatterRules.x5;
  return { count, win: multiplier * bet, positions, triggered: true };
}

function calculateSpinWin(
  grid: Grid,
  paytable: SymbolPayoutTable,
  bet: number,
  scatterRules: TheFinerThingRtpConfig["scatterRules"]
): SpinEvaluation {
  const lineWins = evaluateAllPaylines(grid, paytable, bet);
  const scatter = calculateScatterWin(grid, bet, scatterRules);

  const lineWinTotal = lineWins.reduce((sum, w) => sum + w.finalWin, 0);
  const finalWin = lineWinTotal + scatter.win;

  const winningPositions: [number, number][] = [];
  for (const w of lineWins) winningPositions.push(...w.positions);

  return { lineWins, scatter, finalWin, winningPositions };
}

// --- Grid drawing — ported from backEnd/src/games/TheFinerThing/engine.ts --------------------

/** Weighted-random symbol pick from the admin-configured `tiers` table — reads the admin's saved
 * tier table fresh on every call, so a change saved from the RTP admin tab takes effect on the
 * very next spin. */
function weightedSymbol(tiers: { key: TheFinerThingSymbol; frequencyPercent: number }[], rng: () => number): TheFinerThingSymbol {
  const total = tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = rng() * total;
  for (const tier of tiers) {
    roll -= tier.frequencyPercent;
    if (roll < 0) return tier.key;
  }
  return tiers[tiers.length - 1].key;
}

/** Every cell independently rolls: is this COIN (its own admin-configured chance)? If not, draw
 * from the 10-row weight table (9 payers + WILD) — except on a reel outside WILD_ALLOWED_REELS,
 * where WILD's row is excluded first (the remaining 9 payers' proportions renormalize
 * automatically), so WILD can never land there. */
function drawGrid(
  tiers: { key: TheFinerThingSymbol; frequencyPercent: number }[],
  scatterChancePercent: number,
  rng: () => number = Math.random
): Grid {
  const tiersNoWild = tiers.filter((t) => t.key !== "WILD");
  const grid: Grid = [];
  for (let reel = 0; reel < REEL_COUNT; reel++) {
    const reelTiers = WILD_ALLOWED_REELS.includes(reel) ? tiers : tiersNoWild;
    const column: TheFinerThingSymbol[] = [];
    for (let row = 0; row < ROW_COUNT; row++) {
      column.push(rng() * 100 < scatterChancePercent ? SCATTER_SYMBOL : weightedSymbol(reelTiers, rng));
    }
    grid.push(column);
  }
  return grid;
}

/** forcedLossPercent: a paid spin whose only win is a plain line win (no Coins paying or
 * triggering) is, that share of the time, redrawn as a losing board — the Coins stay where they
 * landed, so the free spins chance and the Coin prizes are untouched. */
function withForcedLoss(grid: Grid, config: TheFinerThingRtpConfig, rng: () => number = Math.random): Grid {
  const pct = config.forcedLossPercent ?? 0;
  if (!(pct > 0)) return grid;
  const evaluation = calculateSpinWin(grid, config.symbolPayouts, 1, config.scatterRules);
  if (evaluation.lineWins.length === 0 || evaluation.scatter.triggered || evaluation.scatter.win > 0) return grid;
  if (rng() * 100 >= pct) return grid;
  const tiersNoWild = config.tiers.filter((t) => t.key !== "WILD");
  for (let attempt = 0; attempt < 40; attempt++) {
    const next = grid.map((reel, r) =>
      reel.map((s) => (s === SCATTER_SYMBOL ? s : weightedSymbol(WILD_ALLOWED_REELS.includes(r) ? config.tiers : tiersNoWild, rng)))
    );
    if (calculateSpinWin(next, config.symbolPayouts, 1, config.scatterRules).lineWins.length === 0) return next;
  }
  return grid;
}

// --- Free-spin round minimum ---------------------------------------------------------------

/** The lowest a round's minimum can be, in x of the bet (for the info screen): every free-spins
 * round pays at least a random 4x-10x of its bet in total, after the wild bonus. */
export const FREE_SPIN_ROUND_MIN_WIN_X = BONUS_ROUND_MIN_LOW_X;

function countWilds(grid: Grid): number {
  return grid.reduce((sum, reel) => sum + reel.filter((s) => s === WILD_SYMBOL).length, 0);
}

/** `grid` with a `count`-of-a-kind of `symbol` on the middle payline, the run broken right after
 * it so it pays exactly that count. */
function withMiddleLine(grid: Grid, symbol: RegularSymbol, count: 3 | 4 | 5): Grid {
  const next = grid.map((reel) => [...reel]);
  for (let reel = 0; reel < count; reel++) next[reel][1] = symbol;
  if (count < REEL_COUNT) next[count][1] = REGULAR_SYMBOLS.find((s) => s !== symbol) ?? symbol;
  return next;
}

/** The symbol of a spin's biggest line win (null if none) — what the player sees it win with. */
function topWinSymbol(grid: Grid, config: TheFinerThingRtpConfig): string | null {
  let best: LineWin | null = null;
  for (const w of calculateSpinWin(grid, config.symbolPayouts, 1, config.scatterRules).lineWins) if (!best || w.finalWin > best.finalWin) best = w;
  return best?.symbol ?? null;
}

/** `grid` (a spin with no win) with one `win.id` run on a random payline paying exactly `win.pay`
 * (x of the bet) — only on paylines free of Wilds and Coins, so the round's wild count and Coin
 * prizes never change. Null if no payline fits. */
function lineWinOn(grid: Grid, win: TopUpWin, config: TheFinerThingRtpConfig, rng: () => number): Grid | null {
  const symbol = win.id as RegularSymbol;
  const count = ([3, 4, 5] as const).find((n) => config.symbolPayouts[symbol]?.[`x${n}`] === win.pay);
  if (!count) return null;
  const order = PAYLINES.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const wildsBefore = countWilds(grid);
  for (const li of order) {
    const line: readonly number[] = PAYLINES[li];
    const cells = line.slice(0, count).map((row, reel) => grid[reel][row]);
    if (cells.some((c) => c === WILD_SYMBOL || c === SCATTER_SYMBOL)) continue;
    const after = count < REEL_COUNT ? grid[count][line[count]] : null;
    if (after === WILD_SYMBOL) continue;
    const next = grid.map((reel) => [...reel]);
    for (let reel = 0; reel < count; reel++) next[reel][line[reel]] = symbol;
    if (after !== null && after === symbol) next[count][line[count]] = REGULAR_SYMBOLS.find((s) => s !== symbol)!;
    const pay = calculateSpinWin(next, config.symbolPayouts, 1, config.scatterRules).finalWin;
    if (Math.abs(pay - win.pay) < 1e-9 && countWilds(next) === wildsBefore) return next;
  }
  return null;
}

/**
 * Decides a whole free-spins round up front (`count` grids, in play order), random minimum
 * included. A short round — spin wins × (wilds seen + 1) under its freshly drawn minimum
 * (shared/bonusRoundMinimum.ts) — gets the smallest win that covers the gap after the wild
 * multiplier, paid as 1-3 different symbols on random blank spins (see splitTopUp); if that can't
 * be placed, the original top-up (topUpGreedy) is used. The round is then re-ordered so no symbol
 * wins 3 spins in a row (order never changes the total). Shared by spinRequest and the RTP
 * simulator (seeded `rng`). Pays here are per 1 unit of bet.
 */
function planFreeRound(config: TheFinerThingRtpConfig, count: number, rng: () => number = Math.random): Grid[] {
  const grids = Array.from({ length: count }, () => drawGrid(config.tiers, config.scatterRules.chancePercent, rng));
  if (grids.length === 0) return grids;
  const keyOf = (g: Grid) => topWinSymbol(g, config);
  const finish = (plan: Grid[]) => breakStreaks(plan, keyOf, () => true, rng);
  const winOf = (g: Grid) => calculateSpinWin(g, config.symbolPayouts, 1, config.scatterRules).finalWin;
  const wins = grids.map(winOf);
  const total = wins.reduce((a, b) => a + b, 0);
  const multiplier = grids.reduce((sum, g) => sum + countWilds(g), 0) + 1;
  const target = rollBonusRoundMinimum(rng, minimumWeights(config.freeSpinMinRange));
  if (total * multiplier >= target - 1e-9) return finish(grids);

  const needBase = target / multiplier - total;
  const blanks = grids.map((_, i) => i).filter((i) => wins[i] <= 0);
  const topUpWins: TopUpWin[] = REGULAR_SYMBOLS.flatMap((symbol) =>
    ([3, 4, 5] as const).map((n) => ({ pay: config.symbolPayouts[symbol][`x${n}`], id: symbol }))
  ).filter((w) => w.pay > 0);
  const amount = distinctPays(topUpWins.map((w) => w.pay)).find((p) => p >= needBase - 1e-9);
  if (amount !== undefined && blanks.length > 0) {
    const parts = splitTopUp(amount, topUpWins, Math.min(3, blanks.length), rng);
    if (parts) {
      const next = [...grids];
      const pool = [...blanks];
      let placed = true;
      for (const part of parts) {
        // Prefer a blank spin not next to another top-up win.
        const spread = pool.filter((i) => next[i - 1] === grids[i - 1] && next[i + 1] === grids[i + 1]);
        const from = spread.length > 0 ? spread : pool;
        const at = from[Math.floor(rng() * from.length)];
        pool.splice(pool.indexOf(at), 1);
        const built = lineWinOn(next[at], part, config, rng);
        if (!built) {
          placed = false;
          break;
        }
        next[at] = built;
      }
      if (placed) return finish(next);
    }
  }
  return finish(topUpGreedy(config, grids, target, rng));
}

/** The original top-up (fallback): a randomly chosen blank spin gets the lowest-paying middle-line
 * run that brings the round up to `target`; if one spin can't, the next random spin gets the best
 * it can, and so on. */
function topUpGreedy(config: TheFinerThingRtpConfig, grids: Grid[], target: number, rng: () => number): Grid[] {
  grids = [...grids];
  const winOf = (g: Grid) => calculateSpinWin(g, config.symbolPayouts, 1, config.scatterRules).finalWin;
  const wins = grids.map(winOf);
  const wilds = grids.map(countWilds);
  const finalOf = () => wins.reduce((a, b) => a + b, 0) * (wilds.reduce((a, b) => a + b, 0) + 1);
  if (finalOf() >= target - 1e-9) return grids;

  const shuffled = (idx: number[]) => {
    for (let i = idx.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    return idx;
  };
  const blank = grids.map((_, i) => i).filter((i) => wins[i] <= 0);
  const order = shuffled(blank.length > 0 ? blank : grids.map((_, i) => i));
  const candidates = REGULAR_SYMBOLS.flatMap((symbol) =>
    ([3, 4, 5] as const).map((count) => ({ symbol, count, pay: config.symbolPayouts[symbol][`x${count}`] }))
  )
    .filter((c) => c.pay > 0)
    .sort((x, y) => x.pay - y.pay);

  for (const i of order) {
    const before = { grid: grids[i], win: wins[i], wilds: wilds[i] };
    let best = before;
    let bestFinal = finalOf();
    for (const { symbol, count } of candidates) {
      const next = withMiddleLine(before.grid, symbol, count);
      grids[i] = next;
      wins[i] = winOf(next);
      wilds[i] = countWilds(next);
      const final = finalOf();
      if (final >= target - 1e-9) return grids;
      if (final > bestFinal) {
        best = { grid: next, win: wins[i], wilds: wilds[i] };
        bestFinal = final;
      }
    }
    grids[i] = best.grid;
    wins[i] = best.win;
    wilds[i] = best.wilds;
  }
  return grids;
}

// --- Free-spin round + spin resolution -------------------------------------------------------

/** Mirrors the old backend's `FreeSpinRound` Mongo doc — module-level so it survives between
 * spinRequest calls within a round without threading extra state through TheFinerThingGame.tsx's
 * own call site. Wiped on a page reload (no localStorage backing) — an abandoned round's
 * remaining free spins are lost on refresh instead of resuming, the same category of behavior
 * change as balance no longer persisting across refresh once a game goes fully client-side. */
let activeRound: {
  remaining: number;
  wildCount: number;
  totalWin: number;
  plan: Grid[];
  /** A Player Reward round: the reward, and per spin the cents added to its win so the round pays
   * exactly the reward (see shared/playerReward.ts). Its spins have no Wild and no Coin, so the
   * round-end wild bonus is 0 and nothing else pays. */
  reward?: { rewardId: string; extraCents: number[] };
} | null = null;

// --- Player Rewards ---------------------------------------------------------------------------

/** A reward round's free spin, for the pool: a normal free spin without Wilds or Coins, or — half
 * the time — one off richer reels (few symbols, so several lines win at once). */
function rewardSample(config: TheFinerThingRtpConfig): (rng: () => number) => RewardSample<Grid> {
  const plain = config.tiers.filter((t) => t.key !== WILD_SYMBOL);
  return (rng) => {
    let tiers = plain;
    if (rng() < 0.5) {
      const few = [...REGULAR_SYMBOLS].sort(() => rng() - 0.5).slice(0, 1 + Math.floor(rng() * 4));
      tiers = few.map((key) => ({ key: key as TheFinerThingSymbol, frequencyPercent: 1 + rng() * 9 }));
    }
    const grid = drawGrid(tiers, 0, rng);
    const payX = calculateSpinWin(grid, config.symbolPayouts, 1, config.scatterRules).finalWin;
    return { outcome: grid, payX: Number.isInteger(Math.round(payX * 1e6) / 1e6) ? Math.round(payX) : -1 };
  };
}

/** The spin that starts a reward round: exactly 3 Coins and no line win. */
function rewardTrigger(config: TheFinerThingRtpConfig): Grid {
  const sample = rewardSample(config);
  for (let attempt = 0; attempt < 300; attempt++) {
    const s = sample(Math.random);
    if (s.payX !== 0) continue;
    const grid = s.outcome.map((reel) => [...reel]);
    const reels = [0, 1, 2, 3, 4].sort(() => Math.random() - 0.5).slice(0, SCATTER_TRIGGER_COUNT);
    for (const reel of reels) grid[reel][Math.floor(Math.random() * ROW_COUNT)] = SCATTER_SYMBOL;
    const ev = calculateSpinWin(grid, config.symbolPayouts, 1, config.scatterRules);
    if (ev.scatter.triggered && ev.lineWins.length === 0) return grid;
  }
  const grid = drawGrid(config.tiers.filter((t) => t.key !== WILD_SYMBOL), 0);
  for (const reel of [0, 2, 4]) grid[reel][1] = SCATTER_SYMBOL;
  return grid;
}

/** Runs one local, server-equivalent spin. `isFreeSpin` is only a hint — like the old backend
 * ("authoritative, not the client's own isFreeSpin flag"), this derives the real answer from its
 * own `activeRound` state so the module's round bookkeeping and the component's React state can
 * never drift apart (e.g. if a previous call threw mid-round). `currentBalance` is the player's
 * balance right before this spin — the new balance (bet deducted, wins/bonus credited) is
 * computed here and returned. */
/** Testing aid: true = every base spin lands 3 Coins (middle row of reels 1, 3 and 5), so it always
 * triggers free spins. Leave false for real play. */
const FORCE_FREE_SPINS = false;

export async function spinRequest(bet: number, isFreeSpin: boolean, currentBalance: number): Promise<SpinResponse> {
  const actuallyFreeSpin = activeRound !== null && activeRound.remaining > 0;
  if (isFreeSpin !== actuallyFreeSpin) {
    console.warn(
      "TheFinerThing spinRequest: isFreeSpin argument disagreed with local round state — using local state as authoritative."
    );
  }

  const config = getTheFinerThingRtpConfig();
  // A Player Reward waiting: this paid spin starts its round (claimed on the server first).
  const reward = !actuallyFreeSpin && rewardWaiting() ? await claimPlayerReward("the-finer-thing") : null;
  const rewardRound = actuallyFreeSpin && activeRound?.reward ? activeRound.reward : null;
  const rewardId = rewardRound?.rewardId ?? null;
  const extraCents = rewardRound ? rewardRound.extraCents.shift() ?? 0 : 0;
  // A free spin plays the next grid of its round's plan (decided at the trigger, see planFreeRound).
  const planned = actuallyFreeSpin && activeRound ? activeRound.plan.shift() : undefined;
  let grid = planned ?? (reward ? rewardTrigger(config) : withForcedLoss(drawGrid(config.tiers, config.scatterRules.chancePercent), config));
  // The Vendor's house hold (shared/houseHold.ts): a paid spin — together with the whole free-spins
  // round it triggers (planned right here, its wild bonus included) — may never pay more than the
  // hold; otherwise it's drawn again. The round then plays its plan. Player Rewards aren't limited.
  let heldPlan: ReturnType<typeof planFreeRound> | null = null;
  if (!actuallyFreeSpin && !reward && !FORCE_FREE_SPINS) {
    await ensureHold("the-finer-thing");
    const first = grid;
    let usedFirst = false;
    const chosen = drawWithinHold(
      "the-finer-thing",
      bet,
      () => {
        const g = usedFirst ? withForcedLoss(drawGrid(config.tiers, config.scatterRules.chancePercent), config) : ((usedFirst = true), first);
        const ev = calculateSpinWin(g, config.symbolPayouts, bet, config.scatterRules);
        const plan = ev.scatter.triggered ? planFreeRound(config, config.scatterRules.freeSpinsAwarded) : null;
        let roundWin = 0;
        if (plan) {
          let total = 0;
          let wilds = 0;
          for (const pg of plan) {
            total += calculateSpinWin(pg, config.symbolPayouts, bet, config.scatterRules).finalWin;
            wilds += countWilds(pg);
          }
          roundWin = total * (wilds + 1);
        }
        return { g, plan, win: Math.round((ev.finalWin + roundWin) * 100) / 100 };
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
  if (FORCE_FREE_SPINS && !actuallyFreeSpin && !reward) {
    for (const reel of [0, 2, 4]) grid[reel][1] = SCATTER_SYMBOL;
  }
  const evaluation = calculateSpinWin(grid, config.symbolPayouts, bet, config.scatterRules);
  // The reward's cents that don't divide by the bet ride on this spin's biggest line.
  if (extraCents !== 0 && evaluation.lineWins.length > 0) {
    const top = evaluation.lineWins.reduce((a, b) => (b.finalWin > a.finalWin ? b : a));
    top.finalWin = Math.round((top.finalWin + extraCents / 100) * 100) / 100;
    evaluation.finalWin = Math.round((evaluation.finalWin + extraCents / 100) * 100) / 100;
  }
  // No retriggering: a coin scatter during an already-active free-spins round still pays its
  // cash prize (already folded into evaluation.finalWin) but never awards more free spins.
  // FORCE_FREE_SPINS also covers an admin-saved config whose free-spin count is 0 / missing, which
  // would otherwise land the 3 Coins (and pay them) but award nothing.
  const awardCount =
    FORCE_FREE_SPINS && !(config.scatterRules.freeSpinsAwarded > 0) ? DEFAULT_SCATTER_RULES.freeSpinsAwarded : config.scatterRules.freeSpinsAwarded;
  const freeSpinsAwarded = evaluation.scatter.triggered && !actuallyFreeSpin ? awardCount : null;

  // End-of-round wild bonus: total free-spin win × (wilds seen across the round + 1). Only wilds
  // landing *during* the round count, never the triggering base spin's own grid. bonusWin is
  // credited on top of this spin's own winAmount, which (like every other free spin in the
  // round) is still paid out immediately below.
  let bonusWin = 0;
  let freeSpinRoundResult: SpinResponse["freeSpinRoundResult"] = null;

  if (actuallyFreeSpin && activeRound) {
    activeRound.wildCount += countWilds(grid);
    activeRound.totalWin += evaluation.finalWin;
    activeRound.remaining -= 1;

    if (activeRound.remaining <= 0) {
      const multiplier = activeRound.wildCount + 1;
      bonusWin = Math.round(activeRound.totalWin * activeRound.wildCount * 100) / 100;
      freeSpinRoundResult = {
        totalWin: activeRound.totalWin,
        wildCount: activeRound.wildCount,
        multiplier,
        bonusWin,
        finalWin: Math.round((activeRound.totalWin + bonusWin) * 100) / 100,
      };
      activeRound = null;
    }
  }

  const stakedAmount = actuallyFreeSpin ? 0 : bet;
  const balance = Math.round((currentBalance - stakedAmount + evaluation.finalWin + bonusWin) * 100) / 100;

  // A base spin's own Coin trigger starts the round others will play through.
  if (!actuallyFreeSpin && freeSpinsAwarded) {
    if (reward) {
      // The reward round: its free spins' wins add up to exactly the reward.
      const plan = planRewardRound({
        spins: freeSpinsAwarded,
        amountCents: Math.round(reward.amount * 100),
        betCents: Math.round(bet * 100),
        sample: rewardSample(config),
        keyOf: (g) => topWinSymbol(g, config),
      });
      activeRound = {
        remaining: freeSpinsAwarded,
        wildCount: 0,
        totalWin: 0,
        plan: plan.map((p) => p.outcome),
        reward: { rewardId: reward.rewardId, extraCents: plan.map((p) => p.extraCents) },
      };
    } else {
      activeRound = { remaining: freeSpinsAwarded, wildCount: 0, totalWin: 0, plan: heldPlan ?? planFreeRound(config, freeSpinsAwarded) };
    }
  }

  return {
    grid,
    evaluation,
    winAmount: evaluation.finalWin,
    freeSpinsAwarded,
    freeSpinRoundResult,
    balance,
    meta: { forced: false },
    rewardId,
  };
}

export async function getTheFinerThingConfig(): Promise<TheFinerThingConfigResponse> {
  const config = getTheFinerThingRtpConfig();
  const symbolPayouts: SymbolPayoutRow[] = REGULAR_SYMBOLS.map((symbol) => ({
    symbol,
    ...config.symbolPayouts[symbol],
  }));
  const symbolWeights: Partial<Record<TheFinerThingSymbol, number>> = Object.fromEntries(
    config.tiers.map((t) => [t.key, t.frequencyPercent])
  );

  return {
    meta: {
      id: "the-finer-thing",
      name: "Final Thing",
      description: "Classic 5-reel, 15-line luxury-themed slot with a Coin scatter and free spins",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    lineCount: LINE_COUNT,
    betLevels: BET_LEVELS,
    minBet: BET_LEVELS[0],
    maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    paylines: PAYLINES,
    symbolPayouts,
    symbolWeights,
    scatter: { symbol: "COIN", triggerCount: SCATTER_TRIGGER_COUNT, ...config.scatterRules },
  };
}

/** Fire-and-forget: records a spin that already happened (locally) into the backend's
 * SpinHistory, purely for admin record-keeping — see the module doc comment above. */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  reelSymbols: TheFinerThingSymbol[][];
  balanceAfter: number;
  /** A Player Reward round's free spin. */
  rewardId?: string | null;
}): Promise<void> {
  // No Big/Mega/Jackpot celebration tiers in this game — always logged as a plain win.
  await apiClient.post("/api/games/the-finer-thing/spin-log", { ...params, tier: null });
}

/**
 * Keeps the target RTP by changing only the losing share (forcedLossPercent) — symbol weights,
 * pays and the free spins chance stay exactly as set. Used when the free spins minimum range (or
 * anything else) moves the RTP. `reachable` is false when the game already pays under the target
 * with no forced losses at all (its weights need "Solve for target" instead).
 */
export async function solveTheFinerThingLoss(
  config: TheFinerThingRtpConfig,
  targetRtpPercent: number,
  onProgress?: (fraction: number) => void
): Promise<{ config: TheFinerThingRtpConfig; stats: TheFinerThingStats; reachable: boolean }> {
  const solved = await solveByKnob({
    current: config,
    set: (c, value) => ({ ...c, forcedLossPercent: value }),
    lo: 0,
    hi: 100,
    measure: async (c, progress) => (await computeTheFinerThingStats(c, { sims: SOLVE_STEP_SIMS, onProgress: progress })).rtpPercent,
    target: targetRtpPercent,
    tolerance: 0.3,
    onProgress: (f) => onProgress?.(f * 0.75),
  });
  const result = { ...solved.config, targetRtpPercent };
  const stats = await computeTheFinerThingStats(result, {
    seed: Math.floor(Math.random() * 2 ** 31),
    onProgress: (f) => onProgress?.(0.75 + f * 0.25),
  });
  return { config: result, stats, reachable: solved.reachable };
}
