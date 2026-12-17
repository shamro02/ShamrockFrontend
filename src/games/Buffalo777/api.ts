/**
 * Buffalo777's RNG, paytable, and balance are all computed entirely in the browser — RTP and
 * odds are configured client-side (see the RTP control below) and every spin resolves locally,
 * on the same tick, instead of over the network. Everything below (other than `logSpinResult`)
 * is a faithful port of what used to live in `backEnd/src/games/Buffalo777/engine.ts`, using the
 * exact same tier weights/payout multipliers that previously came from
 * `backEnd/src/services/paytableConfig.ts`'s `DEFAULT_CONFIGS["buffalo-777"]` (the live odds —
 * `REFERENCE_PAYTABLE` below is/was the *display* table only). Kept as the same exported
 * function names/signatures as the old network calls (`spinRequest`, `getBuffalo777Config`) so
 * `Buffalo777Game.tsx` didn't need to change how it calls them.
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/Buffalo777/routes.ts`) that just records the already-decided
 * result into the same `SpinHistory` collection every other game uses, so Buffalo777 spins show
 * up in the admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It
 * never influences gameplay — the spin itself is fully decided above before this is called.
 */

import {
  distinctPays,
  expectedBonusRoundTotalX,
  minimumWeights,
  rollBonusRoundMinimum,
  type MinRange,
  type MinWeights,
} from "../shared/bonusRoundMinimum";
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, fitFrequencies, wholeX, capLossPercent } from "../shared/rtpRules";
import { roundPlayer, type ServerSpin } from "../shared/serverPlay";

export type BuffaloSymbol =
  | "TEN"
  | "JACK"
  | "QUEEN"
  | "KING"
  | "ACE"
  | "BULL"
  | "SINGLE_BAR"
  | "DOUBLE_BAR"
  | "TRIPLE_BAR"
  | "MONEY_BAG"
  | "COIN";


export interface PayoutRow {
  symbol: BuffaloSymbol | "ANY_BAR";
  payout: number;
}

export interface SpinResponse {
  reels: [BuffaloSymbol, BuffaloSymbol, BuffaloSymbol][];
  lineSymbols: [BuffaloSymbol, BuffaloSymbol, BuffaloSymbol];
  winTierKey: string | null;
  multiplier: number;
  winAmount: number;
  /** True when 3 Gold Coins landed on a normal (non-free) spin — starts the 10 free spins bonus. */
  bonusTriggered: boolean;
}

/** Free spins awarded by the Gold Coin bonus. */
export const BONUS_FREE_SPINS = 10;

/** The lowest the free spins' minimum can be by default (x of the bet) — each round draws its own
 * minimum from the config's freeSpinMinRange (default 4x-10x, see rollBuffaloRoundMinimum) and the
 * last free spin makes up any shortfall (see Buffalo777Game.tsx). */
export const BONUS_MIN_WIN_BET_MULTIPLE = 2;

export interface Buffalo777ConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  paytable: PayoutRow[];
  betLevels: number[];
}

export type Buffalo777TierKey =
  | "loss"
  | "ten"
  | "jack"
  | "queen"
  | "king"
  | "ace"
  | "bull"
  | "anyBar"
  | "singleBar"
  | "doubleBar"
  | "tripleBar"
  | "moneyBag"
  | "coin";

export interface Buffalo777TierRow {
  key: Buffalo777TierKey;
  frequencyPercent: number;
  payoutMultiplier: number | null;
}

export interface Buffalo777RtpConfig {
  targetRtpPercent: number;
  tiers: Buffalo777TierRow[];
  /** Free spins round minimum range (x of the bet), set on the admin RTP page — default 4x-10x. */
  freeSpinMinRange?: MinRange;
}

// Same bet levels as Shamrock Spin: 5 cents to $10.
const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

type TierRow = Buffalo777TierRow;

/** Default free games frequency (3x Gold Coin): 1 normal spin in 20 starts the bonus. */
export const DEFAULT_FREE_GAMES_PERCENT = 5;

/** Ported verbatim from paytableConfig.ts's DEFAULT_CONFIGS["buffalo-777"] — the actual live
 * odds this game shipped with (not the cosmetic REFERENCE_PAYTABLE below), frequencyPercent
 * summing to exactly 100 at a ~92.98% RTP. This is the fixed "shape"/relative rarity of every
 * tier — used only to build the very first default config (see getBuffaloDefaultConfig) the
 * first time the admin page loads; after that, the admin's own saved tiers are the live odds,
 * edited directly rather than always re-derived from this table. */
const BASE_TIERS: TierRow[] = [
  { key: "loss", frequencyPercent: 72.6187, payoutMultiplier: null },
  { key: "ten", frequencyPercent: 5.0, payoutMultiplier: 1 },
  { key: "jack", frequencyPercent: 6.0, payoutMultiplier: 2 },
  { key: "queen", frequencyPercent: 4.4846, payoutMultiplier: 3 },
  { key: "king", frequencyPercent: 2.8029, payoutMultiplier: 4 },
  { key: "ace", frequencyPercent: 1.5696, payoutMultiplier: 5 },
  { key: "bull", frequencyPercent: 0.7848, payoutMultiplier: 10 },
  { key: "anyBar", frequencyPercent: 0.6166, payoutMultiplier: 15 },
  { key: "singleBar", frequencyPercent: 0.2018, payoutMultiplier: 50 },
  { key: "doubleBar", frequencyPercent: 0.0729, payoutMultiplier: 75 },
  { key: "tripleBar", frequencyPercent: 0.0247, payoutMultiplier: 100 },
  { key: "moneyBag", frequencyPercent: 0.005, payoutMultiplier: 250 },
  // 3x Gold Coin pays no prize of its own — it starts the free spins bonus (its frequency is the
  // free games frequency; its value is counted in computeBuffaloRtpPercent).
  { key: "coin", frequencyPercent: DEFAULT_FREE_GAMES_PERCENT, payoutMultiplier: null },
];

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ---
//
// Mirrors the exact data model AdminRtpPage.tsx uses for every other game's (backend-driven)
// PaytableConfig — a `targetRtpPercent` plus a `tiers` array the admin edits directly
// (frequency % and payout multiplier per row) — except this one is persisted to localStorage
// instead of POSTed to the server. The saved `tiers` themselves ARE the live odds `rollTier()`
// draws from (see below) — there's no separate "base table" involved once something's been
// saved; BASE_TIERS below is only ever used to build the very first default.

const RTP_CONFIG_STORAGE_KEY = "texas-slots-buffalo777-rtp-config";
export const DEFAULT_BUFFALO_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/**
 * RTP %, exact: the line pays (Σ frequency x payout) plus the free spins bonus — 3x Gold Coin (no
 * prize of its own) starts BONUS_FREE_SPINS free spins, played without the coin row (it can't
 * retrigger). The round is planned up front like every other game's (planBuffaloFreeSpins): a
 * round short of its random minimum (the config's range, default 4x-10x) gets real wins on random
 * losing spins — counted exactly by the shared expectedBonusRoundTotalX.
 */
export function computeBuffaloRtpPercent(tiers: TierRow[], freeSpinMinRange?: MinRange): number {
  const pay = (t: TierRow) => (t.key === "coin" || t.key === "loss" ? 0 : t.payoutMultiplier ?? 0);
  const lineRtp = tiers.reduce((sum, t) => sum + (t.frequencyPercent / 100) * pay(t), 0);
  const coinP = (tiers.find((t) => t.key === "coin")?.frequencyPercent ?? 0) / 100;
  if (coinP <= 0 || coinP >= 1) return lineRtp * 100;
  return (lineRtp + coinP * expectedBonusX(tiers, minimumWeights(freeSpinMinRange))) * 100;
}

/** RTP (%) paid by the free spins bonus alone (computeBuffaloRtpPercent minus the line pays). */
export function computeBuffaloFreeSpinsRtpPercent(tiers: TierRow[], freeSpinMinRange?: MinRange): number {
  const coinP = (tiers.find((t) => t.key === "coin")?.frequencyPercent ?? 0) / 100;
  if (coinP <= 0 || coinP >= 1) return 0;
  return coinP * expectedBonusX(tiers, minimumWeights(freeSpinMinRange)) * 100;
}

/** The winning rows a free spin can land (no coin, no loss) — what a top-up can use. */
function freeSpinWinRows(tiers: TierRow[]): TierRow[] {
  return tiers.filter((t) => t.key !== "coin" && t.key !== "loss" && (t.payoutMultiplier ?? 0) > 0);
}

/** Expected total of the free spins bonus, in x the bet (see computeBuffaloRtpPercent). */
function expectedBonusX(tiers: TierRow[], weights: MinWeights): number {
  const rows = tiers.filter((t) => t.key !== "coin");
  const outcomes = rows.map((t) => ({ pay: t.key === "loss" ? 0 : t.payoutMultiplier ?? 0, p: t.frequencyPercent }));
  const topUpPays = distinctPays(freeSpinWinRows(tiers).map((t) => t.payoutMultiplier ?? 0));
  return expectedBonusRoundTotalX(outcomes, topUpPays, [BONUS_FREE_SPINS], weights);
}

/** Rescales `tiers` to land on `targetRtpPercent` — identical technique to AdminRtpPage.tsx's
 * own `rescaleLineTiers`: every winning tier's frequency is multiplied by `scale` (clamped at
 * 0, payout multipliers left untouched), then `loss` absorbs whatever's left so frequencies
 * still sum to exactly 100%. Callers pass `targetRtpPercent / computeBuffaloRtpPercent(tiers)`
 * as the effective scale, same as the admin page does. */
export function rescaleBuffaloTiers(tiers: TierRow[], scale: number): TierRow[] {
  // The free games frequency (3x Gold Coin) is the admin's own setting — it stays put; only the
  // paying rows are scaled.
  const scaled = tiers.map((t) =>
    t.key === "loss" || t.key === "coin" ? t : { ...t, frequencyPercent: Math.max(0, t.frequencyPercent * scale) }
  );
  const nonLossSum = scaled.reduce((sum, t) => (t.key === "loss" ? sum : sum + t.frequencyPercent), 0);
  return scaled.map((t) => (t.key === "loss" ? { ...t, frequencyPercent: Math.max(0, 100 - nonLossSum) } : t));
}

/** The fresh, first-time-ever default config — BASE_TIERS' shape rescaled to the 90% default
 * target. Used both as the fallback when nothing's saved yet and by the admin page's "Reset to
 * default" action. */
export function getBuffaloDefaultConfig(): Buffalo777RtpConfig {
  return {
    targetRtpPercent: DEFAULT_BUFFALO_TARGET_RTP_PERCENT,
    // at most MAX_LOSS_PERCENT of spins lose (shared/rtpRules.ts)
    tiers: capLossPercent(
      fitFrequencies(BASE_TIERS, computeBuffaloRtpPercent, rescaleBuffaloTiers, DEFAULT_BUFFALO_TARGET_RTP_PERCENT),
      computeBuffaloRtpPercent,
      DEFAULT_BUFFALO_TARGET_RTP_PERCENT
    ),
  };
}

function isValidTierRow(row: unknown): row is TierRow {
  if (!row || typeof row !== "object") return false;
  const r = row as Record<string, unknown>;
  return (
    typeof r.key === "string" &&
    typeof r.frequencyPercent === "number" &&
    (r.payoutMultiplier === null || typeof r.payoutMultiplier === "number")
  );
}

/** Reads the admin's saved RTP config from localStorage — falls back to the fresh default if
 * nothing's been saved yet, the stored value is corrupt/malformed, or localStorage itself is
 * unavailable (private browsing, etc.). */
export function getBuffaloRtpConfig(): Buffalo777RtpConfig {
  try {
    const raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
    if (raw === null) return getBuffaloDefaultConfig();
    const parsed = JSON.parse(raw) as Partial<Buffalo777RtpConfig>;
    if (
      typeof parsed.targetRtpPercent !== "number" ||
      !Array.isArray(parsed.tiers) ||
      parsed.tiers.length === 0 ||
      !parsed.tiers.every(isValidTierRow)
    ) {
      return getBuffaloDefaultConfig();
    }
    return applyHouseRules({ targetRtpPercent: parsed.targetRtpPercent, tiers: parsed.tiers, freeSpinMinRange: parsed.freeSpinMinRange });
  } catch {
    return getBuffaloDefaultConfig();
  }
}

/** House rules (see shared/rtpRules.ts): whole-number pays, target capped at 90%, and the RTP
 * matched by re-fitting frequencies — so a config saved before these rules still plays by them.
 * 3x Gold Coin never pays a prize (it starts the free spins); a config saved when it still paid
 * one gets the default free games frequency. */
function applyHouseRules(config: Buffalo777RtpConfig): Buffalo777RtpConfig {
  const targetRtpPercent = capTargetRtp(config.targetRtpPercent);
  const coinRows = config.tiers.map((t) =>
    t.key !== "coin"
      ? t
      : { ...t, payoutMultiplier: null, frequencyPercent: t.payoutMultiplier === null ? t.frequencyPercent : DEFAULT_FREE_GAMES_PERCENT }
  );
  const withCoin = coinRows.some((t) => t.key === "coin")
    ? coinRows
    : [...coinRows, { key: "coin" as const, frequencyPercent: DEFAULT_FREE_GAMES_PERCENT, payoutMultiplier: null }];
  const whole = withCoin.map((t) => (t.payoutMultiplier === null ? t : { ...t, payoutMultiplier: wholeX(t.payoutMultiplier) }));
  const rtpOf = (t: TierRow[]) => computeBuffaloRtpPercent(t, config.freeSpinMinRange);
  const tiers =
    Math.abs(rtpOf(whole) - targetRtpPercent) < 0.05 ? whole : fitFrequencies(whole, rtpOf, rescaleBuffaloTiers, targetRtpPercent);
  // at most MAX_LOSS_PERCENT of spins lose (shared/rtpRules.ts) — the coin (free games) row keeps its frequency
  const capped = capLossPercent(tiers, rtpOf, targetRtpPercent);
  return { targetRtpPercent, tiers: capped, ...(config.freeSpinMinRange ? { freeSpinMinRange: config.freeSpinMinRange } : {}) };
}

/** Persists a new RTP config — takes effect on the very next spin (rollTier() re-reads this
 * on every call, see below), no reload or cross-tab wiring needed. Silently no-ops if
 * localStorage isn't available. */
export function setBuffaloRtpConfig(config: Buffalo777RtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads, before its loading screen finishes. */
export function syncBuffaloRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer("buffalo-777", RTP_CONFIG_STORAGE_KEY);
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveBuffaloRtpConfigToServer(config: Buffalo777RtpConfig): Promise<void> {
  return saveRtpConfigToServer("buffalo-777", config);
}

/** Cosmetic/display paytable for the paytable modal — payout amounts here already match each
 * tier's payoutMultiplier above, so this stays valid as pure display data. */
const REFERENCE_PAYTABLE: PayoutRow[] = [
  // 3x Gold Coin: no prize — it starts the free spins (the ladder shows "BONUS").
  { symbol: "COIN", payout: 0 },
  { symbol: "MONEY_BAG", payout: 250 },
  { symbol: "TRIPLE_BAR", payout: 100 },
  { symbol: "DOUBLE_BAR", payout: 75 },
  { symbol: "SINGLE_BAR", payout: 50 },
  { symbol: "ANY_BAR", payout: 15 },
  { symbol: "BULL", payout: 10 },
  { symbol: "ACE", payout: 5 },
  { symbol: "KING", payout: 4 },
  { symbol: "QUEEN", payout: 3 },
  { symbol: "JACK", payout: 2 },
  { symbol: "TEN", payout: 1 },
];

/** TESTING ONLY — set to true to force every spin to land 3x Bull on the payline (so the bull
 * win animation can be checked); set back to false for normal random play. */
export const FORCE_BULL_WIN = false;

/** TESTING ONLY — set to true to force every normal spin to land 3x Gold Coin and start the
 * free spins bonus; set back to false for normal random play. */
export const FORCE_COIN_BONUS = false;

const rounds = roundPlayer<SpinResponse & ServerSpin>("buffalo-777");

/** A paid spin, decided and paid on the server (backEnd src/games/Buffalo777/engine.ts) — the free spins
 * of a bonus it starts too (`bonusFreeSpins`). `jackpotHitId`: a jackpot hit waiting for this player;
 * the server checks it and lands the Gold Coins (that trigger line pays nothing: the jackpot is the prize). */
export async function spinRequest(betAmount: number, jackpotHitId: string | null = null): Promise<SpinResponse & { balance: number }> {
  return rounds.paid(betAmount, jackpotHitId ? { jackpotHitId } : undefined);
}

/** The bonus's free spins, in play order (already paid with the spin that started it). */
export function bonusFreeSpins(): SpinResponse[] {
  return rounds.takeAll();
}

export async function getBuffalo777Config(): Promise<Buffalo777ConfigResponse> {
  return {
    meta: {
      id: "buffalo-777",
      name: "Buffalo 777",
      description: "Classic 3-reel, single-payline slot",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    paytable: REFERENCE_PAYTABLE,
    betLevels: BET_LEVELS,
  };
}







/** A free spins round's minimum (x of the bet), drawn when the round starts from the config's
 * range (default 4x-10x, lower amounts more often). */
export function rollBuffaloRoundMinimum(): number {
  return rollBonusRoundMinimum(Math.random, minimumWeights(getBuffaloRtpConfig().freeSpinMinRange));
}
