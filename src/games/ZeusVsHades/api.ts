/**
 * Zeus vs Hades runs fully client-side, like Buffalo777: every round is resolved locally by
 * engine.ts (the same code the RTP simulator in scripts/zeusVsHades-sim.ts measures) and the
 * balance is updated through AuthContext. There's no backend route for this game.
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
import { apiClient } from "../../api/client";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { claimPlayerReward, rewardWaiting } from "../shared/playerReward";
import {
  COINS_PER_BET,
  playBuyRound,
  playFreeSpins,
  playRound,
  SPECIAL_BET_COINS,
  triggerSpin,
  type BuyBand,
  type FreeSpinsRound,
  type BuyOption,
  type SpecialBet,
  type Profile,
  type RoundResult,
} from "./engine";
import { applyBuyBands, applyMinRange, applyTuning, readTuning, type ZeusMeasured, type ZeusTuning } from "./rtpSolver";
import type { MinRange } from "../shared/bonusRoundMinimum";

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
  /** A Player Reward round (sent with the spin log). */
  rewardId?: string | null;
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

export function playSpin(bet: number, profile: Profile, special: SpecialBet): PlayedRound {
  applyConfig(getZeusRtpConfig());
  const result = playRound(profile, special);
  const coinValue = coinValueFor(bet);
  return { result, bet, coinValue, cost: spinCost(bet, special), win: round2(result.coins * coinValue) };
}

// --- Player Rewards ---------------------------------------------------------------------------

/** Real free spins rounds tried for a reward round. */
const REWARD_ROUND_TRIES = 2500;

/**
 * A Player Reward round: a trigger spin (3 Scatters, no win) and a real free spins round whose
 * wins add up to exactly the reward - the closest of many real rounds that doesn't go over, with
 * the small difference added to its biggest line win.
 */
function rewardRound(bet: number, profile: Profile, amount: number): RoundResult {
  const coinValue = coinValueFor(bet);
  const targetCoins = amount / coinValue;
  let best: FreeSpinsRound | null = null;
  for (let i = 0; i < REWARD_ROUND_TRIES; i++) {
    const fs = playFreeSpins(profile, "standard", 0, Math.random);
    if (fs.capped || fs.coins > targetCoins) continue;
    if (!best || fs.coins > best.coins) best = fs;
    if (best.coins === targetCoins) break;
  }
  const freeSpins: FreeSpinsRound = best ?? { spins: [], coins: 0, capped: false };
  if (!best) {
    // Nothing fit (a tiny reward): the round's losing spins, the reward on the last one.
    for (let i = 0; i < 200 && freeSpins.spins.length === 0; i++) {
      const fs = playFreeSpins(profile, "standard", 0, Math.random);
      if (fs.coins === 0) freeSpins.spins = fs.spins;
    }
  }
  // The rest of the reward (under one real round's step) rides on the round's biggest line win.
  const missing = targetCoins - freeSpins.coins;
  if (missing > 1e-9 && freeSpins.spins.length > 0) {
    let host = freeSpins.spins[freeSpins.spins.length - 1];
    let top: { coins: number } | null = null;
    for (const spin of freeSpins.spins) {
      for (const w of spin.lineWins) {
        if (!top || w.coins > top.coins) {
          top = w;
          host = spin;
        }
      }
    }
    if (top) top.coins += missing;
    host.coins += missing;
  }
  freeSpins.coins = targetCoins;
  return {
    profile,
    costCoins: SPECIAL_BET_COINS.none,
    base: triggerSpin(profile, Math.random),
    freeSpins,
    coins: targetCoins,
    capped: false,
  };
}

/** A normal spin - or, when a Player Reward is waiting, the round that pays it (claimed on the
 * server first). Only a normal bet (no special bet) starts a reward round. */
export async function playSpinOrReward(bet: number, profile: Profile, special: SpecialBet): Promise<PlayedRound> {
  const reward = special === "none" && rewardWaiting() ? await claimPlayerReward("zeus-vs-hades") : null;
  if (!reward) {
    // The Vendor's house hold (shared/houseHold.ts): a round (its free spins included) may never pay
    // more than the hold — one that would is played again.
    await ensureHold("zeus-vs-hades");
    return drawWithinHold("zeus-vs-hades", spinCost(bet, special), () => playSpin(bet, profile, special), (r) => r.win);
  }
  applyConfig(getZeusRtpConfig());
  const result = rewardRound(bet, profile, reward.amount);
  const coinValue = coinValueFor(bet);
  return { result, bet, coinValue, cost: spinCost(bet, special), win: round2(reward.amount), rewardId: reward.rewardId };
}

export async function playBuy(bet: number, profile: Profile, option: BuyOption): Promise<PlayedRound> {
  applyConfig(getZeusRtpConfig());
  const coinValue = coinValueFor(bet);
  const cost = buyCost(bet, profile, option);
  // The Vendor's house hold (shared/houseHold.ts): a bought round may never pay more than the hold.
  await ensureHold("zeus-vs-hades");
  return drawWithinHold(
    "zeus-vs-hades",
    cost,
    () => {
      const result = playBuyRound(profile, option);
      return { result, bet, coinValue, cost, win: round2(result.coins * coinValue) };
    },
    (r) => r.win
  );
}

/** Fire-and-forget: reports a round that was already decided in the browser to the backend's
 * spin-log, which records it and applies it (-cost +win) to the player's stored balance, so the
 * balance survives a refresh. Sent when the round starts — its whole outcome (free spins
 * included) is known then — so leaving mid-animation can't lose it. */
export async function logSpinResult(played: PlayedRound, balanceAfter: number): Promise<void> {
  const r = played.result;
  await apiClient.post("/api/games/zeus-vs-hades/spin-log", {
    betAmount: played.cost,
    winAmount: played.win,
    reelSymbols: [[r.profile, r.base ? "spin" : "buy", `${r.costCoins} coins`, r.freeSpins ? "free spins" : "no free spins"]],
    balanceAfter: Math.max(0, balanceAfter),
    tier: null,
    rewardId: played.rewardId ?? null,
  });
}
