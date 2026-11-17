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
