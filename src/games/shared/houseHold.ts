import { apiClient } from "../../api/client";
import { jackpotGate } from "./jackpot/jackpotSpin";

/**
 * The player's Vendor's house hold — ONE per Vendor, shared by all its games; each game keeps its
 * own RTP (backEnd services/houseHold.ts). Cached here per game, as the server sends it with the
 * game's RTP. The server caps
 * every credited win at the hold, so a game draws its outcomes within it here — an outcome that
 * would pay more is drawn again — and the player never sees a win they don't get.
 *
 * Two modes, set per game by the Super Admin (dashboard → Game Hold):
 *  - normal: every paid spin adds bet × RTP % to the hold, every win takes from it; no spin may pay
 *    more than it holds. The game otherwise plays its own odds.
 *  - hold: the hold is the Vendor's players' bets − wins (all games). It runs through 7 segments, each
 *    with its own amounts, then starts over at stage 1: the games *collect* (play near the collect
 *    RTP) until the hold has grown by the stage's collect amount, then *pay back* (near the release
 *    RTP, one spin never winning more than a small share of the release amount, so the money spreads
 *    over many players) until the stage's release amount is paid — then the next stage. Each amount
 *    counts from where the hold was when the phase started. The RTP slides gradually inside each phase,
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
/** Releasing never plays below this RTP % (same as the server's): at 100% or less the benchmark pool
 * wouldn't come down, so the release would never finish and the cycle would stall. */
const RELEASE_RTP_FLOOR = 101;
/** While releasing, a losing draw is swapped for a SMALL win — this many × the bet — so the release
 * is paid back as many frequent wins rather than a few big ones. */
const RELEASE_WIN_MIN_X = 1;
const RELEASE_WIN_MAX_X = 4;
/** While releasing, at least this share of losing draws becomes a small win — whatever the estimate
 * below says (the per-spin cap blocks a game's big wins, so it plays well under its own RTP and the
 * estimate alone swaps too few). Paying faster only ends the release sooner: the server still pays
 * back no more than the segment's release amount. */
const RELEASE_MIN_SWAP = 0.6;

interface HoldRules {
  /** The benchmark pool: the money in play. */
  pool: number;
  /** The house hold pool: what the house kept (tops up a release bigger than the benchmark pool). */
  house?: number;
  /** The segments (7): collect to this much, release that much, then `percent` % of what's left to the
   * house hold pool (backEnd services/houseHold.ts). */
  stages: { collect: number; release: number; collectRtp?: number; releaseRtp?: number; percent?: number }[];
  /** 0-based segment the pool is in. */
  stage: number;
  phase: "collect" | "pay";
  /** The benchmark pool when the current phase started (a release: after the top-up). */
  mark: number;
  /** What's left of the Vendor Rewards in the benchmark pool: stays for the players, never to the house. */
  reward?: number;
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
  /** A Player Reward being given by a boost (backEnd services/rewardBoost.ts), ahead of everything:
   * play at `rtpPercent` with about `lossPercent` % of spins losing, never paying more than `left`
   * (the server pays it from the house hold pool, the benchmark pool doesn't move); free-spins rounds
   * as free-spins rounds `freeSpinsPercent` % of the time (each round at most about a third of
   * `amount`); the last win may go over by up to `overshootX` × the bet (paid as a normal win). */
  boost: {
    left: number;
    amount: number;
    rtpPercent: number;
    lossPercent: number;
    freeSpinsPercent: number;
    overshootX: number;
  } | null;
  loadedAt: number;
}

type SteerKey = "collect" | "pay" | "recovery" | "boost";

const holds = new Map<string, HoldState>();
const loading = new Map<string, Promise<void>>();
/** How often a fresh draw of the game wins at all — learned from the draws seen (for steering up). */
const hitStats = new Map<string, { draws: number; wins: number }>();
/** Releasing: the average swapped-in win, in × the bet (recent) — to know how many to swap in. */
const releaseWinX = new Map<string, number>();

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
  if (state.boost) return { key: "boost", target: state.boost.rtpPercent };
  if (state.recovery) return { key: "recovery", target: state.recovery.rtpPercent };
  if (state.hold) return { key: state.hold.phase, target: state.hold.targetRtp };
  return null;
}

function noteSpin(gameId: string, state: HoldState, betAmount: number, winAmount: number): void {
  const t = steerTarget(state);
  if (!t) return;
  const r = recent.get(gameId) ?? { bet: 0, won: 0, correction: { collect: 0, pay: 0, recovery: 0, boost: 0 } };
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
      boost: data.boost ?? null,
      loadedAt: Date.now(),
    });
  } catch {
    /* keep what we had — the server caps wins anyway */
  }
}

/** Makes sure the game's hold is known (and fresh). Awaited at the start of every spin. */
export async function ensureHold(gameId: string): Promise<void> {
  // a jackpot congratulations card showing: this spin waits until it's collected
  await jackpotGate(gameId);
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
  // a reward boost: a spin may win back its bet plus what's left of the reward, plus up to
  // overshootX × the bet over it for the finishing win (the server caps it there)
  if (state.boost) {
    const over = betAmount * (state.boost.overshootX ?? 0);
    return Math.max(0, Math.floor((betAmount + state.boost.left + over) * 100) / 100);
  }
  if (!state.hold) return Math.max(state.payable, 0) + (betAmount * state.rtpPercent) / 100;
  const h = state.hold;
  const pool = Math.max(h.pool + betAmount, 0);
  if (h.phase !== "pay") return pool;
  // while paying back: never more than a small share of the segment's release amount (spread over many
  // spins), but always room for an ordinary win at this bet (a few × the bet) — and never more than
  // is left to release
  const release = h.stages[h.stage]?.release ?? 0;
  const cap = Math.max((release * h.paySpinCapPercent) / 100, betAmount * (h.paySpinMinBetX ?? 3));
  const left = releaseAmount(h) - (h.mark - pool);
  return Math.max(0, Math.floor(Math.min(pool, cap, left) * 100) / 100);
}

const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

/** What this release pays back: the segment's release amount (less only if the house hold pool
 * couldn't top the benchmark pool up to it). */
function releaseAmount(h: HoldRules): number {
  return Math.min(h.stages[h.stage]?.release ?? 0, Math.max(h.mark, 0));
}

/** How far the current phase has got: `done` of its `amount`. A collect fills the benchmark pool to
 * the segment's collect amount (what was carried in counts). */
function phaseProgress(h: HoldRules): { done: number; amount: number } {
  if (h.phase === "pay") return { done: h.mark - h.pool, amount: releaseAmount(h) };
  return { done: h.pool, amount: h.stages[h.stage]?.collect ?? 1 };
}

function targetRtp(h: HoldRules): number {
  const { done, amount } = phaseProgress(h);
  const t = Math.min(Math.max(done / Math.max(amount, 1e-9), 0), 1);
  // each segment has its own RTPs (older servers: one general pair)
  const st = h.stages[h.stage];
  const lo = st?.collectRtp ?? h.rtpMin;
  const hi = st?.releaseRtp ?? h.rtpMax;
  const slide = (hi - lo) * SLIDE_SHARE;
  return h.phase === "collect" ? lo + slide * t : Math.max(hi - slide * t, RELEASE_RTP_FLOOR);
}

/** Records a played spin in the local copy of the hold. */
export function commitHold(gameId: string, betAmount: number, winAmount: number): void {
  const state = holds.get(gameId);
  if (!state) return;
  state.payable = Math.round((state.payable + (betAmount * state.rtpPercent) / 100 - winAmount) * 10_000) / 10_000;
  if (state.boost) {
    // a boosted spin: paid from the house hold pool (the benchmark pool doesn't move) and counted
    // toward the reward — fully given, play goes normal
    state.boost.left = Math.round((state.boost.left - (winAmount - betAmount)) * 10_000) / 10_000;
    if (state.boost.left <= 0.005) state.boost = null;
    return;
  }
  if (state.recovery) {
    state.recovery.left = Math.round((state.recovery.left - (betAmount - winAmount)) * 10_000) / 10_000;
    if (state.recovery.left <= 0.005) state.recovery = null; // lost back: plays normally again
  }
  const h = state.hold;
  if (!h) return;
  h.pool = r4(h.pool + betAmount - winAmount);
  // as the server does: collected the segment's amount → release (a bigger release topped up from
  // the house hold pool); released it → the segment's % of what's left to the house hold pool, the
  // rest into the next segment (after 4: segment 1). A carried-in pool can pass several at once.
  for (let step = 0; step < h.stages.length * 2; step++) {
    const st = h.stages[h.stage];
    const { done, amount } = phaseProgress(h);
    if (!st || done < amount - 1e-6) break;
    if (h.phase === "collect") {
      const topUp = Math.max(st.release - h.pool, 0); // the house hold pool may go below 0
      h.pool = r4(h.pool + topUp);
      h.house = r4((h.house ?? 0) - topUp);
      h.phase = "pay";
    } else {
      // a Vendor Reward is paid first by the release; what's left of it carries on
      const reward = r4(Math.min(Math.max((h.reward ?? 0) - amount, 0), Math.max(h.pool, 0)));
      h.reward = reward;
      const keep = r4(((Math.max(h.pool, 0) - reward) * (st.percent ?? 0)) / 100);
      h.pool = r4(h.pool - keep);
      h.house = r4((h.house ?? 0) + keep);
      h.phase = "collect";
      h.stage = (h.stage + 1) % h.stages.length;
    }
    h.mark = h.pool;
  }
  h.targetRtp = targetRtp(h);
}

/** A boost never leaves fewer than this share of spins losing (so it looks natural). */
const BOOST_MIN_LOSS = 0.4;
/** Draws tried to find a free-spins round that fits a boost. */
const BONUS_SEARCH_DRAWS = 400;
/** A boost's free-spins round pays at most this share of the reward (so it comes over several rounds)
 * — but always room for BOOST_ROUND_MIN_X × the bet. */
const BOOST_ROUND_MAX_SHARE = 1 / 3;
const BOOST_ROUND_MIN_X = 5;

/** A boost: a draw that starts the game's free-spins round and pays something, within `cap` (null: none found). */
function bonusWin<R>(gameId: string, draw: () => R, winOf: (r: R) => number, isBonus: (r: R) => boolean, cap: number): R | null {
  for (let i = 0; i < BONUS_SEARCH_DRAWS; i++) {
    const next = draw();
    const w = winOf(next);
    noteDraw(gameId, w);
    if (isBonus(next) && w > 0 && w <= cap + 1e-9) return next;
  }
  return null;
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

/** Releasing: a winning draw the hold can pay, as close to 1-4× the bet as found (null: none found). */
function smallWin<R>(gameId: string, draw: () => R, winOf: (r: R) => number, allowance: number, betAmount: number): R | null {
  // how far a win (× the bet) is from the 1-4× range: 0 = inside it
  const offRange = (x: number) => (x < RELEASE_WIN_MIN_X ? RELEASE_WIN_MIN_X - x : Math.max(x - RELEASE_WIN_MAX_X, 0));
  let pick: R | null = null;
  let pickWin = 0;
  for (let i = 0; i < STEER_DRAWS; i++) {
    const next = draw();
    const w = winOf(next);
    noteDraw(gameId, w);
    if (w <= 0 || w > allowance + 1e-9) continue;
    if (pick === null || offRange(w / betAmount) < offRange(pickWin / betAmount)) {
      pick = next;
      pickWin = w;
    }
    if (offRange(w / betAmount) === 0) break;
  }
  if (pick !== null) {
    const avgX = releaseWinX.get(gameId) ?? (RELEASE_WIN_MIN_X + RELEASE_WIN_MAX_X) / 2;
    releaseWinX.set(gameId, avgX * 0.95 + (pickWin / betAmount) * 0.05);
  }
  return pick;
}

/** A boost's last stretch: a winning draw paying more than the bet, preferring one that reaches
 * `finish` (bet + what's left: it finishes the reward; the allowance leaves a little room over it) —
 * else the biggest found (null: none). */
function finishWin<R>(
  gameId: string,
  draw: () => R,
  winOf: (r: R) => number,
  allowance: number,
  betAmount: number,
  finish: number
): R | null {
  let pick: R | null = null;
  let pickWin = 0;
  for (let i = 0; i < STEER_DRAWS * 2; i++) {
    const next = draw();
    const w = winOf(next);
    noteDraw(gameId, w);
    if (w <= betAmount || w > allowance + 1e-9) continue;
    // better: one that finishes it with the least over; else the biggest short of finishing
    const finishes = w >= finish - 1e-9;
    const pickFinishes = pickWin >= finish - 1e-9;
    if (pick === null || (finishes && (!pickFinishes || w < pickWin)) || (!finishes && !pickFinishes && w > pickWin)) {
      pick = next;
      pickWin = w;
    }
    if (finishes && w <= finish + betAmount * 0.25) break;
  }
  return pick;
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
  allowance: number,
  betAmount: number,
  isBonus?: (r: R) => boolean,
  releaseBonus?: ReleaseBonus<R>
): R {
  const base = Math.max(state.rtpPercent, 1);
  const target = Math.max(goal.target + correctionFor(gameId, goal.key), 0);
  if (goal.key === "boost" && betAmount > 0 && state.boost) {
    // A reward boost: toward the boost RTP with about lossPercent % of spins losing. A losing draw
    // (share L = 1 − hitRate) swapped with chance k for a win: k = (L − loss) / L brings the loss
    // rate to `loss`; k = (target − base) / (L·X·100) brings the RTP to the target — the larger.
    // The last stretch (one ordinary win could finish it): wins are capped at bet + what's left, so
    // small ones would just trade back and forth with the losses — the wins swapped in pay close to
    // what's left instead, finishing it in a few spins.
    // Free spins: freeSpinsPercent % of the wins it gives are the game's free-spins round (games that
    // say which draws start one), each paying at most about a third of the reward — so it comes over
    // several rounds, never all in one.
    const boost = state.boost;
    const tail = boost.left <= RELEASE_WIN_MAX_X * betAmount;
    const roundCap = Math.min(allowance, Math.max(boost.amount * BOOST_ROUND_MAX_SHARE, betAmount * BOOST_ROUND_MIN_X));
    const wantRound = () => !!isBonus && Math.random() < Math.min(Math.max(boost.freeSpinsPercent / 100, 0), 1);
    const pickWin = () =>
      (!tail && wantRound() ? bonusWin(gameId, draw, winOf, isBonus!, roundCap) : null) ??
      (tail ? finishWin(gameId, draw, winOf, allowance, betAmount, betAmount + boost.left) : null) ??
      smallWin(gameId, draw, winOf, allowance, betAmount);
    if (naturalWin > allowance + 1e-9) return pickWin() ?? natural;
    // a natural free-spins round too big for one round of the reward: a smaller win instead
    if (isBonus && naturalWin > roundCap + 1e-9 && isBonus(natural)) return pickWin() ?? natural;
    if (naturalWin > 0 && !(tail && naturalWin < betAmount)) return natural;
    const s = hitStats.get(gameId);
    const hitRate = Math.min(Math.max(s && s.draws > 50 ? s.wins / s.draws : 0.3, 0.05), 0.95);
    const L = 1 - hitRate;
    const loss = Math.min(Math.max(state.boost.lossPercent / 100, 0), 1);
    // the last stretch: a win smaller than the bet (it would lose ground) becomes one that finishes
    if (naturalWin > 0) return pickWin() ?? natural;
    const avgX = releaseWinX.get(gameId) ?? (RELEASE_WIN_MIN_X + RELEASE_WIN_MAX_X) / 2;
    const kLoss = L > loss ? (L - loss) / L : 0;
    const kRtp = (target - base) / (L * avgX * 100);
    // …but never so many swaps that fewer than BOOST_MIN_LOSS of spins lose: some losses keep it
    // looking natural (the reward then just takes a few more spins — free-spins rounds help it along)
    const kMax = L > BOOST_MIN_LOSS ? (L - BOOST_MIN_LOSS) / L : 0;
    const k = Math.min(Math.max(kLoss, kRtp, 0), kMax, 1);
    if (Math.random() >= k) return natural;
    return pickWin() ?? natural;
  }
  if (goal.key === "pay" && betAmount > 0) {
    // Releasing — always toward wins, never the "make it lose" path below:
    //  - a win too big for the per-spin cap → a small win instead (not a redraw down to a loss);
    //  - a loss → a small win (1-4× the bet), on at least RELEASE_MIN_SWAP of losing spins. A losing
    //    draw (share 1 − hitRate) swapped with chance k for a win of X × bet adds
    //    (1 − hitRate)·k·X·100 to the RTP, so k = (target − base) / ((1 − hitRate)·X·100).
    // a game's bonus gets its share of the swapped-in wins (see ReleaseBonus), else a small win
    const releaseWin = () =>
      (releaseBonus && Math.random() < releaseBonus.share ? releaseBonus.make(allowance) : null) ??
      smallWin(gameId, draw, winOf, allowance, betAmount);
    if (naturalWin > allowance + 1e-9) return releaseWin() ?? natural;
    if (naturalWin > 0) return natural;
    const s = hitStats.get(gameId);
    const hitRate = Math.min(Math.max(s && s.draws > 50 ? s.wins / s.draws : 0.3, 0.05), 0.9);
    const avgX = releaseWinX.get(gameId) ?? (RELEASE_WIN_MIN_X + RELEASE_WIN_MAX_X) / 2;
    const k = Math.min(Math.max((target - base) / ((1 - hitRate) * avgX * 100), RELEASE_MIN_SWAP), 1);
    if (Math.random() >= k) return natural;
    return releaseWin() ?? natural;
  }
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
 *
 * A reward boost: `opts.isBonus` (which draws start the game's free-spins round) lets the boost give
 * part of its wins as free-spins rounds (the reward's free spins %). The round itself plays naturally.
 */
/** Releasing: a share of the wins swapped in can be the game's bonus instead of a small line win
 * (so a release isn't all one symbol). `make(cap)` builds a bonus outcome paying at most `cap`
 * (null: none fits, a small win then). */
export interface ReleaseBonus<R> {
  /** 0-1: the share of the release's swapped-in wins that try the bonus first. */
  share: number;
  make: (cap: number) => R | null;
}

export function drawWithinHold<R>(
  gameId: string,
  betAmount: number,
  draw: () => R,
  winOf: (r: R) => number,
  fallback?: () => R,
  committedWin?: (r: R) => number,
  opts?: { isBonus?: (r: R) => boolean; releaseBonus?: ReleaseBonus<R> }
): R {
  const state = holds.get(gameId);
  const allowance = holdAllowance(gameId, betAmount);
  let best = draw();
  let bestWin = winOf(best);
  noteDraw(gameId, bestWin);
  const goal = state ? steerTarget(state) : null;
  if (state && goal) {
    best = steer(gameId, state, goal, best, bestWin, draw, winOf, allowance, betAmount, opts?.isBonus, opts?.releaseBonus);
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
