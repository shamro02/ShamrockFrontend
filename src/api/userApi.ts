import { apiClient } from "./client";

export async function getBalanceRequest() {
  const { data } = await apiClient.get<{ balance: number }>("/api/users/balance");
  return data.balance;
}

export async function claimDemoCreditsRequest() {
  const { data } = await apiClient.post<{ balance: number }>("/api/users/demo-credits");
  return data.balance;
}

export interface SpinHistoryEntry {
  _id: string;
  gameId: string;
  betAmount: number;
  winAmount: number;
  reelSymbols: string[][];
  balanceAfter: number;
  tier: string | null;
  createdAt: string;
}

export async function getSpinHistoryRequest() {
  const { data } = await apiClient.get<{ history: SpinHistoryEntry[] }>("/api/users/spin-history");
  return data.history;
}

export interface BalanceHistoryEntry {
  _id: string;
  previousBalance: number;
  newBalance: number;
  delta: number;
  createdAt: string;
}

export async function getBalanceHistoryRequest() {
  const { data } = await apiClient.get<{ history: BalanceHistoryEntry[] }>("/api/users/balance-history");
  return data.history;
}

export type DailyBonusKind = "prize" | "empty" | "retry";

export interface DailyBonusStatus {
  available: boolean;
  nextAvailableAt: string | null;
  /** When the player last collected / last opened a round, the wait between rounds, and how many
   * rounds they've finished. */
  lastClaimAt: string | null;
  lastOpenedAt: string | null;
  cooldownMs: number;
  claimCount: number;
  /** Boxes already opened in today's round (only "try again" ones — a finished round closes). */
  opened: { index: number; kind: DailyBonusKind; amount: number }[];
  /** A finished round waiting for COLLECT (nothing is paid until then). */
  pending: DailyBonusPending | null;
}

export interface DailyBonusPending {
  index: number;
  kind: DailyBonusKind;
  amount: number;
  board: { kind: DailyBonusKind; amount: number }[];
}

export interface DailyBonusPick {
  index: number;
  kind: DailyBonusKind;
  amount: number;
  done: boolean;
  /** When done: the whole board (the prize is paid on collect — see collectDailyBonusRequest). */
  board?: { kind: DailyBonusKind; amount: number }[];
}

export async function getDailyBonusRequest() {
  const { data } = await apiClient.get<DailyBonusStatus>("/api/users/daily-bonus");
  return data;
}

export async function pickDailyBonusBoxRequest(index: number) {
  const { data } = await apiClient.post<DailyBonusPick>("/api/users/daily-bonus/pick", { index });
  return data;
}

/** Pays the finished round's prize into the balance and starts the 24h wait. */
export async function collectDailyBonusRequest() {
  const { data } = await apiClient.post<{ amount: number; balance: number; nextAvailableAt: string | null; lastClaimAt: string }>(
    "/api/users/daily-bonus/collect"
  );
  return data;
}
