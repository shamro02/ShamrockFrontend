import { useEffect, useRef, useState } from "react";

/**
 * Keeps a game from being left blank when the phone drops its WebGL context.
 *
 * Phones (iPhones especially) can take a page's WebGL context away at any time — low graphics
 * memory, the app being switched away from or the screen locked while a game loads, the GPU
 * process restarting. The game's canvas then goes blank while its HTML control bar stays, which
 * is exactly what players saw. PixiJS already asks the browser to give the context back and,
 * when it does, re-uploads everything and carries on drawing (tested: the scene comes back as
 * it was). What was missing:
 *   - nobody noticed: `webglcontextlost` doesn't bubble, so the old listener on the page's
 *     wrapper div never ran. Here it's caught on `document` in the CAPTURE phase, which does see
 *     it for any canvas on the page;
 *   - nothing was shown meanwhile, and nothing was offered when the browser never gives the
 *     context back.
 *
 * So: while a game canvas's context is lost this shows "Restoring graphics…" over the game; it
 * disappears by itself once the browser restores it (PixiJS redraws). If that hasn't happened
 * after GIVE_UP_MS, it offers a reload. The game is never restarted automatically — that could
 * cut a spin or a free-spins round short — reloading is the player's choice.
 *
 * Render one <GraphicsRecovery /> on each game page (GamePage, the Fish game route).
 */

/** how long to wait for the browser to give the context back before offering a reload */
const GIVE_UP_MS = 6000;

type State = "ok" | "restoring" | "failed";

export function GraphicsRecovery() {
  const [state, setState] = useState<State>("ok");
  const lost = useRef(new Set<HTMLCanvasElement>());
  const timer = useRef<number>();

  useEffect(() => {
    const update = () => {
      // canvases taken off the page meanwhile (a game being closed) don't count
      for (const c of lost.current) if (!c.isConnected) lost.current.delete(c);
      if (lost.current.size === 0) {
        window.clearTimeout(timer.current);
        timer.current = undefined;
        setState("ok");
      }
    };

    const onLost = (e: Event) => {
      const canvas = e.target;
      if (!(canvas instanceof HTMLCanvasElement)) return;
      // Let the browser restore it (PixiJS does this too; harmless to repeat).
      e.preventDefault();
      // A game closing frees its own context the same way — check on the next tick whether this
      // canvas is still on the page before treating it as a real loss.
      window.setTimeout(() => {
        if (!canvas.isConnected) return;
        lost.current.add(canvas);
        setState((s) => (s === "failed" ? s : "restoring"));
        if (timer.current === undefined) {
          timer.current = window.setTimeout(() => {
            timer.current = undefined;
            update();
            if (lost.current.size > 0) setState("failed");
          }, GIVE_UP_MS);
        }
      }, 0);
    };
    const onRestored = (e: Event) => {
      if (e.target instanceof HTMLCanvasElement) lost.current.delete(e.target);
      update();
    };

    document.addEventListener("webglcontextlost", onLost, true);
    document.addEventListener("webglcontextrestored", onRestored, true);
    return () => {
      document.removeEventListener("webglcontextlost", onLost, true);
      document.removeEventListener("webglcontextrestored", onRestored, true);
      window.clearTimeout(timer.current);
      timer.current = undefined;
      lost.current.clear();
    };
  }, []);

  if (state === "ok") return null;

  return (
    <div
      role="alert"
      className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-4 bg-slate-950/85 px-10 text-center text-slate-100"
    >
      {state === "restoring" ? (
        <>
          <span className="h-9 w-9 animate-spin rounded-full border-4 border-amber-400/30 border-t-amber-400" aria-hidden />
          <p className="text-base font-bold">Restoring graphics…</p>
          <p className="text-sm text-slate-400">Your game and balance are safe.</p>
        </>
      ) : (
        <>
          <p className="text-lg font-bold">The game's graphics stopped</p>
          <p className="max-w-sm text-sm text-slate-400">
            Your phone paused the game's graphics (this can happen when it's low on memory). Your balance is safe.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-full bg-gradient-to-b from-amber-400 to-amber-500 px-6 py-2.5 text-sm font-semibold text-slate-950 hover:brightness-110"
          >
            Tap to reload
          </button>
        </>
      )}
    </div>
  );
}
