import { apiClient, getToken, resolveApiBaseUrl } from "../../api/client";

const BASE = "/api/games/tiger-strike";

export interface TigerStrikeConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  betLevels: number[];
  maxHitsPerBatch: number;
  sessionTimeoutMs: number;
  species: { id: string; name: string; multiplier: number }[];
}

export interface TigerStrikeSessionSummary {
  sessionId: string;
  status: "active" | "closed";
  closeReason: "exit" | "idle" | "timeout" | "replaced" | null;
  startBalance: number;
  endBalance: number | null;
  hits: number;
  kills: number;
  wagered: number;
  won: number;
  startedAt: string;
  endedAt: string | null;
}

export interface TigerStrikeHitInput {
  speciesId: string;
  betAmount: number;
}

/** Per hit, same order as sent. `rejected` = not charged (the balance couldn't cover it). */
export type TigerStrikeHitResult = { killed: boolean; winAmount: number } | { rejected: true };

export interface TigerStrikeBatchResponse {
  results: TigerStrikeHitResult[];
  balance: number;
}

export async function getTigerStrikeConfig(): Promise<TigerStrikeConfigResponse> {
  const { data } = await apiClient.get<TigerStrikeConfigResponse>(`${BASE}/config`);
  return data;
}

export async function startTigerStrikeSession(): Promise<TigerStrikeSessionSummary & { balance: number }> {
  const { data } = await apiClient.post(`${BASE}/session/start`);
  return data;
}

/** Sends a batch of hits (empty = heartbeat). The server rolls every kill. */
export async function sendTigerStrikeHits(sessionId: string, hits: TigerStrikeHitInput[]): Promise<TigerStrikeBatchResponse> {
  const { data } = await apiClient.post<TigerStrikeBatchResponse>(`${BASE}/session/${sessionId}/hits`, { hits });
  return data;
}

export async function endTigerStrikeSession(sessionId: string, reason: "exit" | "idle"): Promise<TigerStrikeSessionSummary> {
  const { data } = await apiClient.post<TigerStrikeSessionSummary>(`${BASE}/session/${sessionId}/end`, { reason });
  return data;
}

/** For when the page itself is going away (tab closed/reloaded): `keepalive` lets the request
 * finish after the page unloads, which a normal axios call can't. Best effort — if it never
 * arrives, the server closes the session itself after its timeout. */
export function endTigerStrikeSessionOnUnload(sessionId: string): void {
  const token = getToken();
  fetch(`${resolveApiBaseUrl()}${BASE}/session/${sessionId}/end`, {
    method: "POST",
    keepalive: true,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ reason: "exit" }),
  }).catch(() => {});
}
