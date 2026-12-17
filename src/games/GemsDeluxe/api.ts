/**
 * Gems Deluxe: the SERVER decides every result (backEnd src/games/GemsDeluxe/engine.ts, services/gameRounds.ts).
 * It takes the bet, draws a result the Vendor's hold can pay, pays it, and only then answers; the game
 * shows exactly that, so the screen and the balance can't differ. Nothing here draws a result.
 *
 * The RTP control below (odds, house rules, the RTP shown) is what the admin pages use. The server has
 * its own copy of the same rules in engine.ts — change both together.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, fitFrequencies, makeConfigLoader, wholeX, capLossPercent } from "../shared/rtpRules";
import { playOnServer, takeBonusOffer } from "../shared/serverPlay";

export type GemsDeluxeSymbol = "SEVEN" | "TRIPLE_BAR" | "DOUBLE_BAR" | "SINGLE_BAR" | "DIAMOND" | "DOLLAR";

/** [above, middle, below] for one reel — middle is the scored payline symbol. Every position
 * always shows a real symbol (no blank) — a loss is instead represented by one reel landing
 * half-stopped (see emptyReelIndex below and pixi/Reel.ts's spinTo). */
export interface ReelResult {
  symbols: [GemsDeluxeSymbol, GemsDeluxeSymbol, GemsDeluxeSymbol];
}

export interface PayoutRow {
  key: "SEVEN" | "TRIPLE_BAR" | "DOUBLE_BAR" | "SINGLE_BAR" | "ANY_BAR" | "DIAMOND_ONE" | "DIAMOND_TWO" | "DIAMOND_THREE";
  payout: number;
}

export interface BonusPoolRow {
  key: string;
  value: number;
}

export interface GemsDeluxeConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  paytable: PayoutRow[];
  bonusPool: BonusPoolRow[];
  offerCount: number;
  betLevels: number[];
}

interface SpinResponseBase {
  reels: [ReelResult, ReelResult, ReelResult];
  winAmount: number;
  balance: number;
  /** An old Player Reward paid with this spin, apart from the reels (already in `balance`). */
  rewardPaid: number;
}

export interface SpinResponseLine extends SpinResponseBase {
  bonusTriggered: false;
  /** Which of the 3 reels (0-2) lands half-stopped — how a loss is shown, no blank symbol
   * needed. null on an actual win. */
  emptyReelIndex: number | null;
}

export interface SpinResponseBonus extends SpinResponseBase {
  bonusTriggered: true;
  bonusId: string;
  currentOffer: number;
  offerNumber: number;
  offerCount: number;
  isLastOffer: boolean;
}

export type SpinResponse = SpinResponseLine | SpinResponseBonus;

export interface BonusResolveResponse {
  balance: number;
  winAmount: number;
}

// --- Game shape — ported verbatim from backEnd/src/games/GemsDeluxe/config.ts ---------------

// agreed 2026-12-09 (same list as Top Dollar)
const BET_LEVELS = [0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 10];

/** The bonus round's prize pool — each value is an x of the bet. */
const REFERENCE_BONUS_POOL: BonusPoolRow[] = [
  { key: "dollarPoolFive", value: 5 },
  { key: "dollarPoolTen", value: 10 },
  { key: "dollarPoolTwenty", value: 20 },
  { key: "dollarPoolFifty", value: 50 },
  { key: "dollarPoolHundred", value: 100 },
  { key: "dollarPoolThousand", value: 1000 },
];

/** How many pool values get summed into a single offer — not admin-tunable. */
const OFFER_DRAW_COUNT_WEIGHTS: { count: 1 | 2 | 3; weight: number }[] = [
  { count: 1, weight: 40 },
  { count: 2, weight: 40 },
  { count: 3, weight: 20 },
];

/** Exactly 4 sequential offers per bonus round (First/Second/Third/Last). */
const OFFER_COUNT = 4;

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ------------

export type TierKey =
  | "loss"
  | "seven"
  | "tripleBar"
  | "doubleBar"
  | "singleBar"
  | "anyBar"
  | "diamondOne"
  | "diamondTwo"
  | "diamondThree"
  | "dollarBonus";

export type BonusPoolKey = "dollarPoolFive" | "dollarPoolTen" | "dollarPoolTwenty" | "dollarPoolFifty" | "dollarPoolHundred" | "dollarPoolThousand";

export interface GemsTierRow {
  key: TierKey;
  frequencyPercent: number;
  /** null only for "dollarBonus" (the trigger — no flat multiplier of its own) and "loss". */
  payoutMultiplier: number | null;
}

export interface BonusPoolTierRow {
  key: BonusPoolKey;
  frequencyPercent: number;
  /** Whole-number x of the bet. */
  payoutMultiplier: number;
}

export interface GemsDeluxeRtpConfig {
  targetRtpPercent: number;
  tiers: GemsTierRow[];
  bonusPool: BonusPoolTierRow[];
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-gemsdeluxe-rtp-config";
export const DEFAULT_GEMS_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/** Balanced to 90% RTP with about 18.6% of spins winning. The 1 Diamond (2x) used to be 22% of all
 * spins (44 RTP points), so almost every win was a 2x — it's now 14% (28 points), and the rest went
 * to the bigger lines (each roughly 2-5x as often as before) and the Dollar Bonus (1% -> 1.2%, about
 * 41 points at ~34x an offer). */
const BASE_TIERS: GemsTierRow[] = [
  { key: "loss", frequencyPercent: 81.42, payoutMultiplier: null },
  { key: "seven", frequencyPercent: 0.02, payoutMultiplier: 50 },
  { key: "tripleBar", frequencyPercent: 0.03, payoutMultiplier: 30 },
  { key: "doubleBar", frequencyPercent: 0.06, payoutMultiplier: 20 },
  { key: "singleBar", frequencyPercent: 0.12, payoutMultiplier: 10 },
  { key: "anyBar", frequencyPercent: 1, payoutMultiplier: 5 },
  { key: "diamondThree", frequencyPercent: 0.2, payoutMultiplier: 10 },
  { key: "diamondTwo", frequencyPercent: 2, payoutMultiplier: 5 },
  { key: "diamondOne", frequencyPercent: 13.95, payoutMultiplier: 2 },
  { key: "dollarBonus", frequencyPercent: 1.2, payoutMultiplier: null },
];

const BASE_BONUS_POOL: BonusPoolTierRow[] = [
  { key: "dollarPoolFive", frequencyPercent: 40, payoutMultiplier: 5 },
  { key: "dollarPoolTen", frequencyPercent: 30, payoutMultiplier: 10 },
  { key: "dollarPoolTwenty", frequencyPercent: 15, payoutMultiplier: 20 },
  { key: "dollarPoolFifty", frequencyPercent: 10, payoutMultiplier: 50 },
  { key: "dollarPoolHundred", frequencyPercent: 4.9, payoutMultiplier: 100 },
  { key: "dollarPoolThousand", frequencyPercent: 0.1, payoutMultiplier: 1000 },
];

export function getGemsDeluxeDefaultConfig(): GemsDeluxeRtpConfig {
  return applyHouseRules({
    targetRtpPercent: DEFAULT_GEMS_TARGET_RTP_PERCENT,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
    bonusPool: BASE_BONUS_POOL.map((t) => ({ ...t })),
  });
}

function isValidConfig(value: unknown): value is GemsDeluxeRtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.targetRtpPercent === "number" &&
    Array.isArray(v.tiers) &&
    v.tiers.length > 0 &&
    Array.isArray(v.bonusPool) &&
    v.bonusPool.length > 0
  );
}

/** Reads the admin's saved RTP config from localStorage — falls back to the fresh default if
 * nothing's been saved yet, the stored value is corrupt/malformed, or localStorage itself is
 * unavailable (private browsing, etc.). */
export function getGemsDeluxeRtpConfig(): GemsDeluxeRtpConfig {
  return loadConfig();
}

/** Saved config (or the default) with the house rules applied — cached per stored string. */
const loadConfig = makeConfigLoader<GemsDeluxeRtpConfig>(
  RTP_CONFIG_STORAGE_KEY,
  (raw) => {
    if (raw === null) return getGemsDeluxeDefaultConfig();
    try {
      const parsed = JSON.parse(raw) as unknown;
      return isValidConfig(parsed) ? parsed : getGemsDeluxeDefaultConfig();
    } catch {
      return getGemsDeluxeDefaultConfig();
    }
  },
  applyHouseRules
);


/** House rules (see shared/rtpRules.ts): every pay a whole-number x of the bet, target capped at
 * 90%, and the RTP matched by re-fitting frequencies (never the pays) — applied to the default and
 * to any saved config, so one saved before these rules still plays by them. */
function applyHouseRules(config: GemsDeluxeRtpConfig): GemsDeluxeRtpConfig {
  const targetRtpPercent = capTargetRtp(config.targetRtpPercent);
  const whole: GemsDeluxeRtpConfig = {
    ...config,
    targetRtpPercent,
    tiers: config.tiers.map((r) => (r.payoutMultiplier === null ? r : { ...r, payoutMultiplier: wholeX(r.payoutMultiplier) })),
  };
  const rtpOf = (r: typeof whole.tiers) => computeGemsDeluxeRtpPercent({ ...whole, tiers: r });
  const fitted = Math.abs(rtpOf(whole.tiers) - targetRtpPercent) < 0.05 ? whole.tiers : fitFrequencies(whole.tiers, rtpOf, rescaleAllWinRows, targetRtpPercent);
  // at most MAX_LOSS_PERCENT of spins lose (shared/rtpRules.ts)
  return { ...whole, tiers: capLossPercent(fitted, rtpOf, targetRtpPercent) };
}

/** Frequency-only rescale over every non-loss row — including the bonus trigger (whose RTP comes
 * from the bonus pool, not a payoutMultiplier), since that's this game's biggest RTP lever. "loss"
 * absorbs the rest so frequencies still sum to 100%. */
function rescaleAllWinRows<R extends { key: string; frequencyPercent: number }>(rowsIn: R[], scale: number): R[] {
  const scaled = rowsIn.map((r) => (r.key === "loss" ? r : { ...r, frequencyPercent: Math.max(0, r.frequencyPercent * scale) }));
  const nonLossSum = scaled.reduce((sum, r) => (r.key === "loss" ? sum : sum + r.frequencyPercent), 0);
  return scaled.map((r) => (r.key === "loss" ? { ...r, frequencyPercent: Math.max(0, 100 - nonLossSum) } : r));
}

/** Persists a new RTP config — takes effect on the very next spin (spinRequest re-reads this on
 * every call, see below), no reload or cross-tab wiring needed. Silently no-ops if localStorage
 * isn't available. */
export function setGemsDeluxeRtpConfig(config: GemsDeluxeRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads, before its loading screen finishes. */
export function syncGemsDeluxeRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer("gems-deluxe", RTP_CONFIG_STORAGE_KEY);
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveGemsDeluxeRtpConfigToServer(config: GemsDeluxeRtpConfig): Promise<void> {
  return saveRtpConfigToServer("gems-deluxe", config);
}

/**
 * Ported verbatim from paytableConfig.ts's computeGemsDeluxeRtpPercent (itself a straight copy of
 * computeTopDollarRtpPercent — see that function's doc comment there for the full derivation).
 * Short version: a fixed-horizon optional-stopping argument means E[whichever offer the player
 * ends up accepting] always equals E[a single offer], regardless of Take-It/Try-Again strategy —
 * so the bonus round's RTP contribution is just P(dollarBonus) × E[offer]. Offers are x of the bet,
 * so RTP is the same at every bet level.
 */
export function computeGemsDeluxeRtpPercent(config: GemsDeluxeRtpConfig): number {
  const lineEV = config.tiers.reduce(
    (sum, t) => sum + (t.payoutMultiplier !== null ? (t.frequencyPercent / 100) * t.payoutMultiplier : 0),
    0
  );

  const bonusTier = config.tiers.find((t) => t.key === "dollarBonus");
  const bonusProb = (bonusTier?.frequencyPercent ?? 0) / 100;

  const poolTotal = config.bonusPool.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const poolMean = poolTotal > 0 ? config.bonusPool.reduce((sum, t) => sum + (t.frequencyPercent / poolTotal) * t.payoutMultiplier, 0) : 0;
  const drawCountTotal = OFFER_DRAW_COUNT_WEIGHTS.reduce((sum, w) => sum + w.weight, 0);
  const eDrawCount = drawCountTotal > 0 ? OFFER_DRAW_COUNT_WEIGHTS.reduce((sum, w) => sum + (w.weight / drawCountTotal) * w.count, 0) : 0;
  const eOffer = eDrawCount * poolMean;

  return (lineEV + bonusProb * eOffer) * 100;
}

/** Rescales `tiers` to land on a new target — every non-loss tier's frequency is scaled, then
 * `loss` absorbs the rest so frequencies still sum to 100%. "dollarBonus" scales too: it's a large
 * share of this game's RTP now that offers are x of the bet, so holding it fixed would leave the
 * admin unable to reach a target below that share. `loss` can clamp at 0 on a large increase, so
 * the admin page calls this a few times in a loop. */
export function rescaleGemsDeluxeTiers(tiers: GemsTierRow[], scale: number): GemsTierRow[] {
  return rescaleAllWinRows(tiers, scale);
}

// --- Playing (the server decides, see the top of this file) ----------------------------------------

const GAME_ID = "gems-deluxe";

/** Plays one spin. The answer's balance already has the bet taken and the win paid. */
export function spinRequest(betAmount: number): Promise<SpinResponse> {
  return playOnServer<SpinResponse>(GAME_ID, betAmount);
}

/** "Take it": pays exactly the offer on screen. */
export function bonusResolveRequest(bonusId: string): Promise<BonusResolveResponse> {
  return takeBonusOffer(GAME_ID, bonusId);
}

/** The paytable rows the "How to Win" screen shows, in display order, and the tier each pays from. */
const PAYTABLE_ROWS: { key: PayoutRow["key"]; tier: TierKey }[] = [
  { key: "SEVEN", tier: "seven" },
  { key: "TRIPLE_BAR", tier: "tripleBar" },
  { key: "DOUBLE_BAR", tier: "doubleBar" },
  { key: "SINGLE_BAR", tier: "singleBar" },
  { key: "ANY_BAR", tier: "anyBar" },
  { key: "DIAMOND_THREE", tier: "diamondThree" },
  { key: "DIAMOND_TWO", tier: "diamondTwo" },
  { key: "DIAMOND_ONE", tier: "diamondOne" },
];

export async function getGemsDeluxeConfig(): Promise<GemsDeluxeConfigResponse> {
  const { tiers } = getGemsDeluxeRtpConfig();
  return {
    meta: {
      id: "gems-deluxe",
      name: "Gems Deluxe",
      description: "Classic 3-reel, single-line slot with a pick-a-gem bonus round",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    // From the live config, so the screen always shows what actually pays.
    paytable: PAYTABLE_ROWS.map(({ key, tier }) => ({
      key,
      payout: tiers.find((t) => t.key === tier)?.payoutMultiplier ?? 0,
    })),
    bonusPool: REFERENCE_BONUS_POOL,
    offerCount: OFFER_COUNT,
    betLevels: BET_LEVELS,
  };
}
