import { apiClient } from "../../api/client";
import { breakStreaks } from "./bonusRoundMinimum";

/**
 * Player Rewards — a one-time amount the Super Admin gives a player (admin → Player Rewards). On the
 * player's very next spin in a game that supports it, free spins land and their symbol wins add up to
 * EXACTLY the reward (money, e.g. $25.00). The server credits those spins only up to the reward
 * (backEnd services/playerRewards.ts).
 *
 * This file: knowing whether a reward is waiting (asked when a game opens and every 20s), claiming it
 * on the spin that starts the round, and planning a round that pays an exact amount
 * (planRewardRound) from each game's own real symbol wins.
 */

// --- Is a reward waiting? ------------------------------------------------------------------------

const POLL_MS = 20_000;
let waiting = false;
let polling = false;

async function check(): Promise<void> {
  try {
    const { data } = await apiClient.get<{ waiting: boolean }>("/api/users/reward", { timeout: 6000 });
    waiting = Boolean(data?.waiting);
  } catch {
    /* offline / signed out — try again later */
  }
}

/** Starts asking the server now and then (idempotent). Games call it when they open. */
export function watchPlayerReward(): void {
  void check();
  if (polling) return;
  polling = true;
  window.setInterval(() => {
    if (document.visibilityState === "visible") void check();
  }, POLL_MS);
}

/** True when the server said a reward is waiting for this player. */
export function rewardWaiting(): boolean {
  return waiting;
}

/** Claims the waiting reward for `gameId` (on the spin that starts its round). Null if none. */
export async function claimPlayerReward(gameId: string): Promise<{ rewardId: string; amount: number } | null> {
  try {
    const { data } = await apiClient.post<{ reward: { rewardId: string; amount: number } | null }>(
      "/api/users/reward/claim",
      { gameId },
      { timeout: 6000 }
    );
    waiting = false;
    return data?.reward ?? null;
  } catch {
    return null;
  }
}

// --- Planning a round that pays an exact amount ------------------------------------------------

/** One free spin of a reward round: what lands, plus cents added to (or taken from) its win so the
 * round's money is exact — a reward rarely divides by the bet; the difference is under one bet and
 * rides on one win. */
export interface RewardSpin<T> {
  outcome: T;
  extraCents: number;
}

/** A free spin the game rolled for the pool: what lands and its pay in whole x of the bet (0 = lost). */
export interface RewardSample<T> {
  outcome: T;
  payX: number;
}

/** Spins of `spins` free spins needed (at least) so a round can reach `targetX` — for picking a
 * bigger trigger when the reward is big for the bet. */
export function rewardSpinsNeeded(targetX: number, maxPayX: number): number {
  return Math.ceil(targetX / Math.max(1, maxPayX));
}

/**
 * Plans `spins` free spins whose wins add up to exactly `amountCents` at a bet of `betCents`:
 *  - the whole-x part (amount ÷ bet) is made of real wins sampled from the game itself (`sample`,
 *    the game's own free spins — normal ones and richer ones), on a random 30–60% of the spins, the
 *    rest losing spins;
 *  - the cents left over (less than one bet) are added to the biggest win;
 *  - the order is shuffled so no symbol wins 3 spins in a row.
 */
export function planRewardRound<T>(opts: {
  spins: number;
  amountCents: number;
  betCents: number;
  sample: (rng: () => number) => RewardSample<T>;
  keyOf: (outcome: T) => string | null;
  rng?: () => number;
}): RewardSpin<T>[] {
  const rng = opts.rng ?? Math.random;
  const spins = Math.max(1, opts.spins);
  const targetX = Math.floor(opts.amountCents / opts.betCents);

  // The pool: losing spins and real wins (by pay), all from the game's own reels.
  const losing: T[] = [];
  const winsByPay = new Map<number, T[]>();
  /** The game's smallest win seen — for a reward smaller than any win that fits under it. */
  let smallest: { payX: number; outcome: T } | null = null;
  for (let i = 0; i < 6000; i++) {
    const s = opts.sample(rng);
    if (s.payX <= 0) {
      if (s.payX === 0 && losing.length < spins * 3) losing.push(s.outcome);
      continue;
    }
    if (!smallest || s.payX < smallest.payX) smallest = { payX: s.payX, outcome: s.outcome };
    if (s.payX > Math.max(targetX, 1)) continue;
    const list = winsByPay.get(s.payX) ?? [];
    if (list.length < 6) list.push(s.outcome);
    winsByPay.set(s.payX, list);
    if (i > 2500 && losing.length >= spins && winsByPay.size > 60) break;
  }
  const pays = [...winsByPay.keys()].sort((a, b) => a - b);
  const pickOutcome = (pay: number) => {
    const list = winsByPay.get(pay)!;
    return list[Math.floor(rng() * list.length)];
  };
  const losingSpin = () => losing[Math.floor(rng() * losing.length)];

  // Which pays make up targetX, on how many spins.
  let parts: number[] = [];
  if (pays.length === 0 || targetX < pays[0]) {
    // Smaller than the game's smallest win (e.g. under one bet): one small win, its money set to
    // exactly the reward (the shortfall/excess below rides on it).
    if (smallest && !winsByPay.has(smallest.payX)) winsByPay.set(smallest.payX, [smallest.outcome]);
    parts = smallest ? [smallest.payX] : [];
  } else {
    const maxPay = pays[pays.length - 1];
    const kMin = Math.min(spins, rewardSpinsNeeded(targetX, maxPay));
    const kMax = Math.min(spins, targetX);
    const nearest = (v: number) => pays.reduce((best, p) => (Math.abs(p - v) < Math.abs(best - v) ? p : best), pays[0]);
    const has = new Set(pays);
    for (let attempt = 0; attempt < 6000 && parts.length === 0; attempt++) {
      const want = Math.round(spins * (0.3 + rng() * 0.3));
      const k = Math.max(kMin, Math.min(kMax, want + (attempt % 3)));
      const picked: number[] = [];
      let left = targetX;
      for (let j = 0; j < k - 1; j++) {
        const mean = left / (k - j);
        const v = nearest(mean * (0.4 + rng() * 1.2));
        if (v >= left) break;
        picked.push(v);
        left -= v;
      }
      if (picked.length === k - 1 && has.has(left)) parts = [...picked, left];
    }
    if (parts.length === 0) {
      // No exact split in the pool (a very big reward for the bet): the biggest wins it allows, and
      // the rest of the money rides on them.
      let left = targetX;
      for (let j = 0; j < spins && left > 0; j++) {
        const v = [...pays].reverse().find((p) => p <= left) ?? pays[0];
        parts.push(v);
        left -= v;
      }
    }
  }

  const plan: RewardSpin<T>[] = parts.map((pay) => ({ outcome: pickOutcome(pay), extraCents: 0 }));
  while (plan.length < spins && losing.length > 0) plan.push({ outcome: losingSpin(), extraCents: 0 });

  // The money the wins don't cover (cents left over, or — if the split had to fall short — more).
  if (plan.length > 0) {
    const winsCents = parts.reduce((s, p) => s + p * opts.betCents, 0);
    const missing = opts.amountCents - winsCents;
    if (missing !== 0) {
      const winners = plan.map((_, i) => i).filter((i) => i < parts.length);
      if (winners.length > 0) {
        // Spread over the wins (biggest first), so no single win looks odd.
        const order = winners.sort((a, b) => parts[b] - parts[a]);
        const each = Math.trunc(missing / order.length);
        order.forEach((i, n) => (plan[i].extraCents += each + (n === 0 ? missing - each * order.length : 0)));
      }
    }
  }

  // Random order, then no symbol winning 3 spins in a row.
  for (let i = plan.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [plan[i], plan[j]] = [plan[j], plan[i]];
  }
  return breakStreaks(plan, (p) => opts.keyOf(p.outcome), () => true, rng);
}

// --- Paying a reward spin by spin ------------------------------------------------------------

/**
 * For games whose reels pick their own landing (a board can only be chosen from fresh draws, so a
 * round can't be planned up front): pays a reward over `spins` free spins. A random 30–60% of the
 * spins are given a share of the amount; each spin asks `target()` for what to aim at (its share
 * plus whatever earlier spins fell short), the game lands the best real board that pays no more
 * than that, and reports it with `record()`. The last spin's `topUp()` is the cents still owed, so
 * the round pays exactly the reward.
 */
export class RewardPayout {
  private targets: number[];
  private index = 0;
  private paidCents = 0;
  private carryCents = 0;

  constructor(
    public readonly rewardId: string,
    public readonly amountCents: number,
    spins: number,
    rng: () => number = Math.random
  ) {
    const n = Math.max(1, spins);
    const k = Math.max(1, Math.min(n, Math.round(n * (0.3 + rng() * 0.3))));
    const slots = Array.from({ length: n }, (_, i) => i).sort(() => rng() - 0.5).slice(0, k);
    const weights = slots.map(() => 0.4 + rng());
    const sum = weights.reduce((a, b) => a + b, 0);
    this.targets = Array(n).fill(0);
    let left = amountCents;
    slots.forEach((slot, i) => {
      const share = i === slots.length - 1 ? left : Math.floor((amountCents * weights[i]) / sum);
      this.targets[slot] = share;
      left -= share;
    });
  }

  /** Spins of the round still to play (this one included). */
  get spinsLeft(): number {
    return this.targets.length - this.index;
  }

  get isLastSpin(): boolean {
    return this.spinsLeft <= 1;
  }

  /** Cents this spin should aim to win (0 = a losing spin). */
  target(): number {
    const own = this.targets[this.index] ?? 0;
    return own > 0 || this.isLastSpin ? Math.max(0, own + this.carryCents) : 0;
  }

  /** Cents still owed after `winCents` lands on the last spin — add them to its win. */
  topUp(winCents: number): number {
    return this.isLastSpin ? Math.max(0, this.amountCents - this.paidCents - winCents) : 0;
  }

  /** The spin landed `winCents` (top-up included); moves on to the next spin. */
  record(winCents: number): void {
    const aimed = this.target();
    if (aimed > 0) this.carryCents = aimed - winCents;
    this.paidCents += winCents;
    this.index += 1;
  }
}

/**
 * The best of `draws` fresh boards for a reward spin aiming at `targetCents`: never one that starts
 * more free spins; a losing board when the target is 0; otherwise the biggest win not above the
 * target (a losing board if none fits).
 */
export function pickRewardBoard<G>(
  natural: G,
  draw: () => G,
  scoreCents: (board: G) => { winCents: number; triggers: boolean },
  targetCents: number,
  draws = 400
): G {
  let best: { board: G; win: number } | null = null;
  let losing: G | null = null;
  const consider = (board: G) => {
    const s = scoreCents(board);
    if (s.triggers) return;
    if (s.winCents <= 0) {
      losing ??= board;
      return;
    }
    if (s.winCents <= targetCents && (!best || s.winCents > best.win)) best = { board, win: s.winCents };
  };
  consider(natural);
  for (let i = 0; i < draws; i++) {
    if (targetCents <= 0 && losing !== null) break;
    if (best && (best as { win: number }).win === targetCents) break;
    consider(draw());
  }
  if (targetCents <= 0) return losing ?? natural;
  return (best as { board: G; win: number } | null)?.board ?? losing ?? natural;
}

// --- Reward free spins for games without a free spins feature ---------------------------------

/** Free spins a reward run plays in a game that has no free spins feature of its own. */
export const REWARD_FREE_SPINS = 10;

/**
 * A Player Reward paid as a run of free spins in a game with no free spins feature: the paid spin
 * that claims it plays as normal, then `total` free spins follow (no bet taken, at the bet it was
 * claimed at) whose wins add up to exactly the reward (planRewardRound).
 */
export class RewardFreeSpins<T> {
  private index = 0;
  readonly total: number;

  constructor(
    public readonly rewardId: string,
    /** The bet the run was claimed at — every one of its spins pays at it. */
    public readonly bet: number,
    private readonly plan: RewardSpin<T>[]
  ) {
    this.total = plan.length;
  }

  /** Free spins still to play. */
  get left(): number {
    return this.total - this.index;
  }

  /** The next free spin's planned outcome and the cents added to its win. */
  next(): RewardSpin<T> | undefined {
    return this.plan[this.index++];
  }
}

/**
 * Plans a reward run of free spins at `bet` for a game with no free spins feature: `sample` plays
 * one real spin at that bet and reports what it would win in cents. The run is planned in cents
 * (any real win can be part of it), so its wins add up to exactly the reward.
 */
export function startRewardFreeSpins<T>(opts: {
  reward: { rewardId: string; amount: number };
  bet: number;
  sample: (rng: () => number) => { outcome: T; winCents: number };
  keyOf: (outcome: T) => string | null;
  spins?: number;
}): RewardFreeSpins<T> {
  const plan = planRewardRound<T>({
    spins: opts.spins ?? REWARD_FREE_SPINS,
    amountCents: Math.round(opts.reward.amount * 100),
    // Planned in cents: every pay is "x of one cent".
    betCents: 1,
    sample: (rng) => {
      const s = opts.sample(rng);
      return { outcome: s.outcome, payX: s.winCents };
    },
    keyOf: opts.keyOf,
  });
  return new RewardFreeSpins(opts.reward.rewardId, opts.bet, plan);
}
