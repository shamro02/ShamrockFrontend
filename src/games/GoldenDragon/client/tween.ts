// A small tween and timer system driven by one instance's Pixi ticker.
// Every animation and every delayed call goes through here instead of a global animation
// library, setTimeout or setInterval, so destroy() can stop all of them with one clear().

export type Ease = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  outBack: (t: number, s = 1.70158) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2,
  outElastic: (t: number) => (t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin(((t * 10 - 0.75) * 2 * Math.PI) / 3) + 1),
} satisfies Record<string, Ease>;

export interface TweenOptions {
  /** Seconds. */
  duration: number;
  /** Seconds before it starts. */
  delay?: number;
  ease?: Ease;
  /** Extra plays after the first; -1 repeats forever. */
  repeat?: number;
  /** Play every other repeat backwards. */
  yoyo?: boolean;
  onUpdate?: () => void;
  onComplete?: () => void;
}

type Target = object & { destroyed?: boolean };

interface Tween {
  target: Target | null;
  keys: string[];
  from: number[] | null;
  fromOverride: Record<string, number> | null;
  to: number[];
  opts: TweenOptions;
  time: number;
  cycle: number;
  dead: boolean;
}

export interface TweenHandle {
  kill(): void;
}

export class Tweens {
  private list: Tween[] = [];

  /** Animates numeric properties of `target` to `props`. */
  to(target: object, props: Record<string, number>, opts: TweenOptions): TweenHandle {
    return this.add(target, props, null, opts);
  }

  /** Animates numeric properties from `from` to `to`. */
  fromTo(target: object, from: Record<string, number>, to: Record<string, number>, opts: TweenOptions): TweenHandle {
    return this.add(target, to, from, opts);
  }

  /** Calls `fn` after `seconds` (on the ticker: paused with it, cleared with it). */
  after(seconds: number, fn: () => void): TweenHandle {
    const t: Tween = { target: null, keys: [], from: [], fromOverride: null, to: [], opts: { duration: 0, delay: seconds, onComplete: fn }, time: 0, cycle: 0, dead: false };
    this.list.push(t);
    return { kill: () => { t.dead = true; } };
  }

  /** Calls `fn` every `seconds` until killed. */
  every(seconds: number, fn: () => void): TweenHandle {
    let stopped = false;
    let next: TweenHandle;
    const tick = () => {
      if (stopped) return;
      fn();
      if (!stopped) next = this.after(seconds, tick);
    };
    next = this.after(seconds, tick);
    return { kill: () => { stopped = true; next.kill(); } };
  }

  /** Resolves after `seconds`. Never resolves if cleared first. */
  wait(seconds: number): Promise<void> {
    return new Promise((resolve) => this.after(seconds, resolve));
  }

  killOf(target: object): void {
    for (const t of this.list) if (t.target === target) t.dead = true;
  }

  clear(): void {
    for (const t of this.list) t.dead = true;
    this.list = [];
  }

  /** Advances every tween; call once per frame with the elapsed seconds. */
  update(dt: number): void {
    const list = this.list;
    let live = 0;
    for (let i = 0; i < list.length; i++) {
      const t = list[i]!;
      if (!t.dead) this.step(t, dt);
      if (!t.dead) list[live++] = t;
    }
    // Tweens added during the loop were appended after `list.length` was read: keep them.
    list.length = live;
  }

  private add(target: object, to: Record<string, number>, from: Record<string, number> | null, opts: TweenOptions): TweenHandle {
    const keys = Object.keys(to);
    const t: Tween = { target: target as Target, keys, from: null, fromOverride: from, to: keys.map((k) => to[k]!), opts, time: 0, cycle: 0, dead: false };
    // fromTo applies its start values immediately, as if the tween were already at 0.
    if (from) for (const k of keys) if (k in from) (target as Record<string, number>)[k] = from[k]!;
    this.list.push(t);
    return { kill: () => { t.dead = true; } };
  }

  private step(t: Tween, dt: number): void {
    if (t.target?.destroyed) { t.dead = true; return; }
    t.time += dt;
    const { delay = 0, duration, repeat = 0, yoyo = false, onUpdate, onComplete } = t.opts;
    if (t.time < delay) return;
    const target = t.target as Record<string, number> | null;
    if (target && !t.from) t.from = t.keys.map((k) => t.fromOverride?.[k] ?? target[k] ?? 0);

    const local = t.time - delay;
    let k = duration > 0 ? Math.min(1, local / duration) : 1;
    const done = local >= duration;
    if (yoyo && t.cycle % 2 === 1) k = 1 - k;
    if (target) {
      const e = (t.opts.ease ?? ease.outQuad)(k);
      t.keys.forEach((key, i) => { target[key] = t.from![i]! + (t.to[i]! - t.from![i]!) * e; });
    }
    onUpdate?.();
    if (!done) return;
    if (repeat === -1 || t.cycle < repeat) {
      t.cycle++;
      t.time = delay + (local - duration);
      return;
    }
    t.dead = true;
    onComplete?.();
  }
}
