/**
 * Bonus round minimum (agreed 2026-11-09) — shared by every slot game whose free-spin / respin
 * round guarantees a minimum total.
 *
 * Every bonus round pays at least a random minimum, drawn when the round starts from
 * BONUS_ROUND_MIN_WEIGHTS (2x-8x of the bet, weighted towards the low end). The whole round is
 * decided up front (planBonusRound): its spins are rolled normally, and if they fall short of the
 * drawn minimum the gap is covered by one or two real wins placed on *random* losing spins — first,
 * middle or last, never a fixed position. If every spin already won, the smallest win is upgraded.
 *
 * The top-up amount is a fixed function of the gap (topUpX), which is what lets each game's RTP
 * formula include the minimum exactly (expectedBonusRoundTotalX) instead of estimating it.
 */

/** Weighted table for a bonus round's minimum total, in x of the bet (weights in %). */
export const BONUS_ROUND_MIN_WEIGHTS: ReadonlyArray<{ minX: number; weight: number }> = [
  { minX: 2, weight: 35 },
  { minX: 3, weight: 25 },
  { minX: 4, weight: 15 },
  { minX: 5, weight: 12 },
  { minX: 6, weight: 7 },
  { minX: 8, weight: 6 },
];

/** Lowest and highest possible round minimum, in x of the bet (for info screens). */
export const BONUS_ROUND_MIN_LOW_X = Math.min(...BONUS_ROUND_MIN_WEIGHTS.map((w) => w.minX));
export const BONUS_ROUND_MIN_HIGH_X = Math.max(...BONUS_ROUND_MIN_WEIGHTS.map((w) => w.minX));

const EPS = 1e-9;

/** Distinct positive pays, ascending. */
export function distinctPays(pays: Iterable<number>): number[] {
  return [...new Set([...pays].filter((p) => Number.isFinite(p) && p > 0))].sort((a, b) => a - b);
}

/** Every way (one win, or two when two losing spins are free) to pay exactly the shortfall — or,
 * when nothing can, the smallest amount above it (or the biggest possible, if all fall short). */
function topUpOptions(pays: number[], shortfall: number, freeSlots: number): { amount: number; options: number[][] } {
  const candidates: number[][] = pays.map((p) => [p]);
  if (freeSlots >= 2) for (let i = 0; i < pays.length; i++) for (let j = i; j < pays.length; j++) candidates.push([pays[i], pays[j]]);
  const sum = (c: number[]) => c.reduce((a, b) => a + b, 0);
  const covering = candidates.filter((c) => sum(c) >= shortfall - EPS);
  const pool = covering.length > 0 ? covering : candidates;
  const amount = covering.length > 0 ? Math.min(...pool.map(sum)) : Math.max(...pool.map(sum));
  return { amount, options: pool.filter((c) => Math.abs(sum(c) - amount) < EPS) };
}

/** The pay a round's smallest win (`minWin`) is upgraded to when no spin lost. */
function upgradedPay(pays: number[], minWin: number, shortfall: number): number {
  return pays.find((p) => p >= minWin + shortfall - EPS) ?? pays[pays.length - 1];
}

/** How much (x of the bet) the top-up adds to a round `shortfall` short, with `losses` losing
 * spins and `minWin` its smallest win (used only when nothing lost). Mirrors planBonusRound. */
function topUpX(pays: number[], shortfall: number, losses: number, minWin: number): number {
  if (shortfall <= EPS || pays.length === 0) return 0;
  if (losses > 0) return topUpOptions(pays, shortfall, losses).amount;
  return Math.max(0, upgradedPay(pays, minWin, shortfall) - minWin);
}

/**
 * Exact expected total of one bonus round, in x of the bet: its natural wins plus the expected
 * top-up to the random minimum.
 *
 * @param outcomes  per-spin outcome distribution: `pay` in x of the bet (0 = losing spin), `p` its
 *                  probability (normalised here).
 * @param topUpPays the pays a top-up can land (the game's real winning outcomes).
 * @param spinCounts possible spins per round, equally likely (e.g. [10], or [5]).
 */
export function expectedBonusRoundTotalX(
  outcomes: ReadonlyArray<{ pay: number; p: number }>,
  topUpPays: number[],
  spinCounts: number[]
): number {
  const totalP = outcomes.reduce((s, o) => s + Math.max(0, o.p), 0);
  if (totalP <= 0 || spinCounts.length === 0) return 0;
  const meanPay = outcomes.reduce((s, o) => s + Math.max(0, o.pay) * Math.max(0, o.p), 0) / totalP;
  const avgSpins = spinCounts.reduce((s, n) => s + n, 0) / spinCounts.length;
  return avgSpins * meanPay + expectedBonusRoundTopUpX(outcomes, topUpPays, spinCounts);
}

/**
 * Exact expected top-up alone (x of the bet) — what the random minimum adds on top of a round's
 * natural wins. Only outcomes paying under the highest minimum matter, so a game may pass every
 * bigger pay lumped together at BONUS_ROUND_MIN_HIGH_X without changing the result.
 */
export function expectedBonusRoundTopUpX(
  outcomes: ReadonlyArray<{ pay: number; p: number }>,
  topUpPays: number[],
  spinCounts: number[]
): number {
  const totalP = outcomes.reduce((s, o) => s + Math.max(0, o.p), 0);
  if (totalP <= 0 || spinCounts.length === 0) return 0;
  const dist = outcomes.filter((o) => o.p > 0).map((o) => ({ pay: Math.max(0, o.pay), p: o.p / totalP }));
  const pays = distinctPays(topUpPays);
  const weightTotal = BONUS_ROUND_MIN_WEIGHTS.reduce((s, w) => s + w.weight, 0);
  // A round already at or above the highest minimum can never need a top-up, so only states
  // still under it are tracked — keeps this tiny whatever the pays or the spin count.
  const ceiling = BONUS_ROUND_MIN_HIGH_X;

  type State = { total: number; losses: number; minWin: number; p: number };
  let expected = 0;
  for (const n of spinCounts) {
    let states = new Map<string, State>([["0|0|Inf", { total: 0, losses: 0, minWin: Infinity, p: 1 }]]);
    for (let i = 0; i < n; i++) {
      const next = new Map<string, State>();
      for (const st of states.values()) {
        for (const o of dist) {
          const total = st.total + o.pay;
          if (total >= ceiling - EPS) continue;
          const losses = st.losses + (o.pay > 0 ? 0 : 1);
          const minWin = o.pay > 0 ? Math.min(st.minWin, o.pay) : st.minWin;
          const key = `${total}|${losses}|${minWin}`;
          const cur = next.get(key);
          if (cur) cur.p += st.p * o.p;
          else next.set(key, { total, losses, minWin, p: st.p * o.p });
        }
      }
      states = next;
    }
    let topUp = 0;
    for (const st of states.values()) {
      for (const w of BONUS_ROUND_MIN_WEIGHTS) {
        topUp += st.p * (w.weight / weightTotal) * topUpX(pays, w.minX - st.total, st.losses, st.minWin);
      }
    }
    expected += topUp / spinCounts.length;
  }
  return expected;
}

/**
 * Expected top-up (x of the bet, over the random minimum) for a round that ended with natural
 * total `total`, `losses` replaceable losing spins and `minWin` its smallest replaceable win
 * (Infinity if none) — for games that model their own round lengths (e.g. retriggers) and need
 * the end-of-round piece only. Mirrors planBonusRound exactly.
 */
export function expectedTopUpAtRoundEndX(topUpPays: number[], total: number, losses: number, minWin: number): number {
  const pays = distinctPays(topUpPays);
  const weightTotal = BONUS_ROUND_MIN_WEIGHTS.reduce((s, w) => s + w.weight, 0);
  let expected = 0;
  for (const w of BONUS_ROUND_MIN_WEIGHTS) expected += (w.weight / weightTotal) * topUpX(pays, w.minX - total, losses, minWin);
  return expected;
}

/** Weighted-random pick of a round's minimum (x of the bet). */
export function rollBonusRoundMinimum(rng: () => number = Math.random): number {
  const total = BONUS_ROUND_MIN_WEIGHTS.reduce((s, w) => s + w.weight, 0);
  let roll = rng() * total;
  for (const w of BONUS_ROUND_MIN_WEIGHTS) {
    roll -= w.weight;
    if (roll < 0) return w.minX;
  }
  return BONUS_ROUND_MIN_WEIGHTS[BONUS_ROUND_MIN_WEIGHTS.length - 1].minX;
}

/**
 * Applies the round minimum to a round already rolled spin by spin (`rolled`, in play order):
 * returns the plan to play, with one or two losing spins turned into real wins — or the smallest
 * win upgraded — when the natural total falls short of a freshly drawn minimum.
 *
 * @param payOf      a spin outcome's pay in x of the bet (0 = losing spin).
 * @param topUpPays  the pays a top-up can land — must be the same list the RTP formula uses.
 * @param outcomeForPay a real winning outcome paying exactly `pay` (a pay from `topUpPays`); it
 *                   gets the outcome it replaces, so a game can build on that spin's own reels.
 * @param canReplace optional: false for a spin that must stay as rolled (e.g. a retrigger).
 * @param rng        optional random source (a seeded one keeps an RTP simulation repeatable).
 */
export function planBonusRound<T>(
  rolled: T[],
  payOf: (outcome: T) => number,
  topUpPays: number[],
  outcomeForPay: (pay: number, replaced: T) => T,
  canReplace: (outcome: T) => boolean = () => true,
  rng: () => number = Math.random
): T[] {
  const plan = [...rolled];
  const pays = distinctPays(topUpPays);
  if (plan.length === 0 || pays.length === 0) return plan;

  const total = plan.reduce((s, o) => s + payOf(o), 0);
  const shortfall = rollBonusRoundMinimum(rng) - total;
  if (shortfall <= EPS) return plan;

  const losing = plan.map((o, i) => (payOf(o) > 0 || !canReplace(o) ? -1 : i)).filter((i) => i >= 0);
  if (losing.length > 0) {
    const { options } = topUpOptions(pays, shortfall, losing.length);
    const chunks = options[Math.floor(rng() * options.length)];
    for (const pay of chunks) {
      const at = losing.splice(Math.floor(rng() * losing.length), 1)[0];
      plan[at] = outcomeForPay(pay, plan[at]);
    }
    return plan;
  }

  let at = -1;
  plan.forEach((o, i) => {
    if (canReplace(o) && (at < 0 || payOf(o) < payOf(plan[at]))) at = i;
  });
  if (at < 0) return plan;
  const minWin = payOf(plan[at]);
  const upgraded = upgradedPay(pays, minWin, shortfall);
  if (upgraded > minWin) plan[at] = outcomeForPay(upgraded, plan[at]);
  return plan;
}
