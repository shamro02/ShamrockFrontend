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
  planBonusRound,
  rollBonusRoundMinimum,
  type MinRange,
  type MinWeights,
} from "../shared/bonusRoundMinimum";
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, fitFrequencies, wholeX, capLossPercent } from "../shared/rtpRules";
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { planRewardRound } from "../shared/playerReward";
import { getJackpotRtpScale } from "../shared/jackpot/jackpotApi";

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

const DISPLAY_SYMBOLS: BuffaloSymbol[] = [
  "TEN",
  "JACK",
  "QUEEN",
  "KING",
  "ACE",
  "BULL",
  "SINGLE_BAR",
  "DOUBLE_BAR",
  "TRIPLE_BAR",
  "MONEY_BAG",
  "COIN",
];

const BAR_SYMBOLS: ReadonlySet<BuffaloSymbol> = new Set(["SINGLE_BAR", "DOUBLE_BAR", "TRIPLE_BAR"]);

// Same bet levels as Shamrock Spin: 5 cents to $10.
const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

type TierKey = Buffalo777TierKey;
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

/** Every win tier maps 1:1 to a single symbol/combo — anyBar has no fixed symbol (it's a
 * mixed combination, handled separately in buildLineForTier/evaluateLine). */
const TIER_SYMBOL: Partial<Record<TierKey, BuffaloSymbol>> = {
  ten: "TEN",
  jack: "JACK",
  queen: "QUEEN",
  king: "KING",
  ace: "ACE",
  bull: "BULL",
  singleBar: "SINGLE_BAR",
  doubleBar: "DOUBLE_BAR",
  tripleBar: "TRIPLE_BAR",
  moneyBag: "MONEY_BAG",
  coin: "COIN",
};

const SYMBOL_TIER: Partial<Record<BuffaloSymbol, TierKey>> = Object.fromEntries(
  (Object.entries(TIER_SYMBOL) as [TierKey, BuffaloSymbol][]).map(([tier, symbol]) => [symbol, tier])
);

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

function randomSymbol(): BuffaloSymbol {
  return DISPLAY_SYMBOLS[Math.floor(Math.random() * DISPLAY_SYMBOLS.length)];
}

function randomBar(): BuffaloSymbol {
  const bars = [...BAR_SYMBOLS];
  return bars[Math.floor(Math.random() * bars.length)];
}

/** Classifies a 3-symbol line into the tier it satisfies, if any — used only as a
 * rejection-sampling guard for synthesizing a genuine "loss" line. */
function evaluateLine(line: [BuffaloSymbol, BuffaloSymbol, BuffaloSymbol]): TierKey | null {
  if (line[0] === line[1] && line[1] === line[2]) {
    return SYMBOL_TIER[line[0]] ?? null;
  }
  if (line.every((s) => BAR_SYMBOLS.has(s))) {
    return "anyBar";
  }
  return null;
}

/** A line that genuinely matches nothing — rejection-sampled, converges in 1-2 tries. */
function buildLossLine(): [BuffaloSymbol, BuffaloSymbol, BuffaloSymbol] {
  let line: [BuffaloSymbol, BuffaloSymbol, BuffaloSymbol];
  do {
    line = [randomSymbol(), randomSymbol(), randomSymbol()];
  } while (evaluateLine(line) !== null);
  return line;
}

/** Constructs the exact 3-symbol line for a given tier. */
function buildLineForTier(tierKey: TierKey): [BuffaloSymbol, BuffaloSymbol, BuffaloSymbol] {
  const symbol = TIER_SYMBOL[tierKey];
  if (symbol) return [symbol, symbol, symbol];

  if (tierKey === "anyBar") {
    let line: [BuffaloSymbol, BuffaloSymbol, BuffaloSymbol];
    do {
      line = [randomBar(), randomBar(), randomBar()];
    } while (line[0] === line[1] && line[1] === line[2]);
    return line;
  }

  return buildLossLine();
}

/** TESTING ONLY — set to true to force every spin to land 3x Bull on the payline (so the bull
 * win animation can be checked); set back to false for normal random play. */
export const FORCE_BULL_WIN = false;

/** TESTING ONLY — set to true to force every normal spin to land 3x Gold Coin and start the
 * free spins bonus; set back to false for normal random play. */
export const FORCE_COIN_BONUS = false;

/** Weighted-random pick of one tier by frequencyPercent — reads the admin's saved tier table
 * fresh on every call, so a change saved from the "Buffalo RTP" admin tab takes effect on the
 * very next spin. */
function rollTier(freeSpin: boolean, minMultiplier = 0, forceBonus = false): TierRow {
  const liveConfig = getBuffaloRtpConfig();
  const configTiers = liveConfig.tiers;
  if (forceBonus && !freeSpin) {
    const coin = configTiers.find((t) => t.key === "coin");
    if (coin) return coin;
  }
  // While this game is in the jackpot pool, the base game gives up the pool's contribution %.
  const jackpotScale = getJackpotRtpScale("buffalo-777", computeBuffaloRtpPercent(configTiers, liveConfig.freeSpinMinRange));
  const liveTiers = jackpotScale < 1 ? rescaleBuffaloTiers(configTiers, jackpotScale) : configTiers;
  // Coins can't retrigger the bonus during free spins — the coin tier is left out of the draw.
  let tiers = liveTiers.filter((t) => !freeSpin || t.key !== "coin");
  if (minMultiplier > 0) {
    // Guaranteed win: only winning tiers paying at least minMultiplier stay in the draw (still
    // weighted by frequency, so the smallest qualifying win is by far the most likely).
    const qualifying = tiers.filter((t) => t.key !== "loss" && (t.payoutMultiplier ?? 0) >= minMultiplier);
    if (qualifying.length > 0) {
      tiers = qualifying;
    } else {
      const best = tiers.reduce((a, b) => ((b.payoutMultiplier ?? 0) > (a.payoutMultiplier ?? 0) ? b : a));
      return best;
    }
  }
  if (FORCE_COIN_BONUS && !freeSpin) {
    const coin = tiers.find((t) => t.key === "coin");
    if (coin) return coin;
  }
  if (FORCE_BULL_WIN) {
    const bull = tiers.find((t) => t.key === "bull");
    if (bull) return bull;
  }
  const total = tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = Math.random() * total;
  for (const tier of tiers) {
    roll -= tier.frequencyPercent;
    if (roll < 0) return tier;
  }
  return tiers[tiers.length - 1];
}

/** Runs one local, outcome-first spin: the tier is decided first (by frequency), then the
 * payline and each reel's cosmetic above/below filler are built to match it exactly — same
 * algorithm as the old backend's engine.ts. Resolves on the same tick (no network involved),
 * kept as an async function purely so call sites can keep using `await spinRequest(...)`
 * unchanged. */
/** `minWinAmount` > 0 guarantees this spin wins at least that much (used to make sure the free
 * spins bonus pays out its minimum). `forceBonus` lands 3x Gold Coin to start the free spins for a
 * jackpot hit — that trigger line pays nothing itself, since the jackpot is the prize. */
export async function spinRequest(
  betAmount: number,
  freeSpin = false,
  minWinAmount = 0,
  forceBonus = false,
  /** A free spin's row decided up front (see planBuffaloFreeSpins). */
  plannedTier?: TierRow
): Promise<SpinResponse> {
  const minMultiplier = minWinAmount > 0 && betAmount > 0 ? minWinAmount / betAmount : 0;
  let tier = plannedTier ?? rollTier(freeSpin, minMultiplier, forceBonus);
  // The Vendor's house hold (shared/houseHold.ts): a paid spin — together with the free-spins
  // bonus it triggers, planned right here (planBuffaloFreeSpins hands that plan to the game) — may
  // never pay more than the hold; otherwise it's drawn again. Forced bonuses (jackpot, Player
  // Reward) aren't limited.
  if (!freeSpin && !forceBonus && !plannedTier && minMultiplier === 0) {
    await ensureHold("buffalo-777");
    const first = tier;
    let usedFirst = false;
    const payOf = (t: TierRow) => (t.key === "loss" || t.key === "coin" ? 0 : t.payoutMultiplier ?? 0);
    const chosen = drawWithinHold(
      "buffalo-777",
      betAmount,
      () => {
        const t = usedFirst ? rollTier(false) : ((usedFirst = true), first);
        const plan = t.key === "coin" ? planBuffaloFreeSpinsFresh() : null;
        const base = t.key === "loss" ? 0 : (t.payoutMultiplier ?? 0) * betAmount;
        const round = plan ? plan.reduce((sum, pt) => sum + payOf(pt), 0) * betAmount : 0;
        return { t, plan, win: Math.round((base + round) * 100) / 100 };
      },
      (c) => c.win
    );
    tier = chosen.t;
    heldFreeSpins = chosen.plan;
  }
  const lineSymbols = tier.key === "loss" ? buildLossLine() : buildLineForTier(tier.key);
  const multiplier = tier.key === "loss" || (forceBonus && !freeSpin) ? 0 : (tier.payoutMultiplier ?? 0);
  const winAmount = Math.round(multiplier * betAmount * 100) / 100;
  const reels = lineSymbols.map((mid) => [randomSymbol(), mid, randomSymbol()]) as [
    BuffaloSymbol,
    BuffaloSymbol,
    BuffaloSymbol,
  ][];

  return {
    reels,
    lineSymbols,
    winTierKey: tier.key === "loss" ? null : tier.key,
    multiplier,
    winAmount,
    bonusTriggered: !freeSpin && tier.key === "coin",
  };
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

/** Fire-and-forget: records a spin that already happened (locally) into the backend's
 * SpinHistory, purely for admin record-keeping — see the module doc comment above. */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  reelSymbols: BuffaloSymbol[][];
  balanceAfter: number;
  /** A Player Reward round's free spin. */
  rewardId?: string | null;
}): Promise<void> {
  // No Big/Mega/Jackpot celebration tiers in this game — always logged as a plain win.
  await apiClient.post("/api/games/buffalo-777/spin-log", { ...params, tier: null });
}

/**
 * Decides a whole free spins round up front — BONUS_FREE_SPINS rows, in play order. A round short
 * of its random minimum (the config's range, default 4x-10x) gets real wins on random losing spins,
 * as 1-3 different symbols, and the round is re-ordered so no symbol wins 3 spins in a row (see
 * planBonusRound). Buffalo777Game.tsx plays them one by one through spinRequest.
 */
/** The free-spins plan the house hold checked with the triggering spin (see spinRequest). */
let heldFreeSpins: TierRow[] | null = null;

/** The bonus round's free spins: the plan already checked against the house hold at the trigger,
 * or a fresh one. */
export function planBuffaloFreeSpins(): TierRow[] {
  const held = heldFreeSpins;
  heldFreeSpins = null;
  return held ?? planBuffaloFreeSpinsFresh();
}

function planBuffaloFreeSpinsFresh(): TierRow[] {
  const config = getBuffaloRtpConfig();
  const rolled = Array.from({ length: BONUS_FREE_SPINS }, () => rollTier(true));
  const wins = freeSpinWinRows(config.tiers);
  const payOf = (t: TierRow) => (t.key === "loss" || t.key === "coin" ? 0 : t.payoutMultiplier ?? 0);
  return planBonusRound(
    rolled,
    payOf,
    wins.map((t) => t.payoutMultiplier ?? 0),
    (pay) => {
      const matches = wins.filter((t) => t.payoutMultiplier === pay);
      return matches[Math.floor(Math.random() * matches.length)];
    },
    () => true,
    Math.random,
    minimumWeights(config.freeSpinMinRange),
    {
      wins: wins.map((t) => ({ pay: t.payoutMultiplier ?? 0, id: t.key })),
      build: (win) => wins.find((t) => t.key === win.id)!,
      keyOf: (t) => (payOf(t) > 0 ? t.key : null),
    }
  );
}

/**
 * A Player Reward's free spins round (BONUS_FREE_SPINS rows, in play order) whose wins add up to
 * exactly `amount` at `bet`: real rows of the game's own pay ladder, plus per spin the cents added to
 * its win (`extraCents`) — the part of the reward that doesn't divide by the bet (see
 * shared/playerReward.ts).
 */
export function planBuffaloRewardSpins(bet: number, amount: number): { tiers: TierRow[]; extraCents: number[] } {
  const config = getBuffaloRtpConfig();
  const rows = config.tiers.filter((t) => t.key !== "coin");
  const winning = rows.filter((t) => t.key !== "loss" && (t.payoutMultiplier ?? 0) > 0);
  const payOf = (t: TierRow) => (t.key === "loss" ? 0 : t.payoutMultiplier ?? 0);
  const plan = planRewardRound<TierRow>({
    spins: BONUS_FREE_SPINS,
    amountCents: Math.round(amount * 100),
    betCents: Math.round(bet * 100),
    sample: (rng) => {
      // A normal free spin's row (by frequency), or — for bigger rewards — any winning row.
      let row: TierRow;
      if (rng() < 0.6) {
        const total = rows.reduce((s, t) => s + t.frequencyPercent, 0);
        let roll = rng() * total;
        row = rows[rows.length - 1];
        for (const t of rows) {
          roll -= t.frequencyPercent;
          if (roll < 0) {
            row = t;
            break;
          }
        }
      } else {
        row = winning[Math.floor(rng() * winning.length)];
      }
      return { outcome: row, payX: payOf(row) };
    },
    keyOf: (t) => (payOf(t) > 0 ? t.key : null),
  });
  return { tiers: plan.map((p) => p.outcome), extraCents: plan.map((p) => p.extraCents) };
}

/** A free spins round's minimum (x of the bet), drawn when the round starts from the config's
 * range (default 4x-10x, lower amounts more often). */
export function rollBuffaloRoundMinimum(): number {
  return rollBonusRoundMinimum(Math.random, minimumWeights(getBuffaloRtpConfig().freeSpinMinRange));
}
