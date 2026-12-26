import { useEffect, useRef, useState } from "react";
import { adminApi, FeedVisitEntry } from "./adminApi";
import { useLiveEvent, useOfflinePoll } from "./liveEvents";
import { balanceBefore, type LiveSpinEvent, type LiveSpinFilter } from "./useLiveSpinFeed";

/**
 * The Live Feed's Status column and time-frame tabs.
 *
 * A "session" is one player's stay in one game:
 * - new data: a real visit (backEnd services/gameVisits.ts) — entered when the game page opened,
 *   exited when it closed, moved to another game, or stopped answering;
 * - older data (no visit saved): worked out from the spins — it starts at the first spin and ends at
 *   the last one before the player moves to another game or stops for SESSION_GAP_MS.
 *
 * Rows of a session, in a time-frame tab (W seconds):
 *   Started game  0s – 0s     the visit's start (old data: its first spin)
 *   Playing game  0s – 10s    the paid spins of each W-second window after the start
 *   Playing game  free spins  each run of free spins in a row: one row, however long it lasted
 *   Exited game   10s – 15s   the visit's end (old data: its last spin)
 * In the All tab every spin keeps its own row, with the same statuses.
 */

/** No spin for this long, or a spin in another game, ends a session worked out from the spins. */
export const SESSION_GAP_MS = 2 * 60_000;
/** A spin is saved a moment after it's played: this much slack around a visit's start and end. */
const VISIT_SLACK_MS = 10_000;

export type FeedStatus = "started" | "playing" | "exited" | "started-exited";

export interface FeedVisit {
  id: string;
  userId: string;
  username: string;
  fullName: string | null;
  vendorId?: string | null;
  vendor: string | null;
  gameId: string;
  enteredAt: string;
  exitedAt: string | null;
}

export interface FeedRow {
  key: string;
  /** spin = one spin (Tiger Strike / jackpot rows too) · enter / exit = a visit's start / end ·
   * window = the paid spins of one time window · free = a run of free spins. */
  type: "spin" | "enter" | "exit" | "window" | "free";
  status: FeedStatus | null;
  /** The row's time (newest first). */
  at: string;
  userId: string;
  username: string;
  fullName: string | null;
  vendor: string | null;
  vendorId: string | null;
  gameId: string;
  /** The spins inside a grouped row (window / exit / free), oldest first — shown when it's opened. */
  items?: LiveSpinEvent[];
  /** The single spin behind a "spin" row (its tags). */
  spin?: LiveSpinEvent;
  startBalance: number | null;
  bet: number | null;
  win: number | null;
  /** A Player Reward's win in it (shown purple). */
  rewardWin: boolean;
  tier: string | null;
  balanceAfter: number | null;
  /** window / free / started / exited rows: spins in it, and seconds from the session's start. */
  spins: number;
  span: string | null;
}

const ms = (iso: string) => new Date(iso).getTime();
const isFree = (s: LiveSpinEvent) => s.kind === "spin" && s.bet === 0 && !s.rewardId;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** 15 → "15s", 125 → "2m 05s". */
function secs(totalSeconds: number): string {
  const t = Math.max(0, Math.round(totalSeconds));
  if (t < 60) return `${t}s`;
  const m = Math.floor(t / 60);
  const s = t % 60;
  return `${m}m ${String(s).padStart(2, "0")}s`;
}
const spanOf = (a: number, b: number) => `${secs(a)} – ${secs(b)}`;

const TIER_RANK: Record<string, number> = { "BIG WIN": 1, "MEGA WIN": 2, JACKPOT: 3 };
function bestTier(list: LiveSpinEvent[]): string | null {
  let best: string | null = null;
  for (const s of list) if (s.tier && (TIER_RANK[s.tier] ?? 0) >= (best ? TIER_RANK[best] ?? 0 : 0)) best = s.tier;
  return best;
}

interface Session {
  userId: string;
  gameId: string;
  start: number;
  /** Null while it's still going. */
  end: number | null;
  /** A real visit (new data) or worked out from the spins (older data). */
  real: boolean;
  spins: LiveSpinEvent[];
  who: LiveSpinEvent | FeedVisit;
}

function whoOf(w: LiveSpinEvent | FeedVisit) {
  return { userId: w.userId, username: w.username, fullName: w.fullName, vendor: w.vendor ?? null, vendorId: w.vendorId ?? null, gameId: w.gameId };
}

/** Every player's sessions: real visits first, then the spins no visit covers, grouped by game / gap. */
function sessionsOf(spins: LiveSpinEvent[], visits: FeedVisit[], now: number): Session[] {
  const out: Session[] = [];
  const realByUser = new Map<string, Session[]>();
  for (const v of visits) {
    const s: Session = {
      userId: v.userId,
      gameId: v.gameId,
      start: ms(v.enteredAt),
      end: v.exitedAt ? ms(v.exitedAt) : null,
      real: true,
      spins: [],
      who: v,
    };
    out.push(s);
    const list = realByUser.get(v.userId) ?? [];
    list.push(s);
    realByUser.set(v.userId, list);
  }

  const playByUser = new Map<string, LiveSpinEvent[]>();
  for (const s of spins) {
    if (s.kind !== "spin") continue;
    const list = playByUser.get(s.userId) ?? [];
    list.push(s);
    playByUser.set(s.userId, list);
  }

  for (const [userId, list] of playByUser) {
    list.sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
    const real = realByUser.get(userId) ?? [];
    let guess: Session | null = null;
    for (const s of list) {
      const t = ms(s.createdAt);
      const visit = real.find((v) => v.gameId === s.gameId && t >= v.start - VISIT_SLACK_MS && t <= (v.end ?? Infinity) + VISIT_SLACK_MS);
      if (visit) {
        visit.spins.push(s);
        guess = null;
        continue;
      }
      const last = guess?.spins[guess.spins.length - 1];
      if (guess && last && guess.gameId === s.gameId && t - ms(last.createdAt) < SESSION_GAP_MS) {
        guess.spins.push(s);
        continue;
      }
      guess = { userId, gameId: s.gameId, start: t, end: null, real: false, spins: [s], who: s };
      out.push(guess);
    }
  }

  // a session worked out from the spins ends at its last spin once the player moved to another game
  // (any later session of theirs) or stopped for SESSION_GAP_MS
  const byUser = new Map<string, Session[]>();
  for (const s of out) {
    const list = byUser.get(s.userId) ?? [];
    list.push(s);
    byUser.set(s.userId, list);
  }
  for (const list of byUser.values()) {
    for (const s of list) {
      if (s.real) continue;
      const lastAt = ms(s.spins[s.spins.length - 1].createdAt);
      const later = list.some((o) => o !== s && o.start > lastAt);
      if (later || now - lastAt >= SESSION_GAP_MS) s.end = lastAt;
    }
  }
  return out;
}

function spinRow(s: LiveSpinEvent, status: FeedStatus | null, key = s.id): FeedRow {
  return {
    key,
    type: "spin",
    status,
    at: s.createdAt,
    userId: s.userId,
    username: s.username,
    fullName: s.fullName,
    vendor: s.vendor ?? null,
    vendorId: s.vendorId ?? null,
    gameId: s.gameId,
    spin: s,
    startBalance: balanceBefore(s),
    bet: s.kind === "jackpot" ? null : s.bet,
    win: s.winAmount,
    rewardWin: !!s.rewardId && s.winAmount > 0,
    tier: s.tier,
    balanceAfter: s.balanceAfter,
    spins: 1,
    span: null,
  };
}

/** Several spins as one row (a time window, a run of free spins). */
function groupRow(type: "window" | "free", key: string, list: LiveSpinEvent[], span: string, who: Session["who"]): FeedRow {
  const first = list[0];
  const last = list[list.length - 1];
  return {
    key,
    type,
    status: "playing",
    at: last.createdAt,
    ...whoOf(who),
    startBalance: balanceBefore(first),
    bet: round2(list.reduce((sum, s) => sum + s.bet, 0)),
    win: round2(list.reduce((sum, s) => sum + s.winAmount, 0)),
    rewardWin: list.some((s) => s.rewardId && s.winAmount > 0),
    tier: bestTier(list),
    balanceAfter: last.balanceAfter,
    spins: list.length,
    span,
    items: list,
  };
}

/** A visit's start or end (no spin in it): the balance at that moment, from its spins. */
function visitRow(session: Session, type: "enter" | "exit", at: number, span: string): FeedRow {
  const first = session.spins[0];
  const last = session.spins[session.spins.length - 1];
  const v = session.who as FeedVisit;
  return {
    key: `${type}-${v.id}`,
    type,
    status: type === "enter" ? "started" : "exited",
    at: new Date(at).toISOString(),
    ...whoOf(v),
    // entering: the balance he came in with · leaving: the balance he left with (Balance after)
    startBalance: type === "enter" && first ? balanceBefore(first) : null,
    bet: null,
    win: null,
    rewardWin: false,
    tier: null,
    balanceAfter: type === "exit" ? (last?.balanceAfter ?? null) : null,
    spins: 0,
    span,
  };
}

/** One session's rows. `windowSec` null = the All tab (a row per spin). */
function rowsOf(session: Session, windowSec: number | null, now: number): FeedRow[] {
  const rows: FeedRow[] = [];
  const sec = (t: number) => (t - session.start) / 1000;
  const iso = (t: number) => new Date(t).toISOString();
  const ended = session.end !== null;
  const endSec = sec(session.end ?? now);
  const paid = session.spins.filter((s) => !isFree(s));

  // runs of free spins in a row (a paid spin ends a run): one row each, whatever the tab
  const runs: LiveSpinEvent[][] = [];
  let run: LiveSpinEvent[] | null = null;
  for (const s of session.spins) {
    if (isFree(s)) {
      if (!run) runs.push((run = []));
      run.push(s);
    } else run = null;
  }
  const freeRows = () => {
    for (const r of runs) {
      rows.push(groupRow("free", `free-${r[0].id}`, r, spanOf(sec(ms(r[0].createdAt)), sec(ms(r[r.length - 1].createdAt))), session.who));
    }
  };

  if (windowSec === null) {
    // All tab: every spin its own row (+ a real visit's enter / exit)
    if (session.real) {
      rows.push(visitRow(session, "enter", session.start, spanOf(0, 0)));
      if (ended) rows.push(visitRow(session, "exit", session.end!, spanOf(0, endSec)));
    }
    for (const s of session.spins) {
      let status: FeedStatus = "playing";
      if (!session.real && !isFree(s)) {
        const first = s === paid[0];
        const last = ended && s === paid[paid.length - 1];
        status = first && last ? "started-exited" : first ? "started" : last ? "exited" : "playing";
      }
      rows.push(spinRow(s, status));
    }
    return rows;
  }

  // Time-frame tab (W seconds):
  //   Started game   at the start (old data: the first spin)
  //   Playing game   only at each full W seconds of the stay — the paid spins of that window
  //   Exited game    at the end — the paid spins after the last full window
  // A stay shorter than W: Started + Exited only.
  const W = windowSec;
  // full windows of the stay so far (one that ended exactly on a mark doesn't add a Playing row)
  const passed = ended ? Math.max(0, Math.ceil(endSec / W) - 1) : Math.floor(endSec / W);

  let rest = paid;
  const onlyOne = !session.real && paid.length === 1;
  if (session.real) rows.push(visitRow(session, "enter", session.start, spanOf(0, 0)));
  else if (paid.length > 0) {
    const first = paid[0];
    rows.push({ ...spinRow(first, onlyOne && ended ? "started-exited" : "started", `start-${first.id}`), span: spanOf(0, 0) });
    rest = paid.slice(1);
  }

  const windows: LiveSpinEvent[][] = Array.from({ length: passed }, () => []);
  const tail: LiveSpinEvent[] = [];
  for (const s of rest) {
    const i = Math.floor(sec(ms(s.createdAt)) / W);
    if (i < passed) windows[i].push(s);
    else tail.push(s);
  }
  windows.forEach((list, i) => {
    if (list.length === 0) return;
    // stamped at the W-second mark itself
    rows.push({ ...groupRow("window", `win-${list[0].id}`, list, spanOf(i * W, (i + 1) * W), session.who), at: iso(session.start + (i + 1) * W * 1000) });
  });

  const tailFrom = passed * W;
  if (ended && !onlyOne && (session.real || paid.length > 0)) {
    if (tail.length > 0) {
      rows.push({
        ...groupRow("window", `exit-${tail[0].id}`, tail, spanOf(tailFrom, endSec), session.who),
        type: "exit",
        status: "exited",
        at: iso(session.end!),
      });
    } else if (session.real) rows.push(visitRow(session, "exit", session.end!, spanOf(tailFrom, endSec)));
  } else if (!ended && tail.length > 0) {
    // still in the game: the window going on now
    rows.push(groupRow("window", `win-${tail[0].id}`, tail, spanOf(tailFrom, endSec), session.who));
  }
  freeRows();
  return rows;
}

/** Same time: an exit above the spins, the spins above an enter (newest first). */
const ORDER: Record<FeedRow["type"], number> = { exit: 0, window: 1, free: 1, spin: 1, enter: 2 };

/**
 * Every row of the feed, newest first. `windowSec` null = the All tab. Rows older than `cutoff`
 * (the oldest spin loaded, while older pages exist) are left out: their spins aren't loaded yet.
 */
export function buildFeedRows(spins: LiveSpinEvent[], visits: FeedVisit[], windowSec: number | null, now: number, cutoff: number | null): FeedRow[] {
  const rows: FeedRow[] = [];
  for (const session of sessionsOf(spins, visits, now)) rows.push(...rowsOf(session, windowSec, now));
  // Tiger Strike visits and jackpot payouts: one row each, as before
  for (const s of spins) {
    if (s.kind === "tiger-strike") rows.push(spinRow(s, s.active ? "playing" : "exited"));
    else if (s.kind === "jackpot") rows.push(spinRow(s, null));
  }
  return rows
    .filter((r) => cutoff === null || ms(r.at) >= cutoff)
    .sort((a, b) => ms(b.at) - ms(a.at) || ORDER[a.type] - ORDER[b.type]);
}

// --- Loading the visits ------------------------------------------------------------------------

const dayStart = (d?: string) => (d ? new Date(`${d}T00:00:00`).getTime() : null);
const dayEnd = (d?: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : undefined);
/** Visits from a little before the oldest spin shown (a session that started just before it). */
const LOOK_BACK_MS = 10 * 60_000;
/** Nothing loaded yet: the last hour. */
const DEFAULT_RANGE_MS = 60 * 60_000;

function toVisit(v: FeedVisitEntry): FeedVisit {
  const user = v.userId && typeof v.userId === "object" ? v.userId : null;
  return {
    id: v._id,
    userId: user ? user._id : String(v.userId ?? ""),
    username: user?.username ?? "",
    fullName: user?.fullName ?? null,
    vendor: v.vendor ?? null,
    vendorId: v.vendorId ?? null,
    gameId: v.gameId,
    enteredAt: v.enteredAt,
    exitedAt: v.exitedAt,
  };
}

function visitMatches(v: FeedVisit, filter: LiveSpinFilter): boolean {
  if (filter.gameId && filter.gameId !== "all" && v.gameId !== filter.gameId) return false;
  if (filter.vendorId && filter.vendorId !== "all") {
    const want = filter.vendorId === "none" ? null : filter.vendorId;
    if ((v.vendorId ?? null) !== want) return false;
  }
  if (filter.username) {
    const q = filter.username.trim().toLowerCase();
    if (!v.username.toLowerCase().includes(q) && !(v.fullName ?? "").toLowerCase().includes(q)) return false;
  }
  return true;
}

/**
 * The game visits for the spins on screen (same filters), kept live: a player entering or leaving
 * a game arrives as a "visit" event. `oldestSpinAt` = the oldest spin loaded (re-loads after "Load more").
 */
export function useFeedVisits(filter: LiveSpinFilter, oldestSpinAt: string | null): { visits: FeedVisit[]; loading: boolean } {
  const [visits, setVisits] = useState<FeedVisit[]>([]);
  const [loading, setLoading] = useState(true);
  const lastKey = useRef<string | null>(null);
  const filterRef = useRef(filter);
  filterRef.current = filter;

  const fromMs = Math.min(
    dayStart(filter.from) ?? Infinity,
    oldestSpinAt ? ms(oldestSpinAt) - LOOK_BACK_MS : Date.now() - DEFAULT_RANGE_MS
  );
  // a coarse key (a minute) so a new spin doesn't re-load the visits each time
  const fromKey = Math.floor(fromMs / 60_000) * 60_000;

  const load = () => {
    const f = filterRef.current;
    return adminApi.feedVisits({
      username: f.username || undefined,
      vendorId: f.vendorId && f.vendorId !== "all" ? f.vendorId : undefined,
      gameId: f.gameId && f.gameId !== "all" ? f.gameId : undefined,
      from: new Date(fromKey).toISOString(),
      to: dayEnd(f.to),
    });
  };

  useEffect(() => {
    let cancelled = false;
    // "loading" for a new search / filter only — not for a wider time range behind the same view
    const key = [filter.username, filter.vendorId, filter.gameId, filter.to].join("|");
    if (key !== lastKey.current) setLoading(true);
    lastKey.current = key;
    const t = window.setTimeout(() => {
      load()
        .then((list) => !cancelled && setVisits(list.map(toVisit)))
        .catch(() => {})
        .finally(() => !cancelled && setLoading(false));
    }, filter.username ? 300 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromKey, filter.username, filter.vendorId, filter.gameId, filter.to]);

  useLiveEvent((event) => {
    if (event.type !== "visit") return;
    const p = event.data;
    const v: FeedVisit = {
      id: p.id,
      userId: p.userId,
      username: p.username ?? "",
      fullName: p.fullName ?? null,
      vendorId: p.vendorId ?? null,
      vendor: p.vendor ?? null,
      gameId: p.gameId,
      enteredAt: p.enteredAt,
      exitedAt: p.exitedAt,
    };
    const f = filterRef.current;
    if (!visitMatches(v, f)) return;
    if (f.to && ms(v.enteredAt) > new Date(dayEnd(f.to)!).getTime()) return;
    setVisits((list) => {
      const i = list.findIndex((x) => x.id === v.id);
      if (i < 0) return [...list, v];
      const next = list.slice();
      next[i] = v;
      return next;
    });
  });

  // no live stream: re-load now and then instead
  useOfflinePoll(() => {
    load()
      .then((list) => setVisits(list.map(toVisit)))
      .catch(() => {});
  });

  return { visits, loading };
}
