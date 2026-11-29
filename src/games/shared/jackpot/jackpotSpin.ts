/**
 * Jackpot wins in the slot games (GameJackpotBar show="slot" → SlotJackpot.tsx).
 *
 * When the jackpot picks this player (their hit is ready — the jackpot stream's "pending"), their
 * game shows the congratulations card without needing a spin: straight away, or — if a spin is
 * playing — once it has finished and shown its result, 2 seconds later. The jackpot is paid when the
 * card is clicked. Until then the game's next spin waits (jackpotGate, awaited by ensureHold).
 */

/**
 * TESTING SWITCH (every slot game with the jackpot bar) — true: after EVERY spin the congratulations
 * card shows a MINI or MINOR award of $0 (2 seconds after the spin ends) — nothing is paid, no
 * balance or jackpot pool changes. false: only real jackpot wins. Set back to false before going live.
 */
export const TEST_JACKPOT_SHOW = false;

/** Games with a jackpot card showing (or about to) — their next spin waits. */
const active = new Set<string>();
const waiters = new Map<string, (() => void)[]>();

export function setJackpotActive(gameId: string, on: boolean): void {
  if (on) {
    active.add(gameId);
    return;
  }
  active.delete(gameId);
  const list = waiters.get(gameId);
  waiters.delete(gameId);
  list?.forEach((resolve) => resolve());
}

/** Resolves once this game has no jackpot card showing (right away when it has none). */
export function jackpotGate(gameId: string): Promise<void> {
  if (!active.has(gameId)) return Promise.resolve();
  return new Promise((resolve) => {
    const list = waiters.get(gameId) ?? [];
    list.push(resolve);
    waiters.set(gameId, list);
  });
}
