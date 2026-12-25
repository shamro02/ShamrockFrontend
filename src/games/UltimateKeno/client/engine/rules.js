// Fixed rules shared by every math profile. A profile adds its own pay tables on top (see profiles.js).

export const BASE_RULES = Object.freeze({
  poolSize: 80, // balls numbered 1..poolSize
  drawCount: 20, // balls drawn each round
  minPicks: 3, // fewest numbers a card may play
  maxPicks: 10, // most numbers a card may play
  maxCards: 4, // card slots per round
  // When every card slot plays in one round, the cards together may hold at most this many numbers.
  maxTotalPicks: 30,
  // NEXT GAME bonus, ALL CARDS only: when every card slot plays, a card that wins without a bonus earns
  // allCardsBonus[i] for its next round, which must again have every card in play, at the same bet per card and
  // the same pick count. A bonus round, won or lost, ends the bonus.
  // With fewer cards in play there is no bonus: level bonusMultiplier = 1 (plain prizes).
  bonusMultiplier: 1,
  // Each level has its own pay tables (profiles.js payTables[level]), tuned so every card returns the same RTP.
  allCardsBonus: Object.freeze([2, 3, 4, 5]),
});

/** The NEXT GAME multiplier card `index` earns: its ALL CARDS level when every slot plays, else 1 (no bonus). */
export function bonusLevel(config, index, allPlaying) {
  return allPlaying && config.allCardsBonus ? config.allCardsBonus[index] : config.bonusMultiplier;
}

/** The pay tables (by pick count) used by cards with bonus level `level`. */
export function payTableFor(config, level = config.bonusMultiplier) {
  const table = config.payTables?.[level] ?? (level === config.bonusMultiplier ? config.payTable : null);
  if (!table) throw new Error(`no pay table for bonus level ${level}x`);
  return table;
}
