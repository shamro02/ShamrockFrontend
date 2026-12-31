import { Container, FillGradient, Graphics, MeshPlane, Sprite, Text } from 'pixi.js';
import type { AssetKey, Textures } from './assets';
import { BOARD_CX } from './layout';
import { inQuad, outBack, type Tweens } from './tween';

const BEAT_MS = 520;
const CHEER_MS = 1300;
/** Share of a beat spent blending from one pose to the next. */
const BLEND = 0.2;
const GRID_X = 14;
const GRID_Y = 16;

interface PoseSpec {
  key: AssetKey;
  /** Horizontal centre of the body, so the poses line up. All points are in texture pixels. */
  body: number;
  /** The part that shakes on its own: tambourine or cowbell. */
  prop: { x: number; y: number; reach: number };
  eye?: { x: number; y: number };
  /** Pull in the outstretched arm: the stretch between `from` and `to` loses `by` pixels. */
  arm?: { from: number; to: number; by: number };
  /** Lean the head toward the reels: everything above `neck` shifts, up to `by` pixels at the top, except what is left of `clear`. */
  lean?: { neck: number; by: number; clear: number };
}
interface DancerSpec { x: number; feet: number; height: number; offstage: number; tilt: number; sway: number; bounce: number; shake: number; poses: [PoseSpec, PoseSpec] }

const REACH = { from: 380, to: 215, by: 95 };
const LEAN = { neck: 380, by: 90 };
/** Both are mirrored so they face the reels, and as large as they can be without covering a symbol. */
const TURKEY: DancerSpec = {
  x: 24, feet: 834, height: 515, offstage: -520, tilt: 0.035, sway: 3, bounce: 18, shake: 7,
  poses: [
    { key: 'fs_turkey_pose1', body: 503, prop: { x: 206, y: 283, reach: 125 }, arm: REACH, lean: { ...LEAN, clear: 235 } },
    { key: 'fs_turkey_pose2', body: 489, prop: { x: 198, y: 523, reach: 125 }, arm: REACH, lean: { ...LEAN, clear: -150 } },
  ],
};
const COW: DancerSpec = {
  x: 1751, feet: 838, height: 470, offstage: 460, tilt: 0.035, sway: 11, bounce: 14, shake: 6,
  poses: [
    { key: 'fs_cow_pose1', body: 285, prop: { x: 319, y: 408, reach: 70 }, eye: { x: 233, y: 158 } },
    { key: 'fs_cow_pose2', body: 310, prop: { x: 336, y: 377, reach: 70 }, eye: { x: 225, y: 151 } },
  ],
};

const clamp = (v: number) => Math.min(1, Math.max(0, v));

class Dancer {
  readonly view = new Container();
  private poses: { root: Container; mesh: MeshPlane; rest: Float32Array; spec: PoseSpec; lid?: Graphics }[];
  /** Position in the dance, in beats. */
  private beat = 0;
  private cheerLeft = 0;

  constructor(tex: Textures, private spec: DancerSpec) {
    this.poses = spec.poses.map((pose) => {
      const texture = tex[pose.key];
      const root = new Container();
      const mesh = new MeshPlane({ texture, verticesX: GRID_X, verticesY: GRID_Y });
      root.addChild(mesh);
      root.pivot.set(pose.body, texture.height);
      root.scale.set(-spec.height / texture.height, spec.height / texture.height);
      let lid: Graphics | undefined;
      if (pose.eye) {
        lid = new Graphics().ellipse(0, 26, 37, 27).fill(0x553a42)
          .moveTo(-32, 34).quadraticCurveTo(0, 62, 32, 34).stroke({ color: 0x170c10, width: 6, cap: 'round' });
        lid.position.set(pose.eye.x, pose.eye.y - 26);
        root.addChild(lid);
      }
      this.view.addChild(root);
      const { arm, lean } = pose;
      const rest = Float32Array.from(mesh.geometry.positions);
      for (let i = 0; i < rest.length; i += 2) {
        const x = rest[i];
        if (arm) rest[i] += arm.by * clamp((arm.from - x) / (arm.from - arm.to));
        if (lean) rest[i] -= lean.by * clamp(1 - rest[i + 1] / lean.neck) * clamp((x - lean.clear) / 150);
      }
      return { root, mesh, rest, spec: pose, lid };
    });
  }

  cheer() { this.cheerLeft = CHEER_MS; }

  /** `shown` runs from 0 (offstage) to 1 (in place). */
  update(ms: number, shown: number) {
    const cheer = clamp(this.cheerLeft / (CHEER_MS * 0.4));
    this.cheerLeft = Math.max(0, this.cheerLeft - ms);
    this.beat += (ms / BEAT_MS) * (1 + 0.55 * cheer);
    const count = Math.floor(this.beat), p = this.beat - count;
    const { spec, view } = this;

    const hop = Math.sin(p * Math.PI);
    const lean = Math.cos(this.beat * Math.PI); // one side per beat, passing upright mid-hop
    view.position.set(spec.x + spec.offstage * (1 - shown) + spec.sway * lean, spec.feet - hop * (spec.bounce + 34 * cheer));
    view.rotation = spec.tilt * lean;
    const squash = Math.cos(p * Math.PI * 2) * (0.035 + 0.025 * cheer); // low on landing, tall in the air
    view.scale.set(1 + squash, 1 - squash);
    view.alpha = clamp(shown * 1.5);

    const mix = clamp(p / BLEND);
    this.poses.forEach(({ root, mesh, rest, spec: pose, lid }, i) => {
      const incoming = count % 2 === i;
      root.alpha = incoming ? mix : 1 - mix;
      root.visible = root.alpha > 0;
      if (!root.visible) return;
      this.shakeProp(mesh, rest, pose, cheer);
      if (lid) {
        const wink = count % 4 === 2 ? clamp(Math.sin(clamp((p - 0.15) / 0.75) * Math.PI) * 2.2) : 0;
        lid.visible = wink > 0;
        lid.scale.y = wink;
      }
    });
  }

  private shakeProp(mesh: MeshPlane, rest: Float32Array, { prop }: PoseSpec, cheer: number) {
    const t = this.beat * Math.PI * 2;
    const turn = Math.sin(t * 2) * (0.1 + 0.06 * cheer);
    const dx = Math.sin(t * 5) * this.spec.shake * (0.6 + 0.6 * cheer);
    const buffer = mesh.geometry.getBuffer('aPosition');
    const pos = buffer.data as Float32Array;
    for (let i = 0; i < rest.length; i += 2) {
      const x = rest[i] - prop.x, y = rest[i + 1] - prop.y;
      const w = Math.exp(-(x * x + y * y) / prop.reach ** 2);
      pos[i] = rest[i] + (dx - y * turn) * w;
      pos[i + 1] = rest[i + 1] + x * turn * w;
    }
    buffer.update();
  }
}

/** Free Spins on the main board: the FREE n SPIN sign, with the turkey and cow dancing beside the reels. */
export class SideShow {
  readonly view = new Container();
  private sign = new Container();
  private count: Text;
  private dancers: Dancer[];
  private shown = 0;
  private open = false;

  constructor(tex: Textures, private tweens: Tweens) {
    const board = new Sprite(tex.ui_freespin_header_sign);
    board.anchor.set(0.5);
    board.width = 560;
    board.scale.y = board.scale.x;
    const blue = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local', colorStops: [
      { offset: 0.1, color: 0x9be8ff }, { offset: 0.5, color: 0x2ba4ff }, { offset: 0.58, color: 0x0f56dc }, { offset: 1, color: 0x49b8ff }] });
    this.count = new Text({ text: '', style: { fontFamily: 'Lilita One', fontSize: 72, fill: blue, padding: 12, stroke: { color: 0xf2fbff, width: 7, join: 'round' }, dropShadow: { color: 0x0a1d4a, blur: 3, distance: 4, angle: Math.PI / 2, alpha: 0.9 } } });
    this.count.anchor.set(0.5);
    this.sign.addChild(board, this.count);
    this.sign.x = BOARD_CX;
    this.dancers = [new Dancer(tex, TURKEY), new Dancer(tex, COW)];
    this.view.addChild(...this.dancers.map((d) => d.view), this.sign);
    this.view.visible = false;
  }

  /** Update the spins left, bringing the show on stage if it is not there yet. */
  async show(left: number) {
    this.count.text = String(left);
    await Promise.all([
      this.open ? null : this.enter(),
      this.tweens.to(320, (v) => this.count.scale.set(1 + 0.45 * Math.sin(v * Math.PI))),
    ]);
  }

  private enter() {
    this.open = true;
    this.view.visible = true;
    this.update(0);
    return this.tweens.to(620, (v) => { this.shown = v; }, outBack);
  }

  async hide() {
    if (!this.open) return;
    this.open = false;
    await this.tweens.to(480, (v) => { this.shown = 1 - v; }, inQuad);
    this.view.visible = false;
  }

  /** A win landed: both dancers jump for joy. False: they aren't there. */
  cheer() {
    if (this.open) this.dancers.forEach((d) => d.cheer());
    return this.open;
  }

  update(ms: number) {
    if (!this.view.visible) return;
    this.sign.y = 128 - 130 * (1 - this.shown);
    this.sign.alpha = clamp(this.shown * 1.5);
    this.dancers.forEach((d) => d.update(ms, this.shown));
  }
}
