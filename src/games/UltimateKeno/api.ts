/**
 * Ultimate Keno: every round is decided and paid on the server (backEnd
 * src/games/UltimateKeno), which also keeps the bonuses waiting on the player's cards. The game in
 * client/ (delivered as its own project) only shows the answer. It counts in cents; the server in dollars.
 */
import { apiClient } from "../../api/client";
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { roundPlayer, type ServerSpin } from "../shared/serverPlay";
import type { CardBonus, ProfileId, RoundRequest, RoundResult } from "./client/index.js";
import { ultimateKenoMeta } from "./meta";

const GAME_ID = ultimateKenoMeta.slug;
const RTP_CONFIG_STORAGE_KEY = "texas-slots-ultimatekeno-rtp-config";
const TABLE_STORAGE_KEY = "texas-slots-ultimatekeno-cards";

export const toCents = (dollars: number) => Math.round(dollars * 100);

// --- Settings (the server reads them the same way: backEnd math.ts → playConfig) ---------------------

/** The RTPs the game has a ready-made pay table for. */
export const RTP_CHOICES = [85, 90, 92, 95] as const;
export const DEFAULT_TARGET_RTP_PERCENT = 85;

export interface UltimateKenoConfig {
  targetRtpPercent: number;
  /** Bet per card, in dollars. */
  betLevels: number[];
}

export const profileOf = (config: UltimateKenoConfig): ProfileId => `rtp${config.targetRtpPercent}` as ProfileId;

export const getUltimateKenoDefaultConfig = (): UltimateKenoConfig => ({
  targetRtpPercent: DEFAULT_TARGET_RTP_PERCENT,
  betLevels: [0.1, 0.2, 0.5, 1, 2, 5],
});

/** Pays go in tenths of the bet, so bets go in steps of $0.10: every win is then paid exactly. */
export const isBetLevel = (b: unknown): b is number => typeof b === "number" && b > 0 && Math.abs(b * 10 - Math.round(b * 10)) < 1e-6;

export function getUltimateKenoConfig(): UltimateKenoConfig {
  const config = getUltimateKenoDefaultConfig();
  try {
    const saved = JSON.parse(localStorage.getItem(RTP_CONFIG_STORAGE_KEY) ?? "null") as Partial<UltimateKenoConfig> | null;
    if (RTP_CHOICES.some((r) => r === saved?.targetRtpPercent)) config.targetRtpPercent = saved!.targetRtpPercent!;
    if (Array.isArray(saved?.betLevels) && saved.betLevels.length > 0 && saved.betLevels.every(isBetLevel)) config.betLevels = saved.betLevels;
  } catch {
    /* nothing saved, or storage unavailable: the defaults */
  }
  return config;
}

export const syncUltimateKenoConfigFromServer = () => syncRtpConfigFromServer(GAME_ID, RTP_CONFIG_STORAGE_KEY);
export const saveUltimateKenoConfigToServer = (config: UltimateKenoConfig) => saveRtpConfigToServer(GAME_ID, config);

// --- Playing -----------------------------------------------------------------------------------------

/** The bonuses the server holds for the player's cards. If it can't be asked, the game opens without
 * showing them; they still count when the next round is played. */
export async function getWaitingBonuses(): Promise<(CardBonus | null)[]> {
  try {
    const { data } = await apiClient.get<{ bonuses: (CardBonus | null)[] | null }>(`/api/games/${GAME_ID}/bonuses`, { timeout: 5000 });
    return data.bonuses ?? [];
  } catch {
    return [];
  }
}

const player = roundPlayer<RoundResult & ServerSpin>(GAME_ID);

/** Plays one round. `balance` in the answer is in dollars. Throws a user-facing Error. */
export function playUltimateKeno(request: RoundRequest): Promise<RoundResult & { balance: number }> {
  return player.paid(request.betPerCard / 100, { cards: request.cards, cost: request.totalBet / 100 });
}

// --- The player's cards, kept for their next visit (a waiting bonus needs the same bet and picks) -------

export interface SavedTable {
  cards: number[][];
  /** Cents. */
  bet: number;
}

export function saveTable(request: RoundRequest): void {
  try {
    const table: SavedTable = { cards: request.cards.map((c) => c?.numbers ?? []), bet: request.betPerCard };
    localStorage.setItem(TABLE_STORAGE_KEY, JSON.stringify(table));
  } catch {
    /* storage unavailable: the cards just start empty next time */
  }
}

export function loadTable(): SavedTable | null {
  try {
    const t = JSON.parse(localStorage.getItem(TABLE_STORAGE_KEY) ?? "null") as SavedTable | null;
    const cardOk = (c: unknown) =>
      Array.isArray(c) && c.length <= 10 && new Set(c).size === c.length && c.every((n) => Number.isInteger(n) && n >= 1 && n <= 80);
    return t && Array.isArray(t.cards) && t.cards.length === 4 && t.cards.every(cardOk) ? t : null;
  } catch {
    return null;
  }
}
