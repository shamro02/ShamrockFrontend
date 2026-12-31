import { Container, Graphics, Sprite, type Renderer, type Texture, type Ticker } from 'pixi.js';

interface P { s: Sprite; vx: number; vy: number; g: number; vr: number; life: number; max: number; size: number; twinkle: boolean }
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Pooled sprite particles: juice drops, crumbs and gold stars. */
export class Particles {
  readonly view = new Container();
  readonly star: Texture;
  readonly glow: Texture;
  private dot: Texture;
  private crumb: Texture;
  private shard: Texture;
  private live: P[] = [];
  private pool: Sprite[] = [];

  constructor(renderer: Renderer) {
    const bake = (g: Graphics) => { const t = renderer.generateTexture({ target: g, resolution: 1, antialias: true }); g.destroy(); return t; };
    this.star = bake(new Graphics().star(0, 0, 4, 20, 5).fill(0xffffff));
    this.dot = bake(new Graphics().circle(0, 0, 10).fill(0xffffff).circle(-3, -3, 3).fill({ color: 0xffffff }));
    this.crumb = bake(new Graphics().poly([-8, -5, 3, -9, 9, 0, 4, 8, -6, 6]).fill(0xffffff));
    this.shard = bake(new Graphics().rect(-8, -8, 16, 16).fill(0xffffff));
    const glow = new Graphics();
    for (let i = 24; i > 0; i--) glow.circle(0, 0, i * 5).fill({ color: 0xffffff, alpha: 0.045 });
    this.glow = bake(glow);
  }

  private add(tex: Texture, x: number, y: number, tint: number, o: Partial<Omit<P, 's'>>) {
    const s = this.pool.pop() ?? new Sprite();
    s.texture = tex; s.anchor.set(0.5); s.position.set(x, y); s.tint = tint; s.visible = true; s.alpha = 1;
    s.rotation = rand(0, 6.28);
    const p: P = { s, vx: 0, vy: 0, g: 0, vr: 0, life: 0, max: 700, size: 1, twinkle: false, ...o };
    s.scale.set(p.twinkle ? 0 : p.size);
    this.view.addChild(s);
    this.live.push(p);
  }

  juice(x: number, y: number, tint: number) {
    for (let i = 0; i < 12; i++) {
      const a = rand(0, 6.28), v = rand(0.25, 0.8);
      this.add(this.dot, x, y, tint, { vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.25, g: 0.0019, max: rand(450, 800), size: rand(0.35, 1.1) });
    }
    this.crumbs(x, y, 0xb98a4a, 8);
  }

  crumbs(x: number, y: number, tint: number, n: number) {
    for (let i = 0; i < n; i++) {
      this.add(this.crumb, x + rand(-60, 60), y + rand(-60, 60), tint, {
        vx: rand(-0.25, 0.25), vy: rand(-0.35, 0.1), g: 0.0011, vr: rand(-0.01, 0.01), max: rand(600, 1000), size: rand(0.4, 1),
      });
    }
  }

  /** Glowing square fragments from a shattering cell. */
  shards(x: number, y: number, tint: number, n: number) {
    for (let i = 0; i < n; i++) {
      this.add(this.shard, x + rand(-80, 80), y + rand(-80, 80), i % 3 ? tint : 0xfff4d0, {
        vx: rand(-0.3, 0.3), vy: rand(-0.35, 0.1), g: 0.0013, vr: rand(-0.012, 0.012), max: rand(300, 600), size: rand(0.3, 0.9),
      });
    }
  }

  /** Hot flecks thrown along a cut running down to the right. */
  sparks(x: number, y: number) {
    for (let i = 0; i < 10; i++) {
      const at = rand(-90, 90), v = rand(0.15, 0.5), side = i % 2 ? 1 : -1;
      this.add(this.dot, x + at, y + at, i % 3 ? 0xffd45a : 0xffffff, { vx: v * side + 0.1, vy: -v * side + 0.1, max: rand(220, 420), size: rand(0.15, 0.4) });
    }
  }

  dust(x: number, y: number, n: number) {
    for (let i = 0; i < n; i++) {
      const burst = n > 4 ? 0.45 : 0.08;
      this.add(this.glow, x + rand(-20, 20), y + rand(-10, 10), i % 2 ? 0xd9b476 : 0xa57c42, {
        vx: rand(-burst, burst) - 0.05, vy: rand(-burst, 0), g: -0.00005, max: rand(450, 900), size: rand(0.25, n > 4 ? 0.9 : 0.4),
      });
    }
  }

  gold(x: number, y: number, n = 20) {
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.28), v = rand(0.1, 0.65);
      this.add(i % 3 ? this.star : this.dot, x, y, i % 2 ? 0xffd23c : 0xfff3a6, {
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.0006, vr: rand(-0.008, 0.008), max: rand(500, 900), size: i % 3 ? rand(0.5, 1.3) : rand(0.2, 0.5),
      });
    }
  }

  twinkle(x: number, y: number, spread: number) {
    this.add(this.star, x + rand(-spread, spread), y + rand(-spread, spread), 0xffe27a, { twinkle: true, max: rand(350, 650), size: rand(0.5, 1.2), vr: 0.002 });
  }

  update(ticker: Ticker, speed: number) {
    const dt = ticker.deltaMS * speed;
    this.live = this.live.filter((p) => {
      p.life += dt;
      const k = p.life / p.max;
      if (k >= 1) { p.s.visible = false; this.view.removeChild(p.s); this.pool.push(p.s); return false; }
      p.vy += p.g * dt;
      p.s.x += p.vx * dt; p.s.y += p.vy * dt; p.s.rotation += p.vr * dt;
      if (p.twinkle) p.s.scale.set(p.size * Math.sin(k * Math.PI));
      else p.s.alpha = Math.min(1, (1 - k) * 2);
      return true;
    });
  }

  destroy() {
    this.pool.forEach((s) => s.destroy());
    [this.star, this.dot, this.crumb, this.shard, this.glow].forEach((t) => t.destroy(true));
  }
}
