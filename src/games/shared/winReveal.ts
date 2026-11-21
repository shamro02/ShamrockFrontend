/**
 * The pause between the reels landing and a win card / free-spins banner appearing, so the player
 * first sees the winning pattern (the paylines and symbol highlights play straight away) and only
 * then the card covers the reels. Games await this inside their spin, while the spin is still
 * locked, so autoplay / SPIN can't start the next spin before the card shows. Spins that show no
 * card don't wait.
 */
export const WIN_REVEAL_DELAY_MS = 1750;

export function waitWinReveal(ms: number = WIN_REVEAL_DELAY_MS): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
