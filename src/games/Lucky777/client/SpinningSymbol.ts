import { Container, PerspectiveMesh, type Texture } from 'pixi.js';
import { LINE_SECONDS } from './winShow';
import { SheenFilter } from './SheenFilter';

const LAYERS = 14;
/** Thickness and viewing distance, against the symbol's height. */
const DEPTH = 0.16;
const VIEW_DISTANCE = 4.5;

/**
 * A winning symbol turning 360° around its vertical axis. The width follows the cosine of the angle, with
 * perspective, and stacked darker copies give it a solid metal side. Both faces are the same, so BAR and
 * WILD never read backwards. A band of white light crosses each face as it comes past.
 */
export class SpinningSymbol {
  readonly view = new Container();
  private readonly layers: PerspectiveMesh[];
  private readonly shine: PerspectiveMesh;
  private readonly sheen = new SheenFilter();
  private readonly w: number;
  private readonly h: number;
  private angle = 0;

  constructor(texture: Texture, scale: number) {
    this.w = texture.width * scale;
    this.h = texture.height * scale;
    const mesh = () => new PerspectiveMesh({ texture, verticesX: 8, verticesY: 8 });
    this.layers = Array.from({ length: LAYERS }, (_, i) => {
      const layer = mesh();
      if (i < LAYERS - 1) layer.tint = i === 0 ? 0x5a5f6a : 0x7c828e;
      return layer;
    });
    this.shine = mesh();
    this.shine.filters = [this.sheen];
    this.view.addChild(...this.layers, this.shine);
    this.update(0);
  }

  /** Facing front. */
  reset(): void {
    this.angle = 0;
    this.update(0);
  }

  update(dt: number): void {
    this.angle = (this.angle + (dt * Math.PI * 2) / LINE_SECONDS) % (Math.PI * 2);
    // half a turn on, the back face looks just like the front
    let a = this.angle % Math.PI;
    if (a > Math.PI / 2) a -= Math.PI;
    const depth = this.h * DEPTH;
    this.layers.forEach((layer, i) => this.place(layer, a, depth * (i / (LAYERS - 1) - 0.5)));
    this.place(this.shine, a, depth / 2);
    // starts off the left edge while the face is side-on, and is over the right edge before it turns away
    this.sheen.sweep = 0.75 + a * 1.15;
  }

  destroy(): void {
    // each mesh owns its geometry, and Pixi does not free that along with the mesh
    const shapes = [...this.layers, this.shine].map((mesh) => mesh.geometry);
    this.view.destroy({ children: true });
    shapes.forEach((shape) => shape.destroy(true));
    this.sheen.destroy();
  }

  /** Projects the picture's corners, `z` in front of the axis, turned by `a`. */
  private place(mesh: PerspectiveMesh, a: number, z: number): void {
    const sin = Math.sin(a);
    const cos = Math.max(Math.cos(a), 0.015); // exactly edge-on has no projection
    const far = this.h * VIEW_DISTANCE;
    const side = (x: number) => {
      const k = far / (far + x * sin - z * cos);
      return { x: (x * cos + z * sin) * k, y: (this.h / 2) * k };
    };
    const l = side(-this.w / 2);
    const r = side(this.w / 2);
    mesh.setCorners(l.x, -l.y, r.x, -r.y, r.x, r.y, l.x, l.y);
  }
}
