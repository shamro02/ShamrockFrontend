/** A win of at least this many times the bet is a Big Win: banner, coins and lights around the reel frame. */
export const BIG_WIN_X = 10;
/** How long the Big Win celebration runs before it fades. */
export const BIG_WIN_SECONDS = 7;
/** All winning lines show together for this long, then each one in turn. Winning symbols make one full turn in it. */
export const LINE_SECONDS = 1.5;

/** How long autoplay leaves a win on screen: every line once, and a Big Win to its end. */
export const winShowSeconds = (lines: number, bigWin: boolean) => Math.max(LINE_SECONDS * (lines > 1 ? lines + 1 : 1.5), bigWin ? BIG_WIN_SECONDS : 0);
