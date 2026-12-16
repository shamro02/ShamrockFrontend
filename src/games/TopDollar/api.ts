/**
 * Top Dollar: the SERVER decides every result (backEnd src/games/TopDollar/engine.ts, services/gameRounds.ts).
 * It takes the bet, draws a result the Vendor's hold can pay, pays it, and only then answers; the game
 * shows exactly that, so the screen and the balance can't differ. Nothing here draws a result.
 *
 * The RTP control below (odds, house rules, the RTP shown) is what the admin pages use. The server has
 * its own copy of the same rules in engine.ts — change both together.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, fitFrequencies, makeConfigLoader, wholeX, capLossPercent } from "../shared/rtpRules";
import { nextBonusOffer, playOnServer, takeBonusOffer } from "../shared/serverPlay";

export type TopDollarSymbol = "SEVEN" | "TRIPLE_BAR" | "DOUBLE_BAR" | "SINGLE_BAR" | "DIAMOND" | "DOLLAR";

/** [above, middle, below] for one reel — middle is the scored payline symbol. Every position
 * always shows a real symbol (no blank) — a loss is instead represented by one reel landing
 * half-stopped (see emptyReelIndex below and pixi/Reel.ts's spinTo). */
export interface ReelResult {
  symbols: [TopDollarSymbol, TopDollarSymbol, TopDollarSymbol];
}

export interface PayoutRow {
  key: "SEVEN" | "TRIPLE_BAR" | "DOUBLE_BAR" | "SINGLE_BAR" | "ANY_BAR" | "DIAMOND_ONE" | "DIAMOND_TWO" | "DIAMOND_THREE";
  payout: number;
}

export interface BonusPoolRow {
  key: string;
  value: number;
}

export interface TopDollarConfigResponse {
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
  /** This round's x2: when true every offer pays double (currentOffer already includes it). */
  doubled: boolean;
  /** Which top-screen x2 diamond lights for a doubled round (cosmetic). */
  x2Side: "left" | "right";
  /** The offer in dollars (currentOfferX × the spin's bet, × 2 when doubled) — what Take It credits. */
  currentOffer: number;
  /** The offer as an x of the bet — what the bonus board shows. */
  currentOfferX: number;
  offerNumber: number;
  offerCount: number;
  isLastOffer: boolean;
}

export type SpinResponse = SpinResponseLine | SpinResponseBonus;

export interface BonusAdvanceResponse {
  /** In dollars, × 2 when the round is doubled. */
  currentOffer: number;
  currentOfferX: number;
  offerNumber: number;
  offerCount: number;
  isLastOffer: boolean;
}

export interface BonusResolveResponse {
  balance: number;
  winAmount: number;
}

// --- Game shape — ported verbatim from backEnd/src/games/TopDollar/config.ts ----------------

// agreed 2026-12-09 (same list as Gems Deluxe)
const BET_LEVELS = [0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 10];

const REFERENCE_PAYTABLE: PayoutRow[] = [
  { key: "SEVEN", payout: 50 },
  { key: "TRIPLE_BAR", payout: 30 },
  { key: "DOUBLE_BAR", payout: 20 },
  { key: "SINGLE_BAR", payout: 10 },
  { key: "ANY_BAR", payout: 5 },
  { key: "DIAMOND_THREE", payout: 10 },
  { key: "DIAMOND_TWO", payout: 5 },
  { key: "DIAMOND_ONE", payout: 2 },
];

/** The bonus round's note-bundle value pool — each value is an x of the bet. */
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

/** The x2: when a bonus round starts, this is the chance that one of the top screen's two x2
 * diamonds lights and every offer of that round pays double. Counted in the RTP
 * (computeTopDollarRtpPercent), so the admin's target RTP still holds — the frequencies re-fit
 * around it. Player Reward bonuses never double (they pay their exact reward). */
export const X2_CHANCE = 1; // every bonus round: one x2 always lights
const X2_MULTIPLIER = 2;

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

export interface TopDollarTierRow {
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

export interface TopDollarRtpConfig {
  /** Which BASE_TIERS mix the tiers were made from (see TIER_VERSION); missing = 1. */
  tierVersion?: number;
  targetRtpPercent: number;
  tiers: TopDollarTierRow[];
  bonusPool: BonusPoolTierRow[];
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-topdollar-rtp-config";
export const DEFAULT_TOP_DOLLAR_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/** Balanced to ~90% RTP with about 9% of spins winning. The bonus averages about 68x of the bet
 * (34x an offer, doubled by the x2 that always lights), so at 0.8% of spins (about 1 in 125) it's
 * about 54 points of RTP; the line wins share the other ~36. Every symbol still gets its turn
 * (~58% of wins Diamonds, ~42% bars/sevens). Bump TIER_VERSION whenever these change, so saved
 * configs pick them up. */
const BASE_TIERS: TopDollarTierRow[] = [
  { key: "loss", frequencyPercent: 90.69, payoutMultiplier: null },
  { key: "seven", frequencyPercent: 0.03, payoutMultiplier: 50 },
  { key: "tripleBar", frequencyPercent: 0.05, payoutMultiplier: 30 },
  { key: "doubleBar", frequencyPercent: 0.14, payoutMultiplier: 20 },
  { key: "singleBar", frequencyPercent: 0.46, payoutMultiplier: 10 },
  { key: "anyBar", frequencyPercent: 2.43, payoutMultiplier: 5 },
  { key: "diamondThree", frequencyPercent: 0.08, payoutMultiplier: 10 },
  { key: "diamondTwo", frequencyPercent: 0.76, payoutMultiplier: 5 },
  { key: "diamondOne", frequencyPercent: 4.56, payoutMultiplier: 2 },
  // 0.8% (was 0.63%, about 1 in 160): the Top Dollar bonus comes more often; the line wins were
  // trimmed (~24% each, same mix) to keep the RTP where it was
  { key: "dollarBonus", frequencyPercent: 0.8, payoutMultiplier: null },
];
/** Version of BASE_TIERS' symbol mix. A saved config (localStorage / the server) from an older
 * version gets the current mix on load — keeping its own target RTP and bonus pool — so the
 * rebalance reaches every player and the admin page without anyone having to re-save. */
const TIER_VERSION = 4;

const BASE_BONUS_POOL: BonusPoolTierRow[] = [
  { key: "dollarPoolFive", frequencyPercent: 40, payoutMultiplier: 5 },
  { key: "dollarPoolTen", frequencyPercent: 30, payoutMultiplier: 10 },
  { key: "dollarPoolTwenty", frequencyPercent: 15, payoutMultiplier: 20 },
  { key: "dollarPoolFifty", frequencyPercent: 10, payoutMultiplier: 50 },
  { key: "dollarPoolHundred", frequencyPercent: 4.9, payoutMultiplier: 100 },
  { key: "dollarPoolThousand", frequencyPercent: 0.1, payoutMultiplier: 1000 },
];

export function getTopDollarDefaultConfig(): TopDollarRtpConfig {
  return applyHouseRules({
    tierVersion: TIER_VERSION,
    targetRtpPercent: DEFAULT_TOP_DOLLAR_TARGET_RTP_PERCENT,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
    bonusPool: BASE_BONUS_POOL.map((t) => ({ ...t })),
  });
}

function isValidConfig(value: unknown): value is TopDollarRtpConfig {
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
export function getTopDollarRtpConfig(): TopDollarRtpConfig {
  return loadConfig();
}

/** Saved config (or the default) with the house rules applied — cached per stored string. */
const loadConfig = makeConfigLoader<TopDollarRtpConfig>(
  RTP_CONFIG_STORAGE_KEY,
  (raw) => {
    if (raw === null) return getTopDollarDefaultConfig();
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!isValidConfig(parsed)) return getTopDollarDefaultConfig();
      // an older symbol mix: switch to the current one (applyHouseRules then re-fits it to the target)
      if (parsed.tierVersion !== TIER_VERSION) {
        return { ...parsed, tierVersion: TIER_VERSION, tiers: BASE_TIERS.map((t) => ({ ...t })) };
      }
      return parsed;
    } catch {
      return getTopDollarDefaultConfig();
    }
  },
  applyHouseRules
);


/** House rules (see shared/rtpRules.ts): every pay a whole-number x of the bet, target capped at
 * 90%, and the RTP matched by re-fitting frequencies (never the pays) — applied to the default and
 * to any saved config, so one saved before these rules still plays by them. */
function applyHouseRules(config: TopDollarRtpConfig): TopDollarRtpConfig {
  const targetRtpPercent = capTargetRtp(config.targetRtpPercent);
  const whole: TopDollarRtpConfig = {
    ...config,
    targetRtpPercent,
    tiers: config.tiers.map((r) => (r.payoutMultiplier === null ? r : { ...r, payoutMultiplier: wholeX(r.payoutMultiplier) })),
  };
  const rtpOf = (r: typeof whole.tiers) => computeTopDollarRtpPercent({ ...whole, tiers: r });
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
export function setTopDollarRtpConfig(config: TopDollarRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads, before its loading screen finishes. */
export function syncTopDollarRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer("top-dollar", RTP_CONFIG_STORAGE_KEY);
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveTopDollarRtpConfigToServer(config: TopDollarRtpConfig): Promise<void> {
  return saveRtpConfigToServer("top-dollar", config);
}

/**
 * Ported verbatim from paytableConfig.ts's computeTopDollarRtpPercent. Short version: a
 * fixed-horizon optional-stopping argument means E[whichever offer the player ends up accepting]
 * always equals E[a single offer], regardless of Take-It/Try-Again strategy — so the bonus round's
 * RTP contribution is just P(dollarBonus) × E[offer]. Offers are x of the bet, so RTP is the same
 * at every bet level.
 */
export function computeTopDollarRtpPercent(config: TopDollarRtpConfig): number {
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
  // the x2 doubles a whole round's offers X2_CHANCE of the time
  const eOffer = eDrawCount * poolMean * (1 + X2_CHANCE * (X2_MULTIPLIER - 1));

  return (lineEV + bonusProb * eOffer) * 100;
}

/** Rescales `tiers` to land on a new target — every non-loss tier's frequency is scaled, then
 * `loss` absorbs the rest so frequencies still sum to 100%. "dollarBonus" scales too: the bonus is
 * most of this game's RTP now that offers are x of the bet, so holding it fixed would leave the
 * admin unable to reach a target below the bonus's own share. `loss` can clamp at 0 on a large
 * increase, so the admin page calls this a few times in a loop. */
export function rescaleTopDollarTiers(tiers: TopDollarTierRow[], scale: number): TopDollarTierRow[] {
  return rescaleAllWinRows(tiers, scale);
}

// --- Playing (the server decides, see the top of this file) ----------------------------------------

const GAME_ID = "top-dollar";

/** Plays one spin. The answer's balance already has the bet taken and the win paid. */
export function spinRequest(betAmount: number): Promise<SpinResponse> {
  return playOnServer<SpinResponse>(GAME_ID, betAmount);
}

/** "Try again": the next offer. `offerNumber` = the one on screen now. */
export function bonusAdvanceRequest(bonusId: string, offerNumber: number): Promise<BonusAdvanceResponse> {
  return nextBonusOffer<BonusAdvanceResponse>(GAME_ID, bonusId, offerNumber);
}

/** "Take it": pays exactly the offer on screen. */
export function bonusResolveRequest(bonusId: string): Promise<BonusResolveResponse> {
  return takeBonusOffer(GAME_ID, bonusId);
}

export async function getTopDollarConfig(): Promise<TopDollarConfigResponse> {
  return {
    meta: {
      id: "top-dollar",
      name: "Top Dollar",
      description: "Classic 3-reel, single-line slot with a Take-It/Try-Again bonus round",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    paytable: REFERENCE_PAYTABLE,
    bonusPool: REFERENCE_BONUS_POOL,
    offerCount: OFFER_COUNT,
    betLevels: BET_LEVELS,
  };
}
