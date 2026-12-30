import { Container, FillGradient, Graphics, Sprite, TilingSprite, type Texture } from 'pixi.js';
import type { Textures } from './assets';

/** The farm scene is painted at this size and scaled to cover the window. */
const W = 2560;
const H = 1440;
const SKY_H = 780;
/** Hook of the lantern, in scene pixels; the swing pivots here. */
const HOOK = { x: 2434, y: 112 };
const SWING = (4 * Math.PI) / 180;
const SWING_MS = 4200;

/** Farm background: drifting clouds behind the fields and a lantern swinging from its hook. */
export class Backdrop {
  readonly view = new Container();
  private clouds: { sprite: TilingSprite; speed: number }[];
  private lantern = new Container();

  constructor(tex: Textures) {
    const blue = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local', colorStops: [
      { offset: 0, color: 0x429df2 }, { offset: 0.9, color: 0xc8e8fd }, { offset: 1, color: 0xc8e8fd }] });
    const sky = new Graphics().rect(0, 0, W, SKY_H).fill(blue);
    // The strip wraps seamlessly, so it can scroll forever. The far layer is smaller, fainter and slower.
    this.clouds = [
      { sprite: this.cloudStrip(tex.bg_clouds, 230, 0.6, 0.6), speed: 0.008 },
      { sprite: this.cloudStrip(tex.bg_clouds, 40, 1, 1), speed: 0.018 },
    ];

    const lamp = new Sprite(tex.bg_lantern);
    lamp.position.set(2330 - HOOK.x, 118 - HOOK.y);
    const bail = new Graphics();
    for (const [width, color] of [[11, 0x2b3036], [5, 0x8a929a]]) {
      bail.moveTo(-23, 22).quadraticCurveTo(-20, -8, 0, -8).quadraticCurveTo(20, -8, 22, 22).moveTo(0, -8).lineTo(0, -60).stroke({ width, color, cap: 'round' });
    }
    this.lantern.addChild(bail, lamp);
    this.lantern.position.copyFrom(HOOK);
    this.view.addChild(sky, ...this.clouds.map((c) => c.sprite), new Sprite(tex.bg_farm_front), this.lantern);
  }

  private cloudStrip(texture: Texture, y: number, scale: number, alpha: number) {
    const s = new TilingSprite({ texture, width: W, height: texture.height * scale, tileScale: { x: scale, y: scale } });
    s.y = y;
    s.alpha = alpha;
    return s;
  }

  /** Cover the canvas, given in screen pixels. */
  cover(w: number, h: number) {
    const k = Math.max(w / W, h / H);
    this.view.scale.set(k);
    this.view.position.set((w - W * k) / 2, (h - H * k) / 2);
  }

  update(time: number) {
    for (const { sprite, speed } of this.clouds) sprite.tilePosition.x = (time * speed) % (W * sprite.tileScale.x);
    this.lantern.rotation = SWING * Math.sin((time / SWING_MS) * Math.PI * 2);
  }
}
