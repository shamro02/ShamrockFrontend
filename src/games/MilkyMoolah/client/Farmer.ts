import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import type { Textures } from './assets';
import { inQuad, linear, outBack, outCubic, type Tweens } from './tween';

const DEG = Math.PI / 180;
/** Sub-images of bonus_farmer_parts.webp: [x, y, width, height]. */
const PARTS = {
  side: [0, 0, 180, 220], front: [190, 0, 220, 240], arm: [420, 0, 230, 110], fist: [420, 120, 270, 110], sleeve: [660, 0, 150, 80],
} as const;
/** Joints, in pixels of the tractor art. */
const NECK = { x: 107, y: 205 };
const SHOULDER = { x: 142, y: 264 };
const SLEEVE_LENGTH = 104;

/** The movable parts of the farmer: a head that can face the player and an arm that can punch the air. */
export class Farmer {
  /** Goes behind the tractor body, which hides the neck and shoulder joints. */
  readonly view = new Container();
  /** Extra head tilt in radians, used when the tractor is thrown about. */
  tilt = 0;
  private frames: Texture[] = [];
  private head = new Container();
  private side: Sprite;
  private front: Sprite;
  private arm: Sprite;
  private raised = new Container();
  private sleeve: Sprite;
  private fist: Sprite;
  /** 0 = watching the track, 1 = facing the player. */
  private turn = 0;
  /** 0 = hand on the wheel, 1 = fist in the air. */
  private raise = 0;
  /** Bumped by every gesture, so a newer one takes over from an older one. */
  private run = 0;

  constructor(tex: Textures, private tweens: Tweens) {
    const part = (key: keyof typeof PARTS, px: number, py: number) => {
      const [x, y, w, h] = PARTS[key];
      const t = new Texture({ source: tex.bonus_farmer_parts.source, frame: new Rectangle(x, y, w, h) });
      this.frames.push(t);
      const s = new Sprite(t);
      s.pivot.set(px, py);
      return s;
    };
    this.side = part('side', NECK.x, NECK.y);
    this.front = part('front', 107, 209);
    this.arm = part('arm', 0, 0);
    this.arm.position.set(160, 280);
    this.sleeve = part('sleeve', 30, 40);
    this.sleeve.position.copyFrom(SHOULDER);
    this.fist = part('fist', 22, 32);
    this.raised.addChild(this.fist, this.sleeve);
    this.head.position.copyFrom(NECK);
    this.head.addChild(this.side, this.front);
    this.view.addChild(this.arm, this.raised, this.head);
    this.pose(0);
  }

  /** Glance at the player, smile and turn back to the track. */
  async look() {
    const run = ++this.run;
    await this.move(run, 260, 1, 0);
    await this.tweens.wait(1150);
    await this.move(run, 260, 0, 0);
  }

  /** Throw a fist up, "YES!", and pump it twice. */
  async cheer() {
    const run = ++this.run;
    await this.move(run, 300, 1, 1);
    await this.tweens.to(900, (v) => { if (run === this.run) this.raise = 1 - 0.16 * Math.sin(v * Math.PI * 2) ** 2; });
    await this.move(run, 300, 0, 0);
  }

  /** Back to driving at once. */
  reset() {
    this.run++;
    this.turn = this.raise = this.tilt = 0;
  }

  private move(run: number, ms: number, turn: number, raise: number) {
    const turn0 = this.turn, raise0 = this.raise;
    return this.tweens.to(ms, (v) => {
      if (run !== this.run) return;
      this.turn = turn0 + (turn - turn0) * outCubic(v);
      this.raise = raise0 + (raise - raise0) * (raise > raise0 ? outBack(v) : inQuad(v));
    }, linear);
  }

  /** Lay the parts out for this frame. */
  pose(time: number) {
    const { turn, raise } = this;
    // The head narrows as it turns, and the other view opens up from there.
    this.side.visible = turn < 0.5;
    this.front.visible = !this.side.visible;
    const width = 0.45 + 0.55 * Math.abs(1 - 2 * turn);
    this.side.scale.x = this.front.scale.x = width;
    const nod = Math.sin(time / 130) * 0.045 * turn;
    this.head.rotation = this.tilt + nod - 0.07 * raise;
    this.head.y = NECK.y - 5 * Math.sin(turn * Math.PI);

    this.arm.visible = raise < 0.04;
    this.raised.visible = !this.arm.visible;
    if (this.arm.visible) return;
    const a = (48 - 110 * raise) * DEG;
    const reach = 0.62 + 0.34 * Math.min(1, raise);
    this.sleeve.rotation = a;
    this.sleeve.scale.set(reach, 0.92);
    this.fist.position.set(SHOULDER.x + SLEEVE_LENGTH * reach * Math.cos(a), SHOULDER.y + SLEEVE_LENGTH * reach * Math.sin(a));
    this.fist.rotation = (12 - 112 * raise) * DEG;
    this.fist.scale.set(0.78);
  }

  destroy() { this.frames.forEach((t) => t.destroy(false)); }
}
