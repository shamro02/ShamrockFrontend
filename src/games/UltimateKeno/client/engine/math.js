// Exact (closed-form) return figures for a math profile, including the NEXT GAME bonus.
import { payTableFor } from './rules.js';

const choose = (n, k) => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
};

/** probs[h] = P(h of `picks` numbers are among `draw` balls drawn from `pool`). */
export function hitProbabilities(picks, pool = 80, draw = 20) {
  const total = choose(pool, picks);
  return Array.from({ length: picks + 1 }, (_, h) => (choose(draw, h) * choose(pool - draw, picks - h)) / total);
}

/**
 * Long-run figures for one card playing `picks` numbers every round at a constant bet.
 *
 * The bonus makes each card a two-state Markov chain: NORMAL (x1) and BONUS (xB). A win in NORMAL moves to BONUS;
 * BONUS always returns to NORMAL. With w = P(any win) and E = expected pay per unit bet at x1, the stationary
 * share of BONUS rounds is w / (1 + w), so
 *
 *   RTP = E x (1 + B w) / (1 + w)
 *
 * This is also the most any playing strategy can get: a BONUS round can only follow a winning NORMAL round at the
 * same bet and pick count, so no player can play a larger share of BONUS rounds than the chain does.
 *
 * `level` is the card's bonus multiplier B: config.bonusMultiplier for a card played alone or with fewer than all
 * cards, or its ALL CARDS level (config.allCardsBonus[i]), each with its own pay table.
 */
export function cardStats(config, picks, level = config.bonusMultiplier) {
  const table = payTableFor(config, level)[picks];
  if (!table) throw new Error(`no pay table for ${picks} picks`);
  const probs = hitProbabilities(picks, config.poolSize, config.drawCount);
  let base = 0;
  let w = 0;
  let top = 0;
  probs.forEach((p, h) => {
    const pay = table[h] ?? 0;
    if (pay > 0) { base += p * pay; w += p; top = Math.max(top, pay); }
  });
  const B = level;
  const rtp = (base * (1 + B * w)) / (1 + w);
  return {
    picks,
    level, // the bonus multiplier B
    rtp, // long-run return per unit bet, with the bonus
    baseRtp: base, // without the bonus
    bonusRtp: rtp - base, // what the bonus adds
    hitRate: w, // chance a round pays anything (the same in NORMAL and BONUS rounds)
    maxWin: top * B, // largest possible win on one card, in multiples of its bet
  };
}

/** out[level][picks] = cardStats, for the standard level and every ALL CARDS level. */
export function profileStats(config) {
  const levels = [...new Set([config.bonusMultiplier, ...(config.allCardsBonus ?? [])])];
  const out = {};
  for (const level of levels) {
    out[level] = {};
    for (let p = config.minPicks; p <= config.maxPicks; p++) out[level][p] = cardStats(config, p, level);
  }
  return out;
}
