/**
 * 777 Fruity's RNG, paytable, and balance are all computed entirely in the browser — RTP and
 * odds are configured client-side (see the RTP control below) and every spin resolves locally, on
 * the same tick, instead of over the network. Everything below (other than `logSpinResult`) is a
 * faithful port of what used to live in `backEnd/src/games/Fruity777/{config,engine,winTiers}.ts`,
 * using the exact same tier weights/payout multipliers that previously came from
 * `backEnd/src/services/paytableConfig.ts`'s `DEFAULT_CONFIGS["fruity-777"]`. Kept as the same
 * exported function names/signatures as the old network calls (`spinRequest`,
 * `getFruity777Config`) so `Fruity777Game.tsx` didn't need type changes — `spinRequest` gains one
 * new parameter (`currentBalance`), the same shape every other already-offline game's
 * `spinRequest` uses, since this game's `SpinResponse` (like theirs) already carries a `balance`
 * field.
 *
 * Unlike Shamrock Spin, every winning tier here maps 1:1 directly to a single symbol — no
 * cosmetic rule-tier-map layer to pick a rendered symbol within a tier, same flat shape Buffalo
 * 777 uses. There's also no free-spin *round* state to track here: the server never tracked one
 * either — free-spin remaining/total/winnings bookkeeping has always lived entirely in
 * Fruity777Game.tsx's own React state, one spin at a time, so this file stays a fully stateless,
 * self-contained per-call function. The free-spin COUNT granted (fixed 10) is intentionally NOT
 * admin-tunable — same hardcoded range the backend always used.
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/Fruity777/routes.ts`) that just records the already-decided result
 * into the same `SpinHistory` collection every other game uses, so 777 Fruity spins show up in the
 * admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It never
 * influences gameplay — the spin itself is fully decided above before this is called.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, wholeX, capLossPercent } from "../shared/rtpRules";
import { distinctPays, expectedBonusRoundTotalX, minimumWeights, type MinRange } from "../shared/bonusRoundMinimum";
import { roundPlayer, type ServerSpin } from "../shared/serverPlay";

export type FruitySymbol =
  | "APPLE"
  | "LEMON"
  | "ORANGE"
  | "PEACH"
  | "PINEAPPLE"
  | "GRAPE"
  | "WATERMELON"
  | "DRAGON_FRUIT"
  | "SEVEN"
  | "BAR"
  | "STAR"
  | "BONUS";


export interface PayoutRow {
  symbol: FruitySymbol;
  payout: number;
}

export interface SpinResponse {
  reels: [FruitySymbol, FruitySymbol, FruitySymbol][];
  lineSymbols: [FruitySymbol, FruitySymbol, FruitySymbol];
  winTierKey: string | null;
  multiplier: number;
  winAmount: number;
  freeSpinsAwarded: number;
  balance: number;
  meta: { forced: boolean };
  /** A Player Reward round's free spin: the reward it pays (sent with the spin log). */
  rewardId: string | null;
}

export interface Fruity777ConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  paytable: PayoutRow[];
  betLevels: number[];
  freeSpins: { min: number; max: number };
}

// --- Game shape — ported verbatim from backEnd/src/games/Fruity777/config.ts ----------------

const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

/** Free spins awarded by a Bonus trigger — fixed at 10 (min === max), not admin-tunable. */
const MIN_FREE_SPINS = 10;

const MAX_FREE_SPINS = 10;

/** Static reference paytable for the rules popup — cosmetic/display only, matches the backend's
 * own REFERENCE_PAYTABLE; the real payout always comes from the live RTP config below. */
const REFERENCE_PAYTABLE: PayoutRow[] = [
  { symbol: "STAR", payout: 250 },
  { symbol: "BAR", payout: 100 },
  { symbol: "SEVEN", payout: 75 },
  { symbol: "DRAGON_FRUIT", payout: 50 },
  { symbol: "WATERMELON", payout: 15 },
  { symbol: "GRAPE", payout: 10 },
  { symbol: "PINEAPPLE", payout: 5 },
  { symbol: "PEACH", payout: 4 },
  { symbol: "ORANGE", payout: 3 },
  { symbol: "LEMON", payout: 2 },
  { symbol: "APPLE", payout: 1 },
];

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ------------

export type TierKey =
  | "loss"
  | "freeSpin"
  | "apple"
  | "lemon"
  | "orange"
  | "peach"
  | "pineapple"
  | "grape"
  | "watermelon"
  | "dragonFruit"
  | "seven"
  | "bar"
  | "star";

export interface FruityTierRow {
  key: TierKey;
  frequencyPercent: number;
  payoutMultiplier: number | null;
  freeSpinPayoutMultiplier: number | null;
}

export interface Fruity777RtpConfig {
  targetRtpPercent: number;
  /** RTP-preview average only — the actual count granted always comes from (see
   * MIN_FREE_SPINS/MAX_FREE_SPINS), not read from this field. */
  freeSpinsGranted: number;
  tiers: FruityTierRow[];
  /** Free spins round minimum range (x of the bet), set on the admin RTP page — default 4x-10x. */
  freeSpinMinRange?: MinRange;
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-fruity777-rtp-config";
export const DEFAULT_FRUITY_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/** Ported verbatim from paytableConfig.ts's DEFAULT_CONFIGS["fruity-777"] — the actual live odds
 * this game shipped with. freeSpinPayoutMultiplier == payoutMultiplier for every tier (confirmed:
 * free spins pay the same paytable, no boost). */
const BASE_TIERS: FruityTierRow[] = [
  { key: "loss", frequencyPercent: 72.5898, payoutMultiplier: null, freeSpinPayoutMultiplier: null },
  { key: "freeSpin", frequencyPercent: 0.03, payoutMultiplier: null, freeSpinPayoutMultiplier: null },
  { key: "apple", frequencyPercent: 5.0, payoutMultiplier: 1, freeSpinPayoutMultiplier: 1 },
  { key: "lemon", frequencyPercent: 6.0, payoutMultiplier: 2, freeSpinPayoutMultiplier: 2 },
  { key: "orange", frequencyPercent: 4.4846, payoutMultiplier: 3, freeSpinPayoutMultiplier: 3 },
  { key: "peach", frequencyPercent: 2.8029, payoutMultiplier: 4, freeSpinPayoutMultiplier: 4 },
  { key: "pineapple", frequencyPercent: 1.5696, payoutMultiplier: 5, freeSpinPayoutMultiplier: 5 },
  { key: "grape", frequencyPercent: 0.7848, payoutMultiplier: 10, freeSpinPayoutMultiplier: 10 },
  { key: "watermelon", frequencyPercent: 0.6166, payoutMultiplier: 15, freeSpinPayoutMultiplier: 15 },
  { key: "dragonFruit", frequencyPercent: 0.2018, payoutMultiplier: 50, freeSpinPayoutMultiplier: 50 },
  { key: "seven", frequencyPercent: 0.0729, payoutMultiplier: 75, freeSpinPayoutMultiplier: 75 },
  { key: "bar", frequencyPercent: 0.0247, payoutMultiplier: 100, freeSpinPayoutMultiplier: 100 },
  { key: "star", frequencyPercent: 0.005, payoutMultiplier: 250, freeSpinPayoutMultiplier: 250 },
];

const DEFAULT_FREE_SPINS_GRANTED_PREVIEW = (MIN_FREE_SPINS + MAX_FREE_SPINS) / 2;

export function getFruityDefaultConfig(): Fruity777RtpConfig {
  return applyHouseRules({
    targetRtpPercent: DEFAULT_FRUITY_TARGET_RTP_PERCENT,
    freeSpinsGranted: DEFAULT_FREE_SPINS_GRANTED_PREVIEW,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
  });
}

/** House rules (see shared/rtpRules.ts): every pay a whole-number x of the bet, target capped at
 * 90%, and the RTP matched by re-fitting frequencies (never the pays) — applied to the default and
 * to any saved config, so one saved before these rules still plays by them. */
function applyHouseRules(input: Fruity777RtpConfig): Fruity777RtpConfig {
  const config: Fruity777RtpConfig = {
    ...input,
    targetRtpPercent: capTargetRtp(input.targetRtpPercent),
    tiers: input.tiers.map((t) => ({
      ...t,
      payoutMultiplier: wholeX(t.payoutMultiplier),
      freeSpinPayoutMultiplier: wholeX(t.freeSpinPayoutMultiplier),
    })),
  };
  const rtp = computeFruityRtpPercent(config);
  const fitted = !Number.isFinite(rtp) || rtp <= 0 || Math.abs(rtp - config.targetRtpPercent) < 0.05 ? config.tiers : fitFruityTiersToTarget(config, config.targetRtpPercent);
  // at most MAX_LOSS_PERCENT of spins lose (shared/rtpRules.ts) — the freeSpin row keeps its frequency
  return { ...config, tiers: capLossPercent(fitted, (t) => computeFruityRtpPercent({ ...config, tiers: t }), config.targetRtpPercent) };
}

function isValidConfig(value: unknown): value is Fruity777RtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.targetRtpPercent === "number" &&
    typeof v.freeSpinsGranted === "number" &&
    Array.isArray(v.tiers) &&
    v.tiers.length > 0
  );
}

/** Reads the admin's saved RTP config from localStorage — falls back to the fresh default if
 * nothing's been saved yet, the stored value is corrupt/malformed, or localStorage itself is
 * unavailable (private browsing, etc.). */
export function getFruityRtpConfig(): Fruity777RtpConfig {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
  } catch {
    /* storage unavailable — use the default */
  }
  if (fittedCache && fittedCache.raw === raw) return fittedCache.config;
  let config = getFruityDefaultConfig();
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (isValidConfig(parsed)) config = parsed;
    } catch {
      /* corrupt — use the default */
    }
  }
  config = applyHouseRules(config);
  fittedCache = { raw, config };
  return config;
}

/** Last config read, keyed by the raw stored string — spinRequest reads the config every spin. */
let fittedCache: { raw: string | null; config: Fruity777RtpConfig } | null = null;

/** Persists a new RTP config — takes effect on the very next spin (spinRequest re-reads this on
 * every call, see below), no reload or cross-tab wiring needed. Silently no-ops if localStorage
 * isn't available. */
export function setFruityRtpConfig(config: Fruity777RtpConfig): void {
  fittedCache = null;
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads, before its loading screen finishes. */
export function syncFruityRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer("fruity-777", RTP_CONFIG_STORAGE_KEY);
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveFruityRtpConfigToServer(config: Fruity777RtpConfig): Promise<void> {
  return saveRtpConfigToServer("fruity-777", config);
}

/** Mirrors the backend's generic computeRtpPercent fallback (services/paytableConfig.ts) exactly
 * — the same formula every not-specially-handled game uses, Fruity 777 included (no dedicated
 * per-game RTP function ever existed for it). */
export function computeFruityRtpPercent(config: Fruity777RtpConfig): number {
  const winTiers = config.tiers.filter((t) => t.payoutMultiplier !== null);
  const baseRtp = winTiers.reduce((sum, t) => sum + (t.frequencyPercent / 100) * (t.payoutMultiplier ?? 0), 0);

  const freeSpinRow = config.tiers.find((t) => t.key === "freeSpin");
  if (!freeSpinRow || !config.freeSpinsGranted) {
    return baseRtp * 100;
  }

  // Each round: its natural free-spin wins plus any top-up to its random 4x-10x minimum — exact,
  // see shared/bonusRoundMinimum.ts.
  const freeSpinRtp = (freeSpinRow.frequencyPercent / 100) * expectedFreeRoundTotalX(config);

  return (baseRtp + freeSpinRtp) * 100;
}

/** RTP (%) paid by the free spins rounds alone (the freeSpinRtp part of computeFruityRtpPercent). */
export function computeFruityFreeSpinsRtpPercent(config: Fruity777RtpConfig): number {
  const freeSpinRow = config.tiers.find((t) => t.key === "freeSpin");
  if (!freeSpinRow || !config.freeSpinsGranted) return 0;
  return (freeSpinRow.frequencyPercent / 100) * expectedFreeRoundTotalX(config) * 100;
}

// --- Free-spin round minimum -----------------------------------------------------------------
// Every round pays at least a random 4x-10x minimum, decided up front with any top-up on random
// spins — see shared/bonusRoundMinimum.ts.

/** A free spin's pay in x of the bet — exactly what spinRequest pays (0 = losing spin). */
function freePayOf(tier: FruityTierRow): number {
  return tier.key === "loss" || tier.key === "freeSpin" ? 0 : tier.freeSpinPayoutMultiplier ?? 0;
}

/** Pays a top-up can land: real winning lines (ones with a symbol to show). */
function freeTopUpPays(tiers: FruityTierRow[]): number[] {
  return distinctPays(tiers.filter((t) => TIER_SYMBOL[t.key]).map(freePayOf));
}

function freeSpinCounts(): number[] {
  const counts: number[] = [];
  for (let n = MIN_FREE_SPINS; n <= MAX_FREE_SPINS; n++) counts.push(n);
  return counts;
}

/** Exact expected total of one free-spins round, in x of the bet. Free spins never roll Bonus. */
function expectedFreeRoundTotalX(config: Fruity777RtpConfig): number {
  const outcomes = config.tiers.filter((t) => t.key !== "freeSpin").map((t) => ({ pay: freePayOf(t), p: t.frequencyPercent }));
  return expectedBonusRoundTotalX(outcomes, freeTopUpPays(config.tiers), freeSpinCounts(), minimumWeights(config.freeSpinMinRange));
}

// --- Player Rewards ---------------------------------------------------------------------------

/** Repeatedly rescales the winning rows until the RTP lands on `target` — the round-minimum term
 * isn't linear in the scale, so one proportional pass can miss slightly. */
export function fitFruityTiersToTarget(config: Fruity777RtpConfig, target: number): FruityTierRow[] {
  let tiers = config.tiers;
  for (let i = 0; i < 30; i++) {
    const rtp = computeFruityRtpPercent({ ...config, tiers });
    if (!Number.isFinite(rtp) || rtp <= 0 || Math.abs(rtp - target) < 0.005) break;
    tiers = rescaleFruityTiers(tiers, target / rtp);
  }
  return tiers;
}

/** Rescales `tiers` to land on a new target — identical technique to the generic admin page's own
 * `rescaleLineTiers`: every tier with a real payoutMultiplier has its frequency scaled by `scale`
 * (clamped at 0; `freeSpin`'s own frequency is untouched), then `loss` absorbs whatever's left so
 * frequencies still sum to exactly 100%. */
export function rescaleFruityTiers(tiers: FruityTierRow[], scale: number): FruityTierRow[] {
  const scaled = tiers.map((t) =>
    t.payoutMultiplier !== null ? { ...t, frequencyPercent: Math.max(0, t.frequencyPercent * scale) } : t
  );
  const nonLossSum = scaled.reduce((sum, t) => (t.key === "loss" ? sum : sum + t.frequencyPercent), 0);
  return scaled.map((t) => (t.key === "loss" ? { ...t, frequencyPercent: Math.max(0, 100 - nonLossSum) } : t));
}

// --- Win-line logic — ported verbatim from backEnd/src/games/Fruity777/engine.ts ------------

/** The specific symbol each "3 of a kind" tier requires — every winning tier maps 1:1 to exactly
 * one symbol, no cosmetic rule-picking layer. */
const TIER_SYMBOL: Partial<Record<TierKey, FruitySymbol>> = {
  apple: "APPLE",
  lemon: "LEMON",
  orange: "ORANGE",
  peach: "PEACH",
  pineapple: "PINEAPPLE",
  grape: "GRAPE",
  watermelon: "WATERMELON",
  dragonFruit: "DRAGON_FRUIT",
  seven: "SEVEN",
  bar: "BAR",
  star: "STAR",
};

const rounds = roundPlayer<SpinResponse & ServerSpin>("fruity-777");

/** One spin, decided and paid on the server (backEnd src/games/Fruity777/engine.ts). A paid spin
 * plays its whole free-spins round there too, paid with it; the round's free spins are then shown one by
 * one from it (`currentBalance`: the balance shown before the spin). */
export async function spinRequest(bet: number, _isFreeSpin = false, currentBalance = 0): Promise<SpinResponse> {
  return rounds.left > 0 ? rounds.free(currentBalance) : rounds.paid(bet);
}

export async function getFruity777Config(): Promise<Fruity777ConfigResponse> {
  return {
    meta: {
      id: "fruity-777",
      name: "777 Fruity",
      description: "Classic 3-reel, single-payline fruit slot with a Bonus free-spins feature",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    paytable: REFERENCE_PAYTABLE,
    betLevels: BET_LEVELS,
    freeSpins: { min: MIN_FREE_SPINS, max: MAX_FREE_SPINS },
  };
}


