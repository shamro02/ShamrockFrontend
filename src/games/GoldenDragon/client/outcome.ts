// Structural check of a server outcome before it is animated. It never recomputes or alters
// the result; it only refuses data the reels cannot display.
import { SYMBOLS } from '../math';
import type { SpinOutcome } from './types';

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function validateOutcome(o: unknown): SpinOutcome {
  const fail = (why: string): never => { throw new Error(`Invalid spin outcome: ${why}`); };
  if (!o || typeof o !== 'object') fail('not an object');
  const out = o as SpinOutcome;
  if (!Array.isArray(out.grid) || out.grid.length !== 5) fail('grid must have 5 reels');
  out.grid.forEach((col, r) => {
    if (!Array.isArray(col) || col.length !== 3) fail(`reel ${r + 1} must have 3 rows`);
    col.forEach((id) => { if (!(id in SYMBOLS)) fail(`unknown symbol "${String(id)}" on reel ${r + 1}`); });
  });
  if (!isNum(out.bet) || out.bet <= 0) fail('bet must be a positive number');
  if (!isNum(out.totalWin) || out.totalWin < 0) fail('totalWin must be a number >= 0');
  if (out.balance !== undefined && !isNum(out.balance)) fail('balance, when given, must be a finite number');
  if (!Array.isArray(out.wins)) fail('wins must be an array');
  out.wins.forEach((w, i) => {
    if (!isNum(w.line) || !isNum(w.amount) || !(w.symbol in SYMBOLS)) fail(`wins[${i}] is malformed`);
    if (!Array.isArray(w.cells) || w.cells.length === 0) fail(`wins[${i}].cells must list the winning cells`);
    w.cells.forEach((c) => {
      if (!Array.isArray(c) || !(c[0] >= 0 && c[0] < 5 && c[1] >= 0 && c[1] < 3)) fail(`wins[${i}] has a cell off the grid`);
    });
  });
  return out;
}
