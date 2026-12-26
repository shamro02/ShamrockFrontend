// Win celebrations. Purely visual: the amount shown is the one the server sent.
import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { DESIGN, THEME } from './config';
import type { AssetStore } from './loader';
import { label } from './ui';
import { ease, type Tweens } from './tween';

const TITLES = ['BIG WIN', 'SUPER WIN', 'MEGA WIN'];
const RAY_COLORS = [THEME.gold, THEME.amber, 0xffe9a8];
/** Seconds each big-win level stays on screen (auto play waits for it). */
export const BIG_HOLD = [3.6, 4.4, 5.4];

export class WinFx extends Container {
  constructor(
    private readonly store: AssetStore,
    private readonly tweens: Tweens,
    private readonly glow: Texture,
    private readonly font: string[],
    private readonly format: (n: number) => string,
    /** Fewer particles on phones. */
    private readonly lowPower: boolean,
  ) {
    super();
    this.eventMode = 'none';
  }

  clear(): void {
    this.removeChildren().forEach((c) => c.destroy({ children: true }));
  }

  /** Coins and sparkles rising from a point (the WIN box). tier 0-2. */
  burst(x: number, y: number, tier: number): void {
    const n = Math.round([6, 12, 22][tier]! * (this.lowPower ? 0.5 : 1));
    for (let i = 0; i < n; i++) {
      const coin = new Sprite(this.store.get('coin'));
      coin.anchor.set(0.5);
      coin.position.set(x + (Math.random() - 0.5) * 160, y);
      coin.scale.set(0.35 + Math.random() * 0.3);
      this.addChild(coin);
      const t = 0.9 + Math.random() * 0.5;
      const delay = i * 0.03;
      this.tweens.to(coin, { x: coin.x + (Math.random() - 0.5) * 380, rotation: (Math.random() - 0.5) * 8 }, { duration: t, delay, ease: ease.linear });
      this.tweens.to(coin, { y: y - 140 - Math.random() * 120 }, { duration: t * 0.45, delay, ease: ease.outQuad });
      this.tweens.to(coin, { y: DESIGN.h + 60 }, { duration: t * 0.55, delay: delay + t * 0.45, ease: ease.inQuad, onComplete: () => coin.destroy() });
    }
  }

  /** The full-screen BIG / SUPER / MEGA WIN show. level 0-2. */
  big(level: number, total: number): void {
    const hold = BIG_HOLD[level]! - 0.8;
    const cx = DESIGN.w / 2;
    const cy = 300;
    const out = (o: Container) => this.tweens.to(o, { alpha: 0 }, { delay: hold, duration: 0.5 });

    const shade = new Graphics().rect(-3000, -3000, 7000, 7000).fill({ color: THEME.royal, alpha: 0.65 });
    this.tweens.fromTo(shade, { alpha: 0 }, { alpha: 1 }, { duration: 0.3 });
    out(shade);

    const rays = new Graphics();
    const count = 18 + level * 6;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      for (const len of [240, 380, 520]) {
        rays.poly([0, 0, Math.cos(a - 0.06) * len, Math.sin(a - 0.06) * len, Math.cos(a + 0.06) * len, Math.sin(a + 0.06) * len])
          .fill({ color: RAY_COLORS[level]!, alpha: 0.07 });
      }
    }
    rays.position.set(cx, cy);
    rays.blendMode = 'add';
    this.tweens.fromTo(rays.scale, { x: 0, y: 0 }, { x: 1, y: 1 }, { duration: 0.6 });
    this.tweens.to(rays, { rotation: Math.PI * 2 }, { duration: 14 - level * 3, repeat: -1, ease: ease.linear });
    out(rays);

    const halo = new Sprite(this.glow);
    halo.anchor.set(0.5);
    halo.position.set(cx, cy + 30);
    halo.setSize(900, 460);
    halo.tint = THEME.amber;
    halo.blendMode = 'add';
    this.tweens.fromTo(halo, { alpha: 0.5 }, { alpha: 0.9 }, { duration: 0.5, yoyo: true, repeat: -1, ease: ease.inOutSine });
    out(halo);

    const title = label(TITLES[level]!, [84, 92, 100][level]!, THEME.amber, this.font, {
      stroke: { color: THEME.royal, width: 10, join: 'round' },
      padding: 30,
      dropShadow: { color: 0x050f1f, alpha: 0.9, blur: 8, distance: 6, angle: Math.PI / 2 },
    });
    title.position.set(cx, cy);
    this.tweens.fromTo(title.scale, { x: 0.1, y: 0.1 }, { x: 1, y: 1 }, { duration: 0.7, ease: ease.outElastic });
    this.tweens.to(title.scale, { x: 1.06, y: 1.06 }, { duration: 0.5, delay: 0.7, yoyo: true, repeat: -1, ease: ease.inOutSine });
    out(title);

    const amount = label('0', 64, 0xffffff, this.font, { stroke: { color: THEME.royal, width: 5, join: 'round' }, padding: 20 });
    amount.position.set(cx, cy + 110);
    const p = { v: 0 };
    this.tweens.to(p, { v: total }, {
      duration: 1.6 + level * 0.6,
      ease: ease.outQuad,
      onUpdate: () => { amount.text = this.format(p.v === total ? total : Math.floor(p.v * 100) / 100); },
    });
    out(amount);
    this.addChild(shade, rays, halo, title, amount);

    // A shower of coins from the top.
    const shower = Math.round((30 + level * 25) * (this.lowPower ? 0.5 : 1));
    for (let i = 0; i < shower; i++) {
      const c = new Sprite(this.store.get('coin'));
      c.anchor.set(0.5);
      c.position.set(DESIGN.w * Math.random(), -60);
      c.scale.set(0.7 + Math.random() * 0.8);
      this.addChildAt(c, 3);
      this.tweens.to(c, { y: DESIGN.h + 80, rotation: Math.random() * 8 - 4 }, {
        duration: 1.2 + Math.random() * 0.8,
        delay: 0.3 + Math.random() * (1.6 + level * 0.8),
        ease: ease.inQuad,
        onComplete: () => c.destroy(),
      });
    }
  }
}
