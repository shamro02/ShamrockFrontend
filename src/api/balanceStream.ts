import { useEffect } from "react";
import { apiClient, resolveApiBaseUrl } from "./client";
import { getBalanceRequest } from "./userApi";
import { useAuth } from "../context/AuthContext";

/** How long to wait before reopening the stream after it drops. */
const RETRY_MS = 3_000;

/**
 * Keeps the signed-in player's balance live while the page that calls it is open (the home page):
 * the server pushes every balance change made outside a spin — a Vendor adding or redeeming balance,
 * an approved withdrawal, the daily bonus — over SSE (backEnd controllers/balanceStreamController.ts)
 * and the header updates at once. On every (re)connect the balance is fetched once too, so a change
 * made while the stream was down isn't missed. Games don't use it: they keep their own balance
 * while spins are in flight (and the dashboard can't change it while a player is in a game).
 */
export function usePlayerBalanceStream(): void {
  const { user, setBalance } = useAuth();
  const playerId = user?.role === "user" ? user.id : null;

  useEffect(() => {
    if (!playerId) return;
    let source: EventSource | null = null;
    let retryId: number | undefined;
    let stopped = false;

    const sync = () =>
      getBalanceRequest()
        .then((b) => !stopped && setBalance(b))
        .catch(() => {
          /* keep what's shown */
        });

    const open = async () => {
      if (stopped) return;
      try {
        // each connection needs a fresh single-use ticket, so the browser's own retry can't be used
        const { data } = await apiClient.get<{ ticket: string }>("/api/users/balance-stream-ticket");
        if (stopped) return;
        source = new EventSource(`${resolveApiBaseUrl()}/api/users/balance-stream?ticket=${encodeURIComponent(data.ticket)}`);
        source.onopen = () => void sync();
        source.addEventListener("balance", (e) => {
          try {
            const { newBalance } = JSON.parse((e as MessageEvent).data) as { newBalance: number };
            if (typeof newBalance === "number" && Number.isFinite(newBalance)) setBalance(newBalance);
          } catch {
            /* malformed frame — ignore */
          }
        });
        source.onerror = () => {
          source?.close();
          source = null;
          if (!stopped) retryId = window.setTimeout(open, RETRY_MS);
        };
      } catch {
        if (!stopped) retryId = window.setTimeout(open, RETRY_MS);
      }
    };
    void open();

    return () => {
      stopped = true;
      window.clearTimeout(retryId);
      source?.close();
    };
  }, [playerId, setBalance]);
}
