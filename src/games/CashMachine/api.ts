/**
 * Cash Machine's RNG, paytable, and balance are all computed entirely in the browser — RTP and
 * odds are configured client-side (see the RTP control below) and every spin resolves locally, on
 * the same tick, instead of over the network. Everything below (other than `logSpinResult`) is a
 * faithful port of what used to live in `backEnd/src/games/CashMachine/{config,engine,winTiers}.ts`,
 * using the exact same tier weights/value ranges that previously came from
 * `backEnd/src/services/paytableConfig.ts`'s `DEFAULT_CONFIGS["cash-machine"]`. Kept as the same
 * exported function names/signatures as the old network calls (`spinRequest`,
 * `getCashMachineConfig`) so `CashMachineGame.tsx` didn't need type changes — `spinRequest` gains
 * one new parameter (`currentBalance`), the same shape every other already-offline game's
 * `spinRequest` uses, since this game's `SpinResponse` (like theirs) already carries a `balance`
 * field.
 *
 * Unlike every other converted game, the credited amount here is NOT `payoutMultiplier × bet` —
 * it's whatever number the reels actually land on (see boardValue: reels 1-2 spell the number and,
 * with all 3 reels in play, reel 3 multiplies it), scaled
 * by the bet-tier ratio. `payoutMultiplier` on each tier row is only an *estimate*, used solely
 * for the RTP preview in the admin panel — the real per-spin amount always comes from the
 * synthesized reel symbols, rejection-sampled to land within that tier's admin-configured value
 * range (amountThresholds). This mirrors the original backend design exactly, not a simplification.
 *
 * There's no bonus-round state to track here at all — the "zeroRespin" tier's extra respin is
 * resolved within a single spin response (respunIndexes just tells the frontend which reels to
 * animate an extra reveal for), not a separate follow-up request.
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/CashMachine/routes.ts`) that just records the already-decided
 * result into the same `SpinHistory` collection every other game uses, so Cash Machine spins show
 * up in the admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It never
 * influences gameplay — the spin itself is fully decided above before this is called.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, fitFrequencies, capLossPercent } from "../shared/rtpRules";
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { RewardFreeSpins, claimPlayerReward, rewardWaiting, startRewardFreeSpins } from "../shared/playerReward";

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
  meta: { forced: boolean };  /** A Player Reward free spin: the reward it pays (sent with the spin log), else null. */
  rewardId: string | null;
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

function buildStrip(): CashSymbol[] {
  const strip: CashSymbol[] = [];
  for (const symbol of Object.keys(SYMBOL_WEIGHTS) as CashSymbol[]) {
    for (let i = 0; i < SYMBOL_WEIGHTS[symbol]; i++) strip.push(symbol);
  }
  return strip;
}

/** All 3 reels share the same weighting — a single strip is enough, unlike the backend's 3
 * independently-shuffled (but functionally identical) copies, since shuffle order has zero effect
 * on a uniform-random-index pick. */
const REEL_STRIP = buildStrip();

function randomSymbolForReel(): CashSymbol {
  return REEL_STRIP[Math.floor(Math.random() * REEL_STRIP.length)];
}

/** Never returns ZERO_SYMBOL — used by every tier except "zeroRespin" so the 0-triggers-a-respin
 * visual can only ever fire for that dedicated tier. */
function randomNonZeroSymbolForReel(): CashSymbol {
  let symbol = randomSymbolForReel();
  while (symbol === ZERO_SYMBOL) symbol = randomSymbolForReel();
  return symbol;
}

/** Used for the reels the "zeroRespin" tier respins — must reveal an actual value, never blank. */
function randomNonNullSymbolForReel(): CashSymbol {
  let symbol = randomSymbolForReel();
  while (symbol === NULL_SYMBOL) symbol = randomSymbolForReel();
  return symbol;
}

/** The multiplier reel's respin — a real multiplier, never blank and never x0. */
function randomNonNullNonZeroSymbolForReel(): CashSymbol {
  let symbol = randomSymbolForReel();
  while (symbol === NULL_SYMBOL || symbol === ZERO_SYMBOL) symbol = randomSymbolForReel();
  return symbol;
}

/** Bet determines how many reels are even in play — 1 reel at the lowest tier, up to all 3 at
 * the highest. `fullBetForReels` is the "100%" bet for that reel count (1, 5, or 10); the win is
 * scaled by (bet / fullBetForReels) so the low-value tier lands on the same RTP as its full-value
 * pair instead of just being a flat fraction of it. */
export interface BetTier {
  bet: number;
  activeReels: number;
  fullBetForReels: number;
  /** Overrides the bet / fullBetForReels share of the printed number this bet pays — set where the
   * plain ratio isn't wanted (0.90 pays number × 0.1, not × 0.09). */
  payShare?: number;
}

// 0.10 plays 1 reel, 0.50 plays 2 and 0.90 all 3; 1, 5 and 10 all play all 3 reels (agreed
// 2026-12-09). Every 3-reel bet pays (reel 1 + reel 2 x 0.1) x reel 3 x bet — boardValue is in
// tenths, so that's boardValue x bet / 10 (fullBetForReels 10): 5 | 5 | 5 at 0.90 = 5.5 x 5 x 0.90 = 24.75.
const BET_TIERS: BetTier[] = [
  { bet: 0.1, activeReels: 1, fullBetForReels: 1 },
  { bet: 0.5, activeReels: 2, fullBetForReels: 1 }, // number x 0.50 (agreed 2026-12-09): 2 | 5 pays 25 x 0.50 = 12.50
  { bet: 0.9, activeReels: 3, fullBetForReels: 10 },
  { bet: 1, activeReels: 3, fullBetForReels: 10 },
  { bet: 5, activeReels: 3, fullBetForReels: 10 },
  { bet: 10, activeReels: 3, fullBetForReels: 10 },
];

const BET_LEVELS = BET_TIERS.map((t) => t.bet).sort((a, b) => a - b);

function getBetTier(bet: number): BetTier | undefined {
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
// The credited amount is the number the active reels spell out (scaled by bet / fullBetForReels),
// so a band's real average pay depends on how many reels are in play: with 1 reel the reels can
// only spell 1-10, so the Big/Mega/Jackpot bands fall back to the closest value they *can* show
// (see synthesizeSymbols). The old formula used one payoutMultiplier estimate per band and ignored
// that, so the real RTP was ~50-70% (lower the more reels) while it reported the target. Below,
// each band's exact average pay is computed per reel count from the digit weights — fallback
// included — and spinRequest plays a copy of the band table re-fitted to the target for its own
// reel count, so every bet level returns the target.

const REEL_COUNTS = [...new Set(BET_TIERS.map((t) => t.activeReels))].sort((a, b) => a - b);
const FULL_BET_FOR_REELS = new Map(BET_TIERS.map((t) => [t.activeReels, t.fullBetForReels]));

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
  // zeroRespin: 1 reel → a plain non-zero digit; otherwise one random digit reel shows 0, the rest a
  // non-blank symbol (never 0 on the multiplier reel).
  const zeroRange = rangeForTier("zeroRespin", thresholds);
  if (reels === 1) values.zeroRespin = expectedBandValue(plain, zeroRange);
  else {
    const nonNull = symbolProbs([NULL_SYMBOL]);
    const nonNullNonZero = symbolProbs([NULL_SYMBOL, ZERO_SYMBOL]);
    const zeroOnly: [CashSymbol, number][] = [[ZERO_SYMBOL, 1]];
    const zeroAt = zeroReelIndexes(reels);
    let sum = 0;
    for (const at of zeroAt) {
      const perReel = Array.from({ length: reels }, (_, i) =>
        i === at ? zeroOnly : hasMultiplierReel(reels) && i === MULTIPLIER_REEL_INDEX ? nonNullNonZero : nonNull
      );
      sum += expectedBandValue(boardValueDist(perReel), zeroRange);
    }
    values.zeroRespin = sum / zeroAt.length;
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

/** Real RTP (%) of a band table at one reel count. */
function rtpForReels(tiers: CashTierRow[], thresholds: CashRtpConfig["amountThresholds"], reels: number): number {
  const values = bandValues(thresholds, reels);
  const fullBet = FULL_BET_FOR_REELS.get(reels) ?? 1;
  return tiers.reduce((sum, t) => sum + (t.frequencyPercent / 100) * ((values[t.key] ?? 0) / fullBet), 0) * 100;
}

/** The band table a spin at `reels` reels actually plays: the config's table with its winning
 * bands re-fitted (rescaleCashTiers) so that reel count returns the target. Cached per config. */
const reelTableCache = new Map<string, CashTierRow[]>();
function tiersForReels(config: CashRtpConfig, reels: number): CashTierRow[] {
  const key = `${reels}|${config.targetRtpPercent}|${JSON.stringify(config.tiers)}|${JSON.stringify(config.amountThresholds)}`;
  let tiers = reelTableCache.get(key);
  if (!tiers) {
    tiers = fitFrequencies(config.tiers, (t) => rtpForReels(t, config.amountThresholds, reels), rescaleCashTiers, config.targetRtpPercent, 0.001);
    if (reelTableCache.size > 64) reelTableCache.clear();
    reelTableCache.set(key, tiers);
  }
  return tiers;
}

/** Real RTP (%) of a config's band table as written — the average over the reel counts (bet
 * sizes). Every live spin plays its own reel count's re-fitted copy (tiersForReels), so what a
 * player actually gets is the target at every bet level. */
export function computeCashRtpPercent(config: CashRtpConfig): number {
  return REEL_COUNTS.reduce((sum, n) => sum + rtpForReels(config.tiers, config.amountThresholds, n), 0) / REEL_COUNTS.length;
}

/** Real RTP (%) a config pays at one bet level, after its per-reel-count re-fit (for checks). */
export function computeCashRtpPercentForBet(config: CashRtpConfig, bet: number): number {
  const betTier = getBetTier(bet);
  if (!betTier) return 0;
  return rtpForReels(tiersForReels(config, betTier.activeReels), config.amountThresholds, betTier.activeReels);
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

function concatenatedValue(symbols: readonly CashSymbol[]): number {
  const concatenated = symbols.filter((s) => s !== NULL_SYMBOL).join("");
  return concatenated === "" ? 0 : parseInt(concatenated, 10);
}

/** With all 3 reels in play (agreed 2026-12-08): reel 1 is the number, reel 2 is that number's
 * tenths (its digit x 0.10) and reel 3 the multiplier (blank = x1; a blank reel 1 / 2 counts 0):
 * win = (reel 1 + reel 2 x 0.10) x reel 3 x bet, so 5 | 5 | 1 = 5.5 x 1 and 1 | blank | 2 = 1.0 x 2,
 * times the bet (agreed 2026-12-09: 5 | 5 | 5 at 0.90 = 5.5 x 5 x 0.90 = 24.75). boardValue works
 * in tenths (55, 20), so a bet pays boardValue x bet / 10. With
 * 1-2 reels in play there is no multiplier reel — the reels just spell the number. */
const MULTIPLIER_REEL_INDEX = 2;

function hasMultiplierReel(activeReels: number): boolean {
  return activeReels > MULTIPLIER_REEL_INDEX;
}

/** The number a board pays (before bet scaling) — what's on screen is what gets paid. */
function boardValue(symbols: readonly CashSymbol[]): number {
  if (!hasMultiplierReel(symbols.length)) return concatenatedValue(symbols);
  // (reel 1 + reel 2 x 0.10), in tenths: 10 x reel 1 + reel 2
  const digit = (s: CashSymbol) => (s === NULL_SYMBOL ? 0 : parseInt(s, 10));
  const base = 10 * digit(symbols[0]) + digit(symbols[1]);
  if (base === 0) return 0;
  const multiplier = symbols[MULTIPLIER_REEL_INDEX];
  return base * (multiplier === NULL_SYMBOL ? 1 : parseInt(multiplier, 10));
}

/** Reels 1-2 both blank means there's no number to multiply, so the multiplier reel is shown
 * blank too. */
function normalizeBoard(symbols: CashSymbol[]): CashSymbol[] {
  if (!hasMultiplierReel(symbols.length)) return symbols;
  if (symbols.slice(0, MULTIPLIER_REEL_INDEX).every((s) => s === NULL_SYMBOL)) {
    return symbols.map((s, i) => (i === MULTIPLIER_REEL_INDEX ? NULL_SYMBOL : s));
  }
  return symbols;
}

/** Reels a "zeroRespin" 0 may land on — never the multiplier reel (x0 would wipe the win). */
function zeroReelIndexes(activeReels: number): number[] {
  const count = hasMultiplierReel(activeReels) ? MULTIPLIER_REEL_INDEX : activeReels;
  return Array.from({ length: count }, (_, i) => i);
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

/** Synthesizes `activeReels` symbols whose concatenation falls within the target tier's amount
 * range — rejection-sampled from the weighted digit pool (the space is tiny, converges fast).
 * Never draws ZERO_SYMBOL — "0" is reserved for the dedicated "zeroRespin" tier below, so a
 * "loss" (range {0,0}) can only ever be satisfied by an all-blank board, never a lone "0" that
 * would look like a near-miss. If a tier's range is unreachable at this reel count, falls back to
 * the closest value seen after MAX_SYNTHESIS_ATTEMPTS tries — the credited payout is scaled from
 * this same value, so this only ever affects what's cosmetically displayed in that edge case. */
function synthesizeSymbols(activeReels: number, range: AmountRange): CashSymbol[] {
  let best: CashSymbol[] | null = null;
  let bestDistance = Infinity;

  for (let attempt = 0; attempt < MAX_SYNTHESIS_ATTEMPTS; attempt++) {
    const candidate = normalizeBoard(Array.from({ length: activeReels }, () => randomNonZeroSymbolForReel()));
    const value = boardValue(candidate);
    if (value >= range.min && value <= range.max) return candidate;

    const distance = value < range.min ? range.min - value : value - (range.max === Infinity ? value : range.max);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }

  return best ?? Array.from({ length: activeReels }, () => NULL_SYMBOL);
}

/** The dedicated "zeroRespin" tier: one active reel is fixed to ZERO_SYMBOL, every other active
 * reel starts blank and gets a bonus respin revealing a real digit. Unlike every other tier, the
 * credited payout is literally the concatenated value the respin reveals, rejection-sampled to
 * land within the admin's configured [min, max] range for this tier. */
function synthesizeZeroRespin(activeReels: number, range: AmountRange): { symbols: CashSymbol[]; respunIndexes: number[] } {
  const zeroChoices = zeroReelIndexes(activeReels);
  const zeroIndex = zeroChoices[Math.floor(Math.random() * zeroChoices.length)];

  if (activeReels === 1) {
    // No second reel to hide behind — just reveal a real digit directly, no respin needed.
    let best: CashSymbol | null = null;
    let bestDistance = Infinity;
    for (let attempt = 0; attempt < MAX_SYNTHESIS_ATTEMPTS; attempt++) {
      const candidate = randomNonZeroSymbolForReel();
      const value = boardValue([candidate]);
      if (value >= range.min && value <= range.max) return { symbols: [candidate], respunIndexes: [] };
      const distance = value < range.min ? range.min - value : value - (range.max === Infinity ? value : range.max);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = candidate;
      }
    }
    return { symbols: [best ?? NULL_SYMBOL], respunIndexes: [] };
  }

  const respunIndexes = Array.from({ length: activeReels }, (_, i) => i).filter((i) => i !== zeroIndex);
  let best: CashSymbol[] | null = null;
  let bestDistance = Infinity;

  for (let attempt = 0; attempt < MAX_SYNTHESIS_ATTEMPTS; attempt++) {
    const candidate: CashSymbol[] = Array.from({ length: activeReels }, (_, i) =>
      i === zeroIndex
        ? ZERO_SYMBOL
        : hasMultiplierReel(activeReels) && i === MULTIPLIER_REEL_INDEX
          ? randomNonNullNonZeroSymbolForReel()
          : randomNonNullSymbolForReel()
    );
    const value = boardValue(candidate);
    if (value >= range.min && value <= range.max) return { symbols: candidate, respunIndexes };

    const distance = value < range.min ? range.min - value : value - (range.max === Infinity ? value : range.max);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }

  return {
    symbols: best ?? Array.from({ length: activeReels }, (_, i) => (i === zeroIndex ? ZERO_SYMBOL : NULL_SYMBOL)),
    respunIndexes,
  };
}

/** Weighted-random pick of one tier row by frequencyPercent. */
function rollTier(tiers: CashTierRow[]): CashTierRow {
  const total = tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = Math.random() * total;
  for (const tier of tiers) {
    roll -= tier.frequencyPercent;
    if (roll < 0) return tier;
  }
  return tiers[tiers.length - 1];
}

/** Builds the reels + respin indexes for a rolled tier. The credited amount (before bet-ratio
 * scaling) is always the actual concatenated value the reels end up showing — what's on screen
 * is what gets paid, for every tier including "loss" (which always nets 0 since it synthesizes
 * an all-blank board). */
function resolveTier(
  tierKey: TierKey,
  activeReels: number,
  thresholds: CashRtpConfig["amountThresholds"]
): { symbols: CashSymbol[]; respunIndexes: number[]; rawAmount: number } {
  const range = rangeForTier(tierKey, thresholds);

  if (tierKey === "zeroRespin") {
    const { symbols, respunIndexes } = synthesizeZeroRespin(activeReels, range);
    return { symbols, respunIndexes, rawAmount: boardValue(symbols) };
  }

  const symbols = synthesizeSymbols(activeReels, range);
  return { symbols, respunIndexes: [], rawAmount: boardValue(symbols) };
}

/** Runs one local, outcome-first spin: the tier is decided first (by frequency), then reel
 * symbols are synthesized to visually match it — same algorithm as the old backend's engine.ts.
 * `currentBalance` is the player's balance right before this spin — the new balance (bet
 * deducted, win credited) is computed here and returned. Resolves on the same tick (no network
 * involved), kept as an async function purely so call sites can keep using `await
 * spinRequest(...)` unchanged. */
/** One normal paid spin (bet taken). */
function rollSpin(betAmount: number, currentBalance = 0): Omit<SpinResponse, "rewardId"> {
  const betTier = getBetTier(betAmount);
  if (!betTier) {
    throw new Error(`betAmount must be one of: ${BET_LEVELS.join(", ")}`);
  }

  const config = getCashRtpConfig();
  // This bet's reel count plays its own re-fitted copy of the band table (see tiersForReels).
  const tier = rollTier(tiersForReels(config, betTier.activeReels));
  const { symbols, respunIndexes, rawAmount } = resolveTier(tier.key, betTier.activeReels, config.amountThresholds);

  const scaled = rawAmount * (betTier.payShare ?? betTier.bet / betTier.fullBetForReels);
  const winAmount = Math.round(scaled * 100) / 100;

  const balance = Math.round((currentBalance - betAmount + winAmount) * 100) / 100;

  return {
    symbols,
    activeReels: betTier.activeReels,
    respunIndexes,
    winAmount,
    balance,
    meta: { forced: false },
  };
}

// --- Player Rewards ---------------------------------------------------------------------------

type RolledSpin = ReturnType<typeof rollSpin>;

/** A Player Reward being paid as free spins (this game has no free spins feature of its own): the
 * paid spin that claims it plays as normal, then REWARD_FREE_SPINS free spins whose wins add up to
 * exactly the reward. Lost on a page reload (the server keeps the unpaid part for later). */
let rewardRun: RewardFreeSpins<RolledSpin> | null = null;

/** The reward free spins still to play ({ left, total }), or null when none. While some are left,
 * the next spin is one of them: free, at the bet the reward was claimed at. */
export function rewardFreeSpinsState(): { left: number; total: number } | null {
  return rewardRun && rewardRun.left > 0 ? { left: rewardRun.left, total: rewardRun.total } : null;
}

export async function spinRequest(betAmount: number, currentBalance = 0): Promise<SpinResponse> {
  // A reward free spin: no bet, its planned (real) result, the reward's odd cents on its win.
  if (rewardRun && rewardRun.left > 0) {
    const run = rewardRun;
    const spin = run.next()!;
    if (run.left <= 0) rewardRun = null;
    const winAmount = Math.round((spin.outcome.winAmount + (spin.outcome.winAmount > 0 ? spin.extraCents / 100 : 0)) * 100) / 100;
    return {
      ...spin.outcome,
      
      winAmount,
      balance: Math.round((currentBalance + winAmount) * 100) / 100,
      rewardId: run.rewardId,
    };
  }

  // The Vendor's house hold (shared/houseHold.ts): a spin may never pay more than the hold — one
  // that would is drawn again.
  await ensureHold("cash-machine");
  const result = drawWithinHold("cash-machine", betAmount, () => rollSpin(betAmount, currentBalance), (r) => r.winAmount);
  // A Player Reward waiting: claimed now, paid by the free spins that follow this one.
  const reward = rewardWaiting() ? await claimPlayerReward("cash-machine") : null;
  if (reward) {
    rewardRun = startRewardFreeSpins<RolledSpin>({
      reward,
      bet: betAmount,
      sample: () => {
        const r = rollSpin(betAmount, 0);
        return { outcome: r, winCents: Math.round(r.winAmount * 100) };
      },
      keyOf: (r) => r.winAmount > 0 ? r.symbols.join("") : null,
    });
  }
  return { ...result, rewardId: null };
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

/** Fire-and-forget: records a spin that already happened (locally) into the backend's
 * SpinHistory, purely for admin record-keeping — see the module doc comment above. */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  reelSymbols: CashSymbol[][];
  balanceAfter: number;
  /** A Player Reward free spin. */
  rewardId?: string | null;
}): Promise<void> {
  // No Big/Mega/Jackpot celebration tiers in this game — always logged as a plain win.
  await apiClient.post("/api/games/cash-machine/spin-log", { ...params, tier: null });
}
