import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { adminApi, FeedEntry } from "./adminApi";
import { useLiveConnected, useLiveEvent, useOfflinePoll } from "./liveEvents";

/** One Live Feed row: a spin, a Tiger Strike visit (one row per visit, its running totals) or a
 * jackpot payout. */
export interface LiveSpinEvent {
  /** Stable row id: a Tiger Strike visit keeps the same id while its totals grow. */
  id: string;
  userId: string;
  username: string;
  /** The player's full name (null when not set). */
  fullName: string | null;
  /** Live rows only: the player's Vendor (null = none) — for the Super Admin's Vendor filter. */
  vendorId?: string | null;
  gameId: string;
  bet: number;
  winAmount: number;
  tier: string | null;
  balanceAfter: number | null;
  createdAt: string;
  kind: "spin" | "tiger-strike" | "jackpot";
  rewardId: string | null;
  sessionId?: string;
  shots?: number;
  active?: boolean;
  jackpotLabel?: string;
  /** The player's Vendor (its username; null = no Vendor). */
  vendor?: string | null;
}

/** The player's balance just before this row: before the spin (a Tiger Strike visit: when it started; a
 * jackpot payout: not known). */
export function balanceBefore(s: LiveSpinEvent): number | null {
  if (s.balanceAfter === null || s.kind === "jackpot") return null;
  return Math.round((s.balanceAfter - s.winAmount + s.bet) * 100) / 100;
}

export interface LiveSpinFilter {
  username?: string;
  /** Super Admin: a Vendor's id, "none" (players without a Vendor), or "" / "all" for everyone. */
  vendorId?: string;
  gameId?: string;
  /** "YYYY-MM-DD" (the admin's local day) or "". */
  from?: string;
  to?: string;
}

const PAGE = 300;
/** The most spins kept in the list (older ones are dropped). */
export const MAX_ENTRIES = 3000;
const SEARCH_DEBOUNCE_MS = 300;

function toLiveEvent(s: FeedEntry): LiveSpinEvent {
  const user = s.userId && typeof s.userId === "object" ? s.userId : null;
  return {
    id: s._id,
    userId: user ? user._id : String(s.userId ?? ""),
    username: user?.username ?? "",
    fullName: user?.fullName ?? null,
    gameId: s.gameId,
    bet: s.betAmount,
    winAmount: s.winAmount,
    tier: s.tier,
    balanceAfter: s.balanceAfter,
    createdAt: s.createdAt,
    kind: s.kind ?? "spin",
    rewardId: s.rewardId ?? null,
    sessionId: s.sessionId,
    shots: s.shots,
    active: s.active,
    jackpotLabel: s.jackpotLabel,
    vendor: s.vendor ?? null,
    vendorId: s.vendorId ?? null,
  };
}

/** Local day → ISO bounds (start of `from`, end of `to`). */
const dayStart = (d?: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const dayEnd = (d?: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : undefined);

function matchesFilter(s: LiveSpinEvent, filter: LiveSpinFilter): boolean {
  if (filter.gameId && filter.gameId !== "all" && s.gameId !== filter.gameId) return false;
  if (filter.vendorId && filter.vendorId !== "all") {
    const want = filter.vendorId === "none" ? null : filter.vendorId;
    if ((s.vendorId ?? null) !== want) return false;
  }
  // the search matches the username or the full name (same as the server)
  if (filter.username) {
    const q = filter.username.trim().toLowerCase();
    if (!s.username.toLowerCase().includes(q) && !(s.fullName ?? "").toLowerCase().includes(q)) return false;
  }
  const t = new Date(s.createdAt).getTime();
  if (filter.from && t < new Date(dayStart(filter.from)!).getTime()) return false;
  if (filter.to && t > new Date(dayEnd(filter.to)!).getTime()) return false;
  return true;
}

/** Newest first; a row with an id already in the list replaces it (a Tiger Strike visit's new totals). */
function merge(list: LiveSpinEvent[], rows: LiveSpinEvent[]): LiveSpinEvent[] {
  const byId = new Map(list.map((r) => [r.id, r]));
  for (const r of rows) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, MAX_ENTRIES);
}

let liveSeq = 0;

/**
 * Loads rows matching `filter` from the server (so search / game / date filters see the full
 * history, not just the live window), then keeps the list live — new rows are added in time order
 * if they match the filter, and a Tiger Strike visit's row is updated in place. `loadMore` fetches the next
 * older page.
 */
export function useLiveSpinFeed(filter: LiveSpinFilter = {}) {
  const [spins, setSpins] = useState<LiveSpinEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const { user } = useAuth();
  const meRef = useRef(user);
  meRef.current = user;

  const query = useCallback(
    (before?: string) => ({
      username: filter.username || undefined,
      vendorId: filter.vendorId && filter.vendorId !== "all" ? filter.vendorId : undefined,
      gameId: filter.gameId && filter.gameId !== "all" ? filter.gameId : undefined,
      from: dayStart(filter.from),
      to: dayEnd(filter.to),
      before,
      limit: PAGE,
    }),
    [filter.username, filter.vendorId, filter.gameId, filter.from, filter.to]
  );

  // Server-side search/filter — debounced so fast typing doesn't spam requests.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const handle = setTimeout(() => {
      adminApi
        .recentSpins(query())
        .then((page) => {
          if (cancelled) return;
          setSpins(merge([], page.spins.map(toLiveEvent)));
          setHasMore(page.hasMore);
        })
        .catch(() => {
          if (!cancelled) setHasMore(false);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, filter.username ? SEARCH_DEBOUNCE_MS : 0);

    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, filter.username]);

  /** The next older page (rows before the oldest one shown). */
  const loadMore = useCallback(() => {
    const oldest = spins[spins.length - 1];
    if (!oldest || loadingMore) return;
    setLoadingMore(true);
    adminApi
      .recentSpins(query(oldest.createdAt))
      .then((page) => {
        setSpins((prev) => merge(prev, page.spins.map(toLiveEvent)));
        setHasMore(page.hasMore);
      })
      .catch(() => {})
      .finally(() => setLoadingMore(false));
  }, [spins, loadingMore, query]);

  // New rows arrive over the dashboard's shared live connection (liveEvents.tsx — it reconnects by
  // itself); each one is added in time order if it matches the current filter.
  const connected = useLiveConnected();
  useLiveEvent((event) => {
    if (event.type !== "spin") return;
    const p = event.data;
    const kind = p.kind ?? "spin";
    const row: LiveSpinEvent = {
      userId: p.userId,
      username: p.username,
      fullName: p.fullName ?? null,
      vendorId: p.vendorId ?? null,
      gameId: p.gameId,
      bet: p.bet,
      winAmount: p.winAmount,
      tier: p.tier,
      balanceAfter: p.balanceAfter,
      createdAt: p.createdAt,
      sessionId: p.sessionId,
      shots: p.shots,
      jackpotLabel: p.jackpotLabel,
      vendor: p.vendor ?? null,
      kind,
      rewardId: p.rewardId ?? null,
      // A Tiger Strike visit keeps one row (same id as its history row); everything else is a new row.
      id: kind === "tiger-strike" && p.sessionId ? `tiger-strike-${p.sessionId}` : `live-${Date.now()}-${liveSeq++}`,
      active: kind === "tiger-strike" ? true : undefined,
    };
    // A Vendor's feed: its own players only (the server already sends only those — a second guard)
    const me = meRef.current;
    if (me?.role === "vendor" && p.vendorId !== undefined && p.vendorId !== me.id) return;
    if (!matchesFilter(row, filterRef.current)) return;
    setSpins((prev) => merge(prev, [row]));
  });
  // no live stream right now → quietly re-load the list every few seconds instead
  // (the newest page, same filters as the feed; merged in so older pages already loaded stay)
  useOfflinePoll(() => {
    adminApi
      .recentSpins(query())
      .then((page) => setSpins((prev) => merge(prev, page.spins.map(toLiveEvent))))
      .catch(() => {});
  });

  return { spins, connected, loading, loadingMore, hasMore, loadMore };
}
