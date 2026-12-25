// Scoring: pure, deterministic, no randomness. Same inputs, same result, on the server and in tests.
import { bonusLevel, payTableFor } from './rules.js';

/**
 * @typedef {{ multiplier: number, betPerCard: number, pickCount: number }} CardBonus
 *   A NEXT GAME multiplier earned by a card. It only applies if the next round plays that card at the same bet per
 *   card, the same pick count and the same bonus level (2x alone; 2x/3x/4x/5x for cards A-D when all cards play);
 *   otherwise it is forfeited. Keep it server-side between rounds.
 * @typedef {{ numbers: number[] } | null | undefined} CardInput  A card slot; null or missing = not in play.
 */

const fail = (msg) => { throw new Error(`scoreRound: ${msg}`); };

/** Pay table entry as an integer number of hundredths of the bet, so wins stay in integer minor units. */
const hundredths = (pay) => Math.round(pay * 100);

export function validateDraw(drawnBalls, config) {
  if (!Array.isArray(drawnBalls) || drawnBalls.length !== config.drawCount) fail(`drawnBalls must hold ${config.drawCount} numbers`);
  const seen = new Uint8Array(config.poolSize + 1);
  for (const n of drawnBalls) {
    if (!Number.isInteger(n) || n < 1 || n > config.poolSize) fail(`drawn ball ${n} is outside 1..${config.poolSize}`);
    if (seen[n]) fail(`ball ${n} drawn twice`);
    seen[n] = 1;
  }
  return seen;
}

export function validateNumbers(numbers, config, label = 'card') {
  if (!Array.isArray(numbers)) fail(`${label}: numbers must be an array`);
  if (numbers.length < config.minPicks || numbers.length > config.maxPicks) {
    fail(`${label}: ${numbers.length} numbers picked, ${config.minPicks}..${config.maxPicks} allowed`);
  }
  if (!payTableFor(config)[numbers.length]) fail(`${label}: no pay table for ${numbers.length} picks`);
  for (let i = 0; i < numbers.length; i++) {
    const n = numbers[i];
    if (!Number.isInteger(n) || n < 1 || n > config.poolSize) fail(`${label}: number ${n} is outside 1..${config.poolSize}`);
    for (let j = 0; j < i; j++) if (numbers[j] === n) fail(`${label}: number ${n} picked twice`);
  }
}

/** The multiplier a card plays with this round: its earned bonus if still valid at this level, else 1. */
function activeMultiplier(prev, betPerCard, pickCount, level, config) {
  if (!prev) return 1;
  const known = prev.multiplier === config.bonusMultiplier || config.allCardsBonus?.includes(prev.multiplier);
  if (!known) fail(`unknown carried multiplier ${prev.multiplier}`);
  return prev.multiplier === level && prev.betPerCard === betPerCard && prev.pickCount === pickCount ? prev.multiplier : 1;
}

/**
 * Scores one round for every card slot.
 *
 * Per card: win = floor(betPerCard x pay[picks][hits] x activeMultiplier), in integer minor units.
 * `baseWin` is the same without the multiplier; `bonusWin = win - baseWin`.
 * When every card slot plays, a card that wins with no active multiplier earns `config.allCardsBonus[i]`
 * (A 2x, B 3x, C 4x, D 5x) for its next round. With fewer cards in play there is no bonus (level 1). Each level has its own
 * pay table (`config.payTables[level]`) so that every card returns the same RTP.
 * When every card slot plays, the cards together may hold at most `config.maxTotalPicks` numbers.
 *
 * @param {CardInput[]} cards up to config.maxCards slots
 * @param {number[]} drawnBalls the round's balls, in draw order
 * @param {number} betPerCard positive integer, in minor units (e.g. cents)
 * @param {(CardBonus|null)[]|undefined} previousMultipliers the previous round's `nextMultipliers`
 * @param {object} config a math profile (see profiles.js)
 */
export function scoreRound(cards, drawnBalls, betPerCard, previousMultipliers, config) {
  if (!config?.payTable && !config?.payTables) fail('config with a payTable is required');
  if (!Array.isArray(cards) || cards.length > config.maxCards) fail(`cards must be an array of at most ${config.maxCards} slots`);
  if (!Number.isSafeInteger(betPerCard) || betPerCard <= 0) fail('betPerCard must be a positive integer in minor units');
  const drawn = validateDraw(drawnBalls, config);
  const allPlaying = cards.length === config.maxCards && cards.every(Boolean);
  if (allPlaying && config.maxTotalPicks) {
    const total = cards.reduce((n, c) => n + (Array.isArray(c.numbers) ? c.numbers.length : 0), 0);
    if (total > config.maxTotalPicks) fail(`${total} numbers on ${config.maxCards} cards; at most ${config.maxTotalPicks} when all cards play`);
  }

  const results = [];
  const nextMultipliers = [];
  let totalWin = 0;
  let playing = 0;
  for (let i = 0; i < config.maxCards; i++) {
    const card = cards[i];
    if (!card) {
      results.push({ index: i, playing: false, numbers: [], hits: [], hitCount: 0, pay: 0, bonusLevel: 0, multiplier: 1, baseWin: 0, bonusWin: 0, win: 0 });
      nextMultipliers.push(null); // a card that sits out loses any bonus
      continue;
    }
    const { numbers } = card;
    validateNumbers(numbers, config, `card ${i}`);
    playing++;
    const pickCount = numbers.length;
    const level = bonusLevel(config, i, allPlaying);
    const multiplier = activeMultiplier(previousMultipliers?.[i], betPerCard, pickCount, level, config);
    const hits = [];
    for (const n of numbers) if (drawn[n]) hits.push(n);
    const pay = payTableFor(config, level)[pickCount][hits.length] ?? 0;
    const h = hundredths(pay);
    const baseWin = Math.floor((betPerCard * h) / 100);
    const win = Math.floor((betPerCard * h * multiplier) / 100);
    totalWin += win;
    const earns = win > 0 && multiplier === 1 && level > 1; // no bonus with fewer than all cards in play
    nextMultipliers.push(earns ? { multiplier: level, betPerCard, pickCount } : null);
    results.push({
      index: i, playing: true, numbers: [...numbers], hits, hitCount: hits.length, pay, bonusLevel: level, multiplier, baseWin, bonusWin: win - baseWin, win,
    });
  }

  return {
    drawnBalls: [...drawnBalls],
    betPerCard,
    totalBet: betPerCard * playing,
    totalWin,
    cards: results,
    nextMultipliers,
  };
}

/**
 * Structural check of a round result received from a server, before the presentation animates it.
 * It does not recompute pays: the presentation never decides what a round wins. It only refuses results that are
 * malformed or inconsistent with the request (wrong cards, impossible hits, totals that do not add up).
 * @returns {string|null} a reason, or null if the result is usable
 */
export function checkRoundResult(result, request, config) {
  try {
    if (!result || typeof result !== 'object') return 'no result';
    validateDraw(result.drawnBalls, config);
    const drawn = new Set(result.drawnBalls);
    if (!Array.isArray(result.cards) || result.cards.length !== config.maxCards) return 'cards must list every slot';
    if (!Array.isArray(result.nextMultipliers) || result.nextMultipliers.length !== config.maxCards) return 'nextMultipliers must list every slot';
    let sum = 0;
    for (let i = 0; i < config.maxCards; i++) {
      const c = result.cards[i];
      const asked = request?.cards?.[i];
      if (!!c?.playing !== !!asked) return `card ${i}: playing does not match the request`;
      if (!c.playing) continue;
      if (asked.numbers.length !== c.numbers.length || asked.numbers.some((n) => !c.numbers.includes(n))) return `card ${i}: numbers differ from the request`;
      if (!Array.isArray(c.hits) || c.hits.length !== c.hitCount || c.hits.some((n) => !drawn.has(n) || !c.numbers.includes(n))) return `card ${i}: hits are not drawn picks`;
      if (![c.win, c.baseWin, c.bonusWin].every((v) => Number.isSafeInteger(v) && v >= 0) || c.baseWin + c.bonusWin !== c.win) return `card ${i}: win amounts are inconsistent`;
      sum += c.win;
    }
    if (sum !== result.totalWin) return 'totalWin is not the sum of the card wins';
    if (request && result.betPerCard !== request.betPerCard) return 'betPerCard differs from the request';
    return null;
  } catch (e) {
    return e.message;
  }
}
