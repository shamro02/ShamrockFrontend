/**
 * Vegas Hits' RNG, paytable, and balance are all computed entirely in the browser — RTP and odds
 * are configured client-side (see the RTP control below) and every spin resolves locally, on the
 * same tick, instead of over the network. Everything below (other than `logSpinResult`) is a
 * faithful port of what used to live in `backEnd/src/games/VegasHits/{config,engine,winCalc}.ts`,
 * using the exact same symbol weights/paytable/wild rules that previously came from
 * `backEnd/src/services/paytableConfig.ts`'s `DEFAULT_CONFIGS["vegas-hits"]`. Kept as the same
 * exported function names/signatures as the old network calls (`spinRequest`,
 * `getVegasHitsConfig`) so `VegasHitsGame.tsx` didn't need type changes — `spinRequest` gains one
 * new parameter (`currentBalance`), the same shape every other already-offline game's
 * `spinRequest` uses.
 *
 * There's no free-games *round* state to track here at all: the server never tracked one either
 * (routes.ts trusted the client's own `isFreeSpin` flag directly, no round document) — free-games
 * remaining/total/Chili-multiplier bookkeeping has always lived entirely in VegasHitsGame.tsx's
 * own React state, one spin at a time, so this file stays a fully stateless, self-contained
 * per-call function, same as Crystal Clover's/Crazy 777's.
 *
 * RTP here can't be computed in closed form (5 overlapping paylines × wild × scatter × a
 * retriggering free-games chain is combinatorially far too large), so it's estimated via a
 * seeded Monte Carlo simulation — ported from `frontEnd/src/admin/adminApi.ts`'s own
 * `computeVegasHitsStats`/`solveVegasHitsRtpPercent`/`solveVegasHitsLossPercent`, which already
 * duplicated the backend's simulation logic independently (that file has no build-time link to
 * the backend package, so every per-game RTP mirror there is a from-scratch port, same convention
 * followed here).
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/VegasHits/routes.ts`) that just records the already-decided result
 * into the same `SpinHistory` collection every other game uses, so Vegas Hits spins show up in
 * the admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It never
 * influences gameplay — the spin itself is fully decided above before this is called.
 */

import { apiClient } from "../../api/client";

export type VegasHitsSymbol = "GREEN_7" | "DOUBLE_GREEN_7" | "TRIPLE_GREEN_7" | "RED_7" | "BLUE_7" | "WILD" | "BONUS";

/** grid[reelIndex][rowIndex] — row 0 = TOP, 1 = MIDDLE, 2 = BOTTOM. `null` means that reel has
 * no symbol on this row at all — every reel always shows either 1 symbol on the middle row, or 2
 * symbols on the top+bottom rows, never all 3 (same 2-state reel shape as 7 Crystal Clover). */
export type Grid = (VegasHitsSymbol | null)[][];

export type WinTierName = "BIG WIN" | "MEGA WIN" | "JACKPOT";

export interface LineWin {
  lineNumber: number;
  symbol: VegasHitsSymbol;
  wildCount: number;
  basePayout: number;
  betMultiplier: number;
  finalWin: number;
  involvesWild: boolean;
  positions: [number, number][];
}

export interface SpinEvaluation {
  lineWins: LineWin[];
  scatterCount: number;
  scatterWin: number;
  chiliEligibleWin: number;
  wildWin: number;
  /** Wilds showing anywhere on screen, and what they paid on their own (see wildScatterPayout). */
  wildCount: number;
  wildScatterWin: number;
  chiliMultiplier: number;
  finalWin: number;
  winningPositions: [number, number][];
  triggeredFreeGames: boolean;
}

export interface FreeGamesAward {
  freeSpins: number;
}

export interface SpinResponse {
  grid: Grid;
  evaluation: SpinEvaluation;
  winAmount: number;
  tier: WinTierName | null;
  freeGamesAward: FreeGamesAward | null;
  balance: number;
  meta: { forced: boolean };
}

export interface PaytableRow {
  symbol: VegasHitsSymbol;
  payout: number;
}

export interface VegasHitsConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  lineCost: number;
  betLevels: number[];
  minBet: number;
  maxBet: number;
  paylineCount: number;
  paylines: [number, number, number][];
  paytable: PaytableRow[];
  symbolWeights: Partial<Record<VegasHitsSymbol, number>>;
  wild: { symbol: "WILD"; rules: WildRules };
  bonus: { symbol: "BONUS"; triggerCount: number; scatterPayoutMultipleOfBet: number };
  freeGames: { spinsPerTrigger: number; maxTotalFreeSpins: number; chiliMultiplierPool: number[] };
}

// --- Game shape — ported verbatim from backEnd/src/games/VegasHits/config.ts ----------------

const REEL_COUNT = 3;
const ROW_COUNT = 3;

const LINE_COST = 30;
const BET_LEVELS = [0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 15, 20, 25, 30];

/** The 5 fixed payline patterns — one row index (0/1/2) per reel. */
const PAYLINES: readonly [number, number, number][] = [
  [1, 1, 1], // middle row
  [0, 0, 0], // top row
  [2, 2, 2], // bottom row
  [0, 1, 2], // diagonal: top-left -> center -> bottom-right
  [2, 1, 0], // diagonal: bottom-left -> center -> top-right
];

const WILD_SYMBOL: VegasHitsSymbol = "WILD";
const BONUS_SYMBOL: VegasHitsSymbol = "BONUS";
const WILD_SUBSTITUTES_FOR: VegasHitsSymbol[] = ["GREEN_7", "DOUBLE_GREEN_7", "TRIPLE_GREEN_7", "RED_7", "BLUE_7"];
const WILD_SUB_SET = new Set(WILD_SUBSTITUTES_FOR);

type PayingSymbol = Exclude<VegasHitsSymbol, "WILD" | "BONUS">;
type Paytable = Record<PayingSymbol, number>;

function isPayingSymbol(s: VegasHitsSymbol): s is PayingSymbol {
  return WILD_SUB_SET.has(s);
}

/** Wilds pay wherever they land on screen (no payline needed, blanks don't matter), by how many
 * are showing: 1 = onePureBet, 2 = twoPureBet, 3+ = threePureBet. This is on top of any payline
 * win they also complete as a substitute. Like any Wild win, the Chili Multiplier doesn't apply. */
function wildScatterPayout(wildCount: number, wildRules: WildRules): number {
  if (wildCount <= 0) return 0;
  return wildCount === 1 ? wildRules.onePureBet : wildCount === 2 ? wildRules.twoPureBet : wildRules.threePureBet;
}

function countOnGrid(grid: Grid, symbol: VegasHitsSymbol): number {
  let n = 0;
  for (const col of grid) for (const s of col) if (s === symbol) n++;
  return n;
}

/** 3-matching-symbol payouts (as a multiple of the *line* bet, i.e. before the bet-level scale
 * is applied). */
const DEFAULT_PAYTABLE: Paytable = {
  TRIPLE_GREEN_7: 23.5 * 30,
  DOUBLE_GREEN_7: 11.75 * 30,
  GREEN_7: 4.7 * 30,
  RED_7: 2.82 * 30,
  BLUE_7: 3.525 * 30,
};

export interface WildRules {
  onePureBet: number;
  twoPureBet: number;
  threePureBet: number;
  oneCompleteMultiplier: number;
  twoCompleteMultiplier: number;
  anyMixBet: number;
}

const DEFAULT_WILD_RULES: WildRules = {
  onePureBet: 0.47 * 30,
  twoPureBet: 1.41 * 30,
  threePureBet: 117.5 * 30,
  oneCompleteMultiplier: 3,
  twoCompleteMultiplier: 6,
  anyMixBet: 0.705 * 30,
};

const BONUS_TRIGGER_COUNT = 3;
const SCATTER_PAYOUT_MULTIPLE_OF_BET = 1;
const FREE_SPINS_PER_TRIGGER = 7;
const MAX_TOTAL_FREE_SPINS = 700;
const CHILI_MULTIPLIER_POOL = [2, 3, 4, 5, 6, 7];

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ------------

export type TierKey = VegasHitsSymbol;

export interface VegasHitsTierRow {
  key: TierKey;
  frequencyPercent: number;
  /** null for WILD and BONUS — neither has a direct 3-match payout of its own. */
  payoutMultiplier: number | null;
}

export interface VegasHitsRtpConfig {
  targetRtpPercent: number;
  targetLossPercent: number;
  tiers: VegasHitsTierRow[];
  amountThresholds: { bigWinMin: number; megaWinMin: number; jackpotMin: number };
  reelStateConfig: { centerRowChancePercent: number };
  wildRules: WildRules;
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-vegashits-rtp-config";
export const DEFAULT_VEGASHITS_TARGET_RTP_PERCENT = 85.0;
export const DEFAULT_VEGASHITS_TARGET_LOSS_PERCENT = 94.64;

/** Ported verbatim from paytableConfig.ts's DEFAULT_CONFIGS["vegas-hits"] — the actual live odds
 * this game shipped with, a hand-picked baseline (targeted search, confirmed by simulation)
 * landing at ~85% RTP at this payout scale. */
const BASE_TIERS: VegasHitsTierRow[] = [
  { key: "GREEN_7", frequencyPercent: 32, payoutMultiplier: 205.6 },
  { key: "DOUBLE_GREEN_7", frequencyPercent: 13, payoutMultiplier: 514 },
  { key: "TRIPLE_GREEN_7", frequencyPercent: 2.5, payoutMultiplier: 1028 },
  { key: "RED_7", frequencyPercent: 22, payoutMultiplier: 123.36 },
  { key: "BLUE_7", frequencyPercent: 20, payoutMultiplier: 154.2 },
  { key: "WILD", frequencyPercent: 4.5, payoutMultiplier: null },
  { key: "BONUS", frequencyPercent: 6, payoutMultiplier: null },
];

const BASE_AMOUNT_THRESHOLDS = { bigWinMin: 15, megaWinMin: 35, jackpotMin: 70 };
const BASE_REEL_STATE_CONFIG = { centerRowChancePercent: 50 };

export function getVegasHitsDefaultConfig(): VegasHitsRtpConfig {
  return {
    targetRtpPercent: DEFAULT_VEGASHITS_TARGET_RTP_PERCENT,
    targetLossPercent: DEFAULT_VEGASHITS_TARGET_LOSS_PERCENT,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
    amountThresholds: { ...BASE_AMOUNT_THRESHOLDS },
    reelStateConfig: { ...BASE_REEL_STATE_CONFIG },
    wildRules: { ...DEFAULT_WILD_RULES },
  };
}

function isValidConfig(value: unknown): value is VegasHitsRtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.targetRtpPercent === "number" &&
    typeof v.targetLossPercent === "number" &&
    Array.isArray(v.tiers) &&
    v.tiers.length > 0 &&
    typeof v.amountThresholds === "object" &&
    v.amountThresholds !== null &&
    typeof v.reelStateConfig === "object" &&
    v.reelStateConfig !== null &&
    typeof v.wildRules === "object" &&
    v.wildRules !== null
  );
}

/** Reads the admin's saved RTP config from localStorage — falls back to the fresh default if
 * nothing's been saved yet, the stored value is corrupt/malformed, or localStorage itself is
 * unavailable (private browsing, etc.). */
export function getVegasHitsRtpConfig(): VegasHitsRtpConfig {
  try {
    const raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
    if (raw === null) return getVegasHitsDefaultConfig();
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidConfig(parsed)) return getVegasHitsDefaultConfig();
    return parsed;
  } catch {
    return getVegasHitsDefaultConfig();
  }
}

/** Persists a new RTP config — takes effect on the very next spin (spinRequest re-reads this on
 * every call, see below), no reload or cross-tab wiring needed. Silently no-ops if localStorage
 * isn't available. */
export function setVegasHitsRtpConfig(config: VegasHitsRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

// --- RTP simulation — ported verbatim from frontEnd/src/admin/adminApi.ts's VegasHits mirror -

/** Deterministic seeded PRNG (mulberry32) — keeps the simulated estimate a pure, repeatable
 * function of the config, so the admin page's validation never flickers between renders. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function (): number {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simWeightedSymbol(tiers: VegasHitsTierRow[], rng: () => number): VegasHitsSymbol {
  const total = tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = rng() * total;
  for (const t of tiers) {
    roll -= t.frequencyPercent;
    if (roll < 0) return t.key;
  }
  return tiers[tiers.length - 1].key;
}

function simDrawGrid(tiers: VegasHitsTierRow[], centerRowChancePercent: number, rng: () => number): Grid {
  const grid: Grid = [];
  for (let reel = 0; reel < REEL_COUNT; reel++) {
    const col: (VegasHitsSymbol | null)[] = [null, null, null];
    if (rng() * 100 < centerRowChancePercent) {
      col[1] = simWeightedSymbol(tiers, rng);
    } else {
      col[0] = simWeightedSymbol(tiers, rng);
      col[2] = simWeightedSymbol(tiers, rng);
    }
    grid.push(col);
  }
  return grid;
}

function paytableFrom(tiers: VegasHitsTierRow[]): Paytable {
  const paytable: Paytable = { ...DEFAULT_PAYTABLE };
  for (const tier of tiers) {
    if (tier.key === WILD_SYMBOL || tier.key === BONUS_SYMBOL || tier.payoutMultiplier === null) continue;
    if (tier.key in paytable) (paytable as Record<string, number>)[tier.key] = tier.payoutMultiplier;
  }
  return paytable;
}

/** A payline is exactly 3 stops. Up to 3 candidates, highest wins. Returns [win, involvesWild] —
 * a lightweight pair, not the full LineWin shape the real evaluatePayline below returns (this is
 * the RTP-simulation path, which only needs the numbers, not per-line display detail). */
function simEvaluateLine(grid: Grid, line: readonly [number, number, number], paytable: Paytable, wildRules: WildRules): [number, boolean] {
  const rawSymbols = line.map((row, reel) => grid[reel][row]);
  if (rawSymbols.some((s) => s === null || s === BONUS_SYMBOL)) return [0, false];
  const symbols = rawSymbols as VegasHitsSymbol[];

  const nonWild = symbols.filter((s) => s !== WILD_SYMBOL);
  const wildCount = symbols.length - nonWild.length;

  let candidateA: number | null = null;
  if (nonWild.length > 0 && nonWild.every((s) => s === nonWild[0]) && isPayingSymbol(nonWild[0])) {
    const mult = wildCount === 0 ? 1 : wildCount === 1 ? wildRules.oneCompleteMultiplier : wildRules.twoCompleteMultiplier;
    candidateA = paytable[nonWild[0] as PayingSymbol] * mult;
  }

  const candidateC: number | null = wildCount === 0 && nonWild.length > 0 && !nonWild.every((s) => s === nonWild[0]) ? wildRules.anyMixBet : null;

  const candidates = [candidateA, candidateC].filter((c): c is number => c !== null);
  if (candidates.length === 0) return [0, false];
  return [Math.max(...candidates), wildCount > 0];
}

function simCalculateSpinWin(
  grid: Grid,
  paytable: Paytable,
  wildRules: WildRules,
  chiliMultiplier: number,
  totalBetUnits: number
): { finalWin: number; triggeredFreeGames: boolean } {
  let nonWildTotal = 0;
  let wildTotal = 0;
  for (const line of PAYLINES) {
    const [win, involvesWild] = simEvaluateLine(grid, line, paytable, wildRules);
    if (involvesWild) wildTotal += win;
    else nonWildTotal += win;
  }

  wildTotal += wildScatterPayout(countOnGrid(grid, WILD_SYMBOL), wildRules);

  let scatterCount = 0;
  for (const col of grid) for (const s of col) if (s === BONUS_SYMBOL) scatterCount++;
  const scatterWin = scatterCount >= BONUS_TRIGGER_COUNT ? SCATTER_PAYOUT_MULTIPLE_OF_BET * totalBetUnits : 0;

  const finalWin = (nonWildTotal + scatterWin) * chiliMultiplier + wildTotal;
  return { finalWin, triggeredFreeGames: scatterCount >= BONUS_TRIGGER_COUNT };
}

const SIMS = 200_000;
const SEARCH_SIMS = 15_000;

export interface VegasHitsStats {
  rtpPercent: number;
  lossPercent: number;
}

/** Vegas Hits' RTP and loss frequency are estimated (not exactly enumerated) via `sims` simulated
 * rounds at a 1-unit bet, using a fixed-seed RNG so the result is a deterministic function of
 * `config` alone. `sims` defaults to the full SIMS (what's shown/validated); pass SEARCH_SIMS for
 * a cheaper estimate while iterating toward a target (see the solvers below). */
export function computeVegasHitsStats(config: VegasHitsRtpConfig, sims: number = SIMS): VegasHitsStats {
  const paytable = paytableFrom(config.tiers);
  const wildRules = config.wildRules;
  const centerRowChancePercent = config.reelStateConfig.centerRowChancePercent;
  const rng = mulberry32(0xc0ffee);
  const totalBetUnits = LINE_COST;

  let total = 0;
  let lossCount = 0;
  for (let i = 0; i < sims; i++) {
    const grid = simDrawGrid(config.tiers, centerRowChancePercent, rng);
    const ev = simCalculateSpinWin(grid, paytable, wildRules, 1, totalBetUnits);
    total += ev.finalWin;
    if (ev.finalWin === 0) lossCount++;

    if (ev.triggeredFreeGames) {
      let remaining = FREE_SPINS_PER_TRIGGER;
      let totalAwarded = FREE_SPINS_PER_TRIGGER;
      let played = 0;
      while (remaining > 0 && totalAwarded <= MAX_TOTAL_FREE_SPINS) {
        remaining--;
        played++;
        const freeGrid = simDrawGrid(config.tiers, centerRowChancePercent, rng);
        const chili = CHILI_MULTIPLIER_POOL[Math.floor(rng() * CHILI_MULTIPLIER_POOL.length)];
        const freeEv = simCalculateSpinWin(freeGrid, paytable, wildRules, chili, totalBetUnits);
        total += freeEv.finalWin;
        if (freeEv.triggeredFreeGames && totalAwarded + FREE_SPINS_PER_TRIGGER <= MAX_TOTAL_FREE_SPINS) {
          remaining += FREE_SPINS_PER_TRIGGER;
          totalAwarded += FREE_SPINS_PER_TRIGGER;
        }
        if (played > 5000) break; // safety
      }
    }
  }
  return { rtpPercent: (total / LINE_COST / sims) * 100, lossPercent: (lossCount / sims) * 100 };
}

/** Log-spaced search grid for gamma, covering several orders of magnitude on both sides of 1 —
 * both RTP and loss% are non-monotonic in gamma (RTP dips to a minimum around gamma≈1-2 then
 * rises both directions; loss% peaks around gamma≈0.75 then falls both directions), so a plain
 * "assume monotonic, bisect" search would silently pick the wrong branch. */
const GAMMA_GRID: number[] = (() => {
  const points: number[] = [];
  const steps = 28;
  const logMin = Math.log(0.005);
  const logMax = Math.log(200);
  for (let i = 0; i <= steps; i++) points.push(Math.exp(logMin + ((logMax - logMin) * i) / steps));
  return points;
})();

/** Reshapes all 7 symbol weights via a single power-law exponent, renormalized back to sum to
 * 100 — Vegas Hits has no dedicated "loss" tier (every one of its 7 rows is a real, always-drawn
 * symbol), so a plain proportional rescale can't absorb slack without breaking the sum-to-100%
 * invariant. */
function reweightByGamma(tiers: VegasHitsTierRow[], gamma: number): VegasHitsTierRow[] {
  const total = tiers.reduce((sum, t) => sum + Math.pow(t.frequencyPercent, gamma), 0);
  return tiers.map((t) => ({ ...t, frequencyPercent: (Math.pow(t.frequencyPercent, gamma) / total) * 100 }));
}

/** Finds the gamma whose resulting weights get `evaluate` closest to `target`, via a coarse
 * log-spaced grid pass followed by a local refine around the best point. Weights are the only
 * thing either solver below ever touches — payout multipliers stay exactly as the admin set
 * them. */
function searchGamma(config: VegasHitsRtpConfig, evaluate: (c: VegasHitsRtpConfig) => number, target: number): VegasHitsTierRow[] {
  let bestGamma = 1;
  let bestDiff = Infinity;
  for (const gamma of GAMMA_GRID) {
    const diff = Math.abs(evaluate({ ...config, tiers: reweightByGamma(config.tiers, gamma) }) - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestGamma = gamma;
    }
  }
  for (const factor of [0.7, 0.85, 1.18, 1.4]) {
    const gamma = bestGamma * factor;
    const diff = Math.abs(evaluate({ ...config, tiers: reweightByGamma(config.tiers, gamma) }) - target);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestGamma = gamma;
    }
  }
  return reweightByGamma(config.tiers, bestGamma);
}

/** Finds a reweighting of the 7 symbol weights that gets the computed RTP close to
 * `targetRtpPercent`, leaving every payoutMultiplier untouched. A target beyond what the board
 * can structurally reach lands as close as the search can get, not at the literal number
 * requested — the page's own full-fidelity "Effective RTP" readout is the real source of truth
 * for whether it landed close enough. */
export function solveVegasHitsRtpPercent(config: VegasHitsRtpConfig, targetRtpPercent: number): VegasHitsTierRow[] {
  return searchGamma(config, (c) => computeVegasHitsStats(c, SEARCH_SIMS).rtpPercent, targetRtpPercent);
}

/** Finds a reweighting of the 7 symbol weights that gets the computed loss% (percent of base
 * spins that pay nothing at all) close to `targetLossPercent`, leaving every payoutMultiplier
 * untouched. Effective RTP shifts as a side effect (weights drive both stats at once) and is
 * left for the admin to re-set afterward via Target RTP % if they want it back. */
export function solveVegasHitsLossPercent(config: VegasHitsRtpConfig, targetLossPercent: number): VegasHitsTierRow[] {
  return searchGamma(config, (c) => computeVegasHitsStats(c, SEARCH_SIMS).lossPercent, targetLossPercent);
}

// --- Win-line logic (real gameplay) — ported verbatim from backEnd/src/games/VegasHits/{engine,winCalc}.ts

function weightedSymbol(tiers: VegasHitsTierRow[]): VegasHitsSymbol {
  const total = tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = Math.random() * total;
  for (const t of tiers) {
    roll -= t.frequencyPercent;
    if (roll < 0) return t.key;
  }
  return tiers[tiers.length - 1].key;
}

function rollReelState(centerRowChancePercent: number): "CENTER" | "TOP_BOTTOM" {
  return Math.random() * 100 < centerRowChancePercent ? "CENTER" : "TOP_BOTTOM";
}

/** Draws a full grid — each reel independently rolls its 2-state shape and fills only the row(s)
 * that state calls for, each from the same shared weighted symbol table. */
function drawGrid(tiers: VegasHitsTierRow[], centerRowChancePercent: number): Grid {
  const grid: Grid = [];
  for (let reel = 0; reel < REEL_COUNT; reel++) {
    const column: (VegasHitsSymbol | null)[] = new Array(ROW_COUNT).fill(null);
    if (rollReelState(centerRowChancePercent) === "CENTER") {
      column[1] = weightedSymbol(tiers);
    } else {
      column[0] = weightedSymbol(tiers);
      column[2] = weightedSymbol(tiers);
    }
    grid.push(column);
  }
  return grid;
}

function symbolsOnLine(grid: Grid, line: readonly [number, number, number]): (VegasHitsSymbol | null)[] {
  return line.map((row, reel) => grid[reel][row]);
}

/** Evaluates a single payline — mirrors simEvaluateLine's candidate logic exactly, but returns
 * the full LineWin detail the real UI needs (symbol/positions/etc.), not just [win, involvesWild]. */
function evaluatePayline(
  grid: Grid,
  line: readonly [number, number, number],
  lineNumber: number,
  paytable: Paytable,
  wildRules: WildRules,
  betMultiplier: number
): LineWin | null {
  const rawSymbols = symbolsOnLine(grid, line);
  if (rawSymbols.some((s) => s === null || s === BONUS_SYMBOL)) return null;
  const symbols = rawSymbols as VegasHitsSymbol[];

  const nonWild = symbols.filter((s) => s !== WILD_SYMBOL);
  const wildCount = symbols.length - nonWild.length;

  let candidateSymbol: VegasHitsSymbol | null = null;
  let candidateA: number | null = null;
  if (nonWild.length > 0 && nonWild.every((s) => s === nonWild[0]) && isPayingSymbol(nonWild[0])) {
    candidateSymbol = nonWild[0];
    const mult = wildCount === 0 ? 1 : wildCount === 1 ? wildRules.oneCompleteMultiplier : wildRules.twoCompleteMultiplier;
    candidateA = paytable[nonWild[0] as PayingSymbol] * mult;
  }

  const candidateC: number | null = wildCount === 0 && nonWild.length > 0 && !nonWild.every((s) => s === nonWild[0]) ? wildRules.anyMixBet : null;

  const candidates = [candidateA, candidateC].filter((c): c is number => c !== null);
  if (candidates.length === 0) return null;

  const basePayout = Math.max(...candidates);
  const symbol: VegasHitsSymbol = basePayout === candidateA && candidateSymbol ? candidateSymbol : nonWild[0];
  const finalWin = basePayout * betMultiplier;
  const positions: [number, number][] = line.map((row, reel) => [reel, row]);

  return { lineNumber, symbol, wildCount, basePayout, betMultiplier, finalWin, involvesWild: wildCount > 0, positions };
}

function evaluateAllPaylines(grid: Grid, paytable: Paytable, wildRules: WildRules, betMultiplier: number): LineWin[] {
  return PAYLINES.map((line, i) => evaluatePayline(grid, line, i + 1, paytable, wildRules, betMultiplier)).filter(
    (w): w is LineWin => w !== null
  );
}

function calculateScatterWin(grid: Grid, totalBet: number): { scatterCount: number; scatterWin: number } {
  let scatterCount = 0;
  for (const reel of grid) for (const s of reel) if (s === BONUS_SYMBOL) scatterCount++;
  if (scatterCount < BONUS_TRIGGER_COUNT) return { scatterCount, scatterWin: 0 };
  return { scatterCount, scatterWin: SCATTER_PAYOUT_MULTIPLE_OF_BET * totalBet };
}

/** Per the spec, the Chili Multiplier scales every win *except* one a wild substituted into —
 * those keep only their own 3X/9X boost. */
function calculateSpinWin(
  grid: Grid,
  paytable: Paytable,
  wildRules: WildRules,
  betMultiplier: number,
  totalBet: number,
  chiliMultiplier = 1
): SpinEvaluation {
  const lineWins = evaluateAllPaylines(grid, paytable, wildRules, betMultiplier);
  const { scatterCount, scatterWin } = calculateScatterWin(grid, totalBet);

  const chiliEligibleLineWin = lineWins.filter((w) => !w.involvesWild).reduce((sum, w) => sum + w.finalWin, 0);
  const wildCount = countOnGrid(grid, WILD_SYMBOL);
  const wildScatterWin = wildScatterPayout(wildCount, wildRules) * betMultiplier;
  const wildWin = lineWins.filter((w) => w.involvesWild).reduce((sum, w) => sum + w.finalWin, 0) + wildScatterWin;
  const chiliEligibleWin = chiliEligibleLineWin + scatterWin;

  const finalWin = chiliEligibleWin * chiliMultiplier + wildWin;

  const winningPositions: [number, number][] = [];
  for (const w of lineWins) winningPositions.push(...w.positions);
  if (wildScatterWin > 0) {
    grid.forEach((col, reel) =>
      col.forEach((s, row) => {
        if (s === WILD_SYMBOL && !winningPositions.some(([r, w]) => r === reel && w === row)) winningPositions.push([reel, row]);
      })
    );
  }

  return {
    lineWins,
    scatterCount,
    scatterWin,
    chiliEligibleWin,
    wildWin,
    wildCount,
    wildScatterWin,
    chiliMultiplier,
    finalWin,
    winningPositions,
    triggeredFreeGames: scatterCount >= BONUS_TRIGGER_COUNT,
  };
}

/** A Bonus trigger (initial or retrigger) always awards a flat FREE_SPINS_PER_TRIGGER — no
 * variable award pool. The 700-spin lifetime cap is enforced by the caller (VegasHitsGame.tsx's
 * own React state), same as the old backend left it to routes.ts to enforce. */
function triggerFreeGames(): FreeGamesAward {
  return { freeSpins: FREE_SPINS_PER_TRIGGER };
}

/** Draws this free spin's Chili Multiplier — fresh every spin, uniform over the fixed 2X-7X pool. */
function pickChiliMultiplier(): number {
  return CHILI_MULTIPLIER_POOL[Math.floor(Math.random() * CHILI_MULTIPLIER_POOL.length)];
}

function celebrationTier(finalWin: number, totalBet: number, thresholds: VegasHitsRtpConfig["amountThresholds"]): WinTierName | null {
  const multiple = totalBet > 0 ? finalWin / totalBet : 0;
  if (multiple >= thresholds.jackpotMin) return "JACKPOT";
  if (multiple >= thresholds.megaWinMin) return "MEGA WIN";
  if (multiple >= thresholds.bigWinMin) return "BIG WIN";
  return null;
}

/** Runs one local, server-equivalent spin: the grid is drawn fresh, then scored — same algorithm
 * as the old backend's engine.ts. `betLevel` is the real total bet (0.10-30); the paytable's own
 * numbers are expressed relative to the fixed LINE_COST reference, so the scale factor actually
 * fed into the win-calc functions is betLevel/LINE_COST. `isFreeSpin` true draws a fresh Chili
 * Multiplier and applies it per the spec's exception. `currentBalance` is the player's balance
 * right before this spin — the new balance (bet deducted, win credited) is computed here and
 * returned. Resolves on the same tick (no network involved), kept as an async function purely so
 * call sites can keep using `await spinRequest(...)` unchanged. */
export async function spinRequest(betLevel: number, isFreeSpin: boolean, currentBalance = 0, forceBonus = false): Promise<SpinResponse> {
  const config = getVegasHitsRtpConfig();
  const totalBet = betLevel;
  const betMultiplier = totalBet / LINE_COST;

  const grid = drawGrid(config.tiers, config.reelStateConfig.centerRowChancePercent);
  // Testing aid (see VegasHitsGame.tsx's FORCE_FREE_GAMES): a BONUS on every reel's first filled
  // row, so 3 BONUS always land and Free Games trigger.
  if (forceBonus) {
    for (const col of grid) {
      const row = col.findIndex((s) => s !== null);
      if (row >= 0) col[row] = BONUS_SYMBOL;
    }
  }
  const chiliMultiplier = isFreeSpin ? pickChiliMultiplier() : 1;
  const paytable = paytableFrom(config.tiers);
  const evaluation = calculateSpinWin(grid, paytable, config.wildRules, betMultiplier, totalBet, chiliMultiplier);
  const freeGamesAward = evaluation.triggeredFreeGames ? triggerFreeGames() : null;
  const tier = celebrationTier(evaluation.finalWin, totalBet, config.amountThresholds);

  const stakedAmount = isFreeSpin ? 0 : totalBet;
  const balance = Math.round((currentBalance - stakedAmount + evaluation.finalWin) * 100) / 100;

  return { grid, evaluation, winAmount: evaluation.finalWin, tier, freeGamesAward, balance, meta: { forced: false } };
}

export async function getVegasHitsConfig(): Promise<VegasHitsConfigResponse> {
  const config = getVegasHitsRtpConfig();

  const paytable: PaytableRow[] = (Object.keys(DEFAULT_PAYTABLE) as PayingSymbol[]).map((key) => {
    const row = config.tiers.find((t) => t.key === key);
    return { symbol: key, payout: row?.payoutMultiplier ?? DEFAULT_PAYTABLE[key] };
  });
  const symbolWeights = Object.fromEntries(config.tiers.map((t) => [t.key, t.frequencyPercent]));

  return {
    meta: {
      id: "vegas-hits",
      name: "Vegas Hits",
      description: "Classic 3-reel, 5-line RED HOT 3X slot with a 9X wild multiplier and a Chili-multiplier Free Games feature",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    lineCost: LINE_COST,
    betLevels: BET_LEVELS,
    minBet: BET_LEVELS[0],
    maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    paylineCount: PAYLINES.length,
    paylines: PAYLINES as [number, number, number][],
    paytable,
    symbolWeights,
    wild: { symbol: "WILD", rules: config.wildRules },
    bonus: { symbol: "BONUS", triggerCount: BONUS_TRIGGER_COUNT, scatterPayoutMultipleOfBet: SCATTER_PAYOUT_MULTIPLE_OF_BET },
    freeGames: { spinsPerTrigger: FREE_SPINS_PER_TRIGGER, maxTotalFreeSpins: MAX_TOTAL_FREE_SPINS, chiliMultiplierPool: CHILI_MULTIPLIER_POOL },
  };
}

/** Fire-and-forget: records a spin that already happened (locally) into the backend's
 * SpinHistory, purely for admin record-keeping — see the module doc comment above. */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  reelSymbols: Grid;
  balanceAfter: number;
  tier: WinTierName | null;
}): Promise<void> {
  await apiClient.post("/api/games/vegas-hits/spin-log", params);
}
