import type { UserRole } from "../api/authApi";

/**
 * The player's last activity, shared by every tab of this site (localStorage) — see IdleLogout.tsx.
 *
 * Activity = a tap, click, key, mouse move, scroll or swipe, and any action the page sends to the
 * server (a spin — autoplay included —, a bet, collecting a bonus…), but not the page's automatic
 * background requests. Kept separate from the React component so the API client can report actions.
 */

/** Minutes without activity before each role is logged out. Keep the same as the server's:
 * backEnd src/services/playerIdle.ts. */
export const IDLE_LIMIT_MINUTES: Record<UserRole, number> = {
  user: 15,
  admin: 30,
  distributor: 30,
  sub_distributor: 30,
  vendor: 60,
};
/** the "Are you still there?" warning shows this long before that */
export const WARNING_MS = 30_000;

const LAST_KEY = "texas-slots-last-activity";
/** written by the tab that logs out — the other tabs log out too */
export const LOGOUT_KEY = "texas-slots-idle-logout";
/** don't write the shared time more often than this (mouse moves fire constantly) */
const WRITE_EVERY_MS = 5_000;

let last = readStored() ?? Date.now();
let lastWritten = 0;
const listeners = new Set<() => void>();

function readStored(): number | null {
  try {
    const v = Number(localStorage.getItem(LAST_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/** When this player (in any tab) last did something. */
export function lastActivity(): number {
  const stored = readStored();
  if (stored && stored > last) last = stored;
  return last;
}

/** The saved time from before this page was opened — null if none (first visit). */
export function storedLastActivity(): number | null {
  return readStored();
}

/** Record activity now. */
export function markActivity(): void {
  const now = Date.now();
  last = now;
  if (now - lastWritten >= WRITE_EVERY_MS) {
    lastWritten = now;
    try {
      localStorage.setItem(LAST_KEY, String(now));
    } catch {
      /* private mode etc. — this tab still tracks it in memory */
    }
  }
  listeners.forEach((l) => l());
}

/** Forget the saved time (after logging out, so the next login starts fresh). */
export function resetActivity(): void {
  last = Date.now();
  lastWritten = 0;
  try {
    localStorage.removeItem(LAST_KEY);
  } catch {
    /* ignore */
  }
}

export function onActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Does this API request count as the player doing something? Any action they send (not a plain
 * read), except the automatic ones: the in-game heartbeat, the activity signal itself, and
 * marking announcements read.
 */
export function requestIsActivity(method: string | undefined, url: string | undefined): boolean {
  const m = (method ?? "get").toLowerCase();
  if (m === "get" || m === "head" || m === "options") return false;
  return !/\/api\/users\/(in-game|activity)(\/|$|\?)/.test(url ?? "");
}

/** Event the API client fires when the server says the login was idle too long. */
export const IDLE_TIMEOUT_EVENT = "texas-slots:idle-timeout";

/** Event the API client fires when the server says this account logged in on another device /
 * browser, which replaced this login (backEnd middleware/requireAuth.ts — SESSION_REPLACED). */
export const SESSION_REPLACED_EVENT = "texas-slots:session-replaced";

/** The server answered "under maintenance" (503, code MAINTENANCE): MaintenanceGate re-checks at once. */
export const MAINTENANCE_EVENT = "texas-slots:maintenance";
