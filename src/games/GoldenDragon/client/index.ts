// The game's screen, delivered as its own project (PixiJS). It never decides a result: it asks for one
// (requestSpin) and animates it.
import { SlotGame } from './SlotGame';
import type { GameHandle, GameOptions } from './types';

/**
 * Mounts the game inside `container` (which must have a size) and resolves once the first frame
 * is drawn. Everything the game creates lives inside `container` and is removed by destroy().
 */
export async function start(container: HTMLElement, options: GameOptions): Promise<GameHandle> {
  const game = new SlotGame(container, options);
  const handle: GameHandle = {
    spin: () => game.spin(),
    presentOutcome: (outcome) => game.presentOutcome(outcome),
    get bet() { return game.bet; },
    setBet: (bet) => game.setBet(bet),
    setBalance: (balance) => game.setBalance(balance),
    setEnabled: (enabled) => game.setEnabled(enabled),
    openInfo: () => game.openInfo(),
    stopAutoPlay: () => game.stopAutoPlay(),
    toggleAutoPlay: () => game.toggleAutoPlay(),
    setTurbo: (turbo) => game.setTurbo(turbo),
    quickStop: () => game.quickStop(),
    setBottomInset: (height) => game.setBottomInset(height),
    getStats: () => game.getStats(),
    destroy: () => {
      game.destroy();
    },
  };
  const { signal } = options;
  if (signal) {
    if (signal.aborted) handle.destroy();
    else signal.addEventListener('abort', () => handle.destroy(), { once: true });
  }
  try {
    await game.init();
  } catch (e) {
    handle.destroy();
    throw e;
  }
  return handle;
}

export type { Controls, GameEvent, GameHandle, GameOptions, SpinOutcome } from './types';
