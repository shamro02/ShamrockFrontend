import { useEffect, useRef, useState } from "react";
import { adminApi, SpinEntry } from "./adminApi";
import { useLiveConnected, useLiveEvent, useOfflinePoll } from "./liveEvents";

export interface LiveSpinEvent {
  userId: string;
  username: string;
  gameId: string;
  bet: number;
  winAmount: number;
  tier: string | null;
  forced: boolean;
  balanceAfter: number;
  createdAt: string;
}

export interface LiveSpinFilter {
  username?: string;
  gameId?: string;
}

const MAX_ENTRIES = 300;
const SEARCH_DEBOUNCE_MS = 300;

function toLiveEvent(s: SpinEntry): LiveSpinEvent {
  return {
    userId: typeof s.userId === "string" ? s.userId : s.userId._id,
    username: typeof s.userId === "string" ? "" : s.userId.username,
    gameId: s.gameId,
    bet: s.betAmount,
    winAmount: s.winAmount,
    tier: s.tier,
    forced: s.forced,
    balanceAfter: s.balanceAfter,
    createdAt: s.createdAt,
  };
}

function matchesFilter(s: LiveSpinEvent, filter: LiveSpinFilter): boolean {
  if (filter.gameId && filter.gameId !== "all" && s.gameId !== filter.gameId) return false;
  if (filter.username && !s.username.toLowerCase().includes(filter.username.toLowerCase())) return false;
  return true;
}

/**
 * Loads spins matching `filter` from the server (so search/game filters see the full history,
 * not just whatever happens to still be in the live rolling window), then keeps the list live
 * via SSE — new spins are appended only if they match the current filter.
 */
export function useLiveSpinFeed(filter: LiveSpinFilter = {}) {
  const [spins, setSpins] = useState<LiveSpinEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const filterRef = useRef(filter);
  filterRef.current = filter;

  // Server-side search/filter — debounced so fast typing doesn't spam requests.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const handle = setTimeout(() => {
      adminApi
        .recentSpins({
          username: filter.username || undefined,
          gameId: filter.gameId && filter.gameId !== "all" ? filter.gameId : undefined,
          limit: MAX_ENTRIES,
        })
        .then((initial) => {
          if (cancelled) return;
          setSpins(initial.map(toLiveEvent));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, filter.username ? SEARCH_DEBOUNCE_MS : 0);

    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter.username, filter.gameId]);

  // New spins arrive over the dashboard's shared live connection (liveEvents.tsx — it reconnects by
  // itself); each one is added on top if it matches the current filter.
  const connected = useLiveConnected();
  useLiveEvent((event) => {
    if (event.type !== "spin") return;
    const payload = event.data as LiveSpinEvent;
    if (!matchesFilter(payload, filterRef.current)) return;
    setSpins((prev) => [payload, ...prev].slice(0, MAX_ENTRIES));
  });
  // no live stream right now → quietly re-load the list every few seconds instead
  useOfflinePoll(() => {
    const f = filterRef.current;
    adminApi
      .recentSpins({
        username: f.username || undefined,
        gameId: f.gameId && f.gameId !== "all" ? f.gameId : undefined,
        limit: MAX_ENTRIES,
      })
      .then((latest) => setSpins(latest.map(toLiveEvent)))
      .catch(() => {});
  });

  return { spins, connected, loading };
}
