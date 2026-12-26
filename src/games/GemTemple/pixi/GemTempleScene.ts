import { Application, BlurFilter, Container, Graphics, NineSliceSprite, Sprite, Text, Texture } from "pixi.js";
import { easeInOutSine, easeOutBack, easeOutCubic, tween } from "../../shared/pixi/tween";
import { LINES, SAFE_LOSS, type LineWin, type Sym, SYMBOLS, reelValues } from "../math";
import { loadArt, type GemTempleArt } from "./symbols";

/** Design size: a wide 1280x720 screen like Zeus vs Hades (CSS-scaled to the screen by the game). The
 * shared control bar covers the bottom 100px. */
export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

/** A cell: the symbol tiles are 1.22:1 and fill it edge to edge (no gaps between them). */
const CH = 167;
const CW = 204;
/** The gold rule between the grid and the multiplier column; that column's width. */
const RULE_W = 14;
const MULT_W = 190;

/** The temple frame (gameFrame.webp, 1569x1003 original) is drawn nine-sliced: its pillars, header and
 * steps keep their shape (at 0.62 of the original), only its open window stretches to fit the reels
 * exactly — 3 tile columns, the rule and the multiplier column, 3 rows tall. */
const ART_W = 1569;
const SRC = { left: 252, right: 251, top: 165, bottom: 273, windowW: 1066, windowH: 565 };
const B = 0.62;
const WINDOW_W = CW * 3 + RULE_W + MULT_W;
const WINDOW_H = CH * 3;
const FRAME = { x: Math.round((CANVAS_WIDTH - (SRC.left + SRC.right) * B - WINDOW_W) / 2), y: 18 };
const WINDOW = { x: FRAME.x + SRC.left * B, y: FRAME.y + SRC.top * B, w: WINDOW_W, h: WINDOW_H };
const GRID = { x: WINDOW.x, y: WINDOW.y };
const MULT = { x: WINDOW.x + CW * 3 + RULE_W, y: WINDOW.y, w: MULT_W };

/** A point of the original frame art, where it shows on the canvas. */
const frameX = (x: number) =>
  x <= SRC.left ? FRAME.x + x * B : x <= SRC.left + SRC.windowW ? WINDOW.x + ((x - SRC.left) * WINDOW_W) / SRC.windowW : WINDOW.x + WINDOW_W + (x - SRC.left - SRC.windowW) * B;
const frameY = (y: number) => FRAME.y + y * B; // the header is in the top border

/** Where the game puts its HTML: the title (or the Nudge Spins count) on the header beam, Extra Bet
 * on the header plate. */
export const TITLE_BEAM = { x: frameX(262), y: frameY(46), w: frameX(1034) - frameX(262), h: frameY(158) - frameY(46) };
export const EX_PLATE = { x: frameX(1044), y: frameY(46), w: frameX(1334) - frameX(1044), h: frameY(158) - frameY(46) };
/** Where an Ex Nudge flies to: the header beam. (A multiplier flies onto the win box.) */
export const NUDGE_TARGET = { x: TITLE_BEAM.x + TITLE_BEAM.w / 2, y: TITLE_BEAM.y + TITLE_BEAM.h / 2 };

/** Spin speed (px per ms) and timing. */
const SPEED = 3.1;
const WINDUP_MS = 110;
const START_STAGGER_MS = 45;
const MIN_SPIN_MS = 420;
const STAGGER_MS = 160;
/** The multiplier reel stops this long after the last grid reel… */
const MULT_EXTRA_MS = 300;
/** …and this much longer, slowing and glowing, when the grid already wins (or an Ex Nudge comes). */
const SUSPENSE_MS = 1150;
const BOUNCE_MS = 220;

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** Fits sprites to a box, keeping each texture's shape; remembers the scale so pulses go back to it. */
class Fitter {
  private readonly base = new Map<Sprite, [number, number]>();
  /** `fill`: stretched to the box exactly (tiles, whose shape is the box's); else fitted inside it. */
  constructor(
    private readonly w: number,
    private readonly h: number,
    private readonly fill = false
  ) {}
  set(s: Sprite, t: Texture): void {
    s.texture = t;
    const k = Math.min(this.w / t.width, this.h / t.height);
    const scale: [number, number] = this.fill ? [this.w / t.width, this.h / t.height] : [k, k];
    this.base.set(s, scale);
    s.scale.set(scale[0], scale[1]);
  }
  /** Back to its own size, times `by`. */
  rescale(s: Sprite, by = 1): void {
    const [x, y] = this.base.get(s) ?? [1, 1];
    s.scale.set(x * by, y * by);
  }
}

/** One reel: three rows showing, one more above to scroll in from. */
class Reel {
  readonly container = new Container();
  readonly sprites: Sprite[] = [];
  private offset = 0;
  private state: "idle" | "windup" | "spin" | "stop" | "bounce" = "idle";
  private queue: Texture[] = [];
  private fed = 0;
  private stateAt = 0;
  private done: (() => void) | null = null;
  private readonly blur = new BlurFilter({ strengthX: 0, strengthY: 7, quality: 2 });
  speed = SPEED;

  constructor(
    x: number,
    y: number,
    width: number,
    private readonly rowH: number,
    private readonly random: () => Texture,
    readonly fit: Fitter,
    private readonly onStop: () => void
  ) {
    this.container.x = x;
    this.container.y = y;
    const mask = new Graphics().rect(0, 0, width, rowH * 3).fill(0xffffff);
    this.container.addChild(mask);
    this.container.mask = mask;
    for (let i = 0; i < 4; i++) {
      const s = new Sprite();
      s.anchor.set(0.5);
      s.x = width / 2;
      fit.set(s, random());
      this.sprites.push(s);
      this.container.addChild(s);
    }
    this.layout();
  }

  /** The sprite showing row `row` (0 = top). */
  cell(row: number): Sprite {
    return this.sprites[row + 1];
  }

  show(textures: Texture[]): void {
    textures.forEach((t, i) => this.fit.set(this.sprites[i + 1], t));
    this.fit.set(this.sprites[0], this.random());
    this.offset = 0;
    this.layout();
  }

  start(now: number): void {
    this.state = "windup";
    this.stateAt = now;
    this.queue = [];
    this.fed = 0;
    this.speed = SPEED;
  }

  /** Lands on `textures` (top to bottom); resolves once the reel has stopped. */
  land(textures: Texture[]): Promise<void> {
    return new Promise((resolve) => {
      if (this.state === "idle") this.start(performance.now());
      this.done = resolve;
      // fed in at the top, so the bottom one goes first; one more fills the row above
      this.queue = [textures[2], textures[1], textures[0], this.random()];
      this.fed = 0;
      if (this.state !== "windup") this.state = "stop";
    });
  }

  update(dt: number, now: number): void {
    if (this.state === "idle") return;
    if (this.state === "windup") {
      // a small lift before the reel drops into its spin
      // (a reel started a little after the others waits for its turn)
      const t = Math.max(0, Math.min(1, (now - this.stateAt) / WINDUP_MS));
      this.offset = -Math.sin(t * Math.PI) * 16;
      if (t >= 1) {
        this.offset = 0;
        this.state = this.done ? "stop" : "spin";
        this.container.filters = [this.blur];
      }
      this.layout();
      return;
    }
    if (this.state === "bounce") {
      const t = Math.min(1, (now - this.stateAt) / BOUNCE_MS);
      this.offset = Math.sin(t * Math.PI) * 20 * (1 - t);
      if (t >= 1) {
        this.offset = 0;
        this.state = "idle";
        const done = this.done;
        this.done = null;
        done?.();
      }
      this.layout();
      return;
    }
    this.offset += this.speed * Math.min(dt, 50);
    while (this.offset >= this.rowH) {
      this.offset -= this.rowH;
      for (let i = 3; i > 0; i--) this.fit.set(this.sprites[i], this.sprites[i - 1].texture);
      if (this.state === "stop" && this.fed < this.queue.length) {
        this.fit.set(this.sprites[0], this.queue[this.fed++]);
        if (this.fed === this.queue.length) {
          // the result is in its rows: settle with a bounce, sharp again
          this.offset = 0;
          this.state = "bounce";
          this.stateAt = now;
          this.container.filters = [];
          this.onStop();
          break;
        }
      } else this.fit.set(this.sprites[0], this.random());
    }
    this.layout();
  }

  private layout(): void {
    this.sprites.forEach((s, i) => (s.y = (i - 1) * this.rowH + this.rowH / 2 + this.offset));
  }
}

/** A winning symbol popping out of its cell: a copy above the reels (so it can spill over), a bright
 * copy on top of it, and an after-image that swells and fades. */
interface WinPop {
  sprite: Sprite;
  glow: Sprite;
  ghost: Sprite;
  /** Its scale at rest (x, y), then how big it pops, settles and the after-image grows (x of rest). */
  base: [number, number];
  peak: number;
  settle: number;
  ghostTo: number;
}

/** The win box's width (winframe.webp is 3:1). */
const WIN_BOX_W = 320;

/** Losing cells while a win shows: darkened, not see-through. */
const DIM_TINT = 0x4a4a4a;
const WIN_LINE = { core: 0xe8241c, edge: 0x4a0000 };

export interface LandOptions {
  /** The multiplier reel spins on, slowing and glowing, before it stops. */
  suspense?: boolean;
  /** Each reel as it stops (a sound). */
  onReelStop?: () => void;
  /** A Wild landed. */
  onWild?: () => void;
  /** The multiplier reel's suspense starts. */
  onSuspense?: () => void;
}

export class GemTempleScene {
  private readonly root = new Container();
  private readonly reels: Reel[] = [];
  private readonly multReel: Reel;
  private readonly lines = new Graphics();
  private readonly glow = new Graphics();
  private readonly exFrame = new Graphics();
  private readonly flash = new Graphics();
  private readonly fx = new Container();
  private readonly winLayer = new Container();
  private readonly badgeLayer = new Container();
  private readonly badges: Container[] = [];
  private pops: WinPop[] = [];
  /** Cells whose Wild has popped out: their sprite shows the plain tile until the win is cleared. */
  private wildCells: number[] = [];
  private winStart = 0;
  /** The box the win counts up in, over the grid on the winning line; the multiplier disc that flew
   * onto its right end stays in winBoxLayer. */
  private readonly winBoxLayer = new Container();
  private winBox: Container | null = null;
  private winBoxText: Text | null = null;
  private readonly cellFit = new Fitter(CW, CH, true);
  private readonly multFit = new Fitter(MULT.w - 14, CH - 12);
  private board: Sym[] = [...SAFE_LOSS];
  private extraBet = false;
  private winLines: LineWin[] = [];
  private multGlowOn = false;
  private suspense = false;
  private animating = 0;
  private winAnim = false;
  private destroyed = false;
  private spinStartedAt: number | null = null;
  private stopHandler: (() => void) | null = null;
  private wildHandler: (() => void) | null = null;

  private constructor(
    private readonly app: Application,
    private readonly art: GemTempleArt
  ) {
    app.stage.addChild(this.root);

    // the jungle temple behind, cover-fitted
    const bg = new Sprite(art.background);
    const k = Math.max(CANVAS_WIDTH / bg.texture.width, CANVAS_HEIGHT / bg.texture.height);
    bg.scale.set(k);
    bg.x = (CANVAS_WIDTH - bg.texture.width * k) / 2;
    bg.y = (CANVAS_HEIGHT - bg.texture.height * k) / 2;
    this.root.addChild(bg);

    // behind the reels: stone under the grid; the multiplier column's dark red panel; the gold rule
    const back = new Graphics();
    back.rect(GRID.x, GRID.y, CW * 3, CH * 3).fill(0x2a1606);
    this.root.addChild(back, this.multPanel());
    const randomSym = () => art.symbols[SYMBOLS[1 + Math.floor(Math.random() * (SYMBOLS.length - 1))]];
    for (let c = 0; c < 3; c++) {
      const reel = new Reel(GRID.x + c * CW, GRID.y, CW, CH, randomSym, this.cellFit, () => this.reelStopped(c));
      this.reels.push(reel);
      this.root.addChild(reel.container);
    }
    const randomMult = () => {
      const values = reelValues(this.extraBet ? "extra" : "normal", !this.inNudge);
      return art.reel.get(values[Math.floor(Math.random() * values.length)])!;
    };
    this.multReel = new Reel(MULT.x, MULT.y, MULT.w, CH, randomMult, this.multFit, () => this.reelStopped(3));
    this.root.addChild(this.multReel.container);

    // each line's number tag, at its left end on the frame's edge
    LINES.forEach((_, i) => {
      const [[x0, y0]] = this.lineEnds(i);
      const tag = new Container();
      const g = new Graphics();
      g.roundRect(-15, -12, 30, 24, 5).fill(0xb3140f).stroke({ width: 2, color: 0xffd45a });
      const label = new Text({ text: String(i + 1), style: { fontFamily: "Arial", fontWeight: "900", fontSize: 18, fill: 0xffffff } });
      label.anchor.set(0.5);
      tag.addChild(g, label);
      tag.x = x0 - 6;
      tag.y = Math.min(Math.max(y0, GRID.y + 14), GRID.y + CH * 3 - 14);
      tag.visible = false;
      this.badges.push(tag);
      this.badgeLayer.addChild(tag);
    });

    // the frame on the multiplier reel's middle row: the value that counts
    const pointer = new Sprite(art.cellFrame);
    pointer.anchor.set(0.5);
    pointer.width = MULT.w + 4;
    pointer.height = CH + 6;
    pointer.x = MULT.x + MULT.w / 2;
    pointer.y = MULT.y + CH * 1.5;
    // the temple frame, nine-sliced round the window (the texture is a 1100px copy of the art)
    const t = art.gameFrame.width / ART_W;
    const frame = new NineSliceSprite({
      texture: art.gameFrame,
      leftWidth: SRC.left * t,
      rightWidth: SRC.right * t,
      topHeight: SRC.top * t,
      bottomHeight: SRC.bottom * t,
    });
    // its borders are drawn at B of the original; the size is in the sprite's own (unscaled) units
    const fk = B / t;
    frame.scale.set(fk);
    frame.x = FRAME.x;
    frame.y = FRAME.y;
    frame.setSize((SRC.left + SRC.right) * t + WINDOW_W / fk, (SRC.top + SRC.bottom) * t + WINDOW_H / fk);

    this.root.addChild(this.rule(), this.winLayer, this.lines, this.winBoxLayer, this.glow, this.exFrame, pointer, frame, this.badgeLayer, this.flash, this.fx);

    this.showBoard(SAFE_LOSS);
    this.multReel.show([2, 1, 3].map((m) => art.reel.get(m)!));

    app.ticker.add(this.tick);
    app.ticker.stop();
    app.render();
  }

  static async create(app: Application): Promise<GemTempleScene> {
    const art = await loadArt();
    return new GemTempleScene(app, art);
  }

  /** The multiplier column's panel: dark red, a darker band down its middle, a fine lattice, shaded
   * edges. */
  private multPanel(): Container {
    const g = new Graphics();
    const { x, y, w } = MULT;
    const h = CH * 3;
    g.rect(x, y, w, h).fill(0x6e0f0f);
    g.rect(x + w * 0.22, y, w * 0.56, h).fill({ color: 0x4a0707, alpha: 0.55 });
    g.rect(x + w * 0.36, y, w * 0.28, h).fill({ color: 0x3a0505, alpha: 0.45 });
    for (let i = -h; i < w + h; i += 26) {
      g.moveTo(x + i, y).lineTo(x + i + h, y + h);
      g.moveTo(x + i + h, y).lineTo(x + i, y + h);
    }
    g.stroke({ width: 1, color: 0xff9a6a, alpha: 0.07 });
    for (let i = 0; i < 8; i++) {
      g.rect(x + i * 2, y, 2, h).fill({ color: 0x000000, alpha: 0.32 - i * 0.04 });
      g.rect(x + w - (i + 1) * 2, y, 2, h).fill({ color: 0x000000, alpha: 0.32 - i * 0.04 });
    }
    // the mask hides the panel's lattice past its edges
    const mask = new Graphics().rect(x, y, w, h).fill(0xffffff);
    const box = new Container();
    box.addChild(g, mask);
    g.mask = mask;
    return box;
  }

  /** The gold rule between the grid and the multiplier column. */
  private rule(): Graphics {
    const x = GRID.x + CW * 3;
    const h = CH * 3;
    const g = new Graphics();
    const bands: [number, number][] = [
      [0, 0x5a3a12],
      [2, 0x9c6a26],
      [4, 0xe7b45a],
      [6, 0xffe39a],
      [8, 0xd9a24a],
      [10, 0x8a5a1e],
      [12, 0x4a2e0c],
    ];
    for (const [dx, color] of bands) g.rect(x + dx, GRID.y, 2, h).fill(color);
    return g;
  }

  /** In Nudge Spins the multiplier reel has no Ex Nudge. */
  inNudge = false;

  private tick = (): void => {
    const now = performance.now();
    const dt = this.app.ticker.deltaMS;
    this.reels.forEach((r) => r.update(dt, now));
    this.multReel.update(dt, now);
    this.drawGlow(now);
    if (this.winAnim) this.drawWin(now);
  };

  private keepRunning(on: boolean): void {
    if (this.destroyed) return;
    this.animating += on ? 1 : -1;
    if (this.animating > 0 || this.winAnim) {
      if (!this.app.ticker.started) this.app.ticker.start();
    } else if (this.app.ticker.started) {
      this.app.ticker.stop();
      this.app.render();
    }
  }

  /** Runs the ticker for the length of `work`. */
  private async animate<T>(work: () => Promise<T>): Promise<T> {
    this.keepRunning(true);
    try {
      return await work();
    } finally {
      this.keepRunning(false);
    }
  }

  private alive = () => !this.destroyed;

  renderNow(): void {
    if (!this.destroyed && !this.app.ticker.started) this.app.render();
  }

  private showBoard(board: Sym[]): void {
    this.board = [...board];
    this.reels.forEach((reel, c) => reel.show([0, 1, 2].map((r) => this.art.symbols[board[r * 3 + c]])));
  }

  private reelStopped(col: number): void {
    this.stopHandler?.();
    if (col > 2) return;
    // a Wild landing pops
    const wilds = [0, 1, 2].filter((r) => this.board[r * 3 + col] === "WILD");
    if (wilds.length === 0) return;
    this.wildHandler?.();
    for (const r of wilds) void this.pop(this.reels[col].cell(r), this.cellFit, 1.1, 320);
    void this.ring(...this.cellCenter(wilds[0] * 3 + col), 0xffe27a);
  }

  /** A sprite swells and settles back. */
  private pop(s: Sprite, fit: Fitter, peak: number, ms: number): Promise<void> {
    return this.animate(() =>
      tween(this.app.ticker, ms, (t) => fit.rescale(s, 1 + (peak - 1) * Math.sin(Math.PI * t)), easeInOutSine, this.alive)
    );
  }

  /** A ring of light that spreads and fades at a point. */
  private ring(x: number, y: number, color: number, size = 70): Promise<void> {
    const g = new Graphics();
    this.fx.addChild(g);
    return this.animate(async () => {
      await tween(
        this.app.ticker,
        480,
        (t) => {
          g.clear();
          g.circle(x, y, size * (0.4 + t)).stroke({ width: 10 * (1 - t) + 2, color, alpha: 1 - t });
          g.circle(x, y, size * 0.6 * (0.3 + t)).fill({ color: 0xffffff, alpha: 0.35 * (1 - t) });
        },
        easeOutCubic,
        this.alive
      );
      g.destroy();
    });
  }

  /** Extra Bet on or off: the multiplier reel shows its values (no 1x, Ex Nudge in), framed in red and
   * gold while it's on; turning it on flashes a light down the reel. */
  setExtraBet(on: boolean, animate: boolean): void {
    this.extraBet = on;
    this.exFrame.clear();
    if (on) {
      this.exFrame.rect(MULT.x + 2, MULT.y + 2, MULT.w - 4, CH * 3 - 4).stroke({ width: 4, color: 0xffd45a, alpha: 0.95 });
      this.exFrame.rect(MULT.x + 7, MULT.y + 7, MULT.w - 14, CH * 3 - 14).stroke({ width: 2, color: 0xff6a3a, alpha: 0.8 });
    }
    if (this.spinStartedAt === null) {
      const values = reelValues(on ? "extra" : "normal", true).filter((v) => v > 0);
      const pick = () => values[Math.floor(Math.random() * values.length)];
      this.multReel.show([pick(), on ? 2 : 1, pick()].map((m) => this.art.reel.get(m)!));
    }
    if (animate && on) void this.sweepLight();
    else this.renderNow();
  }

  private sweepLight(): Promise<void> {
    return this.animate(async () => {
      const h = CH * 3;
      await tween(
        this.app.ticker,
        650,
        (t) => {
          this.flash.clear();
          const y = MULT.y - 60 + (h + 60) * t;
          this.flash.rect(MULT.x, Math.max(MULT.y, y), MULT.w, Math.min(60, MULT.y + h - y)).fill({ color: 0xfff4c0, alpha: 0.55 * (1 - t * 0.6) });
          this.flash.rect(MULT.x, MULT.y, MULT.w, h).fill({ color: 0xffd35a, alpha: 0.25 * Math.sin(Math.PI * t) });
        },
        easeInOutSine,
        this.alive
      );
      this.flash.clear();
    });
  }

  /** SPIN pressed: everything starts turning now, while the result is on its way. */
  startSpin(): void {
    if (this.spinStartedAt !== null) return;
    this.clearWin();
    const now = performance.now();
    this.spinStartedAt = now;
    this.keepRunning(true);
    [...this.reels, this.multReel].forEach((r, i) => r.start(now + i * START_STAGGER_MS));
  }

  /** The spin didn't happen: the reels stop on a grid that pays nothing. */
  async cancelSpin(): Promise<void> {
    if (this.spinStartedAt === null) return;
    await this.land(SAFE_LOSS, [2, this.extraBet ? 2 : 1, 3]);
  }

  /** Lands the grid and the multiplier reel on the result. */
  async land(board: Sym[], strip: number[], options: LandOptions = {}): Promise<void> {
    if (this.spinStartedAt === null) this.startSpin();
    const spun = performance.now() - (this.spinStartedAt ?? performance.now());
    const wait = Math.max(0, MIN_SPIN_MS - spun);
    this.board = [...board];
    this.stopHandler = options.onReelStop ?? null;
    this.wildHandler = options.onWild ?? null;
    try {
      const stops = this.reels.map(async (reel, c) => {
        await sleep(wait + c * STAGGER_MS);
        await reel.land([0, 1, 2].map((r) => this.art.symbols[board[r * 3 + c]]));
      });
      const mult = (async () => {
        await sleep(wait + 2 * STAGGER_MS + MULT_EXTRA_MS);
        if (options.suspense) {
          // the grid is in: the reel slows, glowing, before it gives its value
          await Promise.all(stops);
          this.suspense = true;
          options.onSuspense?.();
          const slow = Date.now();
          while (Date.now() - slow < SUSPENSE_MS && !this.destroyed) {
            this.multReel.speed = SPEED * (1 - 0.6 * ((Date.now() - slow) / SUSPENSE_MS));
            await sleep(30);
          }
        }
        await this.multReel.land(strip.map((m) => this.art.reel.get(m) ?? this.art.reel.get(1)!));
        this.suspense = false;
      })();
      await Promise.all([...stops, mult]);
    } finally {
      this.suspense = false;
      this.spinStartedAt = null;
      this.stopHandler = null;
      this.wildHandler = null;
      this.keepRunning(false);
    }
  }

  private drawGlow(now: number): void {
    this.glow.clear();
    if (!this.suspense && !this.multGlowOn) return;
    const pulse = 0.5 + 0.5 * Math.sin(now / (this.suspense ? 90 : 160));
    const color = this.suspense ? 0xffb020 : 0xffd45a;
    for (let i = 0; i < 3; i++) {
      const pad = 6 + i * 7;
      this.glow
        .roundRect(MULT.x - pad, MULT.y - pad, MULT.w + pad * 2, CH * 3 + pad * 2, 14 + pad)
        .stroke({ width: 6, color, alpha: (0.55 - i * 0.16) * (0.5 + 0.5 * pulse) });
    }
    if (this.multGlowOn) this.glow.roundRect(MULT.x + 2, MULT.y + CH - 2, MULT.w - 4, CH + 4, 14).fill({ color: 0xffc23a, alpha: 0.12 + 0.2 * pulse });
  }

  /** A line's two ends on the grid's edges: rows straight across, diagonals corner to corner. */
  private lineEnds(line: number): [[number, number], [number, number]] {
    const left = GRID.x;
    const right = GRID.x + CW * 3;
    const top = GRID.y;
    const bottom = GRID.y + CH * 3;
    if (line < 3) {
      const y = GRID.y + line * CH + CH / 2;
      return [
        [left, y],
        [right, y],
      ];
    }
    return line === 3
      ? [
          [left, top],
          [right, bottom],
        ]
      : [
          [left, bottom],
          [right, top],
        ];
  }

  /** Shows a win: the winning symbols pop out of their cells and glow (a Wild leaves its tile and
   * swells), every other cell goes dark, and the lines are drawn across the grid with their number. */
  showWin(wins: LineWin[], multiplier: number): void {
    this.clearWin();
    if (wins.length === 0) return;
    this.winLines = wins;
    const cells = new Set<number>();
    for (const w of wins) for (const cell of LINES[w.line]) cells.add(cell);
    for (let cell = 0; cell < 9; cell++) if (!cells.has(cell)) this.cellSprite(cell).tint = DIM_TINT;
    // Wilds last, so they spill over the others
    const order = [...cells].sort((a, b) => Number(this.board[a] === "WILD") - Number(this.board[b] === "WILD"));
    for (const cell of order) this.pops.push(this.makePop(cell));
    this.makeWinBox(wins);
    this.winStart = performance.now();
    this.multGlowOn = multiplier > 1;
    this.winAnim = true;
    this.keepRunning(true);
    this.keepRunning(false); // stays on while winAnim
  }

  /** The win box: the middle of the grid, at the height of the winning row (the middle row for a
   * diagonal, or for wins on several rows). It shows 0.00 until countWin. */
  private makeWinBox(wins: LineWin[]): void {
    const rows = new Set(wins.map((w) => (w.line < 3 ? w.line : 1)));
    const row = rows.size === 1 ? [...rows][0] : 1;
    const box = new Container();
    const plate = new Sprite(this.art.winFrame);
    plate.anchor.set(0.5);
    plate.scale.set(WIN_BOX_W / plate.texture.width);
    const text = new Text({
      text: "0.00",
      style: {
        fontFamily: "Arial Black, Arial",
        fontWeight: "900",
        fontSize: 50,
        fill: 0xffe27a,
        stroke: { color: 0x4a1800, width: 6 },
        dropShadow: { color: 0x000000, alpha: 0.55, blur: 3, distance: 3, angle: Math.PI / 2 },
      },
    });
    text.anchor.set(0.5);
    box.addChild(plate, text);
    box.x = GRID.x + CW * 1.5;
    box.y = GRID.y + row * CH + CH / 2;
    box.scale.set(0);
    this.winBoxLayer.addChild(box);
    this.winBox = box;
    this.winBoxText = text;
  }

  /** The win box counts from `from` to `to` (each frame, to the cent), with a little punch at the end. */
  countWin(from: number, to: number, ms = 650): Promise<void> {
    const text = this.winBoxText;
    if (!text) return Promise.resolve();
    return this.animate(async () => {
      await tween(this.app.ticker, ms, (t) => (text.text = (from + (to - from) * t).toFixed(2)), easeOutCubic, this.alive);
      text.text = to.toFixed(2);
      await tween(this.app.ticker, 220, (t) => text.scale.set(1 + 0.22 * Math.sin(Math.PI * t)), easeInOutSine, this.alive);
    });
  }

  /** The landed multiplier flies from its reel onto the win box's right end and stays there. */
  multiplyIntoWinBox(): Promise<void> {
    const box = this.winBox;
    if (!box) return Promise.resolve();
    return this.flyFromReel(box.x + WIN_BOX_W / 2 - 18, box.y, 0xffd45a, true);
  }

  private makePop(cell: number): WinPop {
    const original = this.cellSprite(cell);
    const [x, y] = this.cellCenter(cell);
    const wild = this.board[cell] === "WILD";
    let texture: Texture;
    let base: [number, number];
    if (wild) {
      // the Wild leaves its tile: the plain tile stays in the cell
      texture = this.art.wildAlone;
      const k = Math.min(CW / texture.width, CH / texture.height) * 0.96;
      base = [k, k];
      this.cellFit.set(original, this.art.blankTile);
      this.wildCells.push(cell);
    } else {
      texture = original.texture;
      base = [original.scale.x, original.scale.y];
      original.visible = false;
    }
    const make = (alpha: number, add: boolean) => {
      const s = new Sprite(texture);
      s.anchor.set(0.5);
      s.x = x;
      s.y = y;
      s.scale.set(base[0], base[1]);
      s.alpha = alpha;
      if (add) s.blendMode = "add";
      return s;
    };
    const ghost = make(0.5, false);
    const sprite = make(1, false);
    const glow = make(0.2, true);
    this.winLayer.addChild(ghost, sprite, glow);
    return wild ? { sprite, glow, ghost, base, peak: 1.5, settle: 1.28, ghostTo: 1.9 } : { sprite, glow, ghost, base, peak: 1.16, settle: 1.06, ghostTo: 1.4 };
  }

  clearWin(): void {
    const wasOn = this.winAnim;
    this.winAnim = false;
    this.multGlowOn = false;
    for (const cell of this.wildCells) this.cellFit.set(this.cellSprite(cell), this.art.symbols.WILD);
    this.wildCells = [];
    for (let cell = 0; cell < 9; cell++) {
      const s = this.cellSprite(cell);
      s.visible = true;
      s.tint = 0xffffff;
      this.cellFit.rescale(s);
    }
    this.pops = [];
    for (const child of this.winLayer.removeChildren()) child.destroy();
    for (const child of this.winBoxLayer.removeChildren()) child.destroy({ children: true });
    this.winBox = null;
    this.winBoxText = null;
    this.badges.forEach((b) => (b.visible = false));
    this.winLines = [];
    this.lines.clear();
    this.glow.clear();
    if (wasOn) {
      this.keepRunning(true);
      this.keepRunning(false);
    }
  }

  private cellSprite(cell: number): Sprite {
    return this.reels[cell % 3].cell(Math.floor(cell / 3));
  }

  private cellCenter(cell: number): [number, number] {
    const c = cell % 3;
    const r = Math.floor(cell / 3);
    return [GRID.x + c * CW + CW / 2, GRID.y + r * CH + CH / 2];
  }

  private drawWin(now: number): void {
    const e = now - this.winStart;
    if (this.winBox) this.winBox.scale.set(e < 280 ? easeOutBack(Math.min(1, e / 280)) : 1);
    const pulse = 0.5 + 0.5 * Math.sin(now / 170);
    for (const p of this.pops) {
      // pop up, settle, then breathe
      const by =
        e < 200
          ? 1 + (p.peak - 1) * easeOutCubic(e / 200)
          : e < 420
            ? p.peak + (p.settle - p.peak) * easeInOutSine((e - 200) / 220)
            : p.settle * (1 + 0.025 * pulse);
      p.sprite.scale.set(p.base[0] * by, p.base[1] * by);
      p.glow.scale.set(p.base[0] * by, p.base[1] * by);
      p.glow.alpha = 0.08 + 0.22 * pulse;
      const g = Math.min(1, e / 600);
      p.ghost.visible = g < 1;
      p.ghost.alpha = 0.5 * (1 - g);
      const gs = 1 + (p.ghostTo - 1) * easeOutCubic(g);
      p.ghost.scale.set(p.base[0] * gs, p.base[1] * gs);
    }

    // all the lines together first, then one at a time
    this.lines.clear();
    const showAll = this.winLines.length === 1 || (e / 1000) % (this.winLines.length + 1) < 1;
    const shown = showAll ? this.winLines : [this.winLines[Math.floor(e / 1000) % this.winLines.length]];
    this.badges.forEach((b) => (b.visible = false));
    for (const w of shown) {
      const [[x0, y0], [x1, y1]] = this.lineEnds(w.line);
      this.lines.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: 9, color: WIN_LINE.edge, alpha: 0.9 });
      this.lines.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: 4.5, color: WIN_LINE.core });
      this.lines.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: 1.5, color: 0xff9a7a, alpha: 0.8 });
      this.badges[w.line].visible = true;
    }
  }

  private multCenter(): [number, number] {
    return [MULT.x + MULT.w / 2, MULT.y + CH * 1.5];
  }

  /** The landed value's disc swells, then a copy of it flies to (x, y) and bursts there. */
  flyFromReel(x: number, y: number, color = 0xffd45a, keep = false): Promise<void> {
    const src = this.multReel.cell(1);
    return this.animate(async () => {
      await this.pop(src, this.multFit, 1.3, 380);
      const copy = new Sprite(src.texture);
      copy.anchor.set(0.5);
      this.multFit.rescale(src);
      const k = src.scale.x;
      copy.scale.set(k);
      const [sx, sy] = this.multCenter();
      this.fx.addChild(copy);
      // an arc up and over to the target
      const lift = Math.min(sy, y) - 120;
      await tween(
        this.app.ticker,
        620,
        (t) => {
          const u = 1 - t;
          copy.x = u * u * sx + 2 * u * t * ((sx + x) / 2) + t * t * x;
          copy.y = u * u * sy + 2 * u * t * lift + t * t * y;
          copy.scale.set(k * (1 + 0.35 * Math.sin(Math.PI * t) - 0.35 * t));
          copy.rotation = 0.5 * Math.sin(Math.PI * t);
        },
        easeInOutSine,
        this.alive
      );
      if (keep && this.winBox) {
        // it stays on the win box (cleared with the win)
        copy.rotation = 0;
        this.winBoxLayer.addChild(copy);
        void this.ring(x, y, color, 90);
        // it lands a little bigger than the box is tall, like a seal on it
        await tween(this.app.ticker, 240, (t) => copy.scale.set(k * (0.65 + 0.27 * t) * (1 + 0.2 * Math.sin(Math.PI * t))), easeInOutSine, this.alive);
      } else {
        copy.destroy();
        await this.ring(x, y, color, 90);
      }
    });
  }

  /** An Ex Nudge landed: the badge throbs twice in a burst of light. */
  nudgeLanded(): Promise<void> {
    const badge = this.multReel.cell(1);
    const [x, y] = this.multCenter();
    return this.animate(async () => {
      void this.ring(x, y, 0xff5ad1, 110);
      await this.pop(badge, this.multFit, 1.35, 360);
      void this.ring(x, y, 0xffe27a, 110);
      await tween(this.app.ticker, 360, (t) => this.multFit.rescale(badge, 1 + 0.25 * Math.sin(Math.PI * t)), easeOutBack, this.alive);
    });
  }

  destroy(): void {
    this.destroyed = true;
    this.app.ticker.remove(this.tick);
    // the art belongs to Assets' cache (freed by the game's trackGameTextures)
    this.root.destroy({ children: true });
  }
}
