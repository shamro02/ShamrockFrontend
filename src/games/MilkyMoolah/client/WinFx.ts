import { CanvasSource, Container, Graphics, GraphicsContext, Rectangle, Sprite, Texture, type Renderer } from 'pixi.js';
import { COLS, ROWS, type SymbolId } from '../math';
import type { Textures } from './assets';
import { SYMBOL, SYMBOLS } from './layout';
import type { Particles } from './Particles';
import { fire, inQuad, linear, outBack, outCubic, type Tweens } from './tween';

const JUICE = { grapes: 0xa53df0, pepper: 0xff9a1f, watermelon: 0x9be02c, strawberry: 0xf5222f };
export type Fruit = keyof typeof JUICE;
export const isFruit = (id: SymbolId): id is Fruit => id in JUICE;
/** Cut-face colours, rim then flesh. Grapes are a bunch, so they split without a face. */
const FLESH: Record<Fruit, readonly string[] | null> = {
  watermelon: ['#f3ffc4', '#d3f07a'], strawberry: ['#ff8d88', '#ffe3d6'], pepper: ['#ffb52e', '#ffe9a6'], grapes: null,
};

/** Time from the start of a character's burst until the symbols above may fall. */
export const POP_MS = 430;
const SWELL_MS = 70;
const DEBRIS_MS = 720;
const DEBRIS_GRAVITY = 0.0019; // px / ms²
const PIECES = 6; // a character breaks into PIECES × PIECES blocks
const ART = 256; // resolution of the baked fruit halves
const GRID = 14; // the shatter tile breaks into GRID × GRID blocks
const BLOCK = 16;
const rand = (a: number, b: number) => a + Math.random() * (b - a);

const canvas = (size: number) => {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return { c, g: c.getContext('2d', { willReadFrequently: true })! };
};
const toTexture = (resource: HTMLCanvasElement) => new Texture({ source: new CanvasSource({ resource }) });

interface Block { s: Sprite; x: number; y: number; dx: number; dy: number; delay: number }
interface Tile { view: Container; blocks: Block[]; flash: Sprite }

/** How winning cells clear: fruit is slashed, splatted and shattered; characters and tractors burst into pieces of their own picture. */
export class WinFx {
  readonly view = new Container();
  private splats = new Container();
  private tiles = new Container();
  private halves = new Container();
  private slashes = new Container();
  private halfTex = {} as Record<Fruit, Texture[]>;
  /** Each character's picture cut into squares, for its burst. */
  private pieceTex = new Map<SymbolId, Texture[]>();
  private tileTex: Texture;
  private blockTex: Texture[] = [];
  private tilePool: Tile[] = [];
  private blade = new GraphicsContext();

  constructor(private tex: Textures, private tweens: Tweens, private particles: Particles, renderer: Renderer) {
    this.view.addChild(this.splats, this.tiles, this.halves, this.slashes);
    for (const id of Object.keys(FLESH) as Fruit[]) this.halfTex[id] = this.bakeHalves(id);
    for (const id of [...SYMBOLS, 'bonus' as const].filter((s) => !isFruit(s))) this.pieceTex.set(id, this.cutPieces(tex[id]));
    this.tileTex = this.bakeTile();
    for (let i = 0; i < GRID * GRID; i++) {
      this.blockTex.push(new Texture({ source: this.tileTex.source, frame: new Rectangle((i % GRID) * BLOCK, Math.floor(i / GRID) * BLOCK, BLOCK, BLOCK) }));
    }
    // Upload now rather than in the middle of the first win.
    const splats = [tex.splat0, tex.splat1, tex.splat2, tex.splatHi0, tex.splatHi1, tex.splatHi2];
    for (const t of [this.tileTex, ...Object.values(this.halfTex).flat(), ...splats]) renderer.texture.initSource(t.source);
    // Built up front (one per cell) so a big win never stalls to create them.
    this.tilePool = Array.from({ length: COLS * ROWS }, () => this.makeTile());
    // Drawn along +x from the start of the cut: forked streaks that meet at the tip.
    this.blade
      .poly([-6, -30, 130, -30, 250, -15, 294, 0, 250, 17, 130, 30, 8, 34, 60, 6]).fill({ color: 0xff9410, alpha: 0.85 })
      .poly([0, -16, 140, -19, 280, 0, 140, 18, 14, 22, 70, 2]).fill(0xffd23f)
      .poly([-18, -7, 130, -13, 284, 0, 130, 8]).fill(0xffffff)
      .poly([-4, -62, 120, -34, 236, -6, 112, -22]).fill(0xffffff)
      .poly([2, 40, 120, 22, 236, 4, 114, 14]).fill(0xfff1b8);
  }

  // --------------------------------------------------------------- textures

  /** Lift the fruit off its dark tile, then cut it from top-left to bottom-right. */
  private bakeHalves(id: Fruit): Texture[] {
    const { c: fruit, g } = canvas(ART);
    g.drawImage(this.tex[id].source.resource as CanvasImageSource, 0, 0, ART, ART);
    const img = g.getImageData(0, 0, ART, ART);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      // The tile is grey and the fruit is not, so colourfulness separates them.
      const chroma = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
      d[i + 3] *= Math.min(1, Math.max(0, (chroma - 30) / 34));
    }
    g.putImageData(img, 0, 0);

    return ([[ART, 0], [0, ART]] as const).map(([cx, cy]) => {
      const { c, g: h } = canvas(ART);
      h.beginPath();
      h.moveTo(0, 0); h.lineTo(cx, cy); h.lineTo(ART, ART);
      h.closePath();
      h.clip();
      h.drawImage(fruit, 0, 0);
      const flesh = FLESH[id];
      if (flesh) {
        h.globalCompositeOperation = 'source-atop';
        h.translate(ART / 2, ART / 2);
        h.rotate(Math.PI / 4);
        flesh.forEach((color, i) => {
          h.fillStyle = color;
          h.beginPath();
          h.ellipse(0, 0, ART * (0.42 - i * 0.025), ART * (0.12 - i * 0.03), 0, 0, Math.PI * 2);
          h.fill();
        });
      }
      return toTexture(c);
    });
  }

  private cutPieces({ source }: Texture) {
    const size = source.width / PIECES;
    return Array.from({ length: PIECES * PIECES }, (_, i) => (
      new Texture({ source, frame: new Rectangle((i % PIECES) * size, Math.floor(i / PIECES) * size, size, size) })));
  }

  /** White juicy pane, tinted per symbol, that the shatter breaks up. */
  private bakeTile() {
    const size = GRID * BLOCK, mid = size / 2;
    const { c, g } = canvas(size);
    const fill = g.createRadialGradient(mid, mid, 0, mid, mid, size * 0.72);
    fill.addColorStop(0, '#ffffff');
    fill.addColorStop(0.55, '#e2e2e2');
    fill.addColorStop(1, '#9a9a9a');
    g.fillStyle = fill;
    g.fillRect(0, 0, size, size);
    for (let i = 0; i < 90; i++) {
      const a = rand(0, Math.PI * 2), r = rand(20, 70), len = rand(20, 70);
      g.strokeStyle = i % 2 ? 'rgba(255,255,255,0.28)' : 'rgba(70,70,70,0.2)';
      g.lineWidth = rand(1, 4);
      g.beginPath();
      g.moveTo(mid + Math.cos(a) * r, mid + Math.sin(a) * r);
      g.lineTo(mid + Math.cos(a) * (r + len), mid + Math.sin(a) * (r + len));
      g.stroke();
    }
    return toTexture(c);
  }

  private glow(tint: number) {
    const s = new Sprite(this.particles.glow);
    s.anchor.set(0.5);
    s.tint = tint;
    s.blendMode = 'add';
    return s;
  }

  // ---------------------------------------------------------------- effects

  /**
   * Characters, WILDs and tractors: the tile breaks into blocks of its own picture that fly out, spin and fall.
   * No stars or particles. Resolves once the cell is clear; the last blocks drop away over the cascade.
   */
  async pop(sym: Sprite, id: SymbolId, x: number, y: number) {
    const scale = sym.scale.x, step = sym.width / PIECES;
    await this.tweens.to(SWELL_MS, (v) => sym.scale.set(scale * (1 + 0.08 * v)), outCubic);
    sym.destroy();

    const burst = new Container();
    burst.position.set(x, y);
    const size = step / this.pieceTex.get(id)![0].width;
    const blocks = this.pieceTex.get(id)!.map((texture, i) => {
      const s = new Sprite(texture);
      s.anchor.set(0.5);
      burst.addChild(s);
      const px = ((i % PIECES) + 0.5 - PIECES / 2) * step, py = (Math.floor(i / PIECES) + 0.5 - PIECES / 2) * step;
      const push = rand(0.0022, 0.0046);
      return { s, px, py, vx: px * push + rand(-0.07, 0.07), vy: py * push * 0.8 - rand(0.12, 0.42), spin: rand(-0.009, 0.009), size: size * rand(0.8, 1.08) };
    });
    this.tiles.addChild(burst);
    const place = (v: number) => {
      const t = v * DEBRIS_MS;
      for (const b of blocks) {
        b.s.position.set(b.px + b.vx * t, b.py + b.vy * t + 0.5 * DEBRIS_GRAVITY * t * t);
        b.s.rotation = b.spin * t;
        b.s.scale.set(b.size * (1 - 0.35 * v));
      }
      burst.alpha = Math.min(1, (1 - v) / 0.4);
    };
    place(0);
    fire(this.tweens.to(DEBRIS_MS, place).then(() => burst.destroy({ children: true })));
    await this.tweens.wait(POP_MS - SWELL_MS);
  }

  /** Break a fruit open. Resolves with its splat still filling the cell. */
  async open(sym: Sprite, id: Fruit, x: number, y: number, variant: number, delay: number): Promise<Container> {
    const scale = sym.scale.x;
    await this.tweens.to(80, (v) => sym.scale.set(scale * (1 + 0.1 * v)), outCubic, delay);
    await this.slash(x, y);
    this.split(id, x, y);
    sym.destroy();

    const splat = this.juiceSplat(x, y, JUICE[id], variant);
    splat.position.set(x, y);
    this.splats.addChild(splat);
    await this.tweens.to(190, (v) => splat.scale.set(0.2 + 0.8 * v), outBack);
    await this.tweens.wait(230);
    return splat;
  }

  /** White-hot diagonal cut. Resolves as the blade reaches the far corner; the afterglow fades on its own. */
  private async slash(x: number, y: number) {
    const cut = new Container();
    cut.position.set(x - 100, y - 100);
    cut.rotation = Math.PI / 4;
    const heat = this.glow(0xff8a1c);
    heat.position.set(140, 0);
    heat.scale.set(1.3, 0.55);
    const tip = this.glow(0xff4a1c);
    tip.position.set(268, 0);
    tip.scale.set(0.5);
    cut.addChild(heat, new Graphics(this.blade), tip);
    this.slashes.addChild(cut);
    await this.tweens.to(90, (v) => cut.scale.set(0.1 + 0.9 * v, 0.6 + 0.4 * v), outCubic);
    this.particles.sparks(x, y);
    fire(this.tweens.to(260, (v) => { cut.scale.y = 1 - 0.85 * v; cut.alpha = 1 - v; }, inQuad).then(() => cut.destroy({ children: true })));
  }

  private split(id: Fruit, x: number, y: number) {
    this.halfTex[id].forEach((texture, i) => {
      const side = i ? -1 : 1; // upper-right half, then lower-left half
      const s = new Sprite(texture);
      s.anchor.set(0.5);
      const size = SYMBOL / ART;
      this.halves.addChild(s);
      const place = (v: number) => {
        const out = outCubic(v);
        s.position.set(x + side * 118 * out, y - side * 78 * out - 40 * Math.sin(v * Math.PI) + 90 * v * v);
        s.rotation = side * 2.4 * v;
        s.scale.set(size * (1.1 - 0.95 * inQuad(v)));
        s.alpha = Math.min(1, (1 - v) * 4);
      };
      place(0);
      fire(this.tweens.to(560, place).then(() => s.destroy()));
    });
  }

  private juiceSplat(x: number, y: number, tint: number, variant: number) {
    const splat = new Container();
    const n = (variant % 3) as 0 | 1 | 2;
    const base = new Sprite(this.tex[`splat${n}`]);
    const shine = new Sprite(this.tex[`splatHi${n}`]);
    base.tint = tint;
    for (const s of [base, shine]) { s.anchor.set(0.5); s.width = s.height = 284; splat.addChild(s); }
    this.particles.juice(x, y, tint);
    return splat;
  }

  /** The splat flashes into a solid pane that crumbles from the middle outward. */
  async shatter(splat: Container, id: Fruit, x: number, y: number) {
    const tint = JUICE[id];
    const tile = this.tilePool.pop()!;
    tile.view.position.set(x, y);
    tile.flash.tint = tint;
    for (const b of tile.blocks) {
      b.s.tint = tint;
      b.s.rotation = 0;
      b.delay = 0.12 + 0.4 * Math.min(1, Math.hypot(b.x, b.y) / 140) + rand(0, 0.18);
      b.dx = b.x * rand(0.1, 0.45);
      b.dy = b.y * rand(0.1, 0.4);
    }
    this.tiles.addChild(tile.view);
    this.particles.shards(x, y, tint, 16);
    await this.tweens.to(460, (v) => {
      splat.alpha = Math.max(0, 1 - v * 6);
      tile.view.alpha = Math.min(1, v * 10);
      tile.flash.alpha = 0.9 * (1 - v);
      for (const { s, x: bx, y: by, dx, dy, delay } of tile.blocks) {
        const p = Math.min(1, Math.max(0, (v - delay) / 0.3));
        s.position.set(bx + dx * p, by + dy * p + 34 * p * p);
        s.rotation = p * dx * 0.05;
        s.scale.set((SYMBOL / GRID / BLOCK) * (1 - p));
      }
    }, linear);
    splat.destroy({ children: true });
    this.tiles.removeChild(tile.view);
    this.tilePool.push(tile);
  }

  private makeTile(): Tile {
    const view = new Container();
    const step = SYMBOL / GRID;
    const blocks = this.blockTex.map((texture, i) => {
      const s = new Sprite(texture);
      s.anchor.set(0.5);
      view.addChild(s);
      return { s, x: ((i % GRID) + 0.5) * step - SYMBOL / 2, y: (Math.floor(i / GRID) + 0.5) * step - SYMBOL / 2, dx: 0, dy: 0, delay: 0 };
    });
    const flash = this.glow(0xffffff);
    flash.scale.set(1.2);
    view.addChild(flash);
    return { view, blocks, flash };
  }

  /** Call after the app is destroyed: frees what is not part of the scene. */
  destroy() {
    this.tilePool.forEach((t) => t.view.destroy({ children: true }));
    [...this.blockTex, ...[...this.pieceTex.values()].flat()].forEach((t) => t.destroy());
    [this.tileTex, ...Object.values(this.halfTex).flat()].forEach((t) => t.destroy(true));
    this.blade.destroy();
  }
}
