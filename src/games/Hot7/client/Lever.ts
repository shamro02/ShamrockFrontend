import { h, img } from './dom';

const MAX_ANGLE = (112 * Math.PI) / 180; // full pull, from upright to past level
const ROD = 543 / 840; // pivot to ball centre, as a share of the image height
const PULL_AT = 0.4; // a drag this far down starts a spin
const DOWN_MS = 230;
const BACK_MS = 750;

/**
 * The spin lever. One image is shown three times, each clipped to a part: the bracket stays on the frame,
 * the rod shortens towards its pivot as it tips forward, and the ball rides on the end of the rod.
 */
export class Lever {
  onPull: () => void = () => {};
  readonly el: HTMLButtonElement;
  /** 0 upright, 1 fully down. */
  private position = 0;
  private raf = 0;

  constructor() {
    this.el = h('button.lever', { type: 'button', 'aria-label': 'Pull the lever to spin' }, ['base', 'rod', 'ball'].map((part) => img('spin-handle', '', `lever-${part}`)));
    this.bindDrag();
  }

  private set(position: number): void {
    this.position = position;
    const angle = position * MAX_ANGLE;
    this.el.style.setProperty('--s', Math.cos(angle).toFixed(4));
    this.el.style.setProperty('--near', Math.sin(angle).toFixed(4));
  }

  private animate(ms: number, at: (t: number) => number, done?: () => void): void {
    cancelAnimationFrame(this.raf);
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      this.set(at(t));
      if (t < 1) this.raf = requestAnimationFrame(step);
      else done?.();
    };
    this.raf = requestAnimationFrame(step);
  }

  /** Runs whenever a spin starts. After a drag the lever is already down. */
  pull(): void {
    const from = this.position;
    if (from < PULL_AT) this.animate(DOWN_MS, (t) => from + (1 - from) * t * t, () => this.release());
    else this.release();
  }

  private release(): void {
    const from = this.position;
    // Damped spring with a small bounce off the upright stop.
    this.animate(BACK_MS, (t) => (t === 1 ? 0 : from * Math.abs(Math.exp(-5 * t) * Math.cos(8 * t))));
  }

  private bindDrag(): void {
    let start: PointerEvent | null = null;
    let dragged = false;
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      start = e;
      dragged = false;
      this.el.setPointerCapture(e.pointerId);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!start) return;
      const box = this.el.getBoundingClientRect();
      // The lever is taller than wide, unless the page is turned sideways on a phone: "down" is then to
      // the left on the screen.
      const turned = box.width > box.height;
      const down = turned ? start.clientX - e.clientX : e.clientY - start.clientY;
      if (!dragged && Math.abs(down) < 6) return;
      dragged = true;
      cancelAnimationFrame(this.raf);
      // Keeps the ball under the finger.
      const s = 1 - down / (Math.max(box.width, box.height) * ROD);
      this.set(Math.acos(Math.min(1, Math.max(Math.cos(MAX_ANGLE), s))) / MAX_ANGLE);
    });
    const end = (spin: boolean) => {
      if (!start) return;
      start = null;
      if (!dragged) return;
      const pulled = spin && this.position >= PULL_AT;
      if (pulled) this.onPull(); // only moves the lever if a spin could start
      this.release();
    };
    this.el.addEventListener('pointerup', () => end(true));
    this.el.addEventListener('pointercancel', () => end(false));
    this.el.addEventListener('click', () => {
      if (dragged) dragged = false; // the end of a drag, already handled
      else this.onPull();
    });
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.onPull = () => {};
  }
}
