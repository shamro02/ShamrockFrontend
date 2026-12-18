import type { Container } from "pixi.js";

/**
 * Reels that start the moment SPIN is pressed, before the server's answer is in.
 *
 * A spin's result comes from the server (shared/serverPlay.ts), which takes a moment on a phone
 * connection. Instead of waiting for it with the reels standing still, a game calls its scene's
 * startSpin() right away: every reel scrolls at a steady speed through random symbols (FreeScroll).
 * When the answer arrives, the scene's spin(result) carries on from that movement — each reel's
 * usual landing animation, started at the speed the reel is already moving, so there's no jump — and
 * lands exactly on the server's result. If the answer is slow the reels simply keep scrolling.
 * Nothing here decides or changes a result: it only fills the wait.
 */

/** Cells kept ready above the window while scrolling. */
const AHEAD_CELLS = 10;
/** A cell scrolled this many cells below the window's top edge is dropped. */
const DROP_BELOW_CELLS = 10;

export interface FreeScrollReel {
  /** The strip that moves (its y grows as the symbols move down). */
  container: Container;
  cellHeight: number;
  /** Container-space y of the topmost cell's top edge. */
  topY(): number;
  /** Adds `count` random cells above the topmost one (topY moves up by count cells). */
  addAbove(count: number): Container[];
  /** Called every frame with the speed (px/ms) — e.g. for a motion stretch. */
  onSpeed?(pxPerMs: number): void;
}

/** A reel scrolling down at a steady speed until stop() — see the comment above. */
export class FreeScroll {
  private raf = 0;
  private last = performance.now();
  private added: Container[] = [];
  private stopped = false;

  constructor(
    private reel: FreeScrollReel,
    /** px per ms. */
    readonly speed: number
  ) {
    this.fill();
    this.raf = requestAnimationFrame(this.tick);
  }

  private fill(): void {
    const missing = Math.ceil((AHEAD_CELLS * this.reel.cellHeight - room(this.reel)) / this.reel.cellHeight);
    if (missing > 0) this.added.push(...this.reel.addAbove(missing));
  }

  private tick = (now: number) => {
    if (this.stopped || this.reel.container.destroyed) return;
    // a long frame (tab in the background) doesn't jump the strip
    const dt = Math.min(Math.max(now - this.last, 0), 50);
    this.last = now;
    this.reel.container.y += this.speed * dt;
    this.reel.onSpeed?.(this.speed);
    this.fill();
    const dropAt = DROP_BELOW_CELLS * this.reel.cellHeight - this.reel.container.y;
    this.added = this.added.filter((cell) => {
      if (cell.destroyed) return false;
      if (cell.y <= dropAt) return true;
      cell.parent?.removeChild(cell);
      cell.destroy({ children: true });
      return false;
    });
    this.raf = requestAnimationFrame(this.tick);
  };

  /** Stops scrolling (the reel stays where it is): the landing animation takes over from here. */
  stop(): void {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
  }
}

/** Px of cells waiting above the reel window. */
export function room(reel: Pick<FreeScrollReel, "container" | "topY">): number {
  return Math.max(0, -reel.container.y - reel.topY());
}

/**
 * How many filler cells a landing should add so that, after FreeScroll, its ease-out
 * (1 - (1 - t)^power over `duration` ms) starts at the speed the reel already has — no visible jump.
 * `targetCells`: the result cells added on top of the filler.
 */
export function fillerToMatch(
  reel: Pick<FreeScrollReel, "container" | "topY" | "cellHeight">,
  speed: number,
  duration: number,
  targetCells: number,
  power = 3
): number {
  // an ease-out of that power starts at power × distance / duration
  const distance = (speed * duration) / power;
  return Math.max(0, Math.round((distance - room(reel)) / reel.cellHeight) - targetCells);
}

/** The speed (px/ms) an ease-out of that power starts at, over `cells` cells in `duration` ms. */
export function startSpeed(cells: number, cellHeight: number, duration: number, power = 3): number {
  return (power * cells * cellHeight) / Math.max(duration, 1);
}

/**
 * The time a scene's spin(result) takes off every reel's landing when the reels have already been
 * scrolling since `startedAt` (startSpin): the spin then ends when it would have if the answer had
 * come at once. At most `maxShare` of the first reel's time: a late answer goes straight into the
 * landing (the wait already counted as spin time), and the first reel still gets 30% of its
 * usual landing so it doesn't snap.
 */
export function preSpinCut(startedAt: number | null, firstReelMs: number, maxShare = 0.7): number {
  if (startedAt === null) return 0;
  return Math.max(0, Math.min(performance.now() - startedAt, firstReelMs * maxShare));
}
