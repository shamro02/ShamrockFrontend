import { Container, MeshPlane, Rectangle, RenderTexture, Sprite, Texture, type Renderer } from 'pixi.js';
import { COLS, type SymbolId } from '../math';
import type { Textures } from './assets';
import { bakeShimmer, bakeWinks, LETTERS, LID_STEPS, PAD, SHIMMER_STEPS, UNITS, type Eye, type Shimmer } from './danceArt';
import { SYMBOL, WILD_SIZE } from './layout';
import { outCubic, type Tweens } from './tween';

const GRID = 15;
const INSET = 2; // keeps a cut-out inside its tile's dark edge
/** Characters in neighbouring columns run slightly behind each other. */
const LAG_MS = 45;
/** Distance between pictures on the sheet: wide enough that what leans out of one tile never reaches the next. */
const SLOT = 330;
const DEG = Math.PI / 180;

/** A part that moves on its own, swinging from (hangX, hangY). Points are in art units (0–1000). */
interface Part { x: number; y: number; reach: number; hangX: number; hangY: number; swing: number; shake: number; rate: number }
interface Style {
  beatMs: number;
  tilt: number;
  /** Sideways step and squash-and-stretch at full energy. */
  step: number;
  stretch: number;
  neck: { x: number; y: number };
  /** The body is planted below `from` and moves fully above `to`. */
  from: number;
  to: number;
  parts: Part[];
  /** A picture with its own frame and lettering: only the art inside moves. */
  tile?: boolean;
  /** Fast engine shake, in art units. */
  rumble?: number;
}

const STYLES = {
  cow: {
    beatMs: 480, tilt: 6 * DEG, step: 20, stretch: 0.035, neck: { x: 420, y: 800 }, from: 1000, to: 700,
    parts: [{ x: 625, y: 850, reach: 125, hangX: 535, hangY: 765, swing: 0.2, shake: 5, rate: 2 }], // bell
  },
  pig: {
    beatMs: 430, tilt: 4.5 * DEG, step: 34, stretch: 0.055, neck: { x: 490, y: 790 }, from: 1000, to: 640,
    parts: [
      { x: 60, y: 510, reach: 90, hangX: 200, hangY: 500, swing: 0.16, shake: 0, rate: 2 }, // straw in the mouth
      { x: 760, y: 200, reach: 110, hangX: 740, hangY: 320, swing: 0.12, shake: 0, rate: 2 }, // ear
    ],
  },
  turkey: {
    beatMs: 370, tilt: 7 * DEG, step: 26, stretch: 0.045, neck: { x: 430, y: 640 }, from: 800, to: 480,
    parts: [
      { x: 860, y: 690, reach: 150, hangX: 720, hangY: 760, swing: 0.17, shake: 5, rate: 4 }, // tail feathers
      { x: 90, y: 480, reach: 200, hangX: 230, hangY: 800, swing: 0.09, shake: 5, rate: 4 }, // wing
      { x: 600, y: 60, reach: 110, hangX: 560, hangY: 170, swing: 0.2, shake: 0, rate: 2 }, // comb
      { x: 620, y: 440, reach: 60, hangX: 600, hangY: 370, swing: 0.4, shake: 0, rate: 2 }, // earring
    ],
  },
  wild: { beatMs: 560, tilt: 3.5 * DEG, step: 8, stretch: 0.03, neck: { x: 510, y: 700 }, from: 700, to: 560, parts: [], tile: true },
  // The tractor bounces on its wheels with the engine running.
  bonus: { beatMs: 300, tilt: 2 * DEG, step: 4, stretch: 0.055, neck: { x: 500, y: 760 }, from: 820, to: 560, parts: [], tile: true, rumble: 5 },
} satisfies Partial<Record<SymbolId, Style>>;

export type Dancer = keyof typeof STYLES;
export const isDancer = (id: SymbolId): id is Dancer => id in STYLES;
const isTile = (id: Dancer): id is 'wild' | 'bonus' => 'tile' in STYLES[id];

/** A tractor with its engine running: hops, squashes and rocks back and forth. `power` 1 is a full rev. */
function engine(ms: number, power: number) {
  const phase = (ms / STYLES.bonus.beatMs) * Math.PI;
  const squash = Math.cos(phase * 2) * 0.035 * power; // low on the ground, tall in the air
  return {
    lift: (Math.abs(Math.sin(phase)) * 10 + Math.sin(ms * 0.11) * 1.3) * power,
    tilt: Math.sin(phase) * 2.4 * DEG * power,
    scaleX: 1 + squash,
    scaleY: 1 - squash,
  };
}

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** One picture shared by every matching symbol in a column. `texture` is its cropped place on the sheet. */
interface Pose { id: Dancer; col: number; root: Container; mesh: MeshPlane; pad: number; texture: Texture; used: boolean; glow?: Sprite; band?: Sprite }

/** Winning characters dance inside their frames, the WILD lettering shimmers and BONUS tractors rev their engines. */
export class CharacterDance {
  readonly view = new Container();
  private winks: Record<Eye, Texture[]>;
  private shimmer: Shimmer;
  private poses: Pose[];
  /** All poses in use are drawn here in a single pass per frame. */
  private sheet: RenderTexture;
  private sheetRoot = new Container();
  private symbols: Sprite[] = [];
  private tractors: { s: Sprite; y: number; col: number; scale: number }[] = [];
  private time = 0;
  /** 0 = the still symbol, 1 = full dance. */
  private energy = 0;

  constructor(private tex: Textures, private tweens: Tweens, private renderer: Renderer, sharpness: number) {
    this.winks = bakeWinks(tex.dance_cow);
    this.shimmer = bakeShimmer(tex.wild);
    for (const t of [...this.baked(), tex.dance_cow, tex.dance_pig, tex.dance_turkey]) renderer.texture.initSource(t.source);
    const ids = Object.keys(STYLES).length;
    this.sheet = RenderTexture.create({ width: SLOT * COLS, height: SLOT * ids, resolution: sharpness });
    this.poses = (Object.keys(STYLES) as Dancer[]).flatMap((id, row) => Array.from({ length: COLS }, (_, col) => this.makePose(id, col, row)));
    // Draw everyone once now, so the first win does not wait for the graphics card to prepare.
    this.drawSheet();
    this.poses.forEach((p) => { p.root.visible = false; });
    this.view.visible = false;
  }

  private drawSheet() {
    this.renderer.render({ container: this.sheetRoot, target: this.sheet, clear: true, clearColor: [0, 0, 0, 0] });
  }

  private baked() { return [...this.winks.left, ...this.winks.right, this.shimmer.glow, ...this.shimmer.bands]; }

  private makePose(id: Dancer, col: number, row: number): Pose {
    const tile = isTile(id);
    const size = tile ? WILD_SIZE : SYMBOL, inset = tile ? 0 : INSET;
    const root = new Container();
    const mesh = new MeshPlane({ texture: tile ? this.tex[id] : this.tex[`dance_${id}`], verticesX: GRID, verticesY: GRID });
    mesh.autoResize = false;
    root.addChild(mesh);
    const crop = size - 2 * inset;
    const left = SLOT * col + (SLOT - crop) / 2, top = SLOT * row + (SLOT - crop) / 2;
    root.scale.set(size / UNITS);
    root.position.set(left - inset, top - inset);
    this.sheetRoot.addChild(root);
    const pose: Pose = {
      id, col, root, mesh, pad: tile ? 0 : PAD, used: false,
      texture: new Texture({ source: this.sheet.source, frame: new Rectangle(left, top, crop, crop) }),
    };
    if (id === 'wild') {
      const letters = (t: Texture) => {
        const s = new Sprite(t);
        s.anchor.set(0.5);
        s.position.set(LETTERS.x + LETTERS.w / 2, LETTERS.y + LETTERS.h / 2);
        root.addChild(s);
        return s;
      };
      pose.glow = letters(this.shimmer.glow);
      pose.glow.tint = 0x9fe6ff;
      pose.band = letters(this.shimmer.bands[0]);
    }
    return pose;
  }

  /** Swap the given symbols for dancing ones. */
  start(winners: { id: Dancer; symbol: Sprite; col: number; x: number; y: number }[]) {
    this.time = 0;
    this.energy = 0;
    for (const { id, symbol, col, x, y } of winners) {
      const pose = this.poses.find((p) => p.id === id && p.col === col)!;
      const layers = [new Sprite(pose.texture)];
      if (!isTile(id)) {
        const tile = new Sprite(this.tex[`dance_${id}_bg`]);
        tile.width = tile.height = SYMBOL;
        layers.unshift(tile);
      }
      for (const s of layers) { s.anchor.set(0.5); s.position.set(x, y); this.view.addChild(s); }
      if (id === 'bonus') this.tractors.push({ s: layers[0], y, col, scale: layers[0].scale.x });
      pose.used = pose.root.visible = true;
      this.symbols.push(symbol);
      symbol.visible = false;
    }
    this.view.visible = true;
    this.update(0);
    return this.tweens.to(220, (v) => { this.energy = v; }, outCubic);
  }

  /** Ease back to the still pose, then hand over to the normal symbols. */
  async stop(delay: number) {
    await this.tweens.to(160, (v) => { this.energy = 1 - v; }, undefined, delay);
    this.symbols.forEach((s) => { s.visible = true; });
    this.symbols = [];
    this.tractors = [];
    this.poses.forEach((p) => { p.used = p.root.visible = false; });
    this.view.removeChildren().forEach((s) => s.destroy());
    this.view.visible = false;
  }

  update(ms: number) {
    if (!this.symbols.length) return;
    this.time += ms;
    for (const pose of this.poses) {
      if (!pose.used) continue;
      const time = Math.max(0, this.time - pose.col * LAG_MS);
      const phase = (time / STYLES[pose.id].beatMs) * Math.PI;
      if (pose.id === 'cow') this.wink(pose.mesh, Math.sin(phase));
      if (pose.id === 'wild') this.shine(pose, time, phase);
      this.bend(pose, phase);
    }
    this.drawSheet();
    for (const { s, y, col, scale } of this.tractors) {
      const e = engine(this.time + col * 90, this.energy);
      s.y = y - e.lift;
      s.rotation = e.tilt;
      s.scale.set(scale * e.scaleX, scale * e.scaleY);
    }
  }

  /** The cow's left eye shuts on one lean and the right eye on the other. */
  private wink(mesh: MeshPlane, sway: number) {
    const shut = Math.round(smooth(0.3, 0.75, Math.abs(sway) * this.energy) * LID_STEPS);
    mesh.texture = shut ? this.winks[sway > 0 ? 'left' : 'right'][shut - 1] : this.tex.dance_cow;
  }

  /** Light sweeps across the WILD lettering, which also glows on the beat. */
  private shine({ glow, band }: Pose, time: number, phase: number) {
    const sweep = (time / 850) % 1;
    band!.texture = this.shimmer.bands[Math.min(SHIMMER_STEPS - 1, Math.floor(sweep * SHIMMER_STEPS))];
    band!.alpha = this.energy;
    glow!.alpha = (0.12 + 0.3 * Math.sin(phase) ** 2) * this.energy;
    for (const s of [glow!, band!]) {
      s.width = LETTERS.w * this.letterScale(phase);
      s.height = LETTERS.h * this.letterScale(phase);
    }
  }

  private letterScale(phase: number) { return 1 + 0.035 * Math.sin(phase) ** 2 * this.energy; }

  private bend({ id, mesh, pad }: Pose, phase: number) {
    const e = this.energy;
    const style: Style = STYLES[id];
    const { neck } = style;
    const sway = Math.sin(phase);
    const tilt = sway * style.tilt * e, step = sway * style.step * e;
    const stretch = (0.02 - Math.cos(phase * 2) * style.stretch) * e; // squashed in the middle, tall at each lean
    const span = UNITS + 2 * pad;
    const buffer = mesh.geometry.getBuffer('aPosition');
    const pos = buffer.data as Float32Array;
    for (let i = 0; i < GRID * GRID; i++) {
      const x0 = ((i % GRID) / (GRID - 1)) * span - pad, y0 = (Math.floor(i / GRID) / (GRID - 1)) * span - pad;
      let x = x0, y = y0;
      for (const p of style.parts) {
        const w = Math.exp(-((x0 - p.x) ** 2 + (y0 - p.y) ** 2) / p.reach ** 2) * e;
        const turn = Math.sin(phase * p.rate - 0.9) * p.swing;
        x += (-(y0 - p.hangY) * turn + Math.sin(phase * 6) * p.shake) * w;
        y += (x0 - p.hangX) * turn * w;
      }

      // A tile is one picture, so its movement fades out before it reaches the frame.
      const inside = style.tile ? smooth(60, 200, x0) * smooth(940, 800, x0) * smooth(55, 170, y0) : 1;
      const free = smooth(style.from, style.to, y) * inside;
      const a = tilt * free, dx = x - neck.x, dy = y - neck.y;
      x = neck.x + dx * Math.cos(a) - dy * Math.sin(a) + step * free;
      y = neck.y + dx * Math.sin(a) + dy * Math.cos(a);

      if (id === 'bonus') {
        y += (y - neck.y) * stretch * free + Math.sin(phase * 9) * style.rumble! * e * free;
      } else if (id === 'wild') {
        const k = stretch * free, cx = LETTERS.x + LETTERS.w / 2, cy = LETTERS.y + LETTERS.h / 2;
        const text = (this.letterScale(phase) - 1) * smooth(55, 110, x0) * smooth(945, 890, x0) * smooth(640, 690, y0) * smooth(985, 930, y0);
        x += (x - neck.x) * k + (x0 - cx) * text;
        y += (y - neck.y) * k + (y0 - cy) * text;
      } else {
        x = neck.x + (x - neck.x) * (1 - stretch * 0.7);
        y = UNITS - (UNITS - y) * (1 + stretch);
      }
      pos[i * 2] = x;
      pos[i * 2 + 1] = y;
    }
    buffer.update();
  }

  /** Call after the app is destroyed. */
  destroy() {
    this.sheetRoot.destroy({ children: true });
    this.poses.forEach(({ texture }) => texture.destroy());
    this.sheet.destroy(true);
    this.baked().forEach((t) => t.destroy(true));
  }
}
