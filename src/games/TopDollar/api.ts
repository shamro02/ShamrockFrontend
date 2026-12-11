/**
 * Top Dollar's RNG, paytable, and balance are all computed entirely in the browser — RTP and odds
 * are configured client-side (see the RTP control below) and every spin resolves locally, on the
 * same tick, instead of over the network. Everything below (other than `logSpinResult`) is a
 * faithful port of what used to live in `backEnd/src/games/TopDollar/{config,engine}.ts`, using the
 * exact same tier weights/payout multipliers/bonus-pool odds that previously came from
 * `backEnd/src/services/paytableConfig.ts`'s `DEFAULT_CONFIGS["top-dollar"]` and its
 * `computeTopDollarRtpPercent`. Kept as the same exported function names/signatures as the old
 * network calls (`spinRequest`, `bonusAdvanceRequest`, `bonusResolveRequest`, `getTopDollarConfig`)
 * so `TopDollarGame.tsx` didn't need type changes — `spinRequest` and `bonusResolveRequest` each
 * gain one new parameter (`currentBalance`), the same shape every other already-offline game's
 * `spinRequest` uses.
 *
 * A Diamond only ever shows on the payline, and only on a spin that pays for it: the above/below
 * filler and a bonus trigger's other payline symbols never use it, so the Diamonds in view are
 * always exactly the ones being paid.
 *
 * This game's bonus round genuinely spans more than one call: when "dollarBonus" rolls, 4
 * sequential offers (each a whole-number x of the spin's bet) are pre-rolled up front (see
 * generateOffers) and only revealed one at a
 * time — `bonusResolveRequest` always credits whichever offer is "currently shown" for that round,
 * `bonusAdvanceRequest` moves to the next one. The old backend tracked this in a `TopDollarBonus`
 * Mongo document specifically so the full offer array was never sent to the client up front
 * (revealing all 4 would let a player always pick the best of 4, which — since each is an
 * independent random draw — skews realized RTP above target). Now that everything lives in the
 * browser anyway (same trust model as every other game converted this way), that specific defense
 * is moot, but the *mechanic* itself is preserved exactly: a `bonusId`-keyed in-memory round
 * (ACTIVE_BONUS_ROUNDS below) stands in for the Mongo doc.
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/TopDollar/routes.ts`) that just records the already-decided result
 * into the same `SpinHistory` collection every other game uses, so Top Dollar spins show up in the
 * admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It never influences
 * gameplay — the spin itself is fully decided above before this is called. A bonus-triggering spin
 * logs twice, same pattern Crazy 777's respins and Gems Deluxe's bonus already use: once at trigger
 * time (bet staked, win 0) and once at resolve time (bet 0, win the credited offer).
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, fitFrequencies, makeConfigLoader, wholeX, capLossPercent } from "../shared/rtpRules";
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { claimPlayerReward, rewardWaiting } from "../shared/playerReward";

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
  /** The bonus paid a Player Reward (sent with the spin log). */
  rewardId: string | null;
}

// --- Game shape — ported verbatim from backEnd/src/games/TopDollar/config.ts ----------------

/** Where DOLLAR always lands when the "dollarBonus" tier rolls (0-indexed). Landing it there
 * triggers the bonus round instead of paying a line amount. */
const DOLLAR_REEL_INDEX = 2;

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

// --- Win-line logic — ported verbatim from backEnd/src/games/TopDollar/engine.ts ------------

const NON_DIAMOND_SYMBOLS: readonly TopDollarSymbol[] = ["SEVEN", "TRIPLE_BAR", "DOUBLE_BAR", "SINGLE_BAR"];
const BAR_SYMBOLS: readonly TopDollarSymbol[] = ["SINGLE_BAR", "DOUBLE_BAR", "TRIPLE_BAR"];

function randomFrom<T>(pool: readonly T[]): T {
  return pool[Math.floor(Math.random() * pool.length)];
}

/** Weighted-random pick of one tier row by frequencyPercent. */
function rollTier<T extends { frequencyPercent: number }>(tiers: T[]): T {
  const total = tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = Math.random() * total;
  for (const tier of tiers) {
    roll -= tier.frequencyPercent;
    if (roll < 0) return tier;
  }
  return tiers[tiers.length - 1];
}

/** A loss doesn't need a blank/filler symbol — one reel lands half-stopped, which alone
 * guarantees the exact-match and any-bars-mixed checks can never accidentally fire regardless of
 * what the other two reels show. The one wrinkle: Diamond pays for just 1 clean occurrence, so
 * the *other* two (clean) reels must also avoid Diamond entirely — otherwise a lone clean Diamond
 * would visually look like a win that isn't being paid. */
function buildLossLine(): [TopDollarSymbol, TopDollarSymbol, TopDollarSymbol] {
  return [randomFrom(NON_DIAMOND_SYMBOLS), randomFrom(NON_DIAMOND_SYMBOLS), randomFrom(NON_DIAMOND_SYMBOLS)];
}

/** Constructs the exact 3-symbol line for a given winning tier. */
function buildLineForTier(tierKey: TierKey): [TopDollarSymbol, TopDollarSymbol, TopDollarSymbol] {
  if (tierKey === "seven") return ["SEVEN", "SEVEN", "SEVEN"];
  if (tierKey === "tripleBar") return ["TRIPLE_BAR", "TRIPLE_BAR", "TRIPLE_BAR"];
  if (tierKey === "doubleBar") return ["DOUBLE_BAR", "DOUBLE_BAR", "DOUBLE_BAR"];
  if (tierKey === "singleBar") return ["SINGLE_BAR", "SINGLE_BAR", "SINGLE_BAR"];

  if (tierKey === "anyBar") {
    let line: [TopDollarSymbol, TopDollarSymbol, TopDollarSymbol];
    do {
      line = [randomFrom(BAR_SYMBOLS), randomFrom(BAR_SYMBOLS), randomFrom(BAR_SYMBOLS)];
    } while (line[0] === line[1] && line[1] === line[2]);
    return line;
  }

  if (tierKey === "diamondOne" || tierKey === "diamondTwo" || tierKey === "diamondThree") {
    const count = tierKey === "diamondOne" ? 1 : tierKey === "diamondTwo" ? 2 : 3;
    const positions = [0, 1, 2].sort(() => Math.random() - 0.5);
    const line: TopDollarSymbol[] = [];
    positions.forEach((pos, i) => {
      line[pos] = i < count ? "DIAMOND" : randomFrom(NON_DIAMOND_SYMBOLS);
    });
    return line as [TopDollarSymbol, TopDollarSymbol, TopDollarSymbol];
  }

  if (tierKey === "dollarBonus") {
    const line: TopDollarSymbol[] = [randomFrom(NON_DIAMOND_SYMBOLS), randomFrom(NON_DIAMOND_SYMBOLS), randomFrom(NON_DIAMOND_SYMBOLS)];
    line[DOLLAR_REEL_INDEX] = "DOLLAR";
    return line as [TopDollarSymbol, TopDollarSymbol, TopDollarSymbol];
  }

  return buildLossLine();
}

/** Wraps a scored payline symbol with random above/below flavor for the 3-row reel window — never
 * a Diamond, so one can't show without being paid. */
function buildReel(middle: TopDollarSymbol): ReelResult {
  return { symbols: [randomFrom(NON_DIAMOND_SYMBOLS), middle, randomFrom(NON_DIAMOND_SYMBOLS)] };
}

/** One weighted-random draw from the bonus note-bundle pool, as an x of the bet. */
function drawBonusPoolValue(pool: BonusPoolTierRow[]): number {
  const total = pool.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = Math.random() * total;
  for (const row of pool) {
    roll -= row.frequencyPercent;
    if (roll < 0) return row.payoutMultiplier;
  }
  return pool[pool.length - 1]?.payoutMultiplier ?? 0;
}

function rollDrawCount(): 1 | 2 | 3 {
  const total = OFFER_DRAW_COUNT_WEIGHTS.reduce((sum, w) => sum + w.weight, 0);
  let roll = Math.random() * total;
  for (const w of OFFER_DRAW_COUNT_WEIGHTS) {
    roll -= w.weight;
    if (roll < 0) return w.count;
  }
  return OFFER_DRAW_COUNT_WEIGHTS[OFFER_DRAW_COUNT_WEIGHTS.length - 1].count;
}

/** One offer (x of the bet) = sum of 1-3 independent weighted draws from the bonus pool. */
function generateOffer(pool: BonusPoolTierRow[]): number {
  const count = rollDrawCount();
  let sum = 0;
  for (let i = 0; i < count; i++) sum += drawBonusPoolValue(pool);
  return sum;
}

/** All 4 sequential offers, pre-rolled up front — see the module doc comment for why
 * precomputing all of them at spin time (rather than one at a time as the player clicks "Try
 * Again") is both safe and equivalent. */
function generateOffers(pool: BonusPoolTierRow[]): [number, number, number, number] {
  const offers: number[] = [];
  for (let i = 0; i < OFFER_COUNT; i++) offers.push(generateOffer(pool));
  return offers as [number, number, number, number];
}

// --- In-memory bonus round tracking — stands in for the old TopDollarBonus Mongo doc ---------

interface ActiveBonusRound {
  /** Each offer as an x of `betAmount`. */
  offers: [number, number, number, number];
  /** The bet of the spin that triggered this round — offers pay out against it. */
  betAmount: number;
  /** X2_MULTIPLIER when the round's x2 lit, else 1 — every offer pays × this. */
  multiplier: number;
  currentIndex: number;
  resolved: boolean;
  /** A Player Reward's bonus: its offers rise to exactly the reward (`amount`, dollars) on the last
   * one. Taking an earlier offer pays that much of it; the rest comes on a later bonus. */
  reward?: { rewardId: string; amount: number };
}

// --- Player Rewards ---------------------------------------------------------------------------

/** A reward bonus's 4 offers (x of the bet): real-looking offers under the reward, rising, then the
 * reward itself last (its dollars are paid exactly — see bonusResolveRequest). */
function rewardOffers(pool: BonusPoolTierRow[], amount: number, betAmount: number): [number, number, number, number] {
  const finalX = amount / betAmount;
  const earlier: number[] = [];
  for (let attempt = 0; attempt < 200 && earlier.length < OFFER_COUNT - 1; attempt++) {
    const offer = generateOffer(pool);
    if (offer < finalX * 0.9) earlier.push(offer);
  }
  while (earlier.length < OFFER_COUNT - 1) {
    earlier.push(Math.max(0.01, Math.floor(finalX * (0.3 + Math.random() * 0.5) * 100) / 100));
  }
  earlier.sort((a, b) => a - b);
  return [...earlier, finalX] as [number, number, number, number];
}

const ACTIVE_BONUS_ROUNDS = new Map<string, ActiveBonusRound>();
let nextBonusId = 1;

function offerInDollars(offerX: number, betAmount: number, multiplier = 1): number {
  return Math.round(offerX * betAmount * multiplier * 100) / 100;
}

/** Testing switch — set to true to make every spin land the DOLLAR symbol and start the bonus; set
 * back to false for normal random play. Must be false when deployed. */
const FORCE_DOLLAR_BONUS = false;

/** Game Hold release (shared/houseHold.ts): the share of the wins it hands out that are the DOLLAR
 * bonus instead of a small line win (mostly Diamonds) — its offers sized to fit the release's
 * per-spin cap. 0 = line wins only. */
const RELEASE_BONUS_SHARE = 0.1;
/** A release bonus's top offer is at least this × the bet (else a small line win instead). */
const RELEASE_BONUS_MIN_X = 2;

/** A DOLLAR bonus for a release: 4 rising offers, the top one between 60% and 100% of `cap`
 * (dollars). Doubled by the x2 when it still fits, else plain. Null when even that's too small. */
function releaseBonusOffers(
  pool: BonusPoolTierRow[],
  cap: number,
  betAmount: number,
  multiplier: number
): { offers: [number, number, number, number]; mult: number; win: number } | null {
  for (const mult of multiplier > 1 ? [multiplier, 1] : [1]) {
    const capX = cap / (betAmount * mult);
    if (capX < RELEASE_BONUS_MIN_X) continue;
    const topX = Math.floor(capX * (0.6 + Math.random() * 0.4) * 100) / 100;
    const offers = rewardOffers(pool, topX * betAmount, betAmount);
    const win = Math.max(...offers.map((o) => offerInDollars(o, betAmount, mult)));
    if (win <= cap + 1e-9) return { offers, mult, win };
  }
  return null;
}

/** Runs one local, authoritative spin: the tier is decided first (from the live RTP config), then
 * reel symbols are built to match it exactly — same algorithm as the old backend's engine.ts. If
 * the "dollarBonus" tier rolls, a new in-memory bonus round is registered (mirroring the old
 * TopDollarBonus doc) and its id/first offer are returned instead of a credited line amount.
 * `currentBalance` is the player's balance right before this spin — the new balance (bet
 * deducted, any line win credited — a bonus trigger pays 0 here, the offer is credited
 * separately via bonusResolveRequest) is computed here and returned. Resolves on the same tick
 * (no network involved), kept as an async function purely so call sites can keep using `await
 * spinRequest(...)` unchanged. */
export async function spinRequest(betAmount: number, currentBalance = 0): Promise<SpinResponse> {
  const config = getTopDollarRtpConfig();
  // A Player Reward waiting: this spin starts the bonus that pays it (claimed on the server first).
  const reward = rewardWaiting() ? await claimPlayerReward("top-dollar") : null;
  let tier = ((FORCE_DOLLAR_BONUS || reward) && config.tiers.find((t) => t.key === "dollarBonus")) || rollTier(config.tiers);
  // The Vendor's house hold (shared/houseHold.ts): a spin may never pay more than the hold — for a
  // Dollar Bonus that's its biggest offer (the player may take any of them). One that would is
  // drawn again (a loss in the end). Player Rewards aren't limited.
  let heldOffers: ReturnType<typeof generateOffers> | null = null;
  // The x2 is rolled up front, so the house hold below sees the doubled offers.
  let bonusMultiplier = !reward && Math.random() < X2_CHANCE ? X2_MULTIPLIER : 1;
  if (!reward && !FORCE_DOLLAR_BONUS) {
    await ensureHold("top-dollar");
    const first = tier;
    let usedFirst = false;
    const lossTier = config.tiers.find((t) => t.key === "loss");
    const bonusTier = config.tiers.find((t) => t.key === "dollarBonus");
    type Draw = { t: TopDollarTierRow; offers: [number, number, number, number] | null; win: number; mult?: number };
    const chosen = drawWithinHold<Draw>(
      "top-dollar",
      betAmount,
      () => {
        const t = usedFirst ? rollTier(config.tiers) : ((usedFirst = true), first);
        if (t.key === "dollarBonus") {
          const offers = generateOffers(config.bonusPool);
          return { t, offers, win: Math.max(...offers.map((o) => offerInDollars(o, betAmount, bonusMultiplier))) };
        }
        return { t, offers: null, win: t.key === "loss" ? 0 : Math.round((t.payoutMultiplier ?? 0) * betAmount * 100) / 100 };
      },
      (c) => c.win,
      lossTier ? () => ({ t: lossTier, offers: null, win: 0 }) : undefined,
      undefined,
      bonusTier && RELEASE_BONUS_SHARE > 0
        ? {
            releaseBonus: {
              share: RELEASE_BONUS_SHARE,
              make: (cap) => {
                const b = releaseBonusOffers(config.bonusPool, cap, betAmount, bonusMultiplier);
                return b ? { t: bonusTier, offers: b.offers, win: b.win, mult: b.mult } : null;
              },
            },
          }
        : undefined
    );
    tier = chosen.t;
    heldOffers = chosen.offers;
    if (chosen.mult !== undefined) bonusMultiplier = chosen.mult;
  }
  const isLoss = tier.key === "loss";
  const lineSymbols = isLoss ? buildLossLine() : buildLineForTier(tier.key);
  const emptyReelIndex = isLoss ? Math.floor(Math.random() * 3) : null;
  const reels = [buildReel(lineSymbols[0]), buildReel(lineSymbols[1]), buildReel(lineSymbols[2])] as [
    ReelResult,
    ReelResult,
    ReelResult,
  ];

  if (tier.key === "dollarBonus") {
    const offers = reward ? rewardOffers(config.bonusPool, reward.amount, betAmount) : heldOffers ?? generateOffers(config.bonusPool);
    const bonusId = String(nextBonusId++);
    if (reward) bonusMultiplier = 1;
    ACTIVE_BONUS_ROUNDS.set(bonusId, {
      offers,
      betAmount,
      multiplier: bonusMultiplier,
      currentIndex: 0,
      resolved: false,
      ...(reward ? { reward: { rewardId: reward.rewardId, amount: reward.amount } } : {}),
    });

    const balance = Math.round((currentBalance - betAmount) * 100) / 100;
    return {
      reels,
      winAmount: 0,
      balance,
      bonusTriggered: true,
      bonusId,
      doubled: bonusMultiplier > 1,
      x2Side: Math.random() < 0.5 ? "left" : "right",
      currentOffer: offerInDollars(offers[0], betAmount, bonusMultiplier),
      currentOfferX: offers[0],
      offerNumber: 1,
      offerCount: OFFER_COUNT,
      isLastOffer: (OFFER_COUNT as number) <= 1,
    };
  }

  const multiplier = isLoss ? 0 : (tier.payoutMultiplier ?? 0);
  const winAmount = Math.round(multiplier * betAmount * 100) / 100;
  const balance = Math.round((currentBalance - betAmount + winAmount) * 100) / 100;

  return { reels, emptyReelIndex, winAmount, balance, bonusTriggered: false };
}

/** Reveals the next pre-rolled offer (a "Try Again" click) — never the last one twice. */
export async function bonusAdvanceRequest(bonusId: string): Promise<BonusAdvanceResponse> {
  const bonus = ACTIVE_BONUS_ROUNDS.get(bonusId);
  if (!bonus || bonus.resolved) {
    throw new Error("No pending bonus round found");
  }
  if (bonus.currentIndex >= bonus.offers.length - 1) {
    throw new Error("Already on the last offer");
  }

  bonus.currentIndex += 1;

  const isRewardLast = bonus.reward && bonus.currentIndex === bonus.offers.length - 1;
  return {
    currentOffer: isRewardLast ? bonus.reward!.amount : offerInDollars(bonus.offers[bonus.currentIndex], bonus.betAmount, bonus.multiplier),
    currentOfferX: bonus.offers[bonus.currentIndex],
    offerNumber: bonus.currentIndex + 1,
    offerCount: bonus.offers.length,
    isLastOffer: bonus.currentIndex === bonus.offers.length - 1,
  };
}

/** Take It — always credits whichever offer is currently revealed for this bonus round
 * (bonus.currentIndex), regardless of anything the caller might otherwise try to pass.
 * `currentBalance` is the player's balance right before this call (already reflecting the
 * original spin's bet deduction) — the new balance is computed here and returned. */
export async function bonusResolveRequest(bonusId: string, currentBalance = 0): Promise<BonusResolveResponse> {
  const bonus = ACTIVE_BONUS_ROUNDS.get(bonusId);
  if (!bonus || bonus.resolved) {
    throw new Error("No pending bonus round found");
  }

  // A reward bonus's last offer pays exactly the reward (cents included).
  const isRewardLast = bonus.reward && bonus.currentIndex === bonus.offers.length - 1;
  const winAmount = isRewardLast ? bonus.reward!.amount : offerInDollars(bonus.offers[bonus.currentIndex], bonus.betAmount, bonus.multiplier);
  const balance = Math.round((currentBalance + winAmount) * 100) / 100;

  bonus.resolved = true;
  ACTIVE_BONUS_ROUNDS.delete(bonusId);

  return { balance, winAmount, rewardId: bonus.reward?.rewardId ?? null };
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

/** Fire-and-forget: records a spin that already happened (locally) into the backend's
 * SpinHistory, purely for admin record-keeping — see the module doc comment above. */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  reelSymbols: TopDollarSymbol[][];
  balanceAfter: number;
  /** A Player Reward bonus's credited offer. */
  rewardId?: string | null;
}): Promise<void> {
  await apiClient.post("/api/games/top-dollar/spin-log", params);
}
