// What the player has set up, and the round being shown. It never draws balls and never works out a prize:
// rounds arrive as finished results from the host (options.onPlay), and this only reveals them step by step.
import { pickNumbers } from '../engine/draw.js';

export class TableState {
  /**
   * @param {object} o
   * @param {object} o.rules  math profile (pool size, pick limits, card slots)
   * @param {number[]} o.bets allowed bets per card, minor units
   * @param {number} [o.bet] starting bet per card
   * @param {number[][]} [o.cards] starting numbers per card
   * @param {Array} [o.multipliers] NEXT GAME bonuses carried from an earlier session (server's nextMultipliers)
   * @param {() => number} o.rng   for QUICK PICK only (choosing the player's numbers, never the draw)
   */
  constructor({ rules, bets, bet, cards, multipliers, rng }) {
    this.rules = rules;
    this.bets = [...bets].sort((a, b) => a - b);
    const at = this.bets.indexOf(bet);
    this.betIndex = at >= 0 ? at : 0;
    this.rng = rng;
    this.cards = Array.from({ length: rules.maxCards }, (_, i) => ({ marks: [...(cards?.[i] ?? [])] }));
    this.selected = -1; // the one card in play, or -1 for all cards
    this.phase = 'idle'; // 'idle' | 'waiting' (for the host) | 'drawing' | 'over'
    this.result = null;
    this.shown = 0; // balls of the result revealed so far
    this.multipliers = Array.from({ length: rules.maxCards }, (_, i) => multipliers?.[i] ?? null);
  }

  get betPerCard() { return this.bets[this.betIndex]; }
  get busy() { return this.phase === 'waiting' || this.phase === 'drawing'; }
  get drawing() { return this.phase === 'drawing'; }
  get balls() { return this.result?.drawnBalls ?? []; }
  get drawn() { return new Set(this.balls.slice(0, this.shown)); }

  /** Only selected cards with enough numbers play. */
  isPlaying(i) {
    return (this.selected < 0 || this.selected === i) && this.cards[i].marks.length >= this.rules.minPicks;
  }
  get playingCount() { return this.cards.filter((_, i) => this.isPlaying(i)).length; }
  /** True when every card slot plays this round: the ALL CARDS bonus levels and the combined number cap apply. */
  get allCardsActive() { return this.playingCount === this.rules.maxCards; }
  /** Numbers marked on all cards together. */
  get totalMarks() { return this.cards.reduce((n, c) => n + c.marks.length, 0); }
  /** The NEXT GAME multiplier card i plays for: its ALL CARDS level (A 2x, B 3x, C 4x, D 5x) or the standard one. */
  bonusLevel(i, allActive = this.allCardsActive) {
    return allActive && this.rules.allCardsBonus ? this.rules.allCardsBonus[i] : this.rules.bonusMultiplier;
  }
  /**
   * Most numbers card i may hold: maxPicks, or less if every other card has enough numbers to play, so that all
   * cards together never pass rules.maxTotalPicks.
   */
  room(i) {
    const { maxPicks, minPicks, maxTotalPicks } = this.rules;
    if (!maxTotalPicks) return maxPicks;
    const others = this.cards.filter((_, j) => j !== i);
    if (others.some((c) => c.marks.length < minPicks)) return maxPicks;
    return Math.max(0, Math.min(maxPicks, maxTotalPicks - others.reduce((n, c) => n + c.marks.length, 0)));
  }
  get totalBet() { return this.betPerCard * this.playingCount; }

  /** The round request sent to the host: card numbers and the bet. The host charges, draws and scores. */
  request() {
    return {
      betPerCard: this.betPerCard,
      totalBet: this.totalBet,
      cards: this.cards.map((c, i) => (this.isPlaying(i) ? { numbers: [...c.marks] } : null)),
    };
  }

  /** The bonus card i has waiting, if it would apply with the current bet and numbers; else null. */
  pendingBonus(i) {
    const b = this.multipliers[i];
    return b && b.multiplier === this.bonusLevel(i) && b.betPerCard === this.betPerCard
      && b.pickCount === this.cards[i].marks.length && this.isPlaying(i) ? b : null;
  }
  /** Cards whose waiting bonus a change would forfeit, given the state after that change. */
  forfeits(change) {
    const before = this.cards.map((_, i) => !!this.pendingBonus(i));
    const snapshot = {
      cards: this.cards.map((c) => ({ marks: [...c.marks] })),
      betIndex: this.betIndex, selected: this.selected, phase: this.phase, result: this.result, shown: this.shown,
    };
    change();
    const lost = before.flatMap((had, i) => (had && !this.pendingBonus(i) ? [i] : []));
    Object.assign(this, snapshot);
    return lost;
  }

  // --- the round, as received -----------------------------------------------------------------
  /** Player pressed PLAY: wait for the host. Returns the request, or null if nothing can play. */
  begin() {
    if (this.busy || this.blocked()) return null;
    this.phase = 'waiting';
    this.result = null;
    this.shown = 0;
    return this.request();
  }
  /** The host's finished result arrived: reveal it. */
  accept(result) {
    this.result = result;
    this.shown = 0;
    this.phase = 'drawing';
  }
  /** The host refused or failed: nothing was played. */
  abort() {
    this.phase = 'idle';
    this.result = null;
  }
  reveal() { return this.balls[this.shown++]; }
  finish() {
    if (!this.drawing) return;
    this.shown = this.balls.length;
    this.phase = 'over';
    this.multipliers = this.result.nextMultipliers.map((m) => m ?? null);
  }

  // --- shown figures, all read from the result ------------------------------------------------
  cardResult(i) { return this.result?.cards[i]?.playing ? this.result.cards[i] : null; }
  /** Hits so far on card i (during the reveal it counts revealed balls; final figures come from the result). */
  hits(i) {
    if (!this.result || !this.isPlaying(i)) return 0;
    if (this.phase === 'over') return this.cardResult(i)?.hitCount ?? 0;
    const drawn = this.drawn;
    return this.cards[i].marks.filter((n) => drawn.has(n)).length;
  }
  cardWin(i) { return this.phase === 'over' ? this.cardResult(i)?.win ?? 0 : 0; }
  get win() { return this.phase === 'over' ? this.result.totalWin : 0; }
  /** The multiplier card i plays with in the round being shown (1 if none). */
  activeMultiplier(i) { return this.cardResult(i)?.multiplier ?? 1; }
  /** A win made with a NEXT GAME bonus: the only kind that is announced. */
  bonusWin(i) { return this.cardWin(i) > 0 && this.activeMultiplier(i) > 1; }
  celebrated(i, times) { return this.bonusWin(i) && this.cardWin(i) >= times * this.result.betPerCard; }

  // --- player set-up --------------------------------------------------------------------------
  clearResult() {
    if (this.busy) return;
    this.result = null;
    this.shown = 0;
    this.phase = 'idle';
  }
  select(i) {
    if (this.busy || i === this.selected) return;
    this.clearResult();
    this.selected = i;
  }
  /**
   * ALL CARDS: puts every card in play and gives empty cards numbers; pressed again, re-deals every card.
   * Returns 'total' if a card could not get enough numbers within the combined cap, else 'ok'.
   */
  allCards(count) {
    if (this.busy) return 'busy';
    const empty = this.cards.filter((c) => c.marks.length < this.rules.minPicks);
    const deal = empty.length || this.selected >= 0 ? empty : this.cards;
    this.clearResult();
    this.selected = -1;
    for (const c of deal) c.marks = [];
    const used = new Set(this.cards.flatMap((c) => c.marks));
    const free = pickNumbers(this.rng, this.rules.poolSize, this.rules.poolSize).filter((n) => !used.has(n));
    // Keep room for every card still to be dealt, so the cards together stay within rules.maxTotalPicks.
    const cap = this.rules.maxTotalPicks ?? Infinity;
    let left = cap - this.cards.reduce((n, c) => n + (deal.includes(c) ? 0 : c.marks.length), 0);
    let short = false;
    deal.forEach((c, k) => {
      const reserve = (deal.length - k - 1) * this.rules.minPicks;
      const n = Math.min(count, left - reserve);
      if (n < this.rules.minPicks) { short = true; return; }
      c.marks = free.splice(0, n).sort((a, b) => a - b);
      left -= n;
    });
    return short ? 'total' : 'ok';
  }
  /** 'busy' | 'full' (card at maxPicks) | 'total' (all cards together at maxTotalPicks) | 'ok' */
  toggleMark(i, n) {
    if (this.busy) return 'busy';
    const { marks } = this.cards[i];
    const at = marks.indexOf(n);
    if (at < 0 && marks.length >= this.rules.maxPicks) return 'full';
    if (at < 0 && marks.length >= this.room(i) && marks.length + 1 >= this.rules.minPicks) return 'total';
    this.clearResult();
    if (at < 0) marks.push(n); else marks.splice(at, 1);
    return 'ok';
  }
  /**
   * New numbers for the given cards, keeping how many each has (or `count` for a card with too few, within the
   * combined cap). Returns 'total' if a card was left without numbers because of the cap, else 'ok'.
   */
  quickPick(indexes, count) {
    if (this.busy) return 'busy';
    this.clearResult();
    let short = false;
    for (const i of indexes) {
      const c = this.cards[i];
      let n = c.marks.length >= this.rules.minPicks ? c.marks.length : Math.min(count, this.room(i));
      if (n < this.rules.minPicks) {
        // Fewer than minPicks would not play: pick the most that fits below the cap, or leave the card as it is.
        if (c.marks.length) n = c.marks.length; else { short = true; continue; }
      }
      c.marks = pickNumbers(this.rng, n, this.rules.poolSize).sort((a, b) => a - b);
    }
    return short ? 'total' : 'ok';
  }
  erase(indexes) {
    if (this.busy) return;
    this.clearResult();
    for (const i of indexes) this.cards[i].marks = [];
  }
  canChangeBet(step) {
    const k = this.betIndex + step;
    return !this.busy && k >= 0 && k < this.bets.length;
  }
  changeBet(step) {
    if (!this.canChangeBet(step)) return false;
    this.clearResult();
    this.betIndex += step;
    return true;
  }
  cycleBet() {
    if (this.busy) return;
    this.clearResult();
    this.betIndex = (this.betIndex + 1) % this.bets.length;
  }

  /** Why a round cannot start: { card } needs numbers (-1: any card), { total } too many numbers, or null. */
  blocked() {
    if (!this.playingCount) return { card: this.selected };
    const cap = this.rules.maxTotalPicks;
    if (cap && this.allCardsActive && this.totalMarks > cap) return { total: this.totalMarks };
    return null;
  }
}
