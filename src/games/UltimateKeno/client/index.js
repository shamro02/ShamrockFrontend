// Public API of the game client.
//
//   import { start, destroy } from 'ultimate-keno';
//   await start(element, { onPlay: (request) => api.playRound(request), assetPath: '/games/keno/' });
//   destroy();
//
// The rules engine (for the server, simulations and tests) is a separate entry: 'ultimate-keno/engine'.
import { createGame } from './view/game.js';

export { ASSET_MANIFEST } from './view/assets.js';
export { GAME_NAME } from './view/config.js';

let current = null; // the game on the page: one at a time
let starting = null;

/**
 * Mounts the game inside `container` (which it fills; give the container a size). Any game already running is
 * destroyed first. Resolves once the first frame is ready.
 * @param {HTMLElement} container
 * @param {import('./index').GameOptions} options
 * @returns {Promise<import('./index').GameController>}
 */
export async function start(container, options) {
  destroy();
  const pending = createGame(container, options);
  starting = pending;
  // destroy() called while this start is still loading must stop it as soon as it is ready.
  const game = await pending;
  if (starting !== pending) {
    game.destroy();
    return game;
  }
  starting = null;
  current = game;
  return game;
}

/**
 * Destroys the running game: the PixiJS application and canvas, textures it loaded, sounds and the audio context,
 * its input listeners and resize observer, and every animation and timer. Safe to call at any time, repeatedly.
 */
export function destroy() {
  if (starting) {
    const pending = starting;
    starting = null;
    pending.then((g) => g.destroy(), () => {});
  }
  current?.destroy();
  current = null;
}
