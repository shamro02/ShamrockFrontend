/**
 * Rubber Duck's RNG, paytable, and balance are all computed entirely in the browser — RTP and
 * odds are configured client-side (see the RTP control below) and every spin resolves locally, on
 * the same tick, instead of over the network. Everything below (other than `logSpinResult`) is a
 * faithful port of what used to live in `backEnd/src/games/RubberDuck/{config,engine,winCalc}.ts`,
 * using the exact same symbol weights/payouts/free-spin constants that previously came from
 * `backEnd/src/services/paytableConfig.ts`'s `DEFAULT_CONFIGS["rubber-duck"]` and its
 * `computeRubberDuckRtpPercent`. Kept as the same exported function names/signatures as the old
 * network calls (`spinRequest`, `getRubberDuckConfig`) so `RubberDuckGame.tsx` didn't need type
 * changes — `spinRequest` gains one new parameter (`currentBalance`), the same shape every other
 * already-offline game's `spinRequest` uses.
 *
 * Unlike most games converted this way, the free-spins round here was never purely React-state —
 * the old backend tracked it in a `FreeSpinRound` Mongo document specifically so the client's own
 * claimed `isFreeSpin` flag was never trusted ("authoritative, not the client's own claim"). This
 * mirrors exactly how Life of Luxury's own already-offline `spinRequest` (see
 * games/LifeOfLuxury/api.ts) handles the same situation: a module-level `activeRound` variable
 * stands in for the Mongo doc, and the `isFreeSpin` argument passed in is only a hint — the real
 * answer always comes from `activeRound` itself, so the module's bookkeeping and the component's
 * own React state can never drift apart (e.g. if a previous call threw mid-round).
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/RubberDuck/routes.ts`) that just records the already-decided result
 * into the same `SpinHistory` collection every other game uses, so Rubber Duck spins show up in
 * the admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It never
 * influences gameplay — the spin itself is fully decided above before this is called.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, wholeX } from "../shared/rtpRules";
import { distinctPays, expectedBonusRoundTopUpX, minimumHighX, minimumWeights, planBonusRound, type MinRange, type MinWeights } from "../shared/bonusRoundMinimum";
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { claimPlayerReward, planRewardRound, rewardWaiting, type RewardSample } from "../shared/playerReward";

export type PayingSymbol =
  | "TRIPLE_7"
  | "DOUBLE_7"
  | "SEVEN"
  | "BOAT"
  | "GUN"
  | "TOOL"
  | "SHAMPOO"
  | "TOWEL"
  | "BRUSH"
  | "SAFEGUARD"
  | "CAP"
  | "POT"
  | "SOAP"
  | "SPONGE";

export type FruitSymbol = "AVOCADO" | "BANANA" | "COCONUT" | "GRAPES" | "LEMON" | "STRAWBERRY";

export type RubberDuckSymbol = PayingSymbol | "BONUS" | FruitSymbol;

export interface PayoutRow {
  symbol: PayingSymbol;
  payout: number;
}

export interface PositionWin {
  reelIndex: number;
  symbol: PayingSymbol;
  win: number;
}

export interface SpinEvaluation {
  positionWins: PositionWin[];
  winningPositions: number[];
  bonusCount: number;
  triggered: boolean;
  finalWin: number;
}

export interface SpinResponse {
  reels: RubberDuckSymbol[];
  evaluation: SpinEvaluation;
  winAmount: number;
  freeSpinsAwarded: number | null;
  retriggered: boolean;
  freeSpinRoundResult: { totalWin: number; totalSpins: number } | null;
  balance: number;
  meta: { forced: boolean };
  /** A Player Reward round's free spin: the reward it pays (sent with the spin log). */
  rewardId: string | null;
}

export interface RubberDuckConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  betLevels: number[];
  minBet: number;
  maxBet: number;
  paytable: PayoutRow[];
  symbolWeights: Record<string, number>;
  freeSpins: { triggerCount: number; base: number; retrigger: number; winMultiplier: number };
}

// --- Game shape — ported verbatim from backEnd/src/games/RubberDuck/config.ts ---------------

const PAYING_SYMBOLS: PayingSymbol[] = [
  "TRIPLE_7",
  "DOUBLE_7",
  "SEVEN",
  "BOAT",
  "GUN",
  "TOOL",
  "SHAMPOO",
  "TOWEL",
  "BRUSH",
  "SAFEGUARD",
  "CAP",
  "POT",
  "SOAP",
  "SPONGE",
];

/** Pure loss cells — never pay, never trigger anything; just filler weight on the shared
 * reel-strip table. */
const FRUIT_SYMBOLS: FruitSymbol[] = ["AVOCADO", "BANANA", "COCONUT", "GRAPES", "LEMON", "STRAWBERRY"];

const BONUS_SYMBOL: RubberDuckSymbol = "BONUS";

const REEL_COUNT = 5;

const BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];

/** 3+ BONUS cells anywhere among the 5 reels triggers free spins — 15 on a base spin, or +10
 * more (added to whatever's left, not a fresh batch) if it lands again while already inside a
 * free-spins round. Not admin-tunable — same "fixed feature constants, only the paytable's
 * frequencies/payouts are admin-editable" choice Fruity777's free-spin count range uses. */
const FREE_SPIN_TRIGGER_COUNT = 3;
const FREE_SPINS_BASE = 15;
const FREE_SPINS_RETRIGGER = 10;
/** Every win pays 3x while a free-spins round is active. */
const FREE_SPIN_WIN_MULTIPLIER = 3;
/** Safety cap on one round's planned spins (retriggers included) — never reached at sane weights. */
const MAX_PLANNED_FREE_SPINS = 500;

/** The exact per-hit values — one flat number per symbol (no 3/4/5-of-a-kind tiers; a single
 * landed cell already pays this in full). */
const DEFAULT_PAYOUTS: Record<PayingSymbol, number> = {
  TRIPLE_7: 4500,
  DOUBLE_7: 2500,
  SEVEN: 1250,
  BOAT: 400,
  GUN: 200,
  TOOL: 160,
  SHAMPOO: 100,
  TOWEL: 40,
  BRUSH: 20,
  SAFEGUARD: 10,
  CAP: 5,
  POT: 3,
  SOAP: 2,
  SPONGE: 1,
};

const REFERENCE_PAYTABLE: PayoutRow[] = PAYING_SYMBOLS.map((symbol) => ({
  symbol,
  payout: DEFAULT_PAYOUTS[symbol],
}));

/** Default reel-strip weights (percent, one row per symbol, summing to 100 across all 21). The
 * common symbols pay little (Sponge 1x … Brush 20x) so ~35% of spins win (~65% lose), and these
 * weights land on the 90% target as they stand: ~82.6 points from the base game (of which the
 * Towel-and-up symbols are ~12) plus ~7.4 from free spins. */
const DEFAULT_WEIGHTS: Record<RubberDuckSymbol, number> = {
  TRIPLE_7: 0.0000217,
  DOUBLE_7: 0.0000435,
  SEVEN: 0.000127,
  BOAT: 0.000652,
  GUN: 0.00145,
  TOOL: 0.00254,
  SHAMPOO: 0.00507,
  TOWEL: 0.0145,
  BRUSH: 0.05,
  SAFEGUARD: 0.12,
  CAP: 0.25,
  POT: 0.5,
  SOAP: 1.83,
  SPONGE: 5.5,
  BONUS: 5.985059,
  AVOCADO: 14.2900895,
  BANANA: 14.2900895,
  COCONUT: 14.2900895,
  GRAPES: 14.2900895,
  LEMON: 14.2900895,
  STRAWBERRY: 14.2900895,
};

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ------------

export interface RubberDuckTierRow {
  key: RubberDuckSymbol;
  frequencyPercent: number;
  /** null for BONUS and the 6 fruit symbols — only the 14 paying symbols have a direct payout. */
  payoutMultiplier: number | null;
}

export interface RubberDuckRtpConfig {
  targetRtpPercent: number;
  tiers: RubberDuckTierRow[];
  /** Free spins round minimum range (x of the bet), set on the admin RTP page — default 4x-10x. */
  freeSpinMinRange?: MinRange;
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-rubberduck-rtp-config";
export const DEFAULT_RUBBERDUCK_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;

const ALL_SYMBOL_KEYS = Object.keys(DEFAULT_WEIGHTS) as RubberDuckSymbol[];

/** Ported verbatim from paytableConfig.ts's DEFAULT_CONFIGS["rubber-duck"] — the actual live odds
 * this game shipped with, built the same way the backend's own entry was: programmatically from
 * DEFAULT_WEIGHTS/DEFAULT_PAYOUTS rather than a hand-typed row list. */
const BASE_TIERS: RubberDuckTierRow[] = ALL_SYMBOL_KEYS.map((key) => ({
  key,
  frequencyPercent: DEFAULT_WEIGHTS[key],
  payoutMultiplier: (DEFAULT_PAYOUTS as Record<string, number | undefined>)[key] ?? null,
}));

export function getRubberDuckDefaultConfig(): RubberDuckRtpConfig {
  return applyHouseRules({
    targetRtpPercent: DEFAULT_RUBBERDUCK_TARGET_RTP_PERCENT,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
  });
}

/** House rules (see shared/rtpRules.ts): every pay a whole-number x of the bet, target capped at
 * 90%, and the RTP matched by re-fitting frequencies (never the pays) — applied to the default and
 * to any saved config, so one saved before these rules still plays by them. */
function applyHouseRules(input: RubberDuckRtpConfig): RubberDuckRtpConfig {
  const config: RubberDuckRtpConfig = {
    ...input,
    targetRtpPercent: capTargetRtp(input.targetRtpPercent),
    tiers: input.tiers.map((t) => ({ ...t, payoutMultiplier: wholeX(t.payoutMultiplier) })),
  };
  const rtp = computeRubberDuckRtpPercent(config);
  if (!Number.isFinite(rtp) || rtp <= 0 || Math.abs(rtp - config.targetRtpPercent) < 0.05) return config;
  return { ...config, tiers: fitRubberDuckTiersToTarget(config.tiers, config.targetRtpPercent, config.freeSpinMinRange) };
}

function isValidConfig(value: unknown): value is RubberDuckRtpConfig {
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
export function getRubberDuckRtpConfig(): RubberDuckRtpConfig {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
  } catch {
    /* storage unavailable — use the default */
  }
  if (fittedCache && fittedCache.raw === raw) return fittedCache.config;
  let config = getRubberDuckDefaultConfig();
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
let fittedCache: { raw: string | null; config: RubberDuckRtpConfig } | null = null;

/** Persists a new RTP config — takes effect on the very next spin (spinRequest re-reads this on
 * every call, see below), no reload or cross-tab wiring needed. Silently no-ops if localStorage
 * isn't available. */
export function setRubberDuckRtpConfig(config: RubberDuckRtpConfig): void {
  fittedCache = null;
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads, before its loading screen finishes. */
export function syncRubberDuckRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer("rubber-duck", RTP_CONFIG_STORAGE_KEY);
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveRubberDuckRtpConfigToServer(config: RubberDuckRtpConfig): Promise<void> {
  return saveRtpConfigToServer("rubber-duck", config);
}

function nChooseK(n: number, k: number): number {
  let result = 1;
  for (let i = 0; i < k; i++) result = (result * (n - i)) / (i + 1);
  return result;
}

/**
 * Closed-form, not simulated. Each of the 5 reels independently draws from `tiers` (21 rows: 14
 * payers + BONUS + 6 loss fruits) — no matching/adjacency requirement, every reel that lands a
 * paying symbol adds its own payoutMultiplier to the spin's total:
 *
 *   perReelEV = Σ over the 14 payers of (weight_s/100 * payout_s)
 *   baseRtp   = REEL_COUNT * perReelEV        — reels are independent, exact, not an approximation
 *
 * BONUS contributes no direct cash — 3+ of the 5 reels showing it (probability via the Binomial
 * tail, exact) triggers FREE_SPINS_BASE free spins, each paying FREE_SPIN_WIN_MULTIPLIER×. A free
 * spin can itself retrigger (+FREE_SPINS_RETRIGGER more) — the expected extra spins from that
 * chain is a first-order approximation (mirrors Crazy 777's RESPIN extraRtp term): with `pTrig`
 * this small by construction, higher-order retrigger-of-a-retrigger chains are negligible. Ported
 * verbatim from paytableConfig.ts's computeRubberDuckRtpPercent.
 */
/** Chance (0-1) that a paid spin starts free spins (3+ BONUS on the 5 reels). */
export function rubberDuckFreeSpinChance(config: RubberDuckRtpConfig): number {
  const pBonus = (config.tiers.find((t) => t.key === BONUS_SYMBOL)?.frequencyPercent ?? 0) / 100;
  let pTrig = 0;
  for (let k = FREE_SPIN_TRIGGER_COUNT; k <= REEL_COUNT; k++) {
    pTrig += nChooseK(REEL_COUNT, k) * Math.pow(pBonus, k) * Math.pow(1 - pBonus, REEL_COUNT - k);
  }
  return pTrig;
}

export function computeRubberDuckRtpPercent(config: RubberDuckRtpConfig): number {
  const weightOf = (symbol: string): number => config.tiers.find((t) => t.key === symbol)?.frequencyPercent ?? 0;
  const payoutOf = (symbol: string): number =>
    config.tiers.find((t) => t.key === symbol)?.payoutMultiplier ?? (DEFAULT_PAYOUTS as Record<string, number | undefined>)[symbol] ?? 0;

  const perReelEV = PAYING_SYMBOLS.reduce((sum, symbol) => sum + (weightOf(symbol) / 100) * payoutOf(symbol), 0);
  const baseRtp = REEL_COUNT * perReelEV;

  const pBonus = weightOf(BONUS_SYMBOL) / 100;
  let pTrig = 0;
  for (let k = FREE_SPIN_TRIGGER_COUNT; k <= REEL_COUNT; k++) {
    pTrig += nChooseK(REEL_COUNT, k) * Math.pow(pBonus, k) * Math.pow(1 - pBonus, REEL_COUNT - k);
  }

  const avgFreeSpins = FREE_SPINS_BASE * (1 + pTrig * FREE_SPINS_RETRIGGER);
  const freeSpinRtp = pTrig * avgFreeSpins * (FREE_SPIN_WIN_MULTIPLIER * baseRtp);

  // Round minimum: each round pays at least a random 4x-10x — the exact expected top-up over its
  // natural wins (see shared/bonusRoundMinimum.ts). Computed on the base 15 spins: a retriggered
  // round has 25+ spins at 3x pays and is never short in practice.
  const minimumRtp = pTrig * freeRoundTopUpX(weightOf, payoutOf, minimumWeights(config.freeSpinMinRange));

  return (baseRtp + freeSpinRtp + minimumRtp) * 100;
}

/** RTP (%) paid by the free spins rounds alone (computeRubberDuckRtpPercent minus the base reels). */
export function computeRubberDuckFreeSpinsRtpPercent(config: RubberDuckRtpConfig): number {
  const weightOf = (symbol: string): number => config.tiers.find((t) => t.key === symbol)?.frequencyPercent ?? 0;
  const payoutOf = (symbol: string): number =>
    config.tiers.find((t) => t.key === symbol)?.payoutMultiplier ?? (DEFAULT_PAYOUTS as Record<string, number | undefined>)[symbol] ?? 0;
  const baseRtp = REEL_COUNT * PAYING_SYMBOLS.reduce((sum, symbol) => sum + (weightOf(symbol) / 100) * payoutOf(symbol), 0);
  return computeRubberDuckRtpPercent(config) - baseRtp * 100;
}

// --- Free-spin round minimum -----------------------------------------------------------------
// Every round pays at least a random 4x-10x minimum, decided up front (retriggers included) with
// any top-up on random blank spins — see shared/bonusRoundMinimum.ts.

/** Pays (x of the bet) a top-up can land: one paying symbol on one reel, at the free-spin 3x. */
function freeTopUpPays(payoutOf: (symbol: string) => number): number[] {
  return distinctPays(PAYING_SYMBOLS.map((s) => payoutOf(s) * FREE_SPIN_WIN_MULTIPLIER));
}

/** Exact expected top-up of one round (x of the bet). A free spin's pay is the sum of 5
 * independent reels; anything at or above the highest minimum is lumped together (it can never
 * need a top-up — see expectedBonusRoundTopUpX). */
function freeRoundTopUpX(weightOf: (symbol: string) => number, payoutOf: (symbol: string) => number, weights: MinWeights): number {
  const ceiling = minimumHighX(weights);
  const totalWeight = [...PAYING_SYMBOLS, BONUS_SYMBOL, ...FRUIT_SYMBOLS].reduce((sum, s) => sum + weightOf(s), 0);
  if (totalWeight <= 0) return 0;
  const reel = new Map<number, number>();
  const addTo = (m: Map<number, number>, pay: number, p: number) => m.set(pay, (m.get(pay) ?? 0) + p);
  let payingP = 0;
  for (const s of PAYING_SYMBOLS) {
    const pay = payoutOf(s) * FREE_SPIN_WIN_MULTIPLIER;
    if (pay <= 0) continue;
    const p = weightOf(s) / totalWeight;
    payingP += p;
    addTo(reel, Math.min(pay, ceiling), p);
  }
  addTo(reel, 0, Math.max(0, 1 - payingP));
  let spin = new Map<number, number>([[0, 1]]);
  for (let r = 0; r < REEL_COUNT; r++) {
    const next = new Map<number, number>();
    for (const [a, pa] of spin) for (const [b, pb] of reel) addTo(next, Math.min(a + b, ceiling), pa * pb);
    spin = next;
  }
  const outcomes = [...spin].map(([pay, p]) => ({ pay, p }));
  return expectedBonusRoundTopUpX(outcomes, freeTopUpPays(payoutOf), [FREE_SPINS_BASE], weights);
}

/** One planned free spin. `pay` is in x of the bet (free-spin 3x included). */
interface PlannedFreeSpin {
  reels: RubberDuckSymbol[];
  pay: number;
  triggered: boolean;
}

function plannedSpin(reels: RubberDuckSymbol[], paytable: Partial<Record<PayingSymbol, number>>): PlannedFreeSpin {
  const evaluation = evaluateSpin(reels, paytable, 1, true);
  return { reels, pay: evaluation.finalWin, triggered: evaluation.triggered };
}

/** The same spin's reels rebuilt to pay exactly `pay`: its paying reels turn to fruit, then one
 * fruit reel shows the symbol worth `pay` (BONUS reels are left alone — it had under 3). */
function topUpSpin(
  replaced: PlannedFreeSpin,
  pay: number,
  paytable: Partial<Record<PayingSymbol, number>>,
  only?: PayingSymbol
): PlannedFreeSpin {
  const symbol = PAYING_SYMBOLS.find((s) => (!only || s === only) && (paytable[s] ?? 0) * FREE_SPIN_WIN_MULTIPLIER === pay);
  if (!symbol) return replaced;
  const randomFruit = () => FRUIT_SYMBOLS[Math.floor(Math.random() * FRUIT_SYMBOLS.length)];
  const reels = replaced.reels.map((s) => ((PAYING_SYMBOLS as string[]).includes(s) ? randomFruit() : s));
  const fruitSlots = reels.map((s, i) => (FRUIT_SYMBOLS.includes(s as FruitSymbol) ? i : -1)).filter((i) => i >= 0);
  const slot = fruitSlots.length > 0 ? fruitSlots[Math.floor(Math.random() * fruitSlots.length)] : 0;
  reels[slot] = symbol;
  return plannedSpin(capRepeatedFruits(reels), paytable);
}

/** Decides a whole free-spins round up front — the base 15 spins plus every retrigger's 10. */
function planFreeRound(config: RubberDuckRtpConfig, paytable: Partial<Record<PayingSymbol, number>>): PlannedFreeSpin[] {
  const rolled: PlannedFreeSpin[] = [];
  let queued = FREE_SPINS_BASE;
  while (queued > 0 && rolled.length < MAX_PLANNED_FREE_SPINS) {
    const spin = plannedSpin(drawReels(config.tiers), paytable);
    rolled.push(spin);
    queued -= 1;
    if (spin.triggered) queued += FREE_SPINS_RETRIGGER;
  }
  const payoutOf = (s: string) => paytable[s as PayingSymbol] ?? 0;
  return planBonusRound(
    rolled,
    (s) => s.pay,
    freeTopUpPays(payoutOf),
    (pay, replaced) => topUpSpin(replaced, pay, paytable),
    (s) => !s.triggered,
    undefined,
    minimumWeights(config.freeSpinMinRange),
    {
      // Varied top-ups: any paying symbol, never the same symbol twice; none wins 3 spins in a row.
      wins: PAYING_SYMBOLS.map((s) => ({ pay: (paytable[s] ?? 0) * FREE_SPIN_WIN_MULTIPLIER, id: s })).filter((w) => w.pay > 0),
      build: (win, replaced) => topUpSpin(replaced, win.pay, paytable, win.id as PayingSymbol),
      keyOf: (spin) => {
        let best: PayingSymbol | null = null;
        for (const s of spin.reels) {
          const pay = (PAYING_SYMBOLS as string[]).includes(s) ? paytable[s as PayingSymbol] ?? 0 : 0;
          if (pay > 0 && (!best || pay > (paytable[best] ?? 0))) best = s as PayingSymbol;
        }
        return best;
      },
    }
  );
}

/** Repeatedly rescales the paying rows until the RTP lands on `target` — the round-minimum term
 * isn't linear in the scale, so one proportional pass can miss slightly. */
export function fitRubberDuckTiersToTarget(tiers: RubberDuckTierRow[], target: number, freeSpinMinRange?: MinRange): RubberDuckTierRow[] {
  let current = tiers;
  for (let i = 0; i < 30; i++) {
    const rtp = computeRubberDuckRtpPercent({ targetRtpPercent: target, tiers: current, freeSpinMinRange });
    if (!Number.isFinite(rtp) || rtp <= 0 || Math.abs(rtp - target) < 0.005) break;
    current = rescaleRubberDuckTiers(current, target / rtp);
  }
  return current;
}

/** Rescales the 14 paying symbols' frequencies to land on a new target. Unlike most other games'
 * rescale, this lands exactly on target in a single pass: the free-spin RTP term above is
 * multiplicatively tied to baseRtp (not an independent additive term like Gems Deluxe's bonus
 * pool), since BONUS's own frequency is never touched here — so scaling baseRtp by `scale` scales
 * the whole formula by the same `scale`. Unlike every other game here, there's no single "loss"
 * key to absorb the remainder — the 6 fruit symbols jointly play that role, so the leftover is
 * split evenly across them (preserving their equal-weight symmetry from the shipped defaults).
 * BONUS's own frequency is never touched by this. */
export function rescaleRubberDuckTiers(tiers: RubberDuckTierRow[], scale: number): RubberDuckTierRow[] {
  const scaled = tiers.map((t) =>
    t.payoutMultiplier !== null ? { ...t, frequencyPercent: Math.max(0, t.frequencyPercent * scale) } : t
  );
  const nonFruitSum = scaled.reduce((sum, t) => (FRUIT_SYMBOLS.includes(t.key as FruitSymbol) ? sum : sum + t.frequencyPercent), 0);
  const fruitShare = Math.max(0, (100 - nonFruitSum) / FRUIT_SYMBOLS.length);
  return scaled.map((t) => (FRUIT_SYMBOLS.includes(t.key as FruitSymbol) ? { ...t, frequencyPercent: fruitShare } : t));
}

// --- Win-line logic — ported verbatim from backEnd/src/games/RubberDuck/{engine,winCalc}.ts -

/** Weighted-random symbol pick from the admin-configured tiers table. */
function weightedSymbol(tiers: RubberDuckTierRow[]): RubberDuckSymbol {
  const total = tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = Math.random() * total;
  for (const tier of tiers) {
    roll -= tier.frequencyPercent;
    if (roll < 0) return tier.key;
  }
  return tiers[tiers.length - 1].key;
}

/** Each of the 5 reels draws independently from the exact same weighted table — every symbol can
 * land anywhere. */
function drawReels(tiers: RubberDuckTierRow[]): RubberDuckSymbol[] {
  const reels: RubberDuckSymbol[] = [];
  for (let i = 0; i < REEL_COUNT; i++) reels.push(weightedSymbol(tiers));
  return capRepeatedFruits(reels);
}

/** The same never-paying fruit may show on at most this many reels in one spin. */
const MAX_SAME_FRUIT = 2;

/** No fruit (they never pay) shows more than MAX_SAME_FRUIT times on one spin — 3 matching fruits
 * would look like a win that pays nothing. Each extra copy becomes a different fruit that's still
 * under the cap (6 fruits, 5 reels, so there's always one). Fruit only ever swaps for fruit, so
 * what the spin pays, BONUS triggers and the RTP are all unchanged. */
function capRepeatedFruits(reels: RubberDuckSymbol[]): RubberDuckSymbol[] {
  const isFruit = (s: RubberDuckSymbol) => FRUIT_SYMBOLS.includes(s as FruitSymbol);
  const counts = new Map<RubberDuckSymbol, number>();
  return reels.map((symbol) => {
    if (!isFruit(symbol)) return symbol;
    let chosen = symbol;
    if ((counts.get(symbol) ?? 0) >= MAX_SAME_FRUIT) {
      const open = FRUIT_SYMBOLS.filter((f) => (counts.get(f) ?? 0) < MAX_SAME_FRUIT);
      chosen = open[Math.floor(Math.random() * open.length)] ?? symbol;
    }
    counts.set(chosen, (counts.get(chosen) ?? 0) + 1);
    return chosen;
  });
}

function paytableFrom(config: RubberDuckRtpConfig): Partial<Record<PayingSymbol, number>> {
  const table: Partial<Record<PayingSymbol, number>> = { ...DEFAULT_PAYOUTS };
  for (const tier of config.tiers) {
    if (tier.payoutMultiplier !== null && (PAYING_SYMBOLS as string[]).includes(tier.key)) {
      table[tier.key as PayingSymbol] = tier.payoutMultiplier;
    }
  }
  return table;
}

/** Every reel is evaluated independently — no adjacency/matching requirement at all. BONUS never
 * contributes cash here; its only effect is bonusCount/triggered. */
function evaluateSpin(
  reels: RubberDuckSymbol[],
  paytable: Partial<Record<PayingSymbol, number>>,
  bet: number,
  isFreeSpin: boolean
): SpinEvaluation {
  const scale = isFreeSpin ? FREE_SPIN_WIN_MULTIPLIER : 1;
  const positionWins: PositionWin[] = [];
  const winningPositions: number[] = [];
  let bonusCount = 0;
  let finalWin = 0;

  reels.forEach((symbol, reelIndex) => {
    if (symbol === BONUS_SYMBOL) {
      bonusCount += 1;
      return;
    }
    const payout = paytable[symbol as PayingSymbol];
    if (!payout) return; // fruit symbol (or a paying symbol an admin zeroed out) — no win
    const win = Math.round(payout * bet * scale * 100) / 100;
    positionWins.push({ reelIndex, symbol: symbol as PayingSymbol, win });
    winningPositions.push(reelIndex);
    finalWin += win;
  });

  return {
    positionWins,
    winningPositions,
    bonusCount,
    triggered: bonusCount >= FREE_SPIN_TRIGGER_COUNT,
    finalWin: Math.round(finalWin * 100) / 100,
  };
}

// --- Free-spin round + spin resolution -------------------------------------------------------

/** Mirrors the old backend's `FreeSpinRound` Mongo doc — module-level so it survives between
 * spinRequest calls within a round without threading extra state through RubberDuckGame.tsx's own
 * call site. Wiped on a page reload (no localStorage backing) — an abandoned round's remaining
 * free spins are lost on refresh instead of resuming, same category of behavior change as balance
 * no longer persisting across refresh once a game goes fully client-side. */
let activeRound: {
  remaining: number;
  totalWin: number;
  totalSpins: number;
  plan: PlannedFreeSpin[];
  /** A Player Reward round: the reward, and per spin the cents added to its win so the round pays
   * exactly the reward (see shared/playerReward.ts). Its spins have no BONUS, so no retrigger. */
  reward?: { rewardId: string; extraCents: number[] };
} | null = null;

// --- Player Rewards ---------------------------------------------------------------------------

/** A reward round's free spin, for the pool: a free spin without BONUS, or — half the time — one
 * off richer reels (a few paying symbols plus fruit). Pay in x of the bet (free-spin 3x included). */
function rewardSample(config: RubberDuckRtpConfig, paytable: Partial<Record<PayingSymbol, number>>): (rng: () => number) => RewardSample<PlannedFreeSpin> {
  const plain = config.tiers.filter((t) => t.key !== BONUS_SYMBOL);
  return (rng) => {
    let tiers = plain;
    if (rng() < 0.5) {
      const few = [...PAYING_SYMBOLS].sort(() => rng() - 0.5).slice(0, 1 + Math.floor(rng() * 3));
      tiers = [
        ...few.map((key) => ({ key: key as RubberDuckSymbol, frequencyPercent: 1 + rng() * 9, payoutMultiplier: null })),
        ...FRUIT_SYMBOLS.map((key) => ({ key: key as RubberDuckSymbol, frequencyPercent: 3 + rng() * 6, payoutMultiplier: null })),
      ];
    }
    const spin = plannedSpin(drawReels(tiers), paytable);
    const payX = Number.isInteger(Math.round(spin.pay * 1e6) / 1e6) ? Math.round(spin.pay) : -1;
    return { outcome: spin, payX: spin.triggered ? -1 : payX };
  };
}

/** The spin that starts a reward round: exactly 3 BONUS, the other reels fruit (no win). */
function rewardTrigger(): RubberDuckSymbol[] {
  const randomFruit = () => FRUIT_SYMBOLS[Math.floor(Math.random() * FRUIT_SYMBOLS.length)];
  const reels: RubberDuckSymbol[] = Array.from({ length: REEL_COUNT }, randomFruit);
  [...reels.keys()].sort(() => Math.random() - 0.5).slice(0, FREE_SPIN_TRIGGER_COUNT).forEach((i) => (reels[i] = BONUS_SYMBOL));
  return capRepeatedFruits(reels);
}

/** The best-paying symbol of a spin (what it's seen to win with), null if none. */
function topPayingSymbol(reels: RubberDuckSymbol[], paytable: Partial<Record<PayingSymbol, number>>): PayingSymbol | null {
  let best: PayingSymbol | null = null;
  for (const s of reels) {
    const pay = (PAYING_SYMBOLS as string[]).includes(s) ? paytable[s as PayingSymbol] ?? 0 : 0;
    if (pay > 0 && (!best || pay > (paytable[best] ?? 0))) best = s as PayingSymbol;
  }
  return best;
}

/** Runs one local, server-equivalent spin. `isFreeSpin` is only a hint — like the old backend
 * ("authoritative, not the client's own claim"), this derives the real answer from its own
 * `activeRound` state so the module's round bookkeeping and the component's React state can never
 * drift apart. `currentBalance` is the player's balance right before this spin — the new balance
 * (bet deducted, win credited) is computed here and returned. Resolves on the same tick (no
 * network involved), kept as an async function purely so call sites can keep using `await
 * spinRequest(...)` unchanged. */
export async function spinRequest(bet: number, isFreeSpin = false, currentBalance = 0): Promise<SpinResponse> {
  const actuallyFreeSpin = activeRound !== null && activeRound.remaining > 0;
  if (isFreeSpin !== actuallyFreeSpin) {
    console.warn(
      "RubberDuck spinRequest: isFreeSpin argument disagreed with local round state — using local state as authoritative."
    );
  }

  const config = getRubberDuckRtpConfig();
  const paytable = paytableFrom(config);
  // A Player Reward waiting: this paid spin starts its round (claimed on the server first).
  const reward = !actuallyFreeSpin && rewardWaiting() ? await claimPlayerReward("rubber-duck") : null;
  const rewardRound = actuallyFreeSpin && activeRound?.reward ? activeRound.reward : null;
  const rewardId = rewardRound?.rewardId ?? null;
  const extraCents = rewardRound ? rewardRound.extraCents.shift() ?? 0 : 0;
  // A free spin plays the next spin of its round's plan (decided at the trigger).
  const planned = actuallyFreeSpin && activeRound ? activeRound.plan.shift() : undefined;
  let reels = planned?.reels ?? (reward ? rewardTrigger() : drawReels(config.tiers));
  // The Vendor's house hold (shared/houseHold.ts): a paid spin — together with the whole free-spins
  // round it triggers, planned right here — may never pay more than the hold; otherwise it's drawn
  // again. The round then plays its plan. Player Rewards aren't limited.
  let heldPlan: ReturnType<typeof planFreeRound> | null = null;
  if (!actuallyFreeSpin && !reward) {
    await ensureHold("rubber-duck");
    const first = reels;
    let usedFirst = false;
    const chosen = drawWithinHold(
      "rubber-duck",
      bet,
      () => {
        const r = usedFirst ? drawReels(config.tiers) : ((usedFirst = true), first);
        const ev = evaluateSpin(r, paytable, bet, false);
        const plan = ev.triggered ? planFreeRound(config, paytable) : null;
        const roundWin = plan ? plan.reduce((sum, p) => sum + evaluateSpin(p.reels, paytable, bet, true).finalWin, 0) : 0;
        return { r, plan, win: Math.round((ev.finalWin + roundWin) * 100) / 100 };
      },
      (c) => c.win,
      undefined,
      undefined,
      // a reward boost with a lot left: free-spins rounds land more often
      { isBonus: (c) => c.plan !== null }
    );
    reels = chosen.r;
    heldPlan = chosen.plan;
  }
  const evaluation = evaluateSpin(reels, paytable, bet, actuallyFreeSpin);
  // The reward's cents that don't divide by the bet ride on this spin's biggest win.
  if (extraCents !== 0 && evaluation.positionWins.length > 0) {
    const top = evaluation.positionWins.reduce((a, b) => (b.win > a.win ? b : a));
    top.win = Math.round((top.win + extraCents / 100) * 100) / 100;
    evaluation.finalWin = Math.round((evaluation.finalWin + extraCents / 100) * 100) / 100;
  }

  let freeSpinsAwarded: number | null = null;
  let retriggered = false;
  let freeSpinRoundResult: SpinResponse["freeSpinRoundResult"] = null;

  if (actuallyFreeSpin && activeRound) {
    activeRound.totalWin += evaluation.finalWin;
    activeRound.remaining -= 1;

    // 3+ BONUS while already in a free-spins round adds 10 more to what's left, rather than
    // starting a fresh batch.
    if (evaluation.triggered) {
      activeRound.remaining += FREE_SPINS_RETRIGGER;
      activeRound.totalSpins += FREE_SPINS_RETRIGGER;
      retriggered = true;
    }

    if (activeRound.remaining <= 0) {
      freeSpinRoundResult = { totalWin: activeRound.totalWin, totalSpins: activeRound.totalSpins };
      activeRound = null;
    }
  } else if (evaluation.triggered) {
    // A base spin's own BONUS trigger starts the round others will play through.
    freeSpinsAwarded = FREE_SPINS_BASE;
    if (reward) {
      // The reward round: its free spins' wins add up to exactly the reward.
      const plan = planRewardRound({
        spins: FREE_SPINS_BASE,
        amountCents: Math.round(reward.amount * 100),
        betCents: Math.round(bet * 100),
        sample: rewardSample(config, paytable),
        keyOf: (s) => topPayingSymbol(s.reels, paytable),
      });
      activeRound = {
        remaining: FREE_SPINS_BASE,
        totalWin: 0,
        totalSpins: FREE_SPINS_BASE,
        plan: plan.map((p) => p.outcome),
        reward: { rewardId: reward.rewardId, extraCents: plan.map((p) => p.extraCents) },
      };
    } else {
      activeRound = { remaining: FREE_SPINS_BASE, totalWin: 0, totalSpins: FREE_SPINS_BASE, plan: heldPlan ?? planFreeRound(config, paytable) };
    }
  }

  const stakedAmount = actuallyFreeSpin ? 0 : bet;
  const balance = Math.round((currentBalance - stakedAmount + evaluation.finalWin) * 100) / 100;

  return {
    reels,
    evaluation,
    winAmount: evaluation.finalWin,
    freeSpinsAwarded,
    retriggered,
    freeSpinRoundResult,
    balance,
    meta: { forced: false },
    rewardId,
  };
}

export async function getRubberDuckConfig(): Promise<RubberDuckConfigResponse> {
  const config = getRubberDuckRtpConfig();

  const paytable: PayoutRow[] = REFERENCE_PAYTABLE.map((row) => {
    const tier = config.tiers.find((t) => t.key === row.symbol);
    return { symbol: row.symbol, payout: tier?.payoutMultiplier ?? row.payout };
  });
  // The reel builds its own cosmetic scrolling filler client-side, so it needs these weights to
  // replicate the same symbol distribution the admin configured — the landed reels themselves
  // always come from spinRequest's own result, this is filler only.
  const symbolWeights = Object.fromEntries(config.tiers.map((t) => [t.key, t.frequencyPercent]));

  return {
    meta: {
      id: "rubber-duck",
      name: "Rubber Duck",
      description: "Single-line 5-reel bath-time slot — every symbol pays for itself, no matching needed",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    betLevels: BET_LEVELS,
    minBet: BET_LEVELS[0],
    maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    paytable,
    symbolWeights,
    freeSpins: {
      triggerCount: FREE_SPIN_TRIGGER_COUNT,
      base: FREE_SPINS_BASE,
      retrigger: FREE_SPINS_RETRIGGER,
      winMultiplier: FREE_SPIN_WIN_MULTIPLIER,
    },
  };
}

/** Fire-and-forget: records a spin that already happened (locally) into the backend's
 * SpinHistory, purely for admin record-keeping — see the module doc comment above. */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  reelSymbols: RubberDuckSymbol[][];
  balanceAfter: number;
  /** A Player Reward round's free spin. */
  rewardId?: string | null;
}): Promise<void> {
  // No Big/Mega/Jackpot celebration tiers in this game — always logged as a plain win.
  await apiClient.post("/api/games/rubber-duck/spin-log", { ...params, tier: null });
}
