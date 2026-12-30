import type { Ticker } from 'pixi.js';

export type Ease = (t: number) => number;
export const linear: Ease = (t) => t;
export const outCubic: Ease = (t) => 1 - (1 - t) ** 3;
export const inQuad: Ease = (t) => t * t;
export const outBack: Ease = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

/** Thrown into pending animations when the stage is destroyed, so async flows stop cleanly. */
export class StageDestroyed extends Error {}

interface Job { t: number; ms: number; ease: Ease; update: (v: number) => void; done: () => void; fail: (e: Error) => void }

/** Minimal promise-based tween runner driven only by the PixiJS ticker. */
export class Tweens {
  /** Global animation speed (FAST button). */
  speed = 1;
  private jobs = new Set<Job>();
  private dead = false;

  constructor(private ticker: Ticker) { ticker.add(this.tick); }

  private tick = (ticker: Ticker) => {
    const dt = ticker.deltaMS * this.speed;
    for (const j of [...this.jobs]) {
      j.t += dt;
      if (j.t < 0) continue;
      const p = Math.min(j.t / j.ms, 1);
      j.update(j.ease(p));
      if (p === 1) { this.jobs.delete(j); j.done(); }
    }
  };

  to(ms: number, update: (v: number) => void, ease: Ease = linear, delay = 0): Promise<void> {
    if (this.dead) return Promise.reject(new StageDestroyed());
    return new Promise((done, fail) => this.jobs.add({ t: -delay, ms: Math.max(ms, 1), ease, update, done, fail }));
  }

  /** Stopped: nothing more will move (the player left the game). */
  get stopped() { return this.dead; }

  wait(ms: number) { return this.to(ms, () => {}); }

  destroy() {
    this.dead = true;
    this.ticker.remove(this.tick);
    const pending = [...this.jobs];
    this.jobs.clear();
    pending.forEach((j) => j.fail(new StageDestroyed()));
  }
}

/** Run an animation without awaiting it. */
export const fire = (p: Promise<unknown>) => { p.catch((e) => { if (!(e instanceof StageDestroyed)) throw e; }); };
