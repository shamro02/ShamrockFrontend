/** Small exact helpers for turning a "free spins start on X% of spins" target into each game's
 * own setting (a per-cell scatter chance, a symbol weight, ...). */

function choose(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** P(at least `k` of `n` independent cells hit), each with chance `p`. */
export function binomialAtLeast(n: number, k: number, p: number): number {
  let below = 0;
  for (let i = 0; i < k; i++) below += choose(n, i) * Math.pow(p, i) * Math.pow(1 - p, n - i);
  return Math.max(0, 1 - below);
}

/**
 * P(at least `k` A's or at least `k` B's) on `n` cells, each cell independently A (chance `a`),
 * B (chance `b`) or neither — e.g. 3+ Trumps or 3+ Jokers on the 15 cells.
 */
export function eitherAtLeast(n: number, k: number, a: number, b: number): number {
  let neither = 0;
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < k && i + j <= n; j++) {
      const ways = choose(n, i) * choose(n - i, j);
      neither += ways * Math.pow(a, i) * Math.pow(b, j) * Math.pow(Math.max(0, 1 - a - b), n - i - j);
    }
  }
  return Math.max(0, 1 - neither);
}

/** The x in [lo, hi] where the increasing function `f` equals `target` (bisection). */
export function solveIncreasing(f: (x: number) => number, target: number, lo: number, hi: number, steps = 60): number {
  for (let i = 0; i < steps; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Free spins' share (%) of a game's RTP: free spins RTP ÷ total RTP. */
export function freeSpinsSharePercent(freeSpinsRtpPercent: number, totalRtpPercent: number): number {
  return totalRtpPercent > 0 && Number.isFinite(freeSpinsRtpPercent) ? (freeSpinsRtpPercent / totalRtpPercent) * 100 : 0;
}

/**
 * "Free spins pay X% of the RTP" -> the config (at some free spins chance) that does it.
 * `withChance` gives the game's config at a chance, already re-fitted to its target RTP (the losing
 * spins absorb the difference); `shareOf` that config's free spins share (%); `isValid` false for a
 * config that can't hold the target RTP (too many free spins: no losing spins left, endless
 * retriggers). More free spins = a bigger share, and invalid chances sit above the valid ones, so
 * the answer is bracketed and found by interpolation (the share is nearly straight in the chance),
 * within 0.1 of the wanted share. A share out of reach gives the nearest valid config.
 */
export function solveChanceForShare<C>(
  withChance: (chancePercent: number) => C,
  shareOf: (config: C) => number,
  targetSharePercent: number,
  maxChance: number,
  isValid: (config: C) => boolean = () => true,
  minChance = 0.001
): C {
  const evaluate = (p: number) => {
    const chance = Math.round(p * 10000) / 10000;
    const config = withChance(chance);
    const share = shareOf(config);
    return { p: chance, config, share, ok: Number.isFinite(share) && isValid(config) };
  };
  const close = (e: { share: number }) => Math.abs(e.share - targetSharePercent) <= 0.1;
  let lo = evaluate(minChance);
  if (!lo.ok || lo.share >= targetSharePercent || close(lo)) return lo.config;
  let hi = evaluate(maxChance);
  if (hi.ok && (hi.share <= targetSharePercent || close(hi))) return hi.config;
  for (let k = 0; k < 16 && hi.p - lo.p > 0.0002; k++) {
    // Interpolate when both ends are valid; otherwise halve (geometrically while the gap is wide).
    let p = hi.ok
      ? lo.p + ((targetSharePercent - lo.share) * (hi.p - lo.p)) / (hi.share - lo.share)
      : hi.p / lo.p > 4
        ? Math.sqrt(lo.p * hi.p)
        : (lo.p + hi.p) / 2;
    // Every third step halves anyway, so a lopsided bracket still shrinks.
    const gap = hi.p - lo.p;
    if (k % 3 === 2 || !(p > lo.p + gap * 0.02 && p < hi.p - gap * 0.02)) p = hi.ok || hi.p / lo.p <= 4 ? (lo.p + hi.p) / 2 : Math.sqrt(lo.p * hi.p);
    const mid = evaluate(p);
    if (mid.ok && close(mid)) return mid.config;
    if (!mid.ok || mid.share > targetSharePercent) hi = mid;
    else lo = mid;
  }
  return hi.ok && Math.abs(hi.share - targetSharePercent) < Math.abs(lo.share - targetSharePercent) ? hi.config : lo.config;
}

/** Async bisection on a log scale: the x in [lo, hi] (both > 0) where the increasing, measured
 * `f` (e.g. a quick simulation) reaches `target`. */
export async function solveIncreasingAsync(
  f: (x: number) => Promise<number>,
  target: number,
  lo: number,
  hi: number,
  steps: number,
  onProgress?: (fraction: number) => void
): Promise<number> {
  for (let i = 0; i < steps; i++) {
    const mid = Math.sqrt(lo * hi);
    if ((await f(mid)) < target) lo = mid;
    else hi = mid;
    onProgress?.((i + 1) / steps);
  }
  return Math.sqrt(lo * hi);
}
