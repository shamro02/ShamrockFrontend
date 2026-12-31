import { CanvasSource, Container, Graphics, Rectangle, Sprite, Texture } from "pixi.js";

/**
 * Real-looking electricity: glowing, branching arcs drawn once on a canvas, then thrown on screen as light
 * (added to what's behind them, except where bright water would swallow it). Used around the electric fish, on creatures it strikes, and for the
 * lightning between them. No live blur: that costs phones too much graphics memory.
 */

export interface ElectricArt {
  /** Short bowed arcs, from ARC.from to ARC.to, bending up. */
  arcs: Texture[];
  /** Long straight bolts, from BOLT.from to BOLT.to. */
  bolts: Texture[];
  /** A soft round light. */
  glow: Texture;
}

interface Strip {
  width: number;
  height: number;
  from: number;
  to: number;
  /** Height of the line the ends are on. */
  y: number;
}
const ARC: Strip = { width: 256, height: 128, from: 28, to: 228, y: 92 };
const BOLT: Strip = { width: 512, height: 128, from: 24, to: 488, y: 64 };
const ARC_COUNT = 8;
const BOLT_COUNT = 4;
const GLOW_SIZE = 128;

type Point = { x: number; y: number };

export function makeElectricArt(): ElectricArt {
  const canvas = document.createElement("canvas");
  canvas.width = BOLT.width;
  canvas.height = (ARC_COUNT / 2 + BOLT_COUNT) * 128 + GLOW_SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = ctx.lineJoin = "round";
  const spots: Rectangle[] = [];
  const cell = (x: number, y: number, w: number, h: number, draw: () => void) => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    draw();
    ctx.restore();
    spots.push(new Rectangle(x, y, w, h));
  };

  for (let i = 0; i < ARC_COUNT; i++) {
    cell((i % 2) * ARC.width, Math.floor(i / 2) * ARC.height, ARC.width, ARC.height, () => drawDischarge(ctx, ARC, 30 + Math.random() * 18, 15, 3.4));
  }
  const boltsAt = (ARC_COUNT / 2) * ARC.height;
  for (let i = 0; i < BOLT_COUNT; i++) {
    cell(0, boltsAt + i * BOLT.height, BOLT.width, BOLT.height, () => drawDischarge(ctx, BOLT, 0, 24, 3.6));
  }
  cell(0, boltsAt + BOLT_COUNT * BOLT.height, GLOW_SIZE, GLOW_SIZE, () => {
    const r = GLOW_SIZE / 2;
    const light = ctx.createRadialGradient(r, r, 0, r, r, r);
    for (let k = 0; k <= 10; k++) light.addColorStop(k / 10, `rgba(255,255,255,${(1 - k / 10) ** 2.2})`);
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
  });

  const source = new CanvasSource({ resource: canvas, label: "tiger-strike electricity" });
  const textures = spots.map((frame) => new Texture({ source, frame }));
  return { arcs: textures.slice(0, ARC_COUNT), bolts: textures.slice(ARC_COUNT, -1), glow: textures[textures.length - 1] };
}

export function destroyElectricArt({ arcs, bolts, glow }: ElectricArt): void {
  const source = glow.source;
  for (const texture of [...arcs, ...bolts, glow]) texture.destroy(false);
  source.destroy();
}

/** A jagged line: every piece is broken in the middle again and again, each time by less. */
function jagged(a: Point, b: Point, rough: number, bow = 0): Point[] {
  let line = [a, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - bow }, b];
  for (let round = 0, off = rough; round < 5; round++, off *= 0.55) {
    const next: Point[] = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1];
      const q = line[i];
      const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const k = 0.4 + Math.random() * 0.2;
      // the first breaks also round the bow off
      const out = (Math.random() * 2 - 1) * off + (round === 0 ? bow * 0.22 : round === 1 ? bow * 0.06 : 0);
      next.push({ x: p.x + (q.x - p.x) * k + ((q.y - p.y) / length) * out, y: p.y + (q.y - p.y) * k - ((q.x - p.x) / length) * out }, q);
    }
    line = next;
  }
  return line;
}

function drawDischarge(ctx: CanvasRenderingContext2D, { from, to, y }: Strip, bow: number, rough: number, width: number): void {
  const main = jagged({ x: from, y }, { x: to, y }, rough, bow);
  drawArc(ctx, main, width, 1);
  const branches = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < branches; i++) {
    const at = Math.floor(main.length * (0.15 + Math.random() * 0.6));
    const start = main[at];
    const ahead = main[Math.min(main.length - 1, at + 6)];
    const turn = (0.45 + Math.random() * 0.5) * (Math.random() < 0.5 ? -1 : 1);
    const angle = Math.atan2(ahead.y - start.y, ahead.x - start.x) + turn;
    const length = 22 + Math.random() * 34;
    drawArc(ctx, jagged(start, { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length }, rough * 0.4), width * 0.5, 0.6);
  }
}

/** One line: wide blue light, a tighter bright one, and a thin white-hot core that thins out at the end. */
function drawArc(ctx: CanvasRenderingContext2D, line: Point[], width: number, strength: number): void {
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(line[0].x, line[0].y);
    for (const p of line) ctx.lineTo(p.x, p.y);
  };
  for (const [size, blur, color, alpha] of [
    [3.4, 24, "25,80,255", 0.6],
    [2.4, 12, "50,130,255", 0.7],
    [1.5, 5, "120,210,255", 0.8],
  ] as const) {
    ctx.shadowBlur = blur;
    ctx.shadowColor = `rgba(${color},${strength})`;
    ctx.strokeStyle = `rgba(${color},${alpha * strength})`;
    ctx.lineWidth = width * size;
    path();
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  ctx.strokeStyle = `rgba(235,248,255,${strength})`;
  for (let i = 1; i < line.length; i++) {
    ctx.lineWidth = Math.max(0.5, width * (1 - 0.65 * (i / line.length)) * (0.7 + Math.random() * 0.5));
    ctx.beginPath();
    ctx.moveTo(line[i - 1].x, line[i - 1].y);
    ctx.lineTo(line[i].x, line[i].y);
    ctx.stroke();
  }
}

/** Lays an arc or bolt from a to b. `side`: which way an arc bends; `thick`: 1 = as drawn. */
function lay(sprite: Sprite, strip: Strip, a: Point, b: Point, side: 1 | -1, thick: number): void {
  sprite.anchor.set(strip.from / strip.width, strip.y / strip.height);
  sprite.position.set(a.x, a.y);
  sprite.rotation = Math.atan2(b.y - a.y, b.x - a.x);
  sprite.scale.set(Math.hypot(b.x - a.x, b.y - a.y) / (strip.to - strip.from), thick * side);
}

function light(texture: Texture, tint = 0xffffff): Sprite {
  const sprite = new Sprite(texture);
  sprite.blendMode = "add";
  sprite.tint = tint;
  return sprite;
}

const pick = <T>(from: T[]): T => from[Math.floor(Math.random() * from.length)];

interface LiveArc {
  sprite: Sprite;
  angle: number;
  spread: number;
  /** Where its ends are between the middle (0) and the creature's outline (1); beyond 1 it reaches into the water. */
  a: number;
  b: number;
  side: 1 | -1;
  thick: number;
  ageMs: number;
  lifeMs: number;
  flipMs: number;
}

/**
 * The current running over a creature: arcs that grow out of its own outline and crawl along it, its body lit
 * up blue, and the light it throws on the water. Belongs to a Fish, which puts `back` behind its picture and
 * `front` over it and says where its outline is. All in px of the creature's picture.
 */
export class Electricity {
  readonly back = new Container();
  readonly front = new Container();
  /** Deep blue around the creature, so the arcs stand out on the bright water. */
  private shade: Sprite;
  private halo: Sprite;
  private body: Sprite;
  private arcs: LiveArc[] = [];
  private energy = 1;
  private nextArcMs = 0;
  private nextSurgeMs = 0;

  constructor(
    private art: ElectricArt,
    private size: { width: number; height: number },
    /** The creature's outline in this direction from its middle. */
    private edge: (angle: number) => Point,
    /** How strong the current is: 1 is calm. */
    private power: number,
    /** Tints the light: white leaves it blue. */
    private tint = 0xffffff
  ) {
    this.shade = new Sprite(art.glow);
    this.shade.tint = 0x061f8f;
    this.shade.anchor.set(0.5);
    this.halo = light(art.glow, tint === 0xffffff ? 0x1f6cff : tint);
    this.halo.anchor.set(0.5);
    this.back.addChild(this.shade, this.halo);
    this.body = light(Texture.EMPTY, tint === 0xffffff ? 0x3d9bff : tint);
    this.body.anchor.set(0.5);
    this.front.addChild(this.body);
  }

  update(deltaMS: number, picture: Texture): void {
    // surges: a sudden flare that dies down, never quite the same
    this.energy += (0.3 - this.energy) * Math.min(1, deltaMS / 170);
    this.nextSurgeMs -= deltaMS;
    if (this.nextSurgeMs <= 0) {
      this.nextSurgeMs = (160 + Math.random() * 520) / this.power;
      this.energy = 0.7 + Math.random() * 0.3;
      for (let i = 0; i < 3; i++) this.addArc();
    }
    this.nextArcMs -= deltaMS;
    if (this.nextArcMs <= 0) {
      this.nextArcMs = (18 + Math.random() * 34) / this.power;
      this.addArc();
    }

    const lit = this.energy * Math.min(1.3, this.power);
    this.body.texture = picture;
    this.body.alpha = Math.min(1, 0.3 + 0.7 * lit);
    const tall = Math.max(this.size.height, this.size.width * 0.6);
    this.shade.setSize(this.size.width * 2.1, tall * 2.3);
    this.shade.alpha = 0.85;
    this.halo.setSize(this.size.width * (1.5 + 0.4 * lit), tall * (1.7 + 0.45 * lit));
    this.halo.alpha = Math.min(1, 0.25 + 0.65 * lit);

    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const arc = this.arcs[i];
      arc.ageMs += deltaMS;
      if (arc.ageMs >= arc.lifeMs) {
        arc.sprite.destroy();
        this.arcs.splice(i, 1);
        continue;
      }
      arc.flipMs -= deltaMS;
      if (arc.flipMs <= 0) {
        arc.flipMs = 40 + Math.random() * 40;
        arc.sprite.texture = pick(this.art.arcs);
        arc.angle += (Math.random() - 0.35) * 0.22; // it crawls along the body
      }
      this.place(arc);
      const t = arc.ageMs / arc.lifeMs;
      arc.sprite.alpha = (1 - t * t) * (0.75 + Math.random() * 0.25);
    }
  }

  private addArc(): void {
    if (this.arcs.length >= 18) return;
    const roll = Math.random();
    const across = roll < 0.25; // over the body
    const loose = !across && roll < 0.45; // licking out into the water
    const arc: LiveArc = {
      sprite: new Sprite(pick(this.art.arcs)),
      angle: Math.random() * Math.PI * 2,
      spread: across ? 1.8 + Math.random() * 1.2 : loose ? 0.12 + Math.random() * 0.3 : 0.5 + Math.random() * 0.8,
      a: across ? 0.8 : 0.95,
      b: across ? 0.75 : loose ? 1.35 + Math.random() * 0.25 : 0.97,
      side: 1,
      thick: (across ? 0.6 : 0.75) + Math.random() * 0.5,
      ageMs: 0,
      lifeMs: 110 + Math.random() * 190,
      flipMs: 45,
    };
    arc.sprite.tint = this.tint;
    this.place(arc);
    this.arcs.push(arc);
    (across || Math.random() < 0.65 ? this.front : this.back).addChild(arc.sprite);
  }

  private place(arc: LiveArc): void {
    const at = (angle: number, k: number) => {
      const p = this.edge(angle);
      return { x: p.x * k, y: p.y * k };
    };
    const a = at(arc.angle, arc.a);
    const b = at(arc.angle + arc.spread, arc.b);
    // it bends away from the middle
    const cross = (b.x - a.x) * ((a.y + b.y) / 2) - (b.y - a.y) * ((a.x + b.x) / 2);
    arc.side = cross <= 0 ? 1 : -1;
    lay(arc.sprite, ARC, a, b, arc.side, arc.thick);
  }
}

/** Lightning from one creature to the next: it strikes, dies down and strikes again along other paths. */
export class LightningBolt extends Container {
  private elapsed = 0;
  private strikeMs = 0;
  private strikes = 0;
  private bolts: Sprite[];
  private lights: Sprite[];
  private brightness = 0;

  constructor(private art: ElectricArt, private from: Point, private to: Point) {
    super();
    this.bolts = [0, 1, 2].map(() => light(art.bolts[0]));
    this.lights = [from, to].map((at, i) => {
      const glow = light(art.glow, 0x59b4ff);
      glow.anchor.set(0.5);
      glow.position.set(at.x, at.y);
      glow.scale.set(i === 0 ? 2.2 : 4);
      return glow;
    });
    this.addChild(...this.lights, ...this.bolts);
    this.update(0);
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    this.strikeMs -= deltaMS;
    this.brightness *= Math.exp(-deltaMS / 95);
    if (this.strikeMs <= 0 && this.strikes < 5) {
      this.brightness = this.strikes === 0 ? 1.6 : 0.7 + Math.random() * 0.4;
      this.strikes += 1;
      this.strikeMs = 55 + Math.random() * 60;
      this.bolts.forEach((bolt, i) => {
        bolt.texture = pick(this.art.bolts);
        // the side strands run a little beside the main one
        const loose = () => (i === 0 ? 0 : (Math.random() * 2 - 1) * 26);
        const thick = i === 0 ? 1.05 : 0.6;
        lay(bolt, BOLT, { x: this.from.x + loose(), y: this.from.y + loose() }, { x: this.to.x + loose(), y: this.to.y + loose() }, Math.random() < 0.5 ? 1 : -1, thick);
      });
    }
    this.bolts.forEach((bolt, i) => (bolt.alpha = Math.min(1, this.brightness * (i === 0 ? 1 : 0.55))));
    for (const glow of this.lights) glow.alpha = Math.min(0.9, this.brightness * 0.6);
  }

  isFinished(): boolean {
    return this.elapsed >= 620;
  }
}

/** The pond goes dark for a moment, so the lightning is the light; the first strike flares up in it. */
export class StormLight extends Container {
  private elapsed = 0;
  private dark: Sprite;
  private flare: Sprite;

  constructor(art: ElectricArt, x: number, y: number, width: number, height: number, private lifeMs: number) {
    super();
    this.dark = new Sprite(Texture.WHITE);
    this.dark.tint = 0x020a24;
    this.dark.position.set(-40, -40); // the shaking screen shows no edge
    this.dark.setSize(width + 80, height + 80);
    this.flare = light(art.glow, 0x4aa2ff);
    this.flare.anchor.set(0.5);
    this.flare.position.set(x, y);
    this.flare.scale.set(9);
    this.addChild(this.dark, this.flare);
    this.update(0);
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    this.dark.alpha = 0.42 * Math.min(1, this.elapsed / 90) * Math.min(1, Math.max(0, this.lifeMs - this.elapsed) / 350);
    this.flare.alpha = 0.9 * Math.exp(-this.elapsed / 170);
  }

  isFinished(): boolean {
    return this.elapsed >= this.lifeMs;
  }
}

/** One ring of current opening out from a spot: arcs from point to point around it, over a band of light. It
 * tears apart as it grows. It gets `reach` px far in `lifeMs`. */
export class CurrentRing extends Container {
  private elapsed = 0;
  private redrawMs = 0;
  private arcs: Sprite[];
  private band = new Graphics();
  private squeeze: number[] = [];

  constructor(private art: ElectricArt, x: number, y: number, private reach: number, private lifeMs: number, private strength = 1) {
    super();
    this.position.set(x, y);
    this.band.blendMode = "add";
    this.addChild(this.band);
    this.arcs = Array.from({ length: RING_POINTS * 2 }, () => light(art.arcs[0], 0xa8fff4));
    this.addChild(...this.arcs);
    this.update(0);
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    const t = Math.min(1, this.elapsed / this.lifeMs);
    const radius = 30 + (this.reach - 30) * ringGrowth(t);
    const fade = (t < 0.55 ? 1 : (1 - t) / 0.45) * this.strength;

    this.band.clear();
    for (let width = 112; width > 0; width -= 14) {
      this.band.circle(0, 0, radius).stroke({ width: width * (1.1 - 0.5 * t), color: 0x1fa4ff, alpha: 0.055 * fade });
    }

    this.redrawMs -= deltaMS;
    const redraw = this.redrawMs <= 0;
    if (redraw) {
      this.redrawMs = 42;
      this.squeeze = Array.from({ length: RING_POINTS }, () => 0.93 + Math.random() * 0.12);
    }
    const spot = (i: number): Point => {
      const angle = ((i % RING_POINTS) / RING_POINTS) * Math.PI * 2;
      const far = radius * this.squeeze[i % RING_POINTS];
      return { x: Math.cos(angle) * far, y: Math.sin(angle) * far };
    };
    this.arcs.forEach((arc, i) => {
      const at = i % RING_POINTS;
      const second = i >= RING_POINTS; // a thinner strand on the inside, bending the other way
      if (redraw) {
        arc.texture = pick(this.art.arcs);
        // as it grows, more and more pieces are missing for a moment
        arc.alpha = Math.random() < 0.55 * t * (second ? 1.4 : 1) ? 0 : (second ? 0.55 : 1) * (0.7 + Math.random() * 0.3);
      }
      lay(arc, ARC, spot(at), spot(at + 1), second ? -1 : 1, (second ? 0.55 : 0.95) * (0.55 + 0.6 * ringGrowth(t)));
    });
    this.alpha = fade;
  }

  isFinished(): boolean {
    return this.elapsed >= this.lifeMs;
  }
}

const RING_POINTS = 14;
/** How far out a ring is (0-1) at a part (0-1) of its life: fast at first, then slower. */
const ringGrowth = (t: number) => 1 - (1 - t) ** 1.8;
/** When (0-1 of its life) a ring gets this far (0-1 of its reach). */
export const ringArrives = (far: number) => 1 - (1 - Math.min(1, Math.max(0, far))) ** (1 / 1.8);
