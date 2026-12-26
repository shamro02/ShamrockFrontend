import { h } from './dom';
import type { Pictures } from './assets';

interface Ember { x: number; y: number; v: number; s: number; p: number }
interface Coin { x: number; y: number; vx: number; vy: number; g: number; r: number; a: number }

/** Rising embers behind the cabinet and coin bursts in front of it. */
export class Effects {
  readonly back = h('canvas.embers');
  readonly front = h('canvas.coins');
  private embers: Ember[] = [];
  private coins: Coin[] = [];
  private dirty = false;
  private raf = 0;
  private last = performance.now();
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly coin: HTMLImageElement | undefined;

  constructor(pictures: Pictures) {
    this.coin = pictures.get('icon_winning_coin');
  }

  start(): void {
    if (!this.calm) this.embers = Array.from({ length: 45 }, () => this.ember(true));
    const loop = (now: number) => {
      this.draw(Math.min(0.05, (now - this.last) / 1000));
      this.last = now;
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  resize(width: number, height: number): void {
    for (const c of [this.back, this.front]) {
      c.width = width;
      c.height = height;
    }
  }

  private ember(anywhere: boolean): Ember {
    return {
      x: Math.random() * this.back.width,
      y: anywhere ? Math.random() * this.back.height : this.back.height + 10,
      v: 30 + Math.random() * 90,
      s: 1 + Math.random() * 2.4,
      p: Math.random() * 6.3,
    };
  }

  burst(count: number): void {
    if (this.calm) return;
    const { width: w, height: hgt } = this.front;
    const k = Math.min(w, hgt) / 700;
    for (let i = 0; i < count; i++) {
      this.coins.push({
        x: w / 2 + (Math.random() - 0.5) * w * 0.3, y: hgt * 0.62,
        vx: (Math.random() - 0.5) * 900 * k, vy: -(500 + Math.random() * 700) * k,
        g: 1500 * k, r: (14 + Math.random() * 14) * Math.max(0.7, k), a: Math.random() * 6.3,
      });
    }
  }

  private draw(dt: number): void {
    const b = this.back.getContext('2d');
    if (b && this.embers.length) {
      b.clearRect(0, 0, this.back.width, this.back.height);
      this.embers.forEach((e, i) => {
        e.y -= e.v * dt;
        e.p += dt * 2;
        if (e.y < -10) this.embers[i] = this.ember(false);
        b.globalAlpha = 0.35 + 0.35 * Math.sin(e.p * 2);
        b.fillStyle = e.s > 2.2 ? '#ffe08a' : '#ff9a2e';
        b.beginPath();
        b.arc(e.x + Math.sin(e.p) * 14, e.y, e.s, 0, 6.3);
        b.fill();
      });
    }
    if (!this.coins.length && !this.dirty) return;
    const f = this.front.getContext('2d');
    if (!f) return;
    f.clearRect(0, 0, this.front.width, this.front.height);
    this.coins = this.coins.filter((c) => c.y < this.front.height + 60);
    for (const c of this.coins) {
      c.vy += c.g * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.a += dt * 9;
      f.save();
      f.translate(c.x, c.y);
      f.scale(Math.max(0.12, Math.abs(Math.cos(c.a))), 1);
      if (this.coin) f.drawImage(this.coin, -c.r, -c.r, c.r * 2, c.r * 2);
      f.restore();
    }
    this.dirty = this.coins.length > 0;
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.resize(0, 0);
  }
}
