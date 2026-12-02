import type { Application } from "pixi.js";

type TickerInternals = {
  _tick: (time: number) => void;
  _requestId: number | null;
  started: boolean;
};

/**
 * Keeps an app's ticker running when one frame throws.
 *
 * Pixi's ticker only asks for the next animation frame after the current one finished without
 * an error, so a single exception (in a scene's own animation or in the render itself) stops the
 * game drawing for good. A resize or a lost context has usually just cleared the canvas, so the
 * player is left with a black screen under the working HTML controls. This catches the error,
 * logs it (throttled), and schedules the next frame anyway, so the game draws again on the next
 * good frame.
 *
 * Call once right after `app.init()` resolves.
 */
export function keepRendering(app: Application): void {
  const ticker = app.ticker as unknown as TickerInternals;
  const tick = ticker._tick;
  if (typeof tick !== "function") return;
  let lastLog = 0;
  // Pixi's own tick reads `this._tick` when it schedules the next frame, so it reschedules this
  // wrapper, not the original.
  ticker._tick = (time: number) => {
    try {
      tick(time);
    } catch (err) {
      const now = performance.now();
      if (now - lastLog > 5000) {
        lastLog = now;
        console.error("Game frame failed — still rendering", err);
      }
      if (ticker.started && ticker._requestId === null) {
        ticker._requestId = requestAnimationFrame(ticker._tick);
      }
    }
  };
  // A frame may already be queued with the original function: queue the wrapper instead.
  if (ticker._requestId !== null) {
    cancelAnimationFrame(ticker._requestId);
    ticker._requestId = requestAnimationFrame(ticker._tick);
  }
}
