import { apiClient } from "../../api/client";

/**
 * The player's Vendor's house hold for a game (backEnd services/houseHold.ts). The server caps
 * every credited win at the hold, so a game draws its outcomes within it here — an outcome that
 * would pay more is drawn again — and the player never sees a win they don't get.
 *
 * Two modes, set per game by the Super Admin (dashboard → Game Hold):
 *  - normal: every paid spin adds bet × RTP % to the hold, every win takes from it; no spin may pay
 *    more than it holds. The game otherwise plays its own odds.
 *  - hold: the hold is the Vendor's players' bets − wins for the game. The game *collects* (plays
 *    near the min RTP) until the hold reaches the max, then *pays back* (near the max RTP, one spin
 *    never winning more than a small share of the hold, so the money spreads over many players)
 *    until it's down to the min — then collects again. The RTP slides gradually inside each phase,
 *    and every spin stays random: players still win while it collects and lose while it pays.
 *    The game steers its own random draws toward that target: below its normal RTP some winning
 *    draws are swapped for a losing one, above it some losing draws for a winning one.
 *
 * The hold is shared by all the Vendor's players, so it's re-read from the server now and then;
 * between reads it's kept up to date locally from this player's own spins.
 */

const REFRESH_MS = 15_000;
/** How many times an outcome is drawn again before the least-paying one is kept. */
const MAX_DRAWS = 80;
/** Draws tried when steering a spin toward a win / a loss. */
const STEER_DRAWS = 30;
/** Same as the server's SLIDE_SHARE (services/houseHold.ts). */
const SLIDE_SHARE = 0.25;

interface HoldRules {
  pool: number;
  phase: "collect" | "pay";
  minAmount: number;
  maxAmount: number;
  rtpMin: number;
  rtpMax: number;
  targetRtp: number;
  paySpinCapPercent: number;
  /** …but at least this many × the bet (older servers don't send it: 3). */
  paySpinMinBetX?: number;
}

interface HoldState {
  mode: "normal" | "hold";
  payable: number;
  /** The game's own RTP. */
  rtpPercent: number;
  hold: HoldRules | null;
  /** The player is losing back a Player Reward: play at `rtpPercent` until `left` is lost (ahead of
   * the game's own RTP and of Game Hold mode). backEnd services/playerRecovery.ts. */
  recovery: { left: number; rtpPercent: number } | null;
  loadedAt: number;
}

type SteerKey = "collect" | "pay" | "recovery";

const holds = new Map<string, HoldState>();
const loading = new Map<string, Promise<void>>();
/** How often a fresh draw of the game wins at all — learned from the draws seen (for steering up). */
const hitStats = new Map<string, { draws: number; wins: number }>();

/**
 * Self-correction: the steering below estimates how many draws to swap, but caps (the 5% limit,
 * the hold itself) and each game's own odds make it land a bit off. So the RTP actually paid over
 * the recent spins is tracked, and a correction per phase is nudged until it matches the target.
 */
const RECENT_WEIGHT = 1 / 400; // ~ the last 400 spins
const CORRECTION_STEP = 0.02;
const MAX_CORRECTION = 80;
const recent = new Map<string, { bet: number; won: number; correction: Record<SteerKey, number> }>();

function correctionFor(gameId: string, key: SteerKey): number {
  return recent.get(gameId)?.correction[key] ?? 0;
}

/** The RTP this spin should be steered toward, or null when the game plays its own odds. */
function steerTarget(state: HoldState): { key: SteerKey; target: number } | null {
  if (state.recovery) return { key: "recovery", target: state.recovery.rtpPercent };
  if (state.hold) return { key: state.hold.phase, target: state.hold.targetRtp };
  return null;
}

function noteSpin(gameId: string, state: HoldState, betAmount: number, winAmount: number): void {
  const t = steerTarget(state);
  if (!t) return;
  const r = recent.get(gameId) ?? { bet: 0, won: 0, correction: { collect: 0, pay: 0, recovery: 0 } };
  r.bet = r.bet * (1 - RECENT_WEIGHT) + betAmount;
  r.won = r.won * (1 - RECENT_WEIGHT) + winAmount;
  if (r.bet > 0) {
    const paid = (r.won / r.bet) * 100;
    const c = r.correction[t.key] + CORRECTION_STEP * (t.target - paid);
    r.correction[t.key] = Math.min(Math.max(c, -MAX_CORRECTION), MAX_CORRECTION);
  }
  recent.set(gameId, r);
}

/**
 * A Player Reward spin changes things the local copy can't follow: its win comes out of the hold, and
 * once the reward is paid the player may start losing part of it back. So every cached hold is
 * dropped after one is reported — the next spin waits for the server's fresh one.
 */
apiClient.interceptors.response.use((response) => {
  const { method, url, data } = response.config;
  if ((method ?? "").toLowerCase() === "post" && /\/api\/games\/[^/]+\/spin-log$/.test(url ?? "")) {
    let body: unknown = data;
    try {
      if (typeof data === "string") body = JSON.parse(data);
    } catch {
      body = null;
    }
    if (body && typeof body === "object" && (body as { rewardId?: unknown }).rewardId) holds.clear();
  }
  return response;
});

async function fetchHold(gameId: string): Promise<void> {
  try {
    const { data } = await apiClient.get<Omit<HoldState, "loadedAt">>(`/api/games/${gameId}/hold`);
    holds.set(gameId, {
      mode: data.mode ?? "normal",
      payable: data.payable,
      rtpPercent: data.rtpPercent,
      hold: data.hold ?? null,
      recovery: data.recovery ?? null,
      loadedAt: Date.now(),
    });
  } catch {
    /* keep what we had — the server caps wins anyway */
  }
}

/** Makes sure the game's hold is known (and fresh). Awaited at the start of every spin. */
export async function ensureHold(gameId: string): Promise<void> {
  const state = holds.get(gameId);
  if (state && Date.now() - state.loadedAt < REFRESH_MS) return;
  let pending = loading.get(gameId);
  if (!pending) {
    pending = fetchHold(gameId).finally(() => loading.delete(gameId));
    loading.set(gameId, pending);
  }
  // A known hold refreshes in the background; the very first one is waited for.
  if (!state) await pending;
}

/** The most this spin may pay (Infinity if the hold couldn't load). */
export function holdAllowance(gameId: string, betAmount: number): number {
  const state = holds.get(gameId);
  if (!state) return Infinity;
  if (!state.hold) return Math.max(state.payable, 0) + (betAmount * state.rtpPercent) / 100;
  const pool = Math.max(state.hold.pool + betAmount, 0);
  // while paying back: never more than a small share of the max amount (spread over many spins),
  // but always room for an ordinary win at this bet (a few × the bet)
  if (state.hold.phase !== "pay") return pool;
  const cap = Math.max((state.hold.maxAmount * state.hold.paySpinCapPercent) / 100, betAmount * (state.hold.paySpinMinBetX ?? 3));
  return Math.min(pool, Math.floor(cap * 100) / 100);
}

function targetRtp(h: HoldRules): number {
  const span = Math.max(h.maxAmount - h.minAmount, 1e-9);
  const t = Math.min(Math.max((h.pool - h.minAmount) / span, 0), 1);
  const slide = (h.rtpMax - h.rtpMin) * SLIDE_SHARE;
  return h.phase === "collect" ? h.rtpMin + slide * t : h.rtpMax - slide * (1 - t);
}

/** Records a played spin in the local copy of the hold. */
export function commitHold(gameId: string, betAmount: number, winAmount: number): void {
  const state = holds.get(gameId);
  if (!state) return;
  state.payable = Math.round((state.payable + (betAmount * state.rtpPercent) / 100 - winAmount) * 10_000) / 10_000;
  if (state.recovery) {
    state.recovery.left = Math.round((state.recovery.left - (betAmount - winAmount)) * 10_000) / 10_000;
    if (state.recovery.left <= 0.005) state.recovery = null; // lost back: plays normally again
  }
  const h = state.hold;
  if (!h) return;
  h.pool = Math.round((h.pool + betAmount - winAmount) * 10_000) / 10_000;
  if (h.phase === "collect" && h.pool >= h.maxAmount) h.phase = "pay";
  else if (h.phase === "pay" && h.pool <= h.minAmount) h.phase = "collect";
  h.targetRtp = targetRtp(h);
}

function noteDraw(gameId: string, win: number): void {
  const s = hitStats.get(gameId) ?? { draws: 0, wins: 0 };
  s.draws += 1;
  if (win > 0) s.wins += 1;
  // keep it a recent average
  if (s.draws > 2000) {
    s.draws /= 2;
    s.wins /= 2;
  }
  hitStats.set(gameId, s);
}

/**
 * Game Hold mode: turns the game's natural draw into one that plays at the hold's target RTP on
 * average. Below the game's own RTP, a share of draws is replaced by the least-paying of a few
 * (mostly a loss); above it, a share by a winning draw (one the hold can pay).
 */
function steer<R>(
  gameId: string,
  state: HoldState,
  goal: { key: SteerKey; target: number },
  natural: R,
  naturalWin: number,
  draw: () => R,
  winOf: (r: R) => number,
  allowance: number
): R {
  const base = Math.max(state.rtpPercent, 1);
  const target = Math.max(goal.target + correctionFor(gameId, goal.key), 0);
  if (target < base) {
    if (naturalWin <= 0 || Math.random() >= 1 - target / base) return natural;
    let best = natural;
    let bestWin = naturalWin;
    for (let i = 0; i < 6 && bestWin > 0; i++) {
      const next = draw();
      const w = winOf(next);
      noteDraw(gameId, w);
      if (w < bestWin) {
        best = next;
        bestWin = w;
      }
    }
    return best;
  }
  if (target > base && naturalWin <= 0) {
    // A winning draw pays base / hitRate on average, so swapping a share k of draws for wins gives
    // (1 − k)·base + k·base / hitRate = target.
    const s = hitStats.get(gameId);
    const hitRate = Math.min(Math.max(s && s.draws > 50 ? s.wins / s.draws : 0.3, 0.05), 0.9);
    const k = Math.min((target / base - 1) / (1 / hitRate - 1), 1);
    if (Math.random() >= k) return natural;
    for (let i = 0; i < STEER_DRAWS; i++) {
      const next = draw();
      const w = winOf(next);
      noteDraw(gameId, w);
      if (w > 0 && w <= allowance + 1e-9) return next;
    }
  }
  return natural;
}

/**
 * Draws an outcome for a spin: in Game Hold mode steered toward the hold's target RTP, and always
 * within what the hold can pay — `draw()` is called again while its win (`winOf`) is above that;
 * after MAX_DRAWS the least-paying draw is kept (or `fallback()` when given, e.g. a guaranteed
 * losing outcome). The chosen outcome is committed to the local hold — with `committedWin` when what
 * it pays now differs from what was checked (e.g. a free-games trigger checked with room for its
 * round, whose spins are then checked one by one).
 */
export function drawWithinHold<R>(
  gameId: string,
  betAmount: number,
  draw: () => R,
  winOf: (r: R) => number,
  fallback?: () => R,
  committedWin?: (r: R) => number
): R {
  const state = holds.get(gameId);
  const allowance = holdAllowance(gameId, betAmount);
  let best = draw();
  let bestWin = winOf(best);
  noteDraw(gameId, bestWin);
  const goal = state ? steerTarget(state) : null;
  if (state && goal) {
    best = steer(gameId, state, goal, best, bestWin, draw, winOf, allowance);
    bestWin = winOf(best);
  }
  for (let i = 0; i < MAX_DRAWS && bestWin > allowance + 1e-9; i++) {
    const next = draw();
    const win = winOf(next);
    noteDraw(gameId, win);
    if (win < bestWin) {
      best = next;
      bestWin = win;
    }
  }
  if (bestWin > allowance + 1e-9 && fallback) {
    best = fallback();
    bestWin = winOf(best);
  }
  if (state) noteSpin(gameId, state, betAmount, bestWin);
  commitHold(gameId, betAmount, committedWin ? committedWin(best) : bestWin);
  return best;
}
