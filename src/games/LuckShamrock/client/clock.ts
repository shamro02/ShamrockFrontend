import type { Ticker } from 'pixi.js';

export type Ease = (t: number) => number;
export const linear: Ease = (t) => t;
export const outCubic: Ease = (t) => 1 - (1 - t) ** 3;
export const inOutSine: Ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;
export const outBack: Ease = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

/** Thrown into pending animations when the player leaves, so a round stops cleanly. */
export class StageDestroyed extends Error {}

interface Job { t: number; dur: number; step: (p: number) => void; ease: Ease; done: () => void; fail: (e: Error) => void; skippable: boolean }

/** Ticker-driven tweens and waits, so all game timing shares the render clock. */
export class Clock {
  private jobs = new Set<Job>();
  private updaters = new Set<(dt: number) => void>();
  private dead = false;

  constructor(private ticker: Ticker) { ticker.add(this.tick); }

  private tick = (ticker: Ticker) => {
    const dt = ticker.deltaMS / 1000;
    for (const u of this.updaters) u(dt);
    for (const job of [...this.jobs]) {
      if (!this.jobs.has(job)) continue;
      job.t += dt;
      const p = Math.min(1, job.t / job.dur);
      job.step(job.ease(p));
      if (p >= 1) { this.jobs.delete(job); job.done(); }
    }
  };

  onUpdate(fn: (dt: number) => void) { this.updaters.add(fn); }

  tween(dur: number, step: (p: number) => void, opts: { ease?: Ease; skippable?: boolean } = {}): Promise<void> {
    if (this.dead) return Promise.reject(new StageDestroyed());
    return new Promise((done, fail) => {
      this.jobs.add({ t: 0, dur: Math.max(dur, 0.001), step, ease: opts.ease ?? linear, done, fail, skippable: opts.skippable ?? false });
    });
  }

  wait(sec: number, skippable = false) { return this.tween(sec, () => {}, { skippable }); }

  /** Jumps every skippable tween straight to its end. */
  skip() {
    for (const job of [...this.jobs]) {
      if (!job.skippable) continue;
      this.jobs.delete(job);
      job.step(job.ease(1));
      job.done();
    }
  }

  destroy() {
    this.dead = true;
    this.ticker.remove(this.tick);
    this.updaters.clear();
    const pending = [...this.jobs];
    this.jobs.clear();
    pending.forEach((job) => job.fail(new StageDestroyed()));
  }
}

/** Runs an animation without waiting for it. */
export const fire = (p: Promise<unknown>) => { p.catch((e) => { if (!(e instanceof StageDestroyed)) throw e; }); };
