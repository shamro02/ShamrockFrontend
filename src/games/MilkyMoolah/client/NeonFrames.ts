import { Container, Graphics, Matrix, RenderTexture, Sprite, type Renderer } from 'pixi.js';
import type { Cell } from '../math';
import { cellX, cellY, PITCH } from './layout';

const HALF = PITCH / 2 - 5;
const RADIUS = 14;
const SIZE = 290; // box plus its glow
const LAP_MS = 1100;
/** Two lights chase each other, each covering this share of the perimeter. */
const LIGHT = 0.27;
const POINTS = 26;

/** Point at `t` (0–1) along the rounded square, clockwise from the top-left corner. */
function perimeter(t: number): [number, number] {
  const straight = 2 * (HALF - RADIUS);
  const arc = (Math.PI / 2) * RADIUS;
  const at = (((t % 1) + 1) % 1) * 4;
  const side = Math.floor(at);
  const d = (at - side) * (straight + arc);
  let x = -HALF + RADIUS + d, y = -HALF;
  if (d > straight) {
    const a = (d - straight) / RADIUS;
    x = HALF - RADIUS + Math.sin(a) * RADIUS;
    y = -HALF + RADIUS - Math.cos(a) * RADIUS;
  }
  for (let i = 0; i < side; i++) [x, y] = [-y, x]; // quarter turns
  return [x, y];
}

/** Electric-blue boxes around winning cells with light running around the edge. */
export class NeonFrames {
  readonly view = new Container();
  /** One box is drawn per frame and shared by every winning cell, so 15 cost the same as 3. */
  private box = new Container();
  private light = new Graphics();
  private offset = new Matrix(1, 0, 0, 1, SIZE / 2, SIZE / 2);
  private texture = RenderTexture.create({ width: SIZE, height: SIZE, resolution: 1 });

  constructor(private renderer: Renderer) {
    const base = new Graphics();
    for (const [width, color, alpha] of [[26, 0x0a4cff, 0.14], [16, 0x1463ff, 0.3], [8, 0x1a4fe6, 1]] as const) {
      base.roundRect(-HALF, -HALF, HALF * 2, HALF * 2, RADIUS).stroke({ width, color, alpha });
    }
    this.box.addChild(base, this.light);
  }

  show(cells: Cell[], time: number) {
    this.clear();
    for (const c of cells) {
      const s = new Sprite(this.texture);
      s.anchor.set(0.5);
      s.position.set(cellX(c.col), cellY(c.row));
      this.view.addChild(s);
    }
    this.update(time);
  }

  scale(k: number) { this.view.children.forEach((b) => b.scale.set(k)); }

  clear() {
    this.view.removeChildren().forEach((b) => b.destroy());
    this.view.alpha = 1;
  }

  update(time: number) {
    if (!this.view.children.length) return;
    this.light.clear();
    for (const start of [time / LAP_MS, time / LAP_MS + 0.5]) {
      const path = Array.from({ length: POINTS }, (_, i) => perimeter(start + (LIGHT * i) / (POINTS - 1)));
      for (const [width, color, alpha] of [[24, 0x18b4ff, 0.22], [15, 0x22c4ff, 0.4], [9, 0x1fd2ff, 1], [3, 0xeafdff, 1]] as const) {
        this.light.moveTo(...path[0]);
        for (const p of path.slice(1)) this.light.lineTo(...p);
        this.light.stroke({ width, color, alpha, cap: 'round', join: 'round' });
      }
    }
    this.renderer.render({ container: this.box, target: this.texture, transform: this.offset, clear: true, clearColor: [0, 0, 0, 0] });
  }

  destroy() {
    this.box.destroy({ children: true });
    this.texture.destroy(true);
  }
}
