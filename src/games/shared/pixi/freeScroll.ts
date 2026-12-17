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

/** Every spin lasts this long, counted from SPIN to the last reel's stop (turbo: × the game's speed). */
export const SPIN_TOTAL_MS = 3000;
/** Between two reels' stops. */
export const STOP_STAGGER_MS = 300;
/** A late answer (slow connection or server): the first reel lands this long after it arrives… */
export const LATE_FIRST_MS = 300;
/** …and each next reel this much later. */
export const LATE_STAGGER_MS = 120;

/**
 * When reel `i` (of `reelCount`) stops, in ms from SPIN: the last one at SPIN_TOTAL_MS, the ones before it
 * STOP_STAGGER_MS apart. `speed`: the game's turbo factor.
 */
export function stopAtMs(i: number, reelCount: number, speed = 1): number {
  return (SPIN_TOTAL_MS - (reelCount - 1 - i) * STOP_STAGGER_MS) * speed;
}

/** The quick landing reel `i` gets after an answer that came too late for stopAtMs. */
export function lateLandingMs(i: number, speed = 1): number {
  return (LATE_FIRST_MS + i * LATE_STAGGER_MS) * speed;
}

/**
 * For a game that counts its spin in cells scrolled from SPIN (at `msPerCell` each) before a `decelMs`
 * landing: how many cells reel `i` scrolls so that it stops at stopAtMs. When the answer came late,
 * `earliest` (the first cell count reel 0 can still land on) plus a short stagger instead.
 */
export function spinCellsFor(i: number, reelCount: number, msPerCell: number, decelMs: number, earliest: number, speed = 1): number {
  const timed = Math.round((stopAtMs(i, reelCount, speed) - decelMs) / msPerCell);
  const late = earliest + Math.round((i * LATE_STAGGER_MS * speed) / msPerCell);
  return Math.max(timed, late);
}

/** The first reel's landing (its slow-down to a stop); the others STOP_STAGGER_MS each longer. */
export const FIRST_LANDING_MS = 900;

/**
 * Every spin takes SPIN_TOTAL_MS from SPIN, however quick the answer. A scene's spin(result) first
 * awaits this: when the answer came early, the reels keep scrolling at full speed (FreeScroll) until it's
 * time for their usual landing, so they don't slow down over the whole wait. Resolves at once when the
 * answer is late, or when the reels weren't scrolling (`startedAt` null).
 */
export function preSpinHold(startedAt: number | null, reelCount: number, speed = 1): Promise<void> {
  if (startedAt === null) return Promise.resolve();
  const waited = performance.now() - startedAt;
  const hold = stopAtMs(0, reelCount, speed) - FIRST_LANDING_MS * speed - waited;
  return hold > 0 ? new Promise((resolve) => window.setTimeout(resolve, hold)) : Promise.resolve();
}

/**
 * How long reel `i` lands for in a scene's spin(result) (after preSpinHold). The reels have been
 * scrolling since `startedAt` (startSpin; null: they start now, with the usual landing times).
 *
 * A quick answer lands every reel at its stopAtMs, so the spin ends SPIN_TOTAL_MS after SPIN. An answer
 * later than that can't be shown before it arrives, so the reels then stop right after it
 * (lateLandingMs) with no spin time added. `extraMs` (an anticipation pause on a reel) is kept on top.
 */
export function preSpinLanding(startedAt: number | null, reelCount: number, speed = 1) {
  const waited =
    startedAt === null
      ? stopAtMs(0, reelCount, speed) - FIRST_LANDING_MS * speed
      : Math.max(0, performance.now() - startedAt);
  return (i: number, extraMs = 0): number =>
    Math.max(stopAtMs(i, reelCount, speed) - waited, lateLandingMs(i, speed)) + extraMs;
}
