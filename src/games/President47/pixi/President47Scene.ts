import { AnimatedSprite, Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import { preSpinHold, preSpinLanding } from "../../shared/pixi/freeScroll";
import { Reel } from "./Reel";
import { loadFireFrameTextures, loadSymbolTextures } from "./symbols";
import { President47Symbol } from "../api";

export const REEL_COUNT = 5;
export const ROW_COUNT = 3;
/** Cell geometry in the design space of the frame art (forground.webp, 1673x940): the canvas sits
 * inside the frame's transparent reel window (see President47Game.tsx's GRID_LEFT/GRID_TOP). */
export const CELL_WIDTH = 246;
export const CELL_HEIGHT = 238;
export const COLUMN_GAP = 10;

export const GRID_WIDTH = REEL_COUNT * CELL_WIDTH + (REEL_COUNT - 1) * COLUMN_GAP;
export const GRID_HEIGHT = ROW_COUNT * CELL_HEIGHT;

/** Fallback border color for a winning cell with no line color of its own (a scatter hit that
 * isn't also part of a line win). */
const SCATTER_BOX_COLOR = 0xffd700;
/** Thinner/more transparent than a win border — this is a reference overlay ("here's where
 * line N runs"), not a "you won" indicator, so it should read as quieter. */
const ALL_LINES_WIDTH = 6;
const ALL_LINES_ALPHA = 0.6;
/** Overlay alpha for symbols that didn't take part in any win, dimmed simultaneously with the
 * winning cells' border/bridge highlight so the eye is drawn straight to the pattern. */
const DIM_OVERLAY_ALPHA = 0.6;

/**
 * Burning win frame around each winning symbol: a ring of flickering flames (12-frame loop in
 * president47/fx). In every frame the burning edge sits at the same place — 30px in from each
 * side of the 320×310 image, with the flames reaching out and in from it — and that edge is
 * mapped onto the winning cell.
 */
const FIRE_FRAME_IMAGE = { w: 320, h: 310, edge: 30 };
const FIRE_FRAME_FPS = 14;

/** Winning line: a yellow dashed line through the middle of every cell on the payline, with a
 * glossy pink ball on each of them. */
const LINE_DASH = 24;
const LINE_GAP = 14;
const LINE_WIDTH = 7;
const LINE_COLOR = 0xffd43b;
const LINE_SHADOW_COLOR = 0x6b2a00;
const LINE_BALL_SIZE = 50;
/** Each winning line builds left to right over LINE_DRAW_MS, stays LINE_HOLD_MS, then the next. */
const LINE_DRAW_MS = 500;
const LINE_HOLD_MS = 700;

/** Glossy pink ball in a bright yellow-orange glow, drawn once on a canvas. */
function makeLineBallTexture(): Texture {
  const size = 112;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const r = size / 2;
  // fiery glow ring around the ball
  const glow = g.createRadialGradient(r, r, r * 0.3, r, r, r);
  glow.addColorStop(0, "rgba(255,250,170,1)");
  glow.addColorStop(0.46, "rgba(255,240,110,1)");
  glow.addColorStop(0.56, "rgba(255,165,25,0.95)");
  glow.addColorStop(0.72, "rgba(225,60,0,0.4)");
  glow.addColorStop(0.92, "rgba(160,20,0,0)");
  g.fillStyle = glow;
  g.beginPath();
  g.arc(r, r, r, 0, Math.PI * 2);
  g.fill();
  // pink ball
  const ball = g.createRadialGradient(r * 0.86, r * 0.78, r * 0.04, r, r, r * 0.4);
  ball.addColorStop(0, "#ffd9f4");
  ball.addColorStop(0.3, "#ff52d6");
  ball.addColorStop(0.85, "#c0008a");
  ball.addColorStop(1, "#7a0058");
  g.fillStyle = ball;
  g.beginPath();
  g.arc(r, r, r * 0.4, 0, Math.PI * 2);
  g.fill();
  // highlight
  g.fillStyle = "rgba(255,255,255,0.9)";
  g.beginPath();
  g.ellipse(r * 0.86, r * 0.8, r * 0.12, r * 0.08, -0.5, 0, Math.PI * 2);
  g.fill();
  return Texture.from(c);
}

/** How far inside the cell edge the burning border sits (design px). */
const FIRE_FRAME_INSET_PX = 3;

export interface LineWinPositions {
  lineNumber: number;
  positions: [number, number][]; // [reel, row]
}

/** One winning line (or the scatter wins) — `lineNumber: null` marks the scatter group, which has
 * no line. Built once per spin by buildWinGroups; playLineShow then shows each line once. */
export interface WinHighlightGroup {
  lineNumber: number | null;
  color: number;
  positions: [number, number][];
  /** The line's full 5-reel row pattern (null for the scatter group) — the line is drawn
   * through all 5 reels, not just the matched cells. */
  fullPath: [number, number][] | null;
}

/** One row index (0=top/1=mid/2=bottom) per reel — a payline's full path across all 5 reels. */
export type PaylinePattern = readonly [number, number, number, number, number];

export class President47Scene {
  private root: Container;
  private reels: Reel[] = [];
  private allLinesGraphics: Graphics;
  private dimOverlayGraphics: Graphics;
  private winLinesGraphics: Graphics;
  private winBoxesGraphics: Graphics;
  /** Fire frames around the current spin's winning symbols. */
  private fireLayer: Container;
  private fireTextures: Texture[];
  /** Balls on the active winning line's cells. */
  private lineBallLayer: Container;
  private lineBallTexture: Texture;
  /** Cancels the line show in progress (a new spin, or clearWinHighlights). */
  private stopLineShow: (() => void) | null = null;
  private allLinesVisible = false;
  private lastPaylines: readonly PaylinePattern[] = [];
  private lastLineColors: string[] = [];

  private constructor(app: Application, textures: Record<President47Symbol, Texture>, fireTextures: Texture[]) {
    this.fireTextures = fireTextures;
    this.root = new Container();
    app.stage.addChild(this.root);

    for (let i = 0; i < REEL_COUNT; i++) {
      const reelWindow = new Container();
      reelWindow.x = i * (CELL_WIDTH + COLUMN_GAP);
      reelWindow.y = 0;

      const mask = new Graphics();
      mask.rect(0, 0, CELL_WIDTH, GRID_HEIGHT);
      mask.fill({ color: 0xffffff });
      reelWindow.addChild(mask);
      reelWindow.mask = mask;

      const reel = new Reel(textures, CELL_WIDTH, CELL_HEIGHT);
      reelWindow.addChild(reel.container);
      reel.showRandomIdle();

      this.root.addChild(reelWindow);
      this.reels.push(reel);
    }

    // No per-reel border here — each symbol's art carries its own gold frame.

    this.allLinesGraphics = new Graphics();
    this.root.addChild(this.allLinesGraphics);
    this.dimOverlayGraphics = new Graphics();
    this.root.addChild(this.dimOverlayGraphics);
    this.fireLayer = new Container();
    this.root.addChild(this.fireLayer);
    this.winLinesGraphics = new Graphics();
    this.root.addChild(this.winLinesGraphics);
    this.winBoxesGraphics = new Graphics();
    this.root.addChild(this.winBoxesGraphics);
    this.lineBallLayer = new Container();
    this.root.addChild(this.lineBallLayer);
    this.lineBallTexture = makeLineBallTexture();
  }

  static async create(app: Application): Promise<President47Scene> {
    const [textures, fireTextures] = await Promise.all([loadSymbolTextures(), loadFireFrameTextures()]);
    return new President47Scene(app, textures, fireTextures);
  }

  /** Spins all reels and lands on the server-predetermined grid. `grid[reel][row]`. `turbo`
   * compresses every reel's duration by the same factor (see President47Game.tsx's FAST toggle). */
  /** When startSpin started the reels (null: not scrolling ahead of a result). */
  private preSpunAt: number | null = null;

  /** SPIN was pressed: every reel starts scrolling now, while the result is on its way; spin() then
   * lands them on it (shared/pixi/freeScroll.ts). */
  startSpin(turbo = false): void {
    this.clearWinHighlights();
    this.setAllPaylinesVisible(false);
    const speed = turbo ? 0.4 : 1;
    this.reels.forEach((reel, i) => reel.startFree((900 + i * 300) * speed));
    this.preSpunAt = performance.now();
  }

  /** The spin didn't happen: the reels land back on the board they showed before. */
  async cancelSpin(): Promise<void> {
    if (this.preSpunAt === null) return;
    this.preSpunAt = null;
    await Promise.all(this.reels.map((reel) => reel.cancelFree(500)));
  }

  async spin(grid: President47Symbol[][], turbo = false, onReelLand?: (index: number) => void): Promise<void> {
    this.clearWinHighlights();
    this.setAllPaylinesVisible(false);
    const speed = turbo ? 0.4 : 1;
    // every spin takes 3s from SPIN (shared/pixi/freeScroll.ts): a quick answer keeps the reels
    // scrolling until their usual landing; a late one lands them right away
    await preSpinHold(this.preSpunAt, REEL_COUNT, speed);
    const land = preSpinLanding(this.preSpunAt, REEL_COUNT, speed);
    this.preSpunAt = null;
    const spins = this.reels.map((reel, i) =>
      reel.spinTo(grid[i] as [President47Symbol, President47Symbol, President47Symbol], land(i), 0, () => onReelLand?.(i))
    );
    await Promise.all(spins);
  }

  private cellCenter(reel: number, row: number): { x: number; y: number } {
    return {
      x: reel * (CELL_WIDTH + COLUMN_GAP) + CELL_WIDTH / 2,
      y: row * CELL_HEIGHT + CELL_HEIGHT / 2,
    };
  }

  /**
   * Builds one WinHighlightGroup per line win (its own color, matching that line's sidebar
   * payline dot — see President47Game.tsx's LINE_DOT_COLORS) plus one more for the scatter, if
   * any — and dims every cell that isn't part of *any* of them, once, for the whole cycle (only
   * the active group's border/bridge blinks and cycles; every winning symbol just stays lit
   * throughout). Returns the groups so the caller can drive the blink/cycle timing and call
   * playLineShow — this method only ever runs once per spin.
   */
  buildWinGroups(lineWins: LineWinPositions[], scatterPositions: [number, number][], lineColors: string[]): WinHighlightGroup[] {
    const groups: WinHighlightGroup[] = lineWins.map((win) => {
      const pattern = this.lastPaylines[win.lineNumber - 1];
      return {
        lineNumber: win.lineNumber,
        color: Number.parseInt(lineColors[(win.lineNumber - 1) % lineColors.length].replace("#", ""), 16),
        positions: win.positions,
        fullPath: pattern ? pattern.map((row, reel): [number, number] => [reel, row]) : null,
      };
    });
    if (scatterPositions.length > 0) {
      groups.push({ lineNumber: null, color: SCATTER_BOX_COLOR, positions: scatterPositions, fullPath: null });
    }

    const winning = new Set<string>();
    groups.forEach((g) => g.positions.forEach(([reel, row]) => winning.add(`${reel},${row}`)));

    this.dimOverlayGraphics.clear();
    if (winning.size > 0) {
      for (let reel = 0; reel < REEL_COUNT; reel++) {
        for (let row = 0; row < ROW_COUNT; row++) {
          if (winning.has(`${reel},${row}`)) continue;
          this.dimOverlayGraphics.rect(reel * (CELL_WIDTH + COLUMN_GAP), row * CELL_HEIGHT, CELL_WIDTH, CELL_HEIGHT);
        }
      }
      this.dimOverlayGraphics.fill({ color: 0x000000, alpha: DIM_OVERLAY_ALPHA });
    }

    this.clearFireFrames();
    for (const key of winning) {
      const [reel, row] = key.split(",").map(Number);
      this.addFireFrame(reel, row);
    }

    return groups;
  }

  /** Draws exactly one highlight group — border around each of its cells, plus border-to-border
   * bridges between consecutive reels for a line (never for the scatter group, whose positions
   * aren't a connected run) — in either its real color (`blinkOn: true`) or solid black
   * (`blinkOn: false`). Called every blink/cycle tick from President47Game.tsx; `group: null`
   * just clears (used once the cycle stops). */
  /**
   * Shows each winning line once, one after another: the dashed line builds from left to right
   * with a ball popping onto each cell it reaches, holds, then gives way to the next. After the
   * last one the lines are gone — only the fire frames keep burning. `onLine` reports the line on
   * show (null at the end), for the frame's number badge. Resolves when done or cancelled.
   */
  playLineShow(groups: WinHighlightGroup[], onLine: (lineNumber: number | null) => void): Promise<void> {
    this.stopLineShow?.();
    const lines = groups.filter((g) => g.lineNumber !== null && g.fullPath);
    if (lines.length === 0) {
      onLine(null);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let raf = 0;
      let index = -1;
      let start = 0;
      const finish = () => {
        cancelAnimationFrame(raf);
        this.stopLineShow = null;
        this.drawLine(null, 0);
        onLine(null);
        resolve();
      };
      const tick = (now: number) => {
        if (index < 0 || now - start >= LINE_DRAW_MS + LINE_HOLD_MS) {
          index++;
          if (index >= lines.length) {
            finish();
            return;
          }
          start = now;
          onLine(lines[index].lineNumber);
        }
        this.drawLine(lines[index], Math.min(1, (now - start) / LINE_DRAW_MS));
        raf = requestAnimationFrame(tick);
      };
      this.stopLineShow = finish;
      raf = requestAnimationFrame(tick);
    });
  }

  /** Draws `group`'s line built up to `progress` (0..1) of its length, with a ball on every cell
   * the line has reached. */
  private drawLine(group: WinHighlightGroup | null, progress: number): void {
    this.winLinesGraphics.clear();
    this.winBoxesGraphics.clear();
    this.clearLineBalls();
    if (!group || !group.fullPath) return;

    // Through the middle of every cell on the payline, from the left edge to the right edge.
    const centers = group.fullPath.map(([reel, row]) => this.cellCenter(reel, row));
    const points = [{ x: 0, y: centers[0].y }, ...centers, { x: GRID_WIDTH, y: centers[centers.length - 1].y }];
    const total = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
    const shown = this.truncate(points, total * progress);
    this.strokeDashed(shown, LINE_SHADOW_COLOR, LINE_WIDTH + 4, 0.55);
    this.strokeDashed(shown, LINE_COLOR, LINE_WIDTH, 1);

    const reachedX = shown[shown.length - 1].x;
    for (const c of centers) {
      if (c.x > reachedX + 0.5) break;
      const ball = new Sprite(this.lineBallTexture);
      ball.anchor.set(0.5);
      // Pops in: slightly bigger for a moment right after the line reaches it.
      const since = (reachedX - c.x) / 120;
      ball.width = ball.height = LINE_BALL_SIZE * (since < 1 ? 1.25 - 0.25 * since : 1);
      ball.position.set(c.x, c.y);
      this.lineBallLayer.addChild(ball);
    }
  }

  /** The polyline cut off after `length` px. */
  private truncate(points: { x: number; y: number }[], length: number): { x: number; y: number }[] {
    const out = [points[0]];
    let left = length;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      if (seg >= left) {
        const t = seg === 0 ? 0 : left / seg;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        return out;
      }
      out.push(b);
      left -= seg;
    }
    return out;
  }

  /** Dashed stroke along a polyline — the dash pattern runs on across corners. */
  private strokeDashed(points: { x: number; y: number }[], color: number, width: number, alpha: number): void {
    let drawing = true;
    let left = LINE_DASH;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len === 0) continue;
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      let pos = 0;
      while (pos < len) {
        const step = Math.min(left, len - pos);
        if (drawing) {
          this.winLinesGraphics.moveTo(a.x + ux * pos, a.y + uy * pos).lineTo(a.x + ux * (pos + step), a.y + uy * (pos + step));
        }
        pos += step;
        left -= step;
        if (left <= 0) {
          drawing = !drawing;
          left = drawing ? LINE_DASH : LINE_GAP;
        }
      }
    }
    this.winLinesGraphics.stroke({ color, width, alpha, cap: "round" });
  }

  private clearLineBalls(): void {
    this.lineBallLayer.removeChildren().forEach((c) => c.destroy());
  }

  clearWinHighlights(): void {
    this.winLinesGraphics.clear();
    this.winBoxesGraphics.clear();
    this.stopLineShow?.();
    this.dimOverlayGraphics.clear();
    this.clearFireFrames();
    this.clearLineBalls();
  }

  /** A looping fire frame around one cell — its burning edge mapped onto the cell's edge. */
  private addFireFrame(reel: number, row: number): void {
    if (this.fireTextures.length === 0) return;
    const box = {
      x: reel * (CELL_WIDTH + COLUMN_GAP) + FIRE_FRAME_INSET_PX,
      y: row * CELL_HEIGHT + FIRE_FRAME_INSET_PX,
      w: CELL_WIDTH - FIRE_FRAME_INSET_PX * 2,
      h: CELL_HEIGHT - FIRE_FRAME_INSET_PX * 2,
    };
    const fx = new AnimatedSprite(this.fireTextures);
    const { w, h, edge } = FIRE_FRAME_IMAGE;
    fx.width = (box.w * w) / (w - 2 * edge);
    fx.height = (box.h * h) / (h - 2 * edge);
    fx.x = box.x - (edge / w) * fx.width;
    fx.y = box.y - (edge / h) * fx.height;
    // Random start so neighbouring frames don't flicker in lockstep.
    fx.gotoAndPlay(Math.floor(Math.random() * this.fireTextures.length));
    fx.animationSpeed = FIRE_FRAME_FPS / 60;
    this.fireLayer.addChild(fx);
  }

  private clearFireFrames(): void {
    this.fireLayer.removeChildren().forEach((c) => c.destroy());
  }

  /** Draws (or clears) all 15 fixed payline patterns at once, each in its own color (matching
   * the HTML sidebar dots — see President47Game.tsx's LINE_DOT_COLORS) — a quiet reference
   * overlay of "where every line runs", independent of any win. Re-calling with `visible: true`
   * after the last-used paylines/colors changed isn't needed here (this game's line patterns
   * are fixed), but the params are threaded through each call to keep this method stateless
   * about anything except the on/off flag. */
  setAllPaylinesVisible(visible: boolean, paylines: readonly PaylinePattern[] = this.lastPaylines, lineColors: string[] = this.lastLineColors): void {
    this.allLinesVisible = visible;
    this.lastPaylines = paylines;
    this.lastLineColors = lineColors;
    this.allLinesGraphics.clear();
    if (!visible) return;

    paylines.forEach((line, i) => {
      const color = lineColors[i % lineColors.length];
      const colorNum = Number.parseInt(color.replace("#", ""), 16);
      line.forEach((row, reel) => {
        const { x, y } = this.cellCenter(reel, row);
        if (reel === 0) this.allLinesGraphics.moveTo(x, y);
        else this.allLinesGraphics.lineTo(x, y);
      });
      this.allLinesGraphics.stroke({ color: colorNum, width: ALL_LINES_WIDTH, alpha: ALL_LINES_ALPHA });
    });
  }

  get paylinesVisible(): boolean {
    return this.allLinesVisible;
  }

  destroy(): void {
    this.stopLineShow?.();
    this.reels.forEach((r) => r.destroy());
    this.root.destroy({ children: true });
    this.lineBallTexture.destroy(true);
  }
}
