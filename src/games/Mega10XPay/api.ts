/**
 * Mega 10X Pay's RNG, paytable, and balance are all computed entirely in the browser — RTP and
 * odds are configured client-side (see the RTP control below) and every spin resolves locally, on
 * the same tick, instead of over the network. Everything below (other than `logSpinResult`) is a
 * faithful port of what used to live in
 * `backEnd/src/games/Mega10XPay/{config,engine,winTiers}.ts`, using the exact same tier
 * weights/payout multipliers that previously came from `backEnd/src/services/paytableConfig.ts`'s
 * `DEFAULT_CONFIGS["mega-10x-pay"]`. Kept as the same exported function names/signatures as the
 * old network calls (`spinRequest`, `getMega10xPayConfig`) so `Mega10XPayGame.tsx` didn't need
 * type changes — `spinRequest` gains one new parameter (`currentBalance`), the same shape every
 * other already-offline game's `spinRequest` uses, since this game's `SpinResponse` (like theirs)
 * already carries a `balance` field.
 *
 * There's no bonus-round state to track here at all — this game has no free spins/respins/special
 * reel, so `spinRequest` was already a single-shot, per-call function even on the backend.
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/Mega10XPay/routes.ts`) that just records the already-decided result
 * into the same `SpinHistory` collection every other game uses, so Mega 10X Pay spins show up in
 * the admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It never
 * influences gameplay — the spin itself is fully decided above before this is called.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { capTargetRtp, fitFrequencies, makeConfigLoader, wholeX } from "../shared/rtpRules";
import { apiClient } from "../../api/client";

export type Mega10xSymbol =
  | "TEN_X"
  | "THREE_X"
  | "SEVEN"
  | "SEVEN_BAR"
  | "TRIPLE_BAR"
  | "DOUBLE_BAR"
  | "SINGLE_BAR"
  | "CHERRY";


export interface PayoutRow {
  label: string;
  symbol: Mega10xSymbol | null;
  payout: number;
}

export interface SpinResponse {
  reels: [Mega10xSymbol, Mega10xSymbol, Mega10xSymbol][];
  lineSymbols: [Mega10xSymbol, Mega10xSymbol, Mega10xSymbol];
  winTierKey: string | null;
  multiplier: number;
  winAmount: number;
  balance: number;
  meta: { forced: boolean };
}

export interface Mega10xPayConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  paytable: PayoutRow[];
  betLevels: number[];
}

// --- Game shape — ported verbatim from backEnd/src/games/Mega10XPay/config.ts ---------------

const DISPLAY_SYMBOLS: Mega10xSymbol[] = [
  "TEN_X",
  "THREE_X",
  "SEVEN",
  "SEVEN_BAR",
  "TRIPLE_BAR",
  "DOUBLE_BAR",
  "SINGLE_BAR",
  "CHERRY",
];

const BET_LEVELS = [0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 15, 20, 25, 30];

/** The 4 "bar family" symbols — SEVEN_BAR counts as a bar for the broader mixed-bar category but
 * also has its own narrower pairing with SINGLE_BAR, mirrors 5x Rewind's BAR_FAMILY/WHITE_OR_SEVEN
 * split exactly. */
const BAR_FAMILY: ReadonlySet<Mega10xSymbol> = new Set(["SINGLE_BAR", "DOUBLE_BAR", "TRIPLE_BAR", "SEVEN_BAR"]);
const SEVEN_FAMILY: ReadonlySet<Mega10xSymbol> = new Set(["SEVEN", "SEVEN_BAR"]);
const SINGLE_OR_SEVENBAR: ReadonlySet<Mega10xSymbol> = new Set(["SINGLE_BAR", "SEVEN_BAR"]);

/** Structural predicates for the 3 "mixed" line categories — checked in this exact priority order
 * (narrowest first) since a SINGLE_BAR + SEVEN_BAR mix would otherwise also structurally satisfy
 * the broader bar-family category. */
function isAny3SevenFamily(s1: Mega10xSymbol, s2: Mega10xSymbol, s3: Mega10xSymbol): boolean {
  if (!SEVEN_FAMILY.has(s1) || !SEVEN_FAMILY.has(s2) || !SEVEN_FAMILY.has(s3)) return false;
  return !(s1 === s2 && s2 === s3);
}

function isAny3SingleSevenBarMix(s1: Mega10xSymbol, s2: Mega10xSymbol, s3: Mega10xSymbol): boolean {
  if (!SINGLE_OR_SEVENBAR.has(s1) || !SINGLE_OR_SEVENBAR.has(s2) || !SINGLE_OR_SEVENBAR.has(s3)) return false;
  return !(s1 === s2 && s2 === s3);
}

function isAny3BarFamilyMix(s1: Mega10xSymbol, s2: Mega10xSymbol, s3: Mega10xSymbol): boolean {
  if (!BAR_FAMILY.has(s1) || !BAR_FAMILY.has(s2) || !BAR_FAMILY.has(s3)) return false;
  if (s1 === s2 && s2 === s3) return false;
  return !isAny3SingleSevenBarMix(s1, s2, s3);
}

/** A line that matches none of the exact-3-of-a-kind or mixed categories, and has zero CHERRY on
 * it (1 or 2 CHERRY are their own tiers). */
function isGenuineLoss(s1: Mega10xSymbol, s2: Mega10xSymbol, s3: Mega10xSymbol): boolean {
  if ([s1, s2, s3].some((s) => s === "CHERRY")) return false;
  if (s1 === s2 && s2 === s3) return false;
  if (isAny3SevenFamily(s1, s2, s3)) return false;
  if (isAny3SingleSevenBarMix(s1, s2, s3)) return false;
  if (isAny3BarFamilyMix(s1, s2, s3)) return false;
  return true;
}

/** Static reference paytable for the rules popup — cosmetic/display only, matches the backend's
 * own REFERENCE_PAYTABLE; the real payout always comes from the live RTP config below. */
const REFERENCE_PAYTABLE: PayoutRow[] = [
  { label: "10X PAY x3", symbol: "TEN_X", payout: 5000 },
  { label: "3X PAY x3", symbol: "THREE_X", payout: 2000 },
  { label: "CHERRY x3", symbol: "CHERRY", payout: 64 },
  { label: "7 x3", symbol: "SEVEN", payout: 15 },
  { label: "7-BAR x3", symbol: "SEVEN_BAR", payout: 10 },
  { label: "1 CHERRY (anywhere on the line)", symbol: null, payout: 10 },
  { label: "TRIPLE BAR x3", symbol: "TRIPLE_BAR", payout: 8 },
  { label: "Any 3 (7 / 7-BAR mixed)", symbol: null, payout: 8 },
  { label: "DOUBLE BAR x3", symbol: "DOUBLE_BAR", payout: 6 },
  { label: "Any 3 (SINGLE/DOUBLE/TRIPLE BAR / 7-BAR mixed)", symbol: null, payout: 6 },
  { label: "SINGLE BAR x3", symbol: "SINGLE_BAR", payout: 4 },
  { label: "Any 3 (SINGLE BAR / 7-BAR mixed)", symbol: null, payout: 4 },
  { label: "2 CHERRY on the line", symbol: null, payout: 2 },
];

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ------------

export type TierKey =
  | "loss"
  | "oneCherry"
  | "twoCherry"
  | "cherry"
  | "singleBar"
  | "doubleBar"
  | "tripleBar"
  | "sevenBar"
  | "seven"
  | "any3BarFamilyMix"
  | "any3SingleBarSevenBar"
  | "any3SevenSevenBar"
  | "threeX"
  | "tenX";

export interface Mega10xTierRow {
  key: TierKey;
  frequencyPercent: number;
  payoutMultiplier: number | null;
}

export interface Mega10xPayRtpConfig {
  targetRtpPercent: number;
  tiers: Mega10xTierRow[];
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-mega10xpay-rtp-config";
export const DEFAULT_MEGA10X_TARGET_RTP_PERCENT = 90.0;

/** Ported verbatim from paytableConfig.ts's DEFAULT_CONFIGS["mega-10x-pay"] — the actual live
 * odds this game shipped with. Frequencies solved so each tier's own (freq/100 * payout)
 * contribution sums to exactly 90% RTP, with the two flagship TEN_X/THREE_X tiers kept extremely
 * rare given their 5000x/2000x payouts. */
const BASE_TIERS: Mega10xTierRow[] = [
  { key: "loss", frequencyPercent: 87.4381, payoutMultiplier: null },
  { key: "oneCherry", frequencyPercent: 1.5, payoutMultiplier: 10 },
  { key: "twoCherry", frequencyPercent: 2.5, payoutMultiplier: 2 },
  { key: "cherry", frequencyPercent: 0.125, payoutMultiplier: 64 },
  { key: "singleBar", frequencyPercent: 2.5, payoutMultiplier: 4 },
  { key: "doubleBar", frequencyPercent: 1.333, payoutMultiplier: 6 },
  { key: "tripleBar", frequencyPercent: 0.75, payoutMultiplier: 8 },
  { key: "sevenBar", frequencyPercent: 0.5, payoutMultiplier: 10 },
  { key: "seven", frequencyPercent: 0.2667, payoutMultiplier: 15 },
  { key: "any3BarFamilyMix", frequencyPercent: 1.333, payoutMultiplier: 6 },
  { key: "any3SingleBarSevenBar", frequencyPercent: 1.25, payoutMultiplier: 4 },
  { key: "any3SevenSevenBar", frequencyPercent: 0.5, payoutMultiplier: 8 },
  { key: "threeX", frequencyPercent: 0.003, payoutMultiplier: 2000 },
  { key: "tenX", frequencyPercent: 0.0012, payoutMultiplier: 5000 },
];

export function getMega10xDefaultConfig(): Mega10xPayRtpConfig {
  return applyHouseRules({
    targetRtpPercent: DEFAULT_MEGA10X_TARGET_RTP_PERCENT,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
  });
}

function isValidConfig(value: unknown): value is Mega10xPayRtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.targetRtpPercent === "number" &&
    Array.isArray(v.tiers) &&
    v.tiers.length > 0
  );
}

/** Reads the admin's saved RTP config from localStorage — falls back to the fresh default if
 * nothing's been saved yet, the stored value is corrupt/malformed, or localStorage itself is
 * unavailable (private browsing, etc.). */
export function getMega10xRtpConfig(): Mega10xPayRtpConfig {
  return loadConfig();
}

/** Saved config (or the default) with the house rules applied — cached per stored string. */
const loadConfig = makeConfigLoader<Mega10xPayRtpConfig>(
  RTP_CONFIG_STORAGE_KEY,
  (raw) => {
    if (raw === null) return getMega10xDefaultConfig();
    try {
      const parsed = JSON.parse(raw) as unknown;
      return isValidConfig(parsed) ? parsed : getMega10xDefaultConfig();
    } catch {
      return getMega10xDefaultConfig();
    }
  },
  applyHouseRules
);


/** House rules (see shared/rtpRules.ts): every pay a whole-number x of the bet, target capped at
 * 90%, and the RTP matched by re-fitting frequencies (never the pays) — applied to the default and
 * to any saved config, so one saved before these rules still plays by them. */
function applyHouseRules(config: Mega10xPayRtpConfig): Mega10xPayRtpConfig {
  const targetRtpPercent = capTargetRtp(config.targetRtpPercent);
  const whole: Mega10xPayRtpConfig = {
    ...config,
    targetRtpPercent,
    tiers: config.tiers.map((r) => (r.payoutMultiplier === null ? r : { ...r, payoutMultiplier: wholeX(r.payoutMultiplier) })),
  };
  if (Math.abs(computeMega10xRtpPercent(whole) - targetRtpPercent) < 0.05) return whole;
  return { ...whole, tiers: fitFrequencies(whole.tiers, (r) => computeMega10xRtpPercent({ ...whole, tiers: r }), rescaleMega10xTiers, targetRtpPercent) };
}

/** Persists a new RTP config — takes effect on the very next spin (spinRequest re-reads this on
 * every call, see below), no reload or cross-tab wiring needed. Silently no-ops if localStorage
 * isn't available. */
export function setMega10xRtpConfig(config: Mega10xPayRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads, before its loading screen finishes. */
export function syncMega10xRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer("mega-10x-pay", RTP_CONFIG_STORAGE_KEY);
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveMega10xRtpConfigToServer(config: Mega10xPayRtpConfig): Promise<void> {
  return saveRtpConfigToServer("mega-10x-pay", config);
}

/** Mirrors the backend's generic computeRtpPercent fallback (services/paytableConfig.ts) exactly
 * — the same formula every not-specially-handled game uses, Mega 10X Pay included (no dedicated
 * per-game RTP function ever existed for it, and no free-spin row to account for). */
export function computeMega10xRtpPercent(config: Mega10xPayRtpConfig): number {
  const winTiers = config.tiers.filter((t) => t.payoutMultiplier !== null);
  const baseRtp = winTiers.reduce((sum, t) => sum + (t.frequencyPercent / 100) * (t.payoutMultiplier ?? 0), 0);
  return baseRtp * 100;
}

/** Rescales `tiers` to land on a new target — identical technique to the generic admin page's own
 * `rescaleLineTiers`: every tier with a real payoutMultiplier has its frequency scaled by `scale`
 * (clamped at 0), then `loss` absorbs whatever's left so frequencies still sum to exactly 100%. */
export function rescaleMega10xTiers(tiers: Mega10xTierRow[], scale: number): Mega10xTierRow[] {
  const scaled = tiers.map((t) =>
    t.payoutMultiplier !== null ? { ...t, frequencyPercent: Math.max(0, t.frequencyPercent * scale) } : t
  );
  const nonLossSum = scaled.reduce((sum, t) => (t.key === "loss" ? sum : sum + t.frequencyPercent), 0);
  return scaled.map((t) => (t.key === "loss" ? { ...t, frequencyPercent: Math.max(0, 100 - nonLossSum) } : t));
}

// --- Win-line logic — ported verbatim from backEnd/src/games/Mega10XPay/engine.ts -----------

/** The specific symbol each exact "3 of a kind" tier requires. */
const TIER_SYMBOL: Partial<Record<TierKey, Mega10xSymbol>> = {
  tenX: "TEN_X",
  threeX: "THREE_X",
  cherry: "CHERRY",
  seven: "SEVEN",
  sevenBar: "SEVEN_BAR",
  tripleBar: "TRIPLE_BAR",
  doubleBar: "DOUBLE_BAR",
  singleBar: "SINGLE_BAR",
};

const NON_CHERRY_SYMBOLS = DISPLAY_SYMBOLS.filter((s) => s !== "CHERRY");

function randomSymbol(): Mega10xSymbol {
  return DISPLAY_SYMBOLS[Math.floor(Math.random() * DISPLAY_SYMBOLS.length)];
}

function randomNonCherrySymbol(): Mega10xSymbol {
  return NON_CHERRY_SYMBOLS[Math.floor(Math.random() * NON_CHERRY_SYMBOLS.length)];
}

const MAX_SAMPLE_ATTEMPTS = 500;

function sampleMatching(predicate: (s1: Mega10xSymbol, s2: Mega10xSymbol, s3: Mega10xSymbol) => boolean): [Mega10xSymbol, Mega10xSymbol, Mega10xSymbol] {
  for (let attempt = 0; attempt < MAX_SAMPLE_ATTEMPTS; attempt++) {
    const s1 = randomNonCherrySymbol();
    const s2 = randomNonCherrySymbol();
    const s3 = randomNonCherrySymbol();
    if (predicate(s1, s2, s3)) return [s1, s2, s3];
  }
  // Astronomically unlikely given each category's real acceptance rate — last-resort fallback.
  return [randomNonCherrySymbol(), randomNonCherrySymbol(), randomNonCherrySymbol()];
}

/** Places CHERRY on exactly `count` of the 3 reels (randomly chosen positions), non-cherry
 * symbols on the rest. */
function buildCherryCountLine(count: 1 | 2): [Mega10xSymbol, Mega10xSymbol, Mega10xSymbol] {
  const positions = [0, 1, 2];
  for (let i = positions.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [positions[i], positions[j]] = [positions[j], positions[i]];
  }
  const cherryPositions = new Set(positions.slice(0, count));
  const line: Mega10xSymbol[] = [0, 1, 2].map((i) => (cherryPositions.has(i) ? "CHERRY" : randomNonCherrySymbol()));
  return line as [Mega10xSymbol, Mega10xSymbol, Mega10xSymbol];
}

/** A line that genuinely matches nothing — rejection-sampled, converges quickly. */
function buildLossLine(): [Mega10xSymbol, Mega10xSymbol, Mega10xSymbol] {
  let line: [Mega10xSymbol, Mega10xSymbol, Mega10xSymbol];
  do {
    line = [randomSymbol(), randomSymbol(), randomSymbol()];
  } while (!isGenuineLoss(...line));
  return line;
}

/** Constructs the exact 3-symbol line for a given tier. */
function buildLineForTier(tierKey: TierKey): [Mega10xSymbol, Mega10xSymbol, Mega10xSymbol] {
  const symbol = TIER_SYMBOL[tierKey];
  if (symbol) return [symbol, symbol, symbol];

  switch (tierKey) {
    case "any3SevenSevenBar":
      return sampleMatching(isAny3SevenFamily);
    case "any3SingleBarSevenBar":
      return sampleMatching(isAny3SingleSevenBarMix);
    case "any3BarFamilyMix":
      return sampleMatching(isAny3BarFamilyMix);
    case "twoCherry":
      return buildCherryCountLine(2);
    case "oneCherry":
      return buildCherryCountLine(1);
    default:
      return buildLossLine();
  }
}

function buildReel(middle: Mega10xSymbol): [Mega10xSymbol, Mega10xSymbol, Mega10xSymbol] {
  return [randomSymbol(), middle, randomSymbol()];
}

/** Weighted-random pick of one tier row by frequencyPercent. */
function rollTier(tiers: Mega10xTierRow[]): Mega10xTierRow {
  const total = tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = Math.random() * total;
  for (const tier of tiers) {
    roll -= tier.frequencyPercent;
    if (roll < 0) return tier;
  }
  return tiers[tiers.length - 1];
}

/** Runs one local, outcome-first spin: the tier is decided first (by frequency), then the line is
 * synthesized to match it exactly — same algorithm as the old backend's engine.ts. `currentBalance`
 * is the player's balance right before this spin — the new balance (bet deducted, win credited) is
 * computed here and returned. Resolves on the same tick (no network involved), kept as an async
 * function purely so call sites can keep using `await spinRequest(...)` unchanged. */
export async function spinRequest(betAmount: number, currentBalance = 0): Promise<SpinResponse> {
  const config = getMega10xRtpConfig();
  const tier = rollTier(config.tiers);

  const lineSymbols = tier.key === "loss" ? buildLossLine() : buildLineForTier(tier.key);
  const multiplier = tier.key === "loss" ? 0 : (tier.payoutMultiplier ?? 0);
  const winAmount = Math.round(multiplier * betAmount * 100) / 100;
  const reels: [Mega10xSymbol, Mega10xSymbol, Mega10xSymbol][] = [
    buildReel(lineSymbols[0]),
    buildReel(lineSymbols[1]),
    buildReel(lineSymbols[2]),
  ];

  const balance = Math.round((currentBalance - betAmount + winAmount) * 100) / 100;

  return {
    reels,
    lineSymbols,
    winTierKey: tier.key === "loss" ? null : tier.key,
    multiplier,
    winAmount,
    balance,
    meta: { forced: false },
  };
}

export async function getMega10xPayConfig(): Promise<Mega10xPayConfigResponse> {
  return {
    meta: {
      id: "mega-10x-pay",
      name: "Mega 10X Pay",
      description: "Classic 3-reel, single-payline slot with a 10X/3X pay-multiplier symbol and a cherry bonus",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    paytable: REFERENCE_PAYTABLE,
    betLevels: BET_LEVELS,
  };
}

/** Fire-and-forget: records a spin that already happened (locally) into the backend's
 * SpinHistory, purely for admin record-keeping — see the module doc comment above. */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  reelSymbols: Mega10xSymbol[][];
  balanceAfter: number;
}): Promise<void> {
  // No Big/Mega/Jackpot celebration tiers in this game — always logged as a plain win.
  await apiClient.post("/api/games/mega-10x-pay/spin-log", { ...params, tier: null });
}
