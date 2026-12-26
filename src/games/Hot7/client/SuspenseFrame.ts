import { h, img } from './dom';

const SPARKLES = 10;

/** Neon frame with twinkling stars, around the reel that could complete a feature. */
export class SuspenseFrame {
  readonly el: HTMLDivElement;

  constructor() {
    const sparkles = Array.from({ length: SPARKLES }, (_, i) => {
      const star = h('i');
      this.place(star, i);
      star.style.animationDelay = `${-Math.random() * 0.9}s`;
      // Each star moves to a new spot whenever it has faded out.
      star.addEventListener('animationiteration', () => this.place(star, i));
      return star;
    });
    this.el = h('div.suspense', { 'aria-hidden': 'true' }, img('suspense_frame'), sparkles);
  }

  /** One star stays near each corner; the rest roam the edges, mostly the sides. */
  private place(star: HTMLElement, i: number): void {
    const near = () => Math.random() * 5;
    const along = () => Math.random() * 100;
    let x: number, y: number;
    if (i < 4) [x, y] = [i % 2 ? 100 - near() : near(), i < 2 ? near() : 100 - near()];
    else if (i < 8) [x, y] = [i % 2 ? 100 : 0, along()];
    else [x, y] = [along(), i % 2 ? 100 : 0];
    star.style.left = `${x}%`;
    star.style.top = `${y}%`;
    star.style.setProperty('--size', `${16 + Math.random() * 22}px`);
    star.style.setProperty('--tint', Math.random() < 0.5 ? '#fff' : '#ffe27a');
  }

  show(reel: number): void {
    this.el.style.setProperty('--reel', String(reel));
    this.el.classList.add('on');
  }
  hide(): void {
    this.el.classList.remove('on');
  }
  get active(): boolean {
    return this.el.classList.contains('on');
  }
}
