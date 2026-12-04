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
 * seeded Monte Carlo simulation (computeVegasHitsStats, originally ported from
 * `frontEnd/src/admin/adminApi.ts`). The admin page's Solve scales every payout together to hit
 * the target RTP (solveVegasHitsWeights) by changing symbol weights — pays never change.
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/VegasHits/routes.ts`) that just records the already-decided result
 * into the same `SpinHistory` collection every other game uses, so Vegas Hits spins show up in
 * the admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It never
 * influences gameplay — the spin itself is fully decided above before this is called.
 */

import { minimumWeights, planBonusRound, type MinRange } from "../shared/bonusRoundMinimum";
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { isTargetRtpInBand, wholeXInUnits } from "../shared/rtpRules";
import { blendFrequencies, solveByBlend, solveByKnob } from "../shared/rtpSolve";
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { claimPlayerReward, planRewardRound, rewardWaiting, type RewardSample } from "../shared/playerReward";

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
  meta: { forced: boolean };  /** A Player Reward round's free spin: the reward it pays (sent with the spin log). */
  rewardId: string | null;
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
const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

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
  TRIPLE_GREEN_7: 34 * 30,
  DOUBLE_GREEN_7: 17 * 30,
  GREEN_7: 7 * 30,
  RED_7: 4 * 30,
  BLUE_7: 5 * 30,
};

export interface WildRules {
  onePureBet: number;
  twoPureBet: number;
  threePureBet: number;
  oneCompleteMultiplier: number;
  twoCompleteMultiplier: number;
  anyMixBet: number;
}

// Every pay a whole-number x of the bet (house rule, see shared/rtpRules.ts) — stored x 30.
const DEFAULT_WILD_RULES: WildRules = {
  onePureBet: 1 * 30,
  twoPureBet: 1 * 30,
  threePureBet: 118 * 30,
  oneCompleteMultiplier: 3,
  twoCompleteMultiplier: 6,
  // Any mix of 7s pays 2x on every line (agreed 2026-11-10) — the RTP is held at the target by
  // forcedLossPercent below, not by lowering this or any other pay.
  anyMixBet: 2 * 30,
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
  tiers: VegasHitsTierRow[];
  amountThresholds: { bigWinMin: number; megaWinMin: number; jackpotMin: number };
  reelStateConfig: { centerRowChancePercent: number };
  wildRules: WildRules;
  /** Share (%) of paid spins forced to lose: the reels land on an ordinary losing board instead
   * (see forceLosingGrid). Picked at random, regardless of what the spin would have paid, so it
   * scales the whole RTP — free games included — by exactly (1 - share). Lets the game keep
   * generous pays (Any 7 mix at 2x) at the target with more losing spins. Omitted = 0. */
  forcedLossPercent?: number;
  /** Free games round minimum range (x of the bet), set on the admin RTP page — default 4x-10x. */
  freeSpinMinRange?: MinRange;
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-vegashits-rtp-config";
export const DEFAULT_VEGASHITS_TARGET_RTP_PERCENT = 75; // was 85 until 2026-11-24

/** Default odds — whole-number pays with weights solved (by simulation) to the 85% target. */
const BASE_TIERS: VegasHitsTierRow[] = [
  // Whole-number pays (x bet x 30); weights + center-row chance tuned for the 85% default target
  // with the random 4x-10x free-games round minimum included — 85.00% averaged over 4 x 3M
  // simulated rounds (computeVegasHitsStats), the same odds as VegasHits2.
  { key: "GREEN_7", frequencyPercent: 30.7657, payoutMultiplier: 210 },
  { key: "DOUBLE_GREEN_7", frequencyPercent: 6.8282, payoutMultiplier: 510 },
  { key: "TRIPLE_GREEN_7", frequencyPercent: 1.5742, payoutMultiplier: 1020 },
  { key: "RED_7", frequencyPercent: 26.9375, payoutMultiplier: 120 },
  { key: "BLUE_7", frequencyPercent: 26.1718, payoutMultiplier: 150 },
  { key: "WILD", frequencyPercent: 2.0312, payoutMultiplier: null },
  { key: "BONUS", frequencyPercent: 5.6914, payoutMultiplier: null },
];

const BASE_AMOUNT_THRESHOLDS = { bigWinMin: 15, megaWinMin: 35, jackpotMin: 70 };
const BASE_REEL_STATE_CONFIG = { centerRowChancePercent: 61.11 };

export function getVegasHitsDefaultConfig(): VegasHitsRtpConfig {
  return {
    targetRtpPercent: DEFAULT_VEGASHITS_TARGET_RTP_PERCENT,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
    amountThresholds: { ...BASE_AMOUNT_THRESHOLDS },
    reelStateConfig: { ...BASE_REEL_STATE_CONFIG },
    wildRules: { ...DEFAULT_WILD_RULES },
    forcedLossPercent: DEFAULT_FORCED_LOSS_PERCENT,
  };
}

/** Default forced-loss share — see VegasHitsRtpConfig.forcedLossPercent. Set so the default odds
 * (Any 7 mix at 2x) return the 85% target: their natural RTP is 124.38% (computeVegasHitsStats,
 * 6 x 3M rounds), and 124.38 x (1 - 0.3166) = 85.0. */
const DEFAULT_FORCED_LOSS_PERCENT = 31.66;

/** Chance (0-0.95) a paid spin is forced to lose. */
function forcedLossChance(config: VegasHitsRtpConfig): number {
  const pct = config.forcedLossPercent ?? 0;
  return Number.isFinite(pct) ? Math.min(Math.max(pct, 0), 95) / 100 : 0;
}

/** Up to this many fresh boards are drawn looking for a losing one (natural loss rate ~60%, so a
 * losing board turns up within a few draws). */
const FORCED_LOSS_ATTEMPTS = 200;

/** A fresh board that pays nothing and doesn't trigger Free Games — what a forced-loss spin lands
 * on. `draw` makes a board, `losing` scores it. Returns `fallback` if none turns up (never, in
 * practice). */
function forceLosingGrid(draw: () => Grid, losing: (grid: Grid) => boolean, fallback: Grid): Grid {
  for (let i = 0; i < FORCED_LOSS_ATTEMPTS; i++) {
    const grid = draw();
    if (losing(grid)) return grid;
  }
  return fallback;
}

function isValidConfig(value: unknown): value is VegasHitsRtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.targetRtpPercent === "number" &&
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
    return applyHouseRules(parsed);
  } catch {
    return getVegasHitsDefaultConfig();
  }
}

/** House rules (see shared/rtpRules.ts): every pay a whole-number x of the bet (stored in line
 * units — LINE_COST per 1x) and a target of 50-92%. RTP here can only be measured by
 * simulation (too slow to re-fit on every load), so a saved config that breaks these rules is
 * replaced by the default — which already follows them — until the admin re-tunes it (Solve on
 * the RTP page) and saves again. */
function applyHouseRules(config: VegasHitsRtpConfig): VegasHitsRtpConfig {
  const whole = (units: number) => wholeXInUnits(units, LINE_COST) === units;
  const w = config.wildRules;
  const compliant =
    isTargetRtpInBand(config.targetRtpPercent) &&
    config.tiers.every((t) => t.payoutMultiplier === null || whole(t.payoutMultiplier)) &&
    [w.onePureBet, w.twoPureBet, w.threePureBet, w.anyMixBet].every(whole) &&
    Number.isInteger(w.oneCompleteMultiplier) &&
    Number.isInteger(w.twoCompleteMultiplier);
  return compliant ? config : getVegasHitsDefaultConfig();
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

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads, before its loading screen finishes. */
export function syncVegasHitsRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer("vegas-hits", RTP_CONFIG_STORAGE_KEY);
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveVegasHitsRtpConfigToServer(config: VegasHitsRtpConfig): Promise<void> {
  return saveRtpConfigToServer("vegas-hits", config);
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

/** Spins per measurement. Wins here are heavy-tailed (3 Wilds pay 117.5x bet, Wild-completed
 * Triple Green 7s ~200x, Chili multipliers in free games), so ~2M spins is what ~1% accuracy
 * costs (about 1.5s, run in chunks so the page stays responsive). */
export const VEGASHITS_SIMS = 2_000_000;
const CHUNK = 50_000;
const SOLVE_SEED = 0xc0ffee;

export interface VegasHitsStats {
  rtpPercent: number;
  /** Percent of base spins that pay nothing at all — informational. */
  lossPercent: number;
  /** Percent of base spins that start free games. */
  freeGamesPercent: number;
  /** RTP (%) paid by the free spins rounds alone (the rest of rtpPercent is regular wins). */
  freeGamesRtpPercent: number;
}

/** Runs `sims` simulated rounds (base spin + any free games it triggers) at a 1-unit line bet,
 * seeded so a given (config, seed) always gives the same numbers. Yields to the browser between
 * chunks and reports progress (0..1). */
export async function computeVegasHitsStats(
  config: VegasHitsRtpConfig,
  opts: { sims?: number; seed?: number; onProgress?: (fraction: number) => void } = {}
): Promise<VegasHitsStats> {
  const sims = opts.sims ?? VEGASHITS_SIMS;
  const paytable = paytableFrom(config.tiers);
  const wildRules = config.wildRules;
  const centerRowChancePercent = config.reelStateConfig.centerRowChancePercent;
  const rng = mulberry32(opts.seed ?? SOLVE_SEED);
  const totalBetUnits = LINE_COST;
  const lossChance = forcedLossChance(config);

  let total = 0;
  let lossCount = 0;
  let triggers = 0;
  let fgTotal = 0;
  for (let i = 0; i < sims; i++) {
    if (i > 0 && i % CHUNK === 0) {
      opts.onProgress?.(i / sims);
      await new Promise((r) => setTimeout(r, 0));
    }
    let grid = simDrawGrid(config.tiers, centerRowChancePercent, rng);
    let ev = simCalculateSpinWin(grid, paytable, wildRules, 1, totalBetUnits);
    // Forced loss, exactly as spinRequest plays it (see forcedLossPercent).
    if (lossChance > 0 && rng() < lossChance && (ev.finalWin > 0 || ev.triggeredFreeGames)) {
      grid = forceLosingGrid(
        () => simDrawGrid(config.tiers, centerRowChancePercent, rng),
        (g) => {
          const e = simCalculateSpinWin(g, paytable, wildRules, 1, totalBetUnits);
          return e.finalWin === 0 && !e.triggeredFreeGames;
        },
        grid
      );
      ev = simCalculateSpinWin(grid, paytable, wildRules, 1, totalBetUnits);
    }
    total += ev.finalWin;
    if (ev.finalWin === 0) lossCount++;

    if (ev.triggeredFreeGames) {
      triggers++;
      let remaining = FREE_SPINS_PER_TRIGGER;
      let totalAwarded = FREE_SPINS_PER_TRIGGER;
      let played = 0;
      // The round's first batch is decided up front, random minimum included (see planFreeGames);
      // retrigger spins after it roll fresh.
      const plan = planFreeGames(config, rng);
      while (remaining > 0 && totalAwarded <= MAX_TOTAL_FREE_SPINS) {
        remaining--;
        played++;
        const planned = plan.shift();
        const freeGrid = planned?.grid ?? simDrawGrid(config.tiers, centerRowChancePercent, rng);
        const chili = planned?.chili ?? CHILI_MULTIPLIER_POOL[Math.floor(rng() * CHILI_MULTIPLIER_POOL.length)];
        const freeEv = simCalculateSpinWin(freeGrid, paytable, wildRules, chili, totalBetUnits);
        total += freeEv.finalWin;
        fgTotal += freeEv.finalWin;
        if (freeEv.triggeredFreeGames && totalAwarded + FREE_SPINS_PER_TRIGGER <= MAX_TOTAL_FREE_SPINS) {
          remaining += FREE_SPINS_PER_TRIGGER;
          totalAwarded += FREE_SPINS_PER_TRIGGER;
        }
        if (played > 5000) break; // safety
      }
    }
  }
  opts.onProgress?.(1);
  return { rtpPercent: (total / LINE_COST / sims) * 100, lossPercent: (lossCount / sims) * 100, freeGamesPercent: (triggers / sims) * 100, freeGamesRtpPercent: (fgTotal / LINE_COST / sims) * 100 };
}

/** Weight shapes the solver slides toward (pays never change — house rule, see
 * shared/rtpRules.ts): `lean` puts the weight on the cheap 7s (most filled lines pay only the 1x
 * Any-Mix) with few Wilds and more center-row stops (fewer filled lines); `rich` leans on the
 * high 7s and Wilds. */
const LEAN_WEIGHTS: Record<VegasHitsSymbol, number> = {
  GREEN_7: 30, DOUBLE_GREEN_7: 3, TRIPLE_GREEN_7: 1, RED_7: 30, BLUE_7: 30, WILD: 0.5, BONUS: 5.5,
};
const LEAN_CENTER_ROW_PERCENT = 68;
const RICH_WEIGHTS: Record<VegasHitsSymbol, number> = {
  GREEN_7: 20, DOUBLE_GREEN_7: 18, TRIPLE_GREEN_7: 8, RED_7: 15, BLUE_7: 15, WILD: 8, BONUS: 6,
};
const RICH_CENTER_ROW_PERCENT = 50;

function withShape(config: VegasHitsRtpConfig, weights: Record<VegasHitsSymbol, number>, centerRow: number): VegasHitsRtpConfig {
  return {
    ...config,
    tiers: config.tiers.map((t) => ({ ...t, frequencyPercent: weights[t.key] ?? t.frequencyPercent })),
    reelStateConfig: { centerRowChancePercent: centerRow },
  };
}

function blendShapes(a: VegasHitsRtpConfig, b: VegasHitsRtpConfig, t: number): VegasHitsRtpConfig {
  const center = a.reelStateConfig.centerRowChancePercent * (1 - t) + b.reelStateConfig.centerRowChancePercent * t;
  return {
    ...a,
    tiers: blendFrequencies(a.tiers, b.tiers, t),
    reelStateConfig: { centerRowChancePercent: Math.round(center * 100) / 100 },
  };
}

/** Spins per solver step — each bisection step only needs to tell "above / below target". */
const SOLVE_STEP_SIMS = 500_000;

/**
 * Finds symbol weights (and the reel's center-row chance) that make the game return
 * `targetRtpPercent` — every pay stays exactly as set. Slides the weights from the current config
 * toward the lean or rich shape above and bisects on a fixed seed; the result is then re-measured
 * on a fresh seed for an honest estimate. `reachable` is false when even the lean/rich end can't
 * get there (the config returned is then that end).
 */
export async function solveVegasHitsWeights(
  config: VegasHitsRtpConfig,
  targetRtpPercent: number,
  onProgress?: (fraction: number) => void
): Promise<{ config: VegasHitsRtpConfig; stats: VegasHitsStats; reachable: boolean }> {
  const solved = await solveByBlend({
    current: config,
    lean: withShape(config, LEAN_WEIGHTS, LEAN_CENTER_ROW_PERCENT),
    rich: withShape(config, RICH_WEIGHTS, RICH_CENTER_ROW_PERCENT),
    blend: blendShapes,
    measure: async (c, progress) => (await computeVegasHitsStats(c, { sims: SOLVE_STEP_SIMS, onProgress: progress })).rtpPercent,
    target: targetRtpPercent,
    tolerance: 0.3,
    onProgress: (f) => onProgress?.(f * 0.75),
  });
  const result = { ...solved.config, targetRtpPercent };
  const stats = await computeVegasHitsStats(result, {
    seed: Math.floor(Math.random() * 2 ** 31),
    onProgress: (f) => onProgress?.(0.75 + f * 0.25),
  });
  return { config: result, stats, reachable: solved.reachable };
}

// --- Free-games round minimum --------------------------------------------------------------
// Every free-games round pays at least a random 4x-10x minimum: its first batch of spins (grid and
// Chili Multiplier each) is decided at the trigger, with any top-up on random blank spins — see
// shared/bonusRoundMinimum.ts. Retrigger spins after that batch roll fresh (they only add wins).

/** Middle-row patterns a top-up spin can land, each a real win: any mix of 7s, or 3 of one 7. */
const GUARANTEE_LINES: [VegasHitsSymbol, VegasHitsSymbol, VegasHitsSymbol][] = [
  ["GREEN_7", "RED_7", "BLUE_7"],
  ...WILD_SUBSTITUTES_FOR.map((s) => [s, s, s] as [VegasHitsSymbol, VegasHitsSymbol, VegasHitsSymbol]),
];

/** One planned free spin; `pay` in x of the total bet. */
interface PlannedFreeSpin {
  grid: Grid;
  chili: number;
  pay: number;
  triggered: boolean;
}

const cloneGrid = (grid: Grid): Grid => grid.map((col) => [...col]);
/** The payline's symbols (the middle row) — what a spin is seen to win with. */
const lineKey = (grid: Grid): string => grid.map((col) => String(col[1])).join(",");

/** Every top-up a spin can land: one winning middle-row line (every reel showing just its center
 * symbol, so no other line forms) at one Chili Multiplier, with its pay in x of the total bet. */
function topUpSpins(config: VegasHitsRtpConfig): PlannedFreeSpin[] {
  const paytable = paytableFrom(config.tiers);
  const spins: PlannedFreeSpin[] = [];
  for (const line of GUARANTEE_LINES) {
    const grid: Grid = line.map((s) => [null, s, null]);
    for (const chili of CHILI_MULTIPLIER_POOL) {
      const pay = simCalculateSpinWin(grid, paytable, config.wildRules, chili, LINE_COST).finalWin / LINE_COST;
      if (pay > 0) spins.push({ grid, chili, pay, triggered: false });
    }
  }
  return spins;
}

/** Decides a round's first FREE_SPINS_PER_TRIGGER spins up front, random minimum included. */
function planFreeGames(config: VegasHitsRtpConfig, rng: () => number): PlannedFreeSpin[] {
  const paytable = paytableFrom(config.tiers);
  const rolled: PlannedFreeSpin[] = [];
  for (let i = 0; i < FREE_SPINS_PER_TRIGGER; i++) {
    const grid = simDrawGrid(config.tiers, config.reelStateConfig.centerRowChancePercent, rng);
    const chili = CHILI_MULTIPLIER_POOL[Math.floor(rng() * CHILI_MULTIPLIER_POOL.length)];
    const ev = simCalculateSpinWin(grid, paytable, config.wildRules, chili, LINE_COST);
    rolled.push({ grid, chili, pay: ev.finalWin / LINE_COST, triggered: ev.triggeredFreeGames });
  }
  const options = topUpSpins(config);
  return planBonusRound(
    rolled,
    (s) => s.pay,
    options.map((o) => o.pay),
    (pay) => {
      const matches = options.filter((o) => Math.abs(o.pay - pay) < 1e-9);
      const pick = matches[Math.floor(rng() * matches.length)];
      return { ...pick, grid: cloneGrid(pick.grid) };
    },
    (s) => !s.triggered,
    rng,
    minimumWeights(config.freeSpinMinRange),
    {
      // Varied top-ups: any guaranteed line (at any chili), never the same line twice in one top-up;
      // no line wins 3 spins in a row.
      wins: options.map((o) => ({ pay: o.pay, id: lineKey(o.grid) })),
      build: (win) => {
        const matches = options.filter((o) => Math.abs(o.pay - win.pay) < 1e-9 && lineKey(o.grid) === win.id);
        const pick = matches[Math.floor(rng() * matches.length)];
        return { ...pick, grid: cloneGrid(pick.grid) };
      },
      keyOf: (spin) => (spin.pay > 0 ? lineKey(spin.grid) : null),
    }
  );
}

/** The current free-games round's planned spins, decided at the trigger. */
let freeGamesPlan: PlannedFreeSpin[] = [];

// --- Player Rewards ---------------------------------------------------------------------------

/** A Player Reward round in play: the reward, and per planned spin the cents added to its win so
 * the round pays exactly the reward (see shared/playerReward.ts). Its spins never land a Bonus, so
 * the round is exactly FREE_SPINS_PER_TRIGGER spins (no retrigger). */
let rewardRound: { rewardId: string; extraCents: number[] } | null = null;

/** A reward round's free spin, for the pool: a free spin without Bonuses (its own Chili), or — half
 * the time — one off richer reels (few symbols, so the lines win more). Pay in x of the total bet. */
function rewardSample(config: VegasHitsRtpConfig): (rng: () => number) => RewardSample<PlannedFreeSpin> {
  const paytable = paytableFrom(config.tiers);
  const plain = config.tiers.filter((t) => t.key !== BONUS_SYMBOL);
  return (rng) => {
    let tiers = plain;
    if (rng() < 0.5) {
      const few = [...WILD_SUBSTITUTES_FOR].sort(() => rng() - 0.5).slice(0, 1 + Math.floor(rng() * 3));
      tiers = few.map((key) => ({ key, frequencyPercent: 1 + rng() * 9, payoutMultiplier: null }));
    }
    const grid = simDrawGrid(tiers, config.reelStateConfig.centerRowChancePercent, rng);
    const chili = CHILI_MULTIPLIER_POOL[Math.floor(rng() * CHILI_MULTIPLIER_POOL.length)];
    const pay = calculateSpinWin(grid, paytable, config.wildRules, 1, LINE_COST, chili).finalWin / LINE_COST;
    const payX = Number.isInteger(Math.round(pay * 1e6) / 1e6) ? Math.round(pay) : -1;
    return { outcome: { grid, chili, pay: payX, triggered: false }, payX };
  };
}

/** The spin that starts a reward round: a Bonus on every reel and no other win. */
function rewardTrigger(config: VegasHitsRtpConfig): Grid {
  const paytable = paytableFrom(config.tiers);
  const sample = rewardSample(config);
  for (let attempt = 0; attempt < 300; attempt++) {
    const grid = cloneGrid(sample(Math.random).outcome.grid);
    for (const col of grid) {
      const filled = col.map((s, row) => (s !== null ? row : -1)).filter((row) => row >= 0);
      col[filled[Math.floor(Math.random() * filled.length)]] = BONUS_SYMBOL;
    }
    const ev = calculateSpinWin(grid, paytable, config.wildRules, 1, LINE_COST, 1);
    if (ev.triggeredFreeGames && ev.finalWin === ev.scatterWin) return grid;
  }
  return [0, 1, 2].map(() => [null, BONUS_SYMBOL, null]);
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

  // A Player Reward waiting: this paid spin starts its round (claimed on the server first).
  const reward = !isFreeSpin && rewardWaiting() ? await claimPlayerReward("vegas-hits") : null;
  if (!isFreeSpin) rewardRound = null;
  // A free spin plays the next spin of its round's plan while one is left (see planFreeGames).
  const planned = isFreeSpin ? freeGamesPlan.shift() : undefined;
  const rewardId = planned && rewardRound ? rewardRound.rewardId : null;
  const extraCents = planned && rewardRound ? rewardRound.extraCents.shift() ?? 0 : 0;
  if (rewardRound && freeGamesPlan.length === 0) rewardRound = null;
  let grid = planned
    ? cloneGrid(planned.grid)
    : reward
      ? rewardTrigger(config)
      : drawGrid(config.tiers, config.reelStateConfig.centerRowChancePercent);
  // A paid spin may be forced to lose (see forcedLossPercent): it lands on an ordinary losing board.
  if (!isFreeSpin && !forceBonus && !reward && Math.random() < forcedLossChance(config)) {
    const paytableForLoss = paytableFrom(config.tiers);
    grid = forceLosingGrid(
      () => drawGrid(config.tiers, config.reelStateConfig.centerRowChancePercent),
      (g) => {
        const e = calculateSpinWin(g, paytableForLoss, config.wildRules, betMultiplier, totalBet, 1);
        return e.finalWin === 0 && !e.triggeredFreeGames;
      },
      grid
    );
  }
  // The Vendor's house hold (shared/houseHold.ts): a paid spin — together with the whole free-games
  // round it triggers, planned right here — may never pay more than the hold; otherwise it's drawn
  // again. The round then plays its plan. Player Rewards aren't limited.
  let heldPlan: PlannedFreeSpin[] | null = null;
  if (!isFreeSpin && !forceBonus && !reward) {
    await ensureHold("vegas-hits");
    const holdPaytable = paytableFrom(config.tiers);
    const first = grid;
    let usedFirst = false;
    const chosen = drawWithinHold(
      "vegas-hits",
      totalBet,
      () => {
        const g = usedFirst ? drawGrid(config.tiers, config.reelStateConfig.centerRowChancePercent) : ((usedFirst = true), first);
        const ev = calculateSpinWin(g, holdPaytable, config.wildRules, betMultiplier, totalBet, 1);
        const plan = ev.triggeredFreeGames ? planFreeGames(config, Math.random) : null;
        const roundWin = plan ? plan.reduce((s, p) => s + p.pay, 0) * totalBet : 0;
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
  // Testing aid (see VegasHitsGame.tsx's FORCE_FREE_GAMES): a BONUS on every reel's first filled
  // row, so 3 BONUS always land and Free Games trigger.
  if (forceBonus && !reward) {
    for (const col of grid) {
      const row = col.findIndex((s) => s !== null);
      if (row >= 0) col[row] = BONUS_SYMBOL;
    }
  }
  const chiliMultiplier = isFreeSpin ? planned?.chili ?? pickChiliMultiplier() : 1;
  const paytable = paytableFrom(config.tiers);
  const evaluation = calculateSpinWin(grid, paytable, config.wildRules, betMultiplier, totalBet, chiliMultiplier);
  // The reward's cents that don't divide by the bet ride on this spin's win (its biggest line, if any).
  if (extraCents !== 0 && evaluation.finalWin > 0) {
    if (evaluation.lineWins.length > 0) {
      const top = evaluation.lineWins.reduce((a, b) => (b.finalWin > a.finalWin ? b : a));
      top.finalWin = Math.round((top.finalWin + extraCents / 100) * 100) / 100;
    }
    evaluation.finalWin = Math.round((evaluation.finalWin + extraCents / 100) * 100) / 100;
  }
  const freeGamesAward = evaluation.triggeredFreeGames ? triggerFreeGames() : null;
  if (!isFreeSpin && freeGamesAward) {
    if (reward) {
      // The reward round: its free spins' wins add up to exactly the reward.
      const plan = planRewardRound({
        spins: FREE_SPINS_PER_TRIGGER,
        amountCents: Math.round(reward.amount * 100),
        betCents: Math.round(totalBet * 100),
        sample: rewardSample(config),
        keyOf: (s) => (s.pay > 0 ? lineKey(s.grid) : null),
      });
      freeGamesPlan = plan.map((p) => p.outcome);
      rewardRound = { rewardId: reward.rewardId, extraCents: plan.map((p) => p.extraCents) };
    } else {
      freeGamesPlan = heldPlan ?? planFreeGames(config, Math.random);
    }
  }
  const tier = celebrationTier(evaluation.finalWin, totalBet, config.amountThresholds);

  const stakedAmount = isFreeSpin ? 0 : totalBet;
  const balance = Math.round((currentBalance - stakedAmount + evaluation.finalWin) * 100) / 100;

  return { grid, evaluation, winAmount: evaluation.finalWin, tier, freeGamesAward, balance, meta: { forced: false }, rewardId };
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
  /** A Player Reward round's free spin. */
  rewardId?: string | null;
}): Promise<void> {
  await apiClient.post("/api/games/vegas-hits/spin-log", params);
}

/**
 * Keeps the target RTP by changing only the losing share (forcedLossPercent) — symbol weights,
 * pays and the free spins chance stay exactly as set. Used when the free spins minimum range (or
 * anything else) moves the RTP. `reachable` is false when the game already pays under the target
 * with no forced losses at all (its weights need "Solve for target" instead).
 */
export async function solveVegasHitsLoss(
  config: VegasHitsRtpConfig,
  targetRtpPercent: number,
  onProgress?: (fraction: number) => void
): Promise<{ config: VegasHitsRtpConfig; stats: VegasHitsStats; reachable: boolean }> {
  const solved = await solveByKnob({
    current: config,
    set: (c, value) => ({ ...c, forcedLossPercent: value }),
    lo: 0,
    hi: 90,
    measure: async (c, progress) => (await computeVegasHitsStats(c, { sims: SOLVE_STEP_SIMS, onProgress: progress })).rtpPercent,
    target: targetRtpPercent,
    tolerance: 0.3,
    onProgress: (f) => onProgress?.(f * 0.75),
  });
  const result = { ...solved.config, targetRtpPercent };
  const stats = await computeVegasHitsStats(result, {
    seed: Math.floor(Math.random() * 2 ** 31),
    onProgress: (f) => onProgress?.(0.75 + f * 0.25),
  });
  return { config: result, stats, reachable: solved.reachable };
}
