// Small helpers for building the game's elements, and for waits and counters.
type Child = Node | null | undefined;
type Props = Record<string, string | number>;

/** h('button.big', { text }, child, ...): an element with classes, attributes and children. */
export function h<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}`, props: Props = {}, ...children: Array<Child | Child[]>): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = spec.split('.');
  const node = document.createElement(tag) as HTMLElementTagNameMap[K];
  if (classes.length) node.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') node.textContent = String(v);
    else if (k === 'style') node.style.cssText = String(v);
    else node.setAttribute(k, String(v));
  }
  node.append(...children.flat().filter((c): c is Node => c != null));
  return node;
}

export const ASSET_PATH = '/symbols/hot7';
export const assetUrl = (name: string) => `${ASSET_PATH}/${name}.webp`;

export function img(name: string, alt = '', cls = ''): HTMLImageElement {
  const node = h('img', { src: assetUrl(name), alt, draggable: 'false', decoding: 'sync' });
  if (cls) node.className = cls;
  return node;
}

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Props = {}, ...children: Array<SVGElement | SVGElement[]>): SVGElementTagNameMap[K] {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  node.append(...children.flat());
  return node;
}

/** $1,234.50 */
export const money = (n: number): string => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** $20, $0.75: for tight places. */
export const shortMoney = (n: number): string => (Math.abs(n - Math.round(n)) < 0.005 ? `$${Math.round(n).toLocaleString('en-US')}` : money(n));

export const cents = (n: number): number => Math.round(n * 100) / 100;

/** Waits that a tap can cut short. After `stop` they never end, so nothing goes on after the game is gone. */
export class Pacer {
  private pending = new Set<() => void>();
  private stopped = false;

  wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      if (this.stopped) return;
      const done = () => {
        window.clearTimeout(timer);
        this.pending.delete(done);
        if (!this.stopped) resolve();
      };
      const timer = window.setTimeout(done, ms);
      this.pending.add(done);
    });
  }
  skip(): void {
    for (const done of [...this.pending]) done();
  }
  stop(): void {
    this.stopped = true;
    this.skip();
  }
}

/** A number that runs up to its next value. */
export class Counter {
  private value = 0;
  private raf = 0;
  running = false;
  /** `last`: the number stands still after this. */
  constructor(private readonly show: (value: number, last: boolean) => void) {}

  set(to: number, ms = 0, onTick?: () => void): void {
    this.stop();
    const from = this.value;
    if (!ms || from === to) {
      this.value = to;
      this.show(to, true);
      return;
    }
    this.running = true;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      this.value = t === 1 ? to : cents(from + (to - from) * t);
      this.running = t < 1;
      this.show(this.value, t === 1);
      onTick?.();
      if (t < 1) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}
