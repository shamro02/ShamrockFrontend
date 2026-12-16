/**
 * 7 Crystal Clover's RNG, paytable, and balance are all computed entirely in the browser — RTP
 * and odds are configured client-side (see the RTP control below) and every spin resolves
 * locally, on the same tick, instead of over the network. Everything below (other than
 * `logSpinResult`) is a faithful port of what used to live in
 * `backEnd/src/games/CrystalClover/{config,engine,winCalc}.ts`, using the exact same tier
 * weights/payout multipliers/rule-tier map/reel-state chance that previously came from
 * `backEnd/src/services/paytableConfig.ts`'s `DEFAULT_CONFIGS["crystal-clover"]` and its
 * `computeCrystalCloverRtpPercent`. Kept as the same exported function names/signatures as the
 * old network calls (`spinRequest`, `getCrystalCloverConfig`) so `CrystalCloverGame.tsx` didn't
 * need type changes — `spinRequest` gains one new parameter (`currentBalance`), the same shape
 * every other already-offline game's `spinRequest` uses, since this game's `SpinResponse` (like
 * theirs) already carries a `balance` field.
 *
 * There's no bonus-round state to track here at all — this game has no free spins/respins, so
 * `spinRequest` was already a single-shot, per-call function even on the backend.
 *
 * Unlike Crazy 777/5x Rewind's static cosmetic paytables, `getCrystalCloverConfig()` stays live-
 * derived from the current RTP config (same as the old backend's /config route did) — the in-game
 * paytable modal (CrystalCloverGame.tsx's PaytableModal) actually renders these numbers, so they
 * need to track whatever the admin has configured, not a frozen snapshot.
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/CrystalClover/routes.ts`) that just records the already-decided
 * result into the same `SpinHistory` collection every other game uses, so Crystal Clover spins
 * show up in the admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It
 * never influences gameplay — the spin itself is fully decided above before this is called.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, fitFrequencies, makeConfigLoader, wholeX, capLossPercent } from "../shared/rtpRules";
import { roundPlayer, type ServerSpin } from "../shared/serverPlay";

export type CrystalCloverSymbol = "SEVEN_CLOVER" | "TRIPLE_BAR" | "DOUBLE_BAR" | "BAR" | "WILD" | "MULTIPLIER_2X";

/** grid[reelIndex][rowIndex] — row 0 = TOP, 1 = MIDDLE, 2 = BOTTOM. `null` means that reel has
 * no symbol on this row at all — every reel always shows either 1 symbol on the middle row, or
 * 2 symbols on the top+bottom rows, never all 3. */
export type Grid = (CrystalCloverSymbol | null)[][];

export interface LineWin {
  lineNumber: number;
  symbol: CrystalCloverSymbol;
  matchCount: number;
  basePayout: number;
  wildCount: number;
  wildMultiplier: number;
  betMultiplier: number;
  finalWin: number;
  positions: [number, number][];
  isPureWild: boolean;
  isAnyBar: boolean;
}

export interface SpinEvaluation {
  lineWins: LineWin[];
  totalLineWin: number;
  multiplierCount: number;
  multiplierFactor: number;
  finalWin: number;
  winningPositions: [number, number][];
}

export interface SpinResponse {
  grid: Grid;
  evaluation: SpinEvaluation;
  winAmount: number;
  balance: number;
  meta: { forced: boolean };
  /** A Player Reward free spin: the reward it pays (sent with the spin log), else null. */
  rewardId: string | null;
}

export interface PaytableRow {
  symbol: CrystalCloverSymbol;
  payout: number;
}

export interface CrystalCloverConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  betLevels: number[];
  minBet: number;
  maxBet: number;
  paylineCount: number;
  paylines: [number, number, number][];
  paytable: PaytableRow[];
  anyBarPayout: number;
  wild: { symbol: "WILD"; multiplierBase: number; purePayout: Record<1 | 2 | 3, number> };
  multiplier: { symbol: "MULTIPLIER_2X"; base: number };
}

// --- Game shape — ported verbatim from backEnd/src/games/CrystalClover/config.ts ------------

const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

/** The 9 fixed payline patterns — one row index (0/1/2) per reel. */
const PAYLINES: readonly [number, number, number][] = [
  [1, 1, 1], // 1 - MMM
  [0, 0, 0], // 2 - TTT
  [2, 2, 2], // 3 - BBB
  [0, 1, 2], // 4 - top-mid-bottom diagonal
  [2, 1, 0], // 5 - bottom-mid-top diagonal
  [0, 2, 0], // 6 - top-bottom-top (upper Λ)
  [2, 0, 2], // 7 - bottom-top-bottom (lower Λ)
  [1, 0, 1], // 8 - mid-top-mid (∧)
  [1, 2, 1], // 9 - mid-bottom-mid (∨)
];

/** Every win pattern the reels can render — each one is its own outcome row with its own
 * frequency and x value (no Big/Mega/Jackpot grouping). */
export const WIN_RULE_IDS = ["SEVEN_CLOVER", "TRIPLE_BAR", "DOUBLE_BAR", "BAR", "ANY_BAR", "ONE_WILD", "TWO_WILD", "THREE_WILD"] as const;
export type WinRuleId = (typeof WIN_RULE_IDS)[number];

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ------------
//
// Every winning pattern is its own row with its own frequency and x value — there is no
// Big/Mega/Jackpot grouping and no celebration overlay; a win simply pays its pattern's x value.

export type OutcomeKey = "loss" | WinRuleId;
export type SpecialTierKey = "specialEmpty" | "multiplier2x" | "multiplier4x" | "multiplier8x";

export interface OutcomeRow {
  key: OutcomeKey;
  frequencyPercent: number;
  payoutMultiplier: number | null;
}

export interface SpecialTierRow {
  key: SpecialTierKey;
  frequencyPercent: number;
  payoutMultiplier: number | null;
}

export interface CrystalCloverRtpConfig {
  targetRtpPercent: number;
  outcomes: OutcomeRow[];
  specialReelTiers: SpecialTierRow[];
  reelStateConfig: { centerRowChancePercent: number };
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-crystalclover-rtp-config";
export const DEFAULT_CRYSTAL_CLOVER_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

/** Default per-pattern odds and x values at 85% RTP — a "balanced" feel (agreed 2026-11-10): the
 * small 1x-2x wins (Any Bar, Bar, One Wild) are more frequent and the mid 3x-8x wins (Double/Triple
 * Bar, Seven Clover) rarer, so ~28% of spins win (was ~26%), with the multipliers below also more
 * frequent. The pays are whole-number x of the bet (house rules, shared/rtpRules) and never
 * change — only how often each lands. The wilds' unavoidable extra lines are counted (see
 * UNAVOIDABLE_EXTRA_LINES), so this is the RTP actually realized — verified by simulation. */
const BASE_OUTCOMES: OutcomeRow[] = [
  { key: "loss", frequencyPercent: 72.007, payoutMultiplier: null },
  { key: "THREE_WILD", frequencyPercent: 0.087, payoutMultiplier: 50 },
  { key: "TWO_WILD", frequencyPercent: 0.433, payoutMultiplier: 15 },
  { key: "SEVEN_CLOVER", frequencyPercent: 1.177, payoutMultiplier: 8 },
  { key: "TRIPLE_BAR", frequencyPercent: 1.839, payoutMultiplier: 5 },
  { key: "DOUBLE_BAR", frequencyPercent: 2.575, payoutMultiplier: 3 },
  { key: "BAR", frequencyPercent: 5.625, payoutMultiplier: 2 },
  { key: "ANY_BAR", frequencyPercent: 12.882, payoutMultiplier: 1 },
  { key: "ONE_WILD", frequencyPercent: 3.375, payoutMultiplier: 2 },
];

/** MULTIPLIER_2X's independent roll — sums to 100% on its own. payoutMultiplier is the ×N
 * actually credited; MULTIPLIER_COPY_COUNT below pairs each row 1:1 with how many MULTIPLIER_2X
 * symbols cosmetically render. */
const BASE_SPECIAL_TIERS: SpecialTierRow[] = [
  { key: "specialEmpty", frequencyPercent: 93, payoutMultiplier: 1 },
  { key: "multiplier2x", frequencyPercent: 5.2, payoutMultiplier: 2 },
  { key: "multiplier4x", frequencyPercent: 1.4, payoutMultiplier: 4 },
  { key: "multiplier8x", frequencyPercent: 0.4, payoutMultiplier: 8 },
];

/** Chance a reel not forced by the designated win line lands 1-symbol-center vs.
 * 2-symbols-top+bottom — 50/50 out of the box. */
const BASE_REEL_STATE_CONFIG = { centerRowChancePercent: 50 };

export function getCrystalCloverDefaultConfig(): CrystalCloverRtpConfig {
  return applyHouseRules({
    targetRtpPercent: DEFAULT_CRYSTAL_CLOVER_TARGET_RTP_PERCENT,
    outcomes: BASE_OUTCOMES.map((o) => ({ ...o })),
    specialReelTiers: BASE_SPECIAL_TIERS.map((t) => ({ ...t })),
    reelStateConfig: { ...BASE_REEL_STATE_CONFIG },
  });
}

function isValidConfig(value: unknown): value is CrystalCloverRtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.targetRtpPercent === "number" &&
    // Old tier-based configs (tiers/ruleTierMap) have no `outcomes` and fall back to the default.
    Array.isArray(v.outcomes) &&
    ["loss", ...WIN_RULE_IDS].every((k) => (v.outcomes as OutcomeRow[]).some((o) => o?.key === k)) &&
    Array.isArray(v.specialReelTiers) &&
    v.specialReelTiers.length > 0 &&
    typeof v.reelStateConfig === "object" &&
    v.reelStateConfig !== null
  );
}

/** Reads the admin's saved RTP config from localStorage — falls back to the fresh default if
 * nothing's been saved yet, the stored value is corrupt/malformed, or localStorage itself is
 * unavailable (private browsing, etc.). */
export function getCrystalCloverRtpConfig(): CrystalCloverRtpConfig {
  return loadConfig();
}

/** Saved config (or the default) with the house rules applied — cached per stored string. */
const loadConfig = makeConfigLoader<CrystalCloverRtpConfig>(
  RTP_CONFIG_STORAGE_KEY,
  (raw) => {
    if (raw === null) return getCrystalCloverDefaultConfig();
    try {
      const parsed = JSON.parse(raw) as unknown;
      return isValidConfig(parsed) ? parsed : getCrystalCloverDefaultConfig();
    } catch {
      return getCrystalCloverDefaultConfig();
    }
  },
  applyHouseRules
);


/** House rules (see shared/rtpRules.ts): every pay a whole-number x of the bet, target capped at
 * 90%, and the RTP matched by re-fitting frequencies (never the pays) — applied to the default and
 * to any saved config, so one saved before these rules still plays by them. */
function applyHouseRules(config: CrystalCloverRtpConfig): CrystalCloverRtpConfig {
  const targetRtpPercent = capTargetRtp(config.targetRtpPercent);
  const whole: CrystalCloverRtpConfig = {
    ...config,
    targetRtpPercent,
    outcomes: config.outcomes.map((r) => (r.payoutMultiplier === null ? r : { ...r, payoutMultiplier: wholeX(r.payoutMultiplier) })),
    specialReelTiers: config.specialReelTiers.map((r) => ({ ...r, payoutMultiplier: wholeX(r.payoutMultiplier) })),
  };
  const rtpOf = (r: typeof whole.outcomes) => computeCrystalCloverRtpPercent({ ...whole, outcomes: r });
  const fitted = Math.abs(rtpOf(whole.outcomes) - targetRtpPercent) < 0.05 ? whole.outcomes : fitFrequencies(whole.outcomes, rtpOf, rescaleCrystalCloverOutcomes, targetRtpPercent);
  // at most MAX_LOSS_PERCENT of spins lose (shared/rtpRules.ts)
  return { ...whole, outcomes: capLossPercent(fitted, rtpOf, targetRtpPercent) };
}

/** Persists a new RTP config — takes effect on the very next spin (spinRequest re-reads this on
 * every call, see below), no reload or cross-tab wiring needed. Silently no-ops if localStorage
 * isn't available. */
export function setCrystalCloverRtpConfig(config: CrystalCloverRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads, before its loading screen finishes. */
export function syncCrystalCloverRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer("crystal-clover", RTP_CONFIG_STORAGE_KEY);
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveCrystalCloverRtpConfigToServer(config: CrystalCloverRtpConfig): Promise<void> {
  return saveRtpConfigToServer("crystal-clover", config);
}

/**
 * 7 Crystal Clover is outcome-first — one outcome rolled from `outcomes`, then an independent
 * MULTIPLIER_2X roll from `specialReelTiers` applied as a flat multiplier on top. Both are plain
 * weighted rolls over admin-set frequencies/payouts, so this is exact closed-form arithmetic:
 * RTP = baseRTP × E[multiplier effect]. Ported verbatim from paytableConfig.ts's
 * computeCrystalCloverRtpPercent — see the module doc comment on why this is a lower bound, not
 * an exact figure, on the true realized RTP.
 */
export function computeCrystalCloverRtpPercent(config: CrystalCloverRtpConfig): number {
  const pay = (key: WinRuleId) => config.outcomes.find((o) => o.key === key)?.payoutMultiplier ?? 0;
  // What a spin that rolled `o` really pays: its own line, plus the extra wild lines its grid
  // can't avoid (see UNAVOIDABLE_EXTRA_LINES).
  const effectivePay = (o: OutcomeRow) => {
    if (o.key === "loss" || o.payoutMultiplier === null) return 0;
    const extra = UNAVOIDABLE_EXTRA_LINES[o.key] ?? {};
    return o.payoutMultiplier + (Object.entries(extra) as [WinRuleId, number][]).reduce((sum, [k, n]) => sum + n * pay(k), 0);
  };
  const baseRtp = config.outcomes.reduce((sum, o) => sum + (o.frequencyPercent / 100) * effectivePay(o), 0);
  const multiplierEV =
    config.specialReelTiers.reduce((sum, t) => sum + (t.frequencyPercent / 100) * (t.payoutMultiplier ?? 1), 0) || 1;
  return baseRtp * multiplierEV * 100;
}

/** Extra paying lines a wild outcome's grid can't avoid, on average per spin. A wild sits in cells
 * that several of the 9 paylines share, and the reel shapes its designated line forces often leave
 * other full lines through that wild — which, by the rules, pay too (resolve() strips every other
 * accidental win). These depend only on the grid's geometry, not on the pays; measured over 400k
 * spins per outcome through spinRequest. Without them the formula undercounts the real RTP. */
const UNAVOIDABLE_EXTRA_LINES: Partial<Record<WinRuleId, Partial<Record<WinRuleId, number>>>> = {
  THREE_WILD: { TWO_WILD: 0.661, ONE_WILD: 0.675 },
  TWO_WILD: { TWO_WILD: 0.227, ONE_WILD: 0.881 },
  ONE_WILD: { ONE_WILD: 0.668 },
};

/** Rescales `outcomes` to land on a new target: every row with a real payoutMultiplier has its
 * frequency scaled by `scale`
 * (clamped at 0), then `loss` absorbs whatever's left so frequencies still sum to exactly 100%.
 * RTP here is linear in the outcome rows' own frequencies (multiplierEV depends only on
 * specialReelTiers, which this never touches), so a single pass lands exactly on target — no
 * iteration needed, unlike Crazy 777. */
export function rescaleCrystalCloverOutcomes(outcomes: OutcomeRow[], scale: number): OutcomeRow[] {
  const scaled = outcomes.map((o) =>
    o.payoutMultiplier !== null ? { ...o, frequencyPercent: Math.max(0, o.frequencyPercent * scale) } : o
  );
  const nonLossSum = scaled.reduce((sum, o) => (o.key === "loss" ? sum : sum + o.frequencyPercent), 0);
  return scaled.map((o) => (o.key === "loss" ? { ...o, frequencyPercent: Math.max(0, 100 - nonLossSum) } : o));
}

// --- Win-line logic — ported verbatim from backEnd/src/games/CrystalClover/{engine,winCalc}.ts



const rounds = roundPlayer<SpinResponse & ServerSpin>("crystal-clover");

/** One spin, decided and paid on the server (backEnd src/games/CrystalClover/engine.ts). */
export async function spinRequest(bet: number, _currentBalance = 0): Promise<SpinResponse> {
  return rounds.paid(bet);
}

/** The x value a win pattern pays — its own outcome row's payoutMultiplier. */
function payoutForRule(ruleId: WinRuleId, config: CrystalCloverRtpConfig): number {
  return config.outcomes.find((o) => o.key === ruleId)?.payoutMultiplier ?? 0;
}

export async function getCrystalCloverConfig(): Promise<CrystalCloverConfigResponse> {
  const config = getCrystalCloverRtpConfig();

  const paytable: PaytableRow[] = (["SEVEN_CLOVER", "TRIPLE_BAR", "DOUBLE_BAR", "BAR"] as const).map((symbol) => ({
    symbol,
    payout: payoutForRule(symbol, config),
  }));

  return {
    meta: {
      id: "crystal-clover",
      name: "7 Crystal Clover",
      description: "Classic 3-reel, 9-line slot with wild substitution and a 2X multiplier symbol",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    betLevels: BET_LEVELS,
    minBet: BET_LEVELS[0],
    maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    paylineCount: PAYLINES.length,
    paylines: PAYLINES as [number, number, number][],
    paytable,
    anyBarPayout: payoutForRule("ANY_BAR", config),
    wild: {
      symbol: "WILD",
      multiplierBase: 2,
      purePayout: {
        1: payoutForRule("ONE_WILD", config),
        2: payoutForRule("TWO_WILD", config),
        3: payoutForRule("THREE_WILD", config),
      },
    },
    multiplier: { symbol: "MULTIPLIER_2X", base: 2 },
  };
}


