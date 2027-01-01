import { createContext, ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { adminApi } from "./adminApi";
import { resolveApiBaseUrl } from "../api/client";

/**
 * Live updates for the whole dashboard (Super Admin and Vendors): ONE connection to the server's
 * event stream (/api/admin/events — spins, balance changes, players going online / offline), shared
 * by every page. Pages subscribe with useLiveEvent / useLiveRefresh and update themselves, so the
 * dashboard follows what players do without reloading. A Vendor's stream only carries events about
 * its own players (the server filters it).
 *
 * The stream's tickets are single-use, so when the connection drops a fresh ticket and a new
 * connection are needed — connect() retries until it's back.
 */

export type LiveEventType = "spin" | "balance" | "presence" | "vendor" | "staffAccount" | "visit";

export interface LiveSpinPayload {
  userId: string;
  username: string;
  /** The player's full name (null when not set). */
  fullName?: string | null;
  /** The player's Vendor (null = none). */
  vendorId?: string | null;
  /** The Vendor's username (null = no Vendor). */
  vendor?: string | null;
  gameId: string;
  bet: number;
  winAmount: number;
  tier: string | null;
  forced: boolean;
  /** Null when not known (a jackpot payout). */
  balanceAfter: number | null;
  createdAt: string;
  /** spin (default) · tiger-strike = a Tiger Strike visit's running totals · jackpot = a jackpot payout. */
  kind?: "spin" | "tiger-strike" | "jackpot";
  /** A Player Reward's free spin. */
  rewardId?: string | null;
  sessionId?: string;
  shots?: number;
  jackpotLabel?: string;
}
export interface LiveBalancePayload {
  userId: string;
  previousBalance: number;
  newBalance: number;
  delta: number;
  createdAt: string;
}
export interface LivePresencePayload {
  userId: string;
  online: boolean;
  /** Sent when a player enters (game id) or leaves (null) a game. */
  inGame?: string | null;
}

/** A player entered a game (exitedAt null) or left it — the Live Feed's game visits. */
export interface LiveVisitPayload {
  id: string;
  userId: string;
  username?: string;
  fullName?: string | null;
  vendorId?: string | null;
  vendor?: string | null;
  gameId: string;
  enteredAt: string;
  exitedAt: string | null;
  exitReason: string | null;
}

/** A Vendor account changed (its password, or it was given a Vendor Reward) — the Super Admin's stream only; no secrets in it. */
export interface LiveVendorPayload {
  vendorId: string;
  change: "password" | "reward";
}

/** A distributor's / sub-distributor's / vendor's password changed or was saved (backEnd StaffAccountEvent)
 * — the Super Admin's stream and the stream of the account directly above it; no password in it. */
export interface LiveStaffAccountPayload {
  accountId: string;
  parentId: string | null;
  role: "distributor" | "sub_distributor" | "vendor";
  change: "password";
}

export type LiveEvent =
  | { type: "spin"; data: LiveSpinPayload }
  | { type: "balance"; data: LiveBalancePayload }
  | { type: "presence"; data: LivePresencePayload }
  | { type: "vendor"; data: LiveVendorPayload }
  | { type: "staffAccount"; data: LiveStaffAccountPayload }
  | { type: "visit"; data: LiveVisitPayload };

/**
 * An account's balance to give changed (backEnd StaffBalanceEvent) — the account's own and those of
 * the accounts directly under it (the Super Admin: all). Not part of LiveEvent: it's passed on as a
 * window event (STAFF_BALANCE_EVENT) so the balance pill outside this provider hears it too.
 */
export interface StaffBalancePayload {
  accountId: string;
  parentId: string | null;
  balance: number;
}
export const STAFF_BALANCE_EVENT = "staff-balance-live";

/** Calls `onChange` whenever an account's balance to give changes live. */
export function useStaffBalanceLive(onChange: (payload: StaffBalancePayload) => void): void {
  const ref = useRef(onChange);
  ref.current = onChange;
  useEffect(() => {
    const fn = (e: Event) => ref.current((e as CustomEvent<StaffBalancePayload>).detail);
    window.addEventListener(STAFF_BALANCE_EVENT, fn);
    return () => window.removeEventListener(STAFF_BALANCE_EVENT, fn);
  }, []);
}

/** The player events (most pages react only to these). */
const PLAYER_TYPES: LiveEventType[] = ["spin", "balance", "presence"];

type Listener = (event: LiveEvent) => void;

interface LiveEventsValue {
  connected: boolean;
  subscribe: (listener: Listener) => () => void;
}

const LiveEventsContext = createContext<LiveEventsValue>({ connected: false, subscribe: () => () => {} });

const RECONNECT_DELAY_MS = 2000;
const TYPES: LiveEventType[] = ["spin", "balance", "presence", "vendor", "staffAccount", "visit"];

export function LiveEventsProvider({ children }: { children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  const listeners = useRef(new Set<Listener>());

  useEffect(() => {
    let cancelled = false;
    let source: EventSource | null = null;
    let retry: number | null = null;

    const scheduleRetry = () => {
      if (!cancelled) retry = window.setTimeout(connect, RECONNECT_DELAY_MS);
    };

    function connect() {
      if (cancelled) return;
      adminApi
        .getSseTicket()
        .then((ticket) => {
          if (cancelled) return;
          source = new EventSource(`${resolveApiBaseUrl()}/api/admin/events?ticket=${encodeURIComponent(ticket)}`);
          source.onopen = () => setConnected(true);
          source.onerror = () => {
            setConnected(false);
            source?.close();
            source = null;
            scheduleRetry();
          };
          for (const type of TYPES) {
            source.addEventListener(type, (e) => {
              let data: unknown;
              try {
                data = JSON.parse((e as MessageEvent).data);
              } catch {
                return;
              }
              const event = { type, data } as LiveEvent;
              for (const fn of listeners.current) fn(event);
            });
          }
          source.addEventListener("staffBalance", (e) => {
            try {
              const detail = JSON.parse((e as MessageEvent).data) as StaffBalancePayload;
              window.dispatchEvent(new CustomEvent(STAFF_BALANCE_EVENT, { detail }));
            } catch {
              /* ignore a bad message */
            }
          });
        })
        .catch(scheduleRetry);
    }

    connect();
    return () => {
      cancelled = true;
      if (retry !== null) window.clearTimeout(retry);
      source?.close();
    };
  }, []);

  const value = useMemo<LiveEventsValue>(
    () => ({
      connected,
      subscribe: (listener) => {
        listeners.current.add(listener);
        return () => listeners.current.delete(listener);
      },
    }),
    [connected]
  );

  return <LiveEventsContext.Provider value={value}>{children}</LiveEventsContext.Provider>;
}

/**
 * Applies a live event to a list of players in place: a spin sets the balance after it (and the
 * player is online), a money change sets the new balance, presence sets online / offline.
 */
export function patchPlayers<T extends { _id: string; balance: number; online?: boolean; inGame?: string | null }>(list: T[], event: LiveEvent): T[] {
  if (event.type === "vendor" || event.type === "staffAccount" || event.type === "visit") return list; // not a balance / presence change
  let changed = false;
  const next = list.map((p) => {
    if (p._id !== event.data.userId) return p;
    changed = true;
    if (event.type === "spin") return { ...p, balance: event.data.balanceAfter, online: true };
    if (event.type === "balance") return { ...p, balance: event.data.newBalance };
    if (event.data.inGame !== undefined) return { ...p, online: true, inGame: event.data.inGame };
    // gone offline → out of any game too
    return { ...p, online: event.data.online, ...(event.data.online ? {} : { inGame: null }) };
  });
  return changed ? next : list;
}

/** Whether the live connection is up (for a "live" badge). */
export function useLiveConnected(): boolean {
  return useContext(LiveEventsContext).connected;
}

/** How often a page re-loads itself while the live stream is NOT connected. */
const OFFLINE_POLL_MS = 8000;

/**
 * Safety net: while the live stream isn't connected (still connecting, dropped, or blocked by a
 * proxy on the way), re-load the page's data every few seconds, so the dashboard keeps up anyway.
 * Stops by itself once the stream is connected (then the events do the work).
 */
export function useOfflinePoll(refresh: () => void, intervalMs = OFFLINE_POLL_MS): void {
  const connected = useLiveConnected();
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => {
    if (connected) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshRef.current();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [connected, intervalMs]);
}

/** Calls `handler` for every live event (always the latest handler — no need to memoise it). */
export function useLiveEvent(handler: (event: LiveEvent) => void): void {
  const { subscribe } = useContext(LiveEventsContext);
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe]);
}

/**
 * Re-loads a page's data when something happens. Many events close together (a busy minute of
 * spins) cause ONE reload after `delayMs` of quiet, at most every `delayMs`. `filter` limits which
 * events count (e.g. only this player's).
 */
export function useLiveRefresh(
  refresh: () => void,
  options: { delayMs?: number; types?: LiveEventType[]; filter?: (event: LiveEvent) => boolean } = {}
): void {
  const { delayMs = 800, types, filter } = options;
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const timer = useRef<number | null>(null);

  useLiveEvent((event) => {
    // no `types` given → the player events only (spins, money, presence)
    if (!(types ?? PLAYER_TYPES).includes(event.type)) return;
    if (filter && !filter(event)) return;
    if (timer.current !== null) return; // one reload is already coming
    timer.current = window.setTimeout(() => {
      timer.current = null;
      refreshRef.current();
    }, delayMs);
  });

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  // no live stream right now → keep the page fresh by re-loading it every few seconds
  useOfflinePoll(() => refreshRef.current());
}
