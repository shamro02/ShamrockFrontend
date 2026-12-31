import { Container, FillGradient, Rectangle, Sprite, Text, type Texture } from 'pixi.js';
import { FREE_SPINS } from '../math';
import type { Textures } from './assets';
import { money, STAGE_H, STAGE_W } from './layout';
import { sfx } from './audio';
import { inQuad, outBack, outCubic, type Tweens } from './tween';

/** [texture, centre x, feet y, height, arrow x, arrow top] – measured from the reference. */
const CAST = [
  ['char_pig', 188, 596, 420, 172, 632],
  ['char_scarecrow', 690, 900, 556, 634, 912],
  ['char_cow', 1150, 902, 550, 1158, 912],
  ['char_turkey', 1620, 662, 530, 1668, 632],
] as const;

/** Full-screen Free Spin intro and total-win screens. */
export class FreeSpinScreen {
  readonly view = new Container();
  private bg: Sprite;
  private title: Text;
  private sub: Text;
  private total: Text;
  private cast = new Container();
  private arrows: Sprite[] = [];
  private glows: Sprite[] = [];
  private actors: { s: Sprite; y: number; scale: number }[] = [];
  private skip: (() => void) | null = null;

  constructor(tex: Textures, private tweens: Tweens, glowTex: Texture) {
    this.view.visible = false;
    this.view.eventMode = 'static';
    this.view.cursor = 'pointer';
    this.view.on('pointertap', () => this.skip?.());

    this.bg = new Sprite(tex.ui_freespin_bg);
    this.bg.anchor.set(0.5);
    this.bg.position.set(STAGE_W / 2, STAGE_H / 2);

    const green = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local', colorStops: [
      { offset: 0.1, color: 0xf6ee1e }, { offset: 0.45, color: 0xd3e01c }, { offset: 0.56, color: 0x4f9f12 }, { offset: 0.9, color: 0xa7d51c }] });
    const text = (value: string, size: number, y: number, fill: FillGradient | number) => {
      const t = new Text({ text: value, style: { fontFamily: 'Lilita One', fontSize: size, fill, letterSpacing: 6, padding: 40, stroke: { color: 0x4a2408, width: Math.round(size / 11), join: 'round' }, dropShadow: { color: 0x3a1b05, blur: 0, distance: Math.round(size / 24), angle: 2.2, alpha: 1 } } });
      t.anchor.set(0.5);
      t.position.set(STAGE_W / 2, y);
      return t;
    };
    this.title = text('Free Spin', 270, 222, green);
    this.sub = text('', 64, 560, 0xffffff);
    this.total = text('', 210, 560, 0xffd932);

    for (const [key, x, feet, h, ax, ay] of CAST) {
      const glow = new Sprite(glowTex);
      glow.anchor.set(0.5);
      glow.tint = 0xffe14a;
      glow.position.set(ax, ay + 76);
      const arrow = new Sprite(tex.ui_arrow);
      arrow.anchor.set(0.5, 0);
      arrow.height = 152;
      arrow.scale.x = arrow.scale.y;
      arrow.position.set(ax, ay);
      const s = new Sprite(tex[key]);
      s.anchor.set(0.5, 1);
      s.height = h;
      s.scale.x = s.scale.y;
      s.position.set(x, feet);
      this.actors.push({ s, y: feet, scale: s.scale.y });
      this.arrows.push(arrow);
      this.glows.push(glow);
      this.cast.addChild(glow, arrow, s);
    }
    this.view.addChild(this.bg, this.title, this.cast, this.sub, this.total);
  }

  /** Cover the whole viewport (given in stage units), even outside 16:9. */
  cover(w: number, h: number) {
    const k = Math.max(w / this.bg.texture.width, h / this.bg.texture.height, STAGE_W / this.bg.texture.width);
    this.bg.scale.set(k);
    this.view.hitArea = new Rectangle((STAGE_W - w) / 2, (STAGE_H - h) / 2, w, h);
  }

  update(time: number) {
    if (!this.view.visible) return;
    this.actors.forEach(({ s, y, scale }, i) => {
      const p = time / 420 + i * 1.3;
      s.y = y - Math.abs(Math.sin(p)) * 14;
      s.rotation = Math.sin(p) * 0.03;
      s.scale.y = scale * (1 + 0.015 * Math.cos(p * 2));
    });
    this.arrows.forEach((a, i) => { a.y = CAST[i][5] + Math.sin(time / 200 + i) * 8; });
    this.glows.forEach((g, i) => { g.alpha = 0.7 + 0.3 * Math.sin(time / 200 + i); g.scale.set(1.1 + 0.15 * Math.sin(time / 200 + i)); });
  }

  private async fadeIn() {
    this.view.visible = true;
    await this.tweens.to(320, (v) => { this.view.alpha = v; }, outCubic);
  }

  private async fadeOut() {
    await this.tweens.to(320, (v) => { this.view.alpha = 1 - v; }, inQuad);
    this.view.visible = false;
  }

  /** Wait, but let a tap move on early. */
  private hold(ms: number) {
    return Promise.race([this.tweens.wait(ms), new Promise<void>((r) => { this.skip = r; })]).finally(() => { this.skip = null; });
  }

  async intro() {
    this.title.text = 'Free Spin';
    this.cast.visible = true;
    this.total.visible = false;
    this.sub.visible = true;
    this.sub.text = `${FREE_SPINS} FREE SPINS`;
    this.sub.scale.set(0.8);
    this.sub.position.set(896, 992); // clear space between the two lower arrows
    this.title.scale.set(0.01);
    const popping = this.tweens.to(650, (v) => this.title.scale.set(v), outBack, 150);
    await Promise.all([this.fadeIn(), popping]);
    await this.hold(3200);
    await this.fadeOut();
  }

  async outro(amount: number) {
    this.title.text = 'Total Win';
    this.title.scale.set(1);
    this.cast.visible = false;
    this.total.visible = true;
    this.sub.visible = true;
    this.sub.text = 'FROM YOUR FREE SPINS';
    this.sub.scale.set(1);
    this.sub.position.set(STAGE_W / 2, 760);
    this.total.text = money(0);
    await this.fadeIn();
    let ticks = 0;
    await this.tweens.to(1500, (v) => {
      this.total.text = money(amount * v);
      if (amount > 0 && v * 16 >= ticks + 1) sfx.count(ticks++);
    }, outCubic);
    this.total.text = money(amount);
    await this.tweens.to(300, (v) => this.total.scale.set(1 + 0.12 * Math.sin(v * Math.PI)));
    await this.hold(1600);
    await this.fadeOut();
  }
}
