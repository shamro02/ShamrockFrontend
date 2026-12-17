/**
 * Zeus vs Hades: every round is decided and paid on the server (backEnd src/games/ZeusVsHades/engine.ts,
 * a copy of engine.ts — the same code the RTP simulator in scripts/zeusVsHades-sim.ts measures); the
 * browser plays it back.
 *
 * Amounts: the engine works in coins, with one bet = 10 coins. This module converts to money
 * with coinValue = bet / 10.
 *
 * RTP: the engine's TUNING dials and the buy-feature prices can be overridden from the admin page
 * (admin/AdminZeusVsHadesRtpPage.tsx), which saves them to localStorage. Every round and every
 * price lookup re-reads that, so a saved change takes effect on the next spin.
 */
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../shared/rtpRules";
import {
  COINS_PER_BET,
  SPECIAL_BET_COINS,
  type BuyBand,
  type BuyOption,
  type SpecialBet,
  type Profile,
  type RoundResult,
} from "./engine";
import { applyBuyBands, applyMinRange, applyTuning, readTuning, type ZeusMeasured, type ZeusTuning } from "./rtpSolver";
import type { MinRange } from "../shared/bonusRoundMinimum";
import { roundPlayer, type ServerSpin } from "../shared/serverPlay";

// Zeus vs Hades only (agreed 2026-12-09): 0.50 up to 10.
export const BET_LEVELS = [0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10];
/** Opens at 2.00 (as before). */
export const DEFAULT_BET_INDEX = 4;

export interface PlayedRound {
  result: RoundResult;
  bet: number;
  coinValue: number;
  cost: number;
  win: number;
  /** The balance after the round, as the server paid it. */
  balance: number;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export function coinValueFor(bet: number): number {
  return bet / COINS_PER_BET;
}

/** What one spin costs at this bet with a special bet active. */
export function spinCost(bet: number, special: SpecialBet): number {
  return round2(coinValueFor(bet) * SPECIAL_BET_COINS[special]);
}

/** Buy-feature price in x total bet, as set on the admin page. */
export function buyCostX(profile: Profile, option: BuyOption): number {
  return getZeusRtpConfig().tuning.buyCostX[profile][option];
}

export function buyCost(bet: number, profile: Profile, option: BuyOption): number {
  return round2(bet * buyCostX(profile, option));
}

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ------------

export interface ZeusRtpConfig {
  /** Which default paytable the config's pays were made from (see PAYS_VERSION); missing = 1. */
  paysVersion?: number;
  targetRtpPercent: number;
  tuning: ZeusTuning;
  /** RTP per mode as measured for `tuning`, or null if the dials changed since. */
  measured: ZeusMeasured | null;
  /** Free spins won in normal play pay at least a random min-max x of the bet (lower amounts
   * more often), like every other game. Missing = the default 4x-10x. */
  freeSpinMinRange?: MinRange;
  /** Bought standard free spins: payback bands (x of the price) and their weights. Missing = the
   * default, which always returns at least 75% of the price. */
  buyBands?: BuyBand[];
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-zeusvshades-rtp-config";
export const DEFAULT_ZEUS_TARGET_RTP_PERCENT = DEFAULT_SLOT_TARGET_RTP_PERCENT;
/** The dials and prices engine.ts ships with, captured before any saved config is applied. */
const DEFAULT_TUNING = readTuning();
/** Version of engine.ts's DEFAULT_PAYTABLE. A saved config (localStorage / the server) from an older
 * version gets the current pays on load (its other settings kept), so the change reaches every
 * player and the admin page without anyone having to re-save. 2 = the original pays restored;
 * 3 = every symbol its own pays, smallest 0.15x the bet. */
const PAYS_VERSION = 3;

/** Puts a config's tuning and free spins minimum range into the engine. */
function applyConfig(config: ZeusRtpConfig): void {
  applyTuning(config.tuning);
  applyMinRange(config.freeSpinMinRange);
  applyBuyBands(config.buyBands);
}

export function getZeusDefaultConfig(): ZeusRtpConfig {
  return {
    paysVersion: PAYS_VERSION,
    targetRtpPercent: DEFAULT_ZEUS_TARGET_RTP_PERCENT,
    tuning: JSON.parse(JSON.stringify(DEFAULT_TUNING)) as ZeusTuning,
    measured: null,
  };
}

/** True if `value` has every numeric field `shape` has (extra fields are ignored), all finite
 * and not negative. */
function matchesShape(shape: unknown, value: unknown): boolean {
  if (typeof shape === "number") return typeof value === "number" && Number.isFinite(value) && value >= 0;
  if (!shape || typeof shape !== "object") return true;
  if (!value || typeof value !== "object") return false;
  return Object.entries(shape).every(([k, v]) => matchesShape(v, (value as Record<string, unknown>)[k]));
}

function isValidConfig(value: unknown): value is ZeusRtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (typeof v.targetRtpPercent !== "number" || !matchesShape(DEFAULT_TUNING, v.tuning)) return false;
  const t = v.tuning as ZeusTuning;
  const dials = [t.base, t.super1, t.super2, t.freeSpins.olympus, t.freeSpins.hades].flatMap((o) => Object.values(o));
  const prices = [t.specialBetX, t.buyCostX.olympus, t.buyCostX.hades].flatMap((o) => Object.values(o));
  // A max win below 10x the dearest price would leave that feature unable to pay its RTP.
  const maxWinOk = t.maxWinX >= Math.max(...prices) * 10;
  return dials.every((d) => d <= 1) && prices.every((p) => p > 0) && t.freeSpinsAwarded >= 1 && t.maxWinX > 0 && maxWinOk;
}

/** Reads the admin's saved RTP config from localStorage — falls back to the default if nothing's
 * been saved yet, the stored value is malformed, or localStorage is unavailable. */
export function getZeusRtpConfig(): ZeusRtpConfig {
  try {
    const raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
    if (raw === null) return getZeusDefaultConfig();
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidConfig(parsed) || !isTargetRtpInBand(parsed.targetRtpPercent)) return getZeusDefaultConfig();
    if (parsed.paysVersion !== PAYS_VERSION) {
      // saved with older pays: switch to the current ones (the RTP measured for them no longer holds)
      const tuning = { ...parsed.tuning, paysX: JSON.parse(JSON.stringify(DEFAULT_TUNING.paysX)) as ZeusTuning["paysX"] };
      return { ...parsed, paysVersion: PAYS_VERSION, tuning, measured: null };
    }
    return parsed;
  } catch {
    return getZeusDefaultConfig();
  }
}

/** Persists a new RTP config — takes effect on the next spin. Silently no-ops if localStorage
 * isn't available. */
export function setZeusRtpConfig(config: ZeusRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify({ ...config, paysVersion: PAYS_VERSION }));
  } catch {
    // localStorage unavailable — nothing to persist to.
  }
}

/** Fetches the admin-saved config from the server into localStorage (see
 * shared/serverRtpConfig.ts) — called while the game loads — and puts its tuning into the engine. */
export async function syncZeusRtpConfigFromServer(): Promise<boolean> {
  const stored = await syncRtpConfigFromServer("zeus-vs-hades", RTP_CONFIG_STORAGE_KEY);
  if (stored) applyConfig(getZeusRtpConfig());
  return stored;
}

/** Admin page: saves the config to the server — every player's game loads it from there. */
export function saveZeusRtpConfigToServer(config: ZeusRtpConfig): Promise<void> {
  return saveRtpConfigToServer("zeus-vs-hades", { ...config, paysVersion: PAYS_VERSION });
}

// The game's labels (free spins count, max win, special-bet prices) read the engine's live
// values, so apply the saved config as soon as the game loads, not only on the first spin.
applyConfig(getZeusRtpConfig());

const rounds = roundPlayer<PlayedRound & ServerSpin>("zeus-vs-hades");

/** A spin (special bets included), decided and paid on the server — its free spins too. The price on the
 * player's screen goes with it: the server refuses the spin if the admin changed it since. */
export function playSpin(bet: number, profile: Profile, special: SpecialBet): Promise<PlayedRound> {
  return rounds.paid(bet, { profile, special, cost: spinCost(bet, special) });
}






/** Bought free spins, decided and paid on the server. */
export function playBuy(bet: number, profile: Profile, option: BuyOption): Promise<PlayedRound> {
  return rounds.paid(bet, { profile, buy: option, cost: buyCost(bet, profile, option) });
}


