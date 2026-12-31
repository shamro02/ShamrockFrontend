import { Container, FillGradient, Graphics, Sprite } from 'pixi.js';
import { REELS } from '../math';
import { tex } from './assets';
import { BOARD, CELL_W } from './layout';

const SPARKS = 10;
const RAINBOW = [0xff5a4a, 0xffb52e, 0xfff04a, 0x5dff5a, 0x4ad2ff, 0xb06bff, 0xff5a4a];

interface Column { view: Container; gold: Graphics; green: Graphics; rainbow: Graphics; shimmer: Sprite; sparks: Graphics[] }

/** The glowing border and shimmer around a reel that may still land a Rainbow. Built once per reel and reused. */
export class Suspense {
  readonly view = new Container();
  private columns: Column[] = [];
  private time = 0;

  constructor() {
    const rainbow = new FillGradient({
      type: 'linear', start: { x: 0, y: BOARD.y }, end: { x: 0, y: BOARD.y + BOARD.h }, textureSpace: 'global',
      colorStops: RAINBOW.map((color, i) => ({ offset: i / (RAINBOW.length - 1), color })),
    });
    for (let reel = 0; reel < REELS; reel++) {
      const view = new Container(), x = BOARD.x + reel * CELL_W;
      const border = (layers: readonly (readonly [number, number])[], style: { color: number } | { fill: FillGradient }) => {
        const g = new Graphics();
        for (const [width, alpha] of layers) g.roundRect(x + 9, BOARD.y + 8, CELL_W - 18, BOARD.h - 16, 16).stroke({ width, alpha, ...style });
        return g;
      };
      const halo = [[36, 0.22], [24, 0.38], [15, 0.75]] as const;
      const gold = border(halo, { color: 0xffb300 }), green = border(halo, { color: 0x18d13a });
      const line = border([[8, 1]], { fill: rainbow });
      const mask = new Graphics().rect(x + 6, BOARD.y, CELL_W - 12, BOARD.h).fill(0xffffff);
      const shimmer = new Sprite(tex('fx_glow'));
      shimmer.anchor.set(0.5);
      shimmer.setSize(CELL_W * 1.7, 420);
      shimmer.x = x + CELL_W / 2;
      shimmer.tint = 0xffe07a;
      shimmer.blendMode = 'add';
      shimmer.mask = mask;
      const sparks = Array.from({ length: SPARKS }, (_, i) => {
        const g = new Graphics().star(0, 0, 4, 15, 2.8).fill(i % 2 ? 0xffffff : 0xffe98a);
        g.position.set(x + (i % 2 ? CELL_W - 12 : 12), BOARD.y + ((i + 0.5) / SPARKS) * BOARD.h);
        return g;
      });
      view.addChild(shimmer, mask, gold, green, line, ...sparks);
      view.visible = false;
      this.view.addChild(view);
      this.columns.push({ view, gold, green, rainbow: line, shimmer, sparks });
    }
  }

  /** Shows the glow on exactly these reels; every other reel is dark at once. */
  update(dt: number, reels: ReadonlySet<number>) {
    this.time += dt;
    const t = this.time;
    this.columns.forEach((c, reel) => {
      c.view.visible = reels.has(reel);
      if (!c.view.visible) return;
      const swing = 0.5 + 0.5 * Math.sin(t * 7);
      c.gold.alpha = 0.35 + 0.65 * swing;
      c.green.alpha = 1 - 0.75 * swing;
      c.rainbow.alpha = 0.75 + 0.25 * Math.sin(t * 13);
      const p = (t * 1.1 + reel * 0.3) % 1;
      c.shimmer.y = BOARD.y - 200 + (BOARD.h + 400) * p;
      c.shimmer.alpha = 0.42 * Math.sin(p * Math.PI);
      c.sparks.forEach((s, i) => {
        s.alpha = Math.max(0, Math.sin(t * 9 + i * 2.1));
        s.scale.set(0.5 + 0.8 * s.alpha);
      });
    });
  }
}
