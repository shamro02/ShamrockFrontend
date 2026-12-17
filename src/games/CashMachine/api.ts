/**
 * Cash Machine: the SERVER decides every result (backEnd src/games/CashMachine/engine.ts, services/gameRounds.ts).
 * It takes the bet, draws a result the Vendor's hold can pay, pays it, and only then answers; the game
 * shows exactly that, so the screen and the balance can't differ. Nothing here draws a result.
 *
 * The RTP control below (odds, house rules, the RTP shown) is what the admin pages use. The server has
 * its own copy of the same rules in engine.ts — change both together.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, fitFrequencies, capLossPercent } from "../shared/rtpRules";
import { playOnServer } from "../shared/serverPlay";

export type CashSymbol = "null" | "0" | "1" | "2" | "5" | "10";

export interface SpinResponse {
  /** Only the reels actually in play for this bet's tier — length equals activeReels. */
  symbols: CashSymbol[];
  /** How many of the 3 reels are in play at this bet (1, 2, or 3). */
  activeReels: number;
  /** Indexes (within `symbols`) of reels that got a bonus respin (0 landed elsewhere + this reel was null). */
  respunIndexes: number[];
  winAmount: number;
  balance: number;
  /** An old Player Reward paid with this spin, apart from the reels (already in `balance`). */
  rewardPaid: number;
}

export interface CashMachineConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  betLevels: number[];
}

// --- Game shape — ported verbatim from backEnd/src/games/CashMachine/config.ts --------------

const NULL_SYMBOL: CashSymbol = "null";
const ZERO_SYMBOL: CashSymbol = "0";

/** "null" dominates so that a spin showing 2-3 real numbers (which is what produces the big
 * multi-digit wins via concatenation) stays rare — same weighting every reel shares. */
const SYMBOL_WEIGHTS: Record<CashSymbol, number> = {
  null: 75,
  "0": 10,
  "1": 7,
  "2": 5,
  "5": 2,
  "10": 1,
};

/** The bet decides how many reels play and what the number on them pays (user's rule, 2026-12-16:
 * what's on the reels is the win). 0.10, 0.50 and 0.90 pay the number x 0.1; 1, 5 and 10 pay the
 * number itself: 5 | 5 | 5 pays 55.50 at 0.90 and 555 at 10. Same as the server's BETS. */
export interface BetTier {
  bet: number;
  activeReels: number;
  /** What the number on the reels is multiplied by. */
  payShare: number;
}

export const BET_TIERS: BetTier[] = [
  { bet: 0.1, activeReels: 1, payShare: 0.1 },
  { bet: 0.5, activeReels: 2, payShare: 0.1 },
  { bet: 0.9, activeReels: 3, payShare: 0.1 },
  { bet: 1, activeReels: 1, payShare: 1 },
  { bet: 5, activeReels: 2, payShare: 1 },
  { bet: 10, activeReels: 3, payShare: 1 },
];

const BET_LEVELS = BET_TIERS.map((t) => t.bet).sort((a, b) => a - b);

export function getBetTier(bet: number): BetTier | undefined {
  return BET_TIERS.find((t) => Math.abs(t.bet - bet) < 1e-9);
}

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ------------
//
// This game pays whatever number the reels spell out, so its outcome rows are *value bands*, not
// symbol combos. The keys below are internal ids only — the admin page shows them as plain value
// ranges ("100 - 999", ...). There are no Big/Mega/Jackpot celebrations.

export type TierKey = "loss" | "simpleWin" | "bigWin" | "megaWin" | "jackpot" | "zeroRespin";

export interface CashTierRow {
  key: TierKey;
  frequencyPercent: number;
  /** Estimate-only, for the RTP preview — the real payout comes from amountThresholds (see the
   * module doc comment). null only for tiers that never carry one (there are none here, but kept
   * for shape parity with every other game's tier row). */
  payoutMultiplier: number | null;
}

export interface CashRtpConfig {
  targetRtpPercent: number;
  tiers: CashTierRow[];
  /** The real payout control — whatever number the reels land on within a tier's range is
   * exactly what gets paid (scaled by bet). */
  amountThresholds: {
    simpleWinMax: number;
    bigWinMin: number;
    megaWinMin: number;
    jackpotMin: number;
    zeroRespinMin: number;
    zeroRespinMax: number;
  };
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-cashmachine-rtp-config";
export const DEFAULT_CASH_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/** Ported verbatim from paytableConfig.ts's DEFAULT_CONFIGS["cash-machine"] — the actual live
 * odds this game shipped with, derived via Monte Carlo simulation of the previous weighted-digit
 * concatenation logic so it reproduces the already-accepted (if inflated) RTP of the old system. */
const BASE_TIERS: CashTierRow[] = [
  { key: "loss", frequencyPercent: 53.38, payoutMultiplier: null },
  { key: "simpleWin", frequencyPercent: 40.15, payoutMultiplier: 0.68 },
  { key: "bigWin", frequencyPercent: 3.16, payoutMultiplier: 17.96 },
  { key: "megaWin", frequencyPercent: 0.3, payoutMultiplier: 144.16 },
  { key: "jackpot", frequencyPercent: 0.01, payoutMultiplier: 1221.45 },
  { key: "zeroRespin", frequencyPercent: 3.0, payoutMultiplier: 10.5 },
];

const BASE_AMOUNT_THRESHOLDS = {
  simpleWinMax: 99,
  bigWinMin: 100,
  megaWinMin: 1000,
  jackpotMin: 10000,
  zeroRespinMin: 1,
  zeroRespinMax: 20,
};

export function getCashDefaultConfig(): CashRtpConfig {
  return applyHouseRules({
    targetRtpPercent: DEFAULT_CASH_TARGET_RTP_PERCENT,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
    amountThresholds: { ...BASE_AMOUNT_THRESHOLDS },
  });
}

/** House rules (see shared/rtpRules.ts): target capped at 90%, matched by re-fitting the bands'
 * frequencies. Unlike every other game, Cash Machine has no x-bet pays to make whole — it pays
 * the number the reels spell out, and each band's payoutMultiplier is only an RTP estimate. */
function applyHouseRules(config: CashRtpConfig): CashRtpConfig {
  const targetRtpPercent = capTargetRtp(config.targetRtpPercent);
  const rtpOf = (t: CashTierRow[]) => computeCashRtpPercent({ ...config, tiers: t });
  const fitted = Math.abs(rtpOf(config.tiers) - targetRtpPercent) < 0.05 ? config.tiers : fitFrequencies(config.tiers, rtpOf, rescaleCashTiers, targetRtpPercent);
  // at most MAX_LOSS_PERCENT of spins lose (shared/rtpRules.ts)
  return { ...config, targetRtpPercent, tiers: capLossPercent(fitted, rtpOf, targetRtpPercent) };
}

function isValidConfig(value: unknown): value is CashRtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.targetRtpPercent === "number" &&
    Array.isArray(v.tiers) &&
    v.tiers.length > 0 &&
    typeof v.amountThresholds === "object" &&
    v.amountThresholds !== null
  );
}

/** Reads the admin's saved RTP config from localStorage — falls back to the fresh default if
 * nothing's been saved yet, the stored value is corrupt/malformed, or localStorage itself is
 * unavailable (private browsing, etc.). */
export function getCashRtpConfig(): CashRtpConfig {
  try {
    const raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
    if (raw === null) return getCashDefaultConfig();
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidConfig(parsed)) return getCashDefaultConfig();
    return applyHouseRules(parsed);
  } catch {
    return getCashDefaultConfig();
  }
}

/** Persists a new RTP config — takes effect on the very next spin (spinRequest re-reads this on
 * every call, see below), no reload or cross-tab wiring needed. Silently no-ops if localStorage
 * isn't available. */
export function setCashRtpConfig(config: CashRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads, before its loading screen finishes. */
export function syncCashRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer("cash-machine", RTP_CONFIG_STORAGE_KEY);
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveCashRtpConfigToServer(config: CashRtpConfig): Promise<void> {
  return saveRtpConfigToServer("cash-machine", config);
}

// --- Exact RTP (agreed 2026-11-10) -----------------------------------------------------------
//
// The credited amount is the number the active reels spell out x the bet's payShare, so a band's real
// average pay depends on how many reels are in play: with 1 reel the reels can only spell 1-10, so the
// higher bands fall back to the closest value they *can* show. Below, each band's exact average pay is
// computed per reel count from the digit weights — fallback included — and every bet plays a copy of
// the band table re-fitted to the target for itself, so every bet level returns the target.

type ValueDist = { value: number; p: number }[];

/** Weights with some symbols removed, normalised to probabilities. */
function symbolProbs(exclude: CashSymbol[]): [CashSymbol, number][] {
  const rows = (Object.keys(SYMBOL_WEIGHTS) as CashSymbol[]).filter((s) => !exclude.includes(s)).map((s) => [s, SYMBOL_WEIGHTS[s]] as [CashSymbol, number]);
  const total = rows.reduce((sum, [, w]) => sum + w, 0);
  return rows.map(([s, w]) => [s, w / total]);
}

/** Every board `reels` reels can show (one probs table per reel), as concatenated value → chance. */
function boardValueDist(perReel: [CashSymbol, number][][]): ValueDist {
  let boards: { symbols: CashSymbol[]; p: number }[] = [{ symbols: [], p: 1 }];
  for (const probs of perReel) {
    const next: { symbols: CashSymbol[]; p: number }[] = [];
    for (const b of boards) for (const [s, p] of probs) next.push({ symbols: [...b.symbols, s], p: b.p * p });
    boards = next;
  }
  const byValue = new Map<number, number>();
  for (const b of boards) {
    const v = boardValue(b.symbols);
    byValue.set(v, (byValue.get(v) ?? 0) + b.p);
  }
  return [...byValue].map(([value, p]) => ({ value, p }));
}

/** Exact expected pay of a band whose board is rejection-sampled from `dist` into `range` (up to
 * MAX_SYNTHESIS_ATTEMPTS draws, then the closest value seen) — mirrors synthesizeSymbols. */
function expectedBandValue(dist: ValueDist, range: AmountRange): number {
  const inRange = dist.filter((d) => d.value >= range.min && d.value <= range.max);
  const pIn = inRange.reduce((sum, d) => sum + d.p, 0);
  const meanIn = pIn > 0 ? inRange.reduce((sum, d) => sum + d.p * d.value, 0) / pIn : 0;
  // Fallback: the closest draw among MAX_SYNTHESIS_ATTEMPTS misses (by distance group).
  const distance = (v: number) => (v < range.min ? range.min - v : v - range.max);
  const groups = new Map<number, { p: number; pv: number }>();
  for (const d of dist) {
    if (d.value >= range.min && d.value <= range.max) continue;
    const g = groups.get(distance(d.value)) ?? { p: 0, pv: 0 };
    g.p += d.p;
    g.pv += d.p * d.value;
    groups.set(distance(d.value), g);
  }
  const sorted = [...groups].sort((a, b) => a[0] - b[0]);
  const pOut = 1 - pIn;
  let fallback = 0;
  let atLeast = pOut; // chance one draw misses with distance >= the current group's
  for (const [, g] of sorted) {
    const pBestIsThis = Math.pow(atLeast, MAX_SYNTHESIS_ATTEMPTS) - Math.pow(atLeast - g.p, MAX_SYNTHESIS_ATTEMPTS);
    fallback += pBestIsThis * (g.pv / g.p);
    atLeast -= g.p;
  }
  const pAllMiss = Math.pow(pOut, MAX_SYNTHESIS_ATTEMPTS);
  // Some draw lands in range (→ meanIn), or every draw misses (→ the closest one's value, already
  // weighted by that all-miss chance in `fallback`).
  return (1 - pAllMiss) * meanIn + fallback;
}

/** Exact average pay (concatenated value, before bet scaling) of every band, per reel count. */
function bandValuesFor(thresholds: CashRtpConfig["amountThresholds"], reels: number): Record<TierKey, number> {
  const noZero = symbolProbs([ZERO_SYMBOL]);
  const plain = boardValueDist(Array.from({ length: reels }, () => noZero));
  const values = {} as Record<TierKey, number>;
  for (const key of ["loss", "simpleWin", "bigWin", "megaWin", "jackpot"] as TierKey[]) {
    values[key] = key === "loss" ? 0 : expectedBandValue(plain, rangeForTier(key, thresholds));
  }
  // zeroRespin: 1 reel → a plain non-zero digit; otherwise one random reel shows 0, the rest a
  // non-blank symbol.
  const zeroRange = rangeForTier("zeroRespin", thresholds);
  if (reels === 1) values.zeroRespin = expectedBandValue(plain, zeroRange);
  else {
    const nonNull = symbolProbs([NULL_SYMBOL]);
    const zeroOnly: [CashSymbol, number][] = [[ZERO_SYMBOL, 1]];
    let sum = 0;
    for (let at = 0; at < reels; at++) {
      const perReel = Array.from({ length: reels }, (_, i) => (i === at ? zeroOnly : nonNull));
      sum += expectedBandValue(boardValueDist(perReel), zeroRange);
    }
    values.zeroRespin = sum / reels;
  }
  return values;
}

const bandValueCache = new Map<string, Record<TierKey, number>>();
function bandValues(thresholds: CashRtpConfig["amountThresholds"], reels: number): Record<TierKey, number> {
  const key = `${reels}|${JSON.stringify(thresholds)}`;
  let values = bandValueCache.get(key);
  if (!values) {
    values = bandValuesFor(thresholds, reels);
    bandValueCache.set(key, values);
  }
  return values;
}

/** Real RTP (%) of a band table at one bet. */
function rtpForBet(tiers: CashTierRow[], thresholds: CashRtpConfig["amountThresholds"], { bet, activeReels, payShare }: BetTier): number {
  const values = bandValues(thresholds, activeReels);
  return (tiers.reduce((sum, t) => sum + t.frequencyPercent * (values[t.key] ?? 0), 0) * payShare) / bet;
}

/** Real RTP (%) of a config's band table as written — the average over the bets. Every live spin plays
 * its own bet's re-fitted copy, so what a player actually gets is the target at every bet level. */
export function computeCashRtpPercent(config: CashRtpConfig): number {
  return BET_TIERS.reduce((sum, b) => sum + rtpForBet(config.tiers, config.amountThresholds, b), 0) / BET_TIERS.length;
}

/** Real RTP (%) a config pays at one bet level, after that bet's re-fit (for checks). */
export function computeCashRtpPercentForBet(config: CashRtpConfig, bet: number): number {
  const betTier = getBetTier(bet);
  if (!betTier) return 0;
  const rtpOf = (t: CashTierRow[]) => rtpForBet(t, config.amountThresholds, betTier);
  return rtpOf(fitFrequencies(config.tiers, rtpOf, rescaleCashTiers, config.targetRtpPercent, 0.001));
}

/** Rescales `tiers` to land on a new target — identical technique to the generic admin page's own
 * `rescaleLineTiers`: every tier with a real payoutMultiplier has its frequency scaled by `scale`
 * (clamped at 0), then `loss` absorbs whatever's left so frequencies still sum to exactly 100%. */
export function rescaleCashTiers(tiers: CashTierRow[], scale: number): CashTierRow[] {
  const scaled = tiers.map((t) =>
    t.payoutMultiplier !== null ? { ...t, frequencyPercent: Math.max(0, t.frequencyPercent * scale) } : t
  );
  const nonLossSum = scaled.reduce((sum, t) => (t.key === "loss" ? sum : sum + t.frequencyPercent), 0);
  return scaled.map((t) => (t.key === "loss" ? { ...t, frequencyPercent: Math.max(0, 100 - nonLossSum) } : t));
}

// --- Win-line logic — ported verbatim from backEnd/src/games/CashMachine/engine.ts ----------

/** The number on the reels, read left to right with the blanks skipped (5 | 5 | 5 = 555). */
export function boardValue(symbols: readonly CashSymbol[]): number {
  const text = symbols.filter((s) => s !== NULL_SYMBOL).join("");
  return text === "" ? 0 : parseInt(text, 10);
}

interface AmountRange {
  min: number;
  max: number; // inclusive; Infinity for open-ended (jackpot)
}

function rangeForTier(tierKey: TierKey, thresholds: CashRtpConfig["amountThresholds"]): AmountRange {
  switch (tierKey) {
    case "loss":
      return { min: 0, max: 0 };
    case "simpleWin":
      return { min: 1, max: thresholds.simpleWinMax };
    case "bigWin":
      return { min: thresholds.bigWinMin, max: thresholds.megaWinMin - 1 };
    case "megaWin":
      return { min: thresholds.megaWinMin, max: thresholds.jackpotMin - 1 };
    case "jackpot":
      return { min: thresholds.jackpotMin, max: Infinity };
    case "zeroRespin":
      return { min: thresholds.zeroRespinMin, max: thresholds.zeroRespinMax };
    default:
      return { min: 0, max: 0 };
  }
}

const MAX_SYNTHESIS_ATTEMPTS = 300;

/** Plays one spin. The answer's balance already has the bet taken and the win paid. */
export function spinRequest(betAmount: number): Promise<SpinResponse> {
  return playOnServer<SpinResponse>("cash-machine", betAmount);
}

export async function getCashMachineConfig(): Promise<CashMachineConfigResponse> {
  return {
    meta: {
      id: "cash-machine",
      name: "Cash Machine",
      description: "Win what you see",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    betLevels: BET_LEVELS,
  };
}
