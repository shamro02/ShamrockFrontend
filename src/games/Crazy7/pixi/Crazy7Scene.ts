import { Application, BlurFilter, Container, Graphics, Texture } from "pixi.js";
import { preSpinHold, preSpinLanding } from "../../shared/pixi/freeScroll";
import { Reel } from "./Reel";
import { loadSymbolTextures } from "./symbols";
import { Crazy7Symbol } from "../api";

export const REEL_COUNT = 5;
export const ROW_COUNT = 3;
/** Cell geometry in the design space of the frame art (frame.webp, 1821x864): the canvas sits
 * inside the frame's transparent reel window (see Crazy7Game.tsx's GRID_LEFT/GRID_TOP). */
export const CELL_WIDTH = 216;
export const CELL_HEIGHT = 180;
/** Dark groove between the silver reel strips (drawn in Crazy7Game.tsx; 5 reels + 4 gaps = 1128 of the 1136px window). */
export const COLUMN_GAP = 12;

export const GRID_WIDTH = REEL_COUNT * CELL_WIDTH + (REEL_COUNT - 1) * COLUMN_GAP;
export const GRID_HEIGHT = ROW_COUNT * CELL_HEIGHT;

/** Thinner/more transparent than a win line — a reference overlay ("here's where line N runs"). */
const ALL_LINES_WIDTH = 6;
const ALL_LINES_ALPHA = 0.6;

/**
 * Win look: a solid neon line (bright core in a soft glow) running from the reel window's left
 * edge to its right edge through the middle of every cell on the payline (drawn over the symbols),
 * and, separately, a glowing rounded neon box around every winning symbol that pulses (fades out
 * and back in) until the next spin.
 */
const NEON_LINE_COLOR = 0xff4a2e;
const NEON_LINE_CORE = 0xffd9c9;
const NEON_LINE_WIDTH = 7;
const NEON_BOX_COLOR = 0xff5ee8;
const NEON_BOX_CORE = 0xffe8fb;
const NEON_BOX_WIDTH = 5;
const NEON_BOX_RADIUS = 16;
/** How far inside the cell edge the box sits (design px). */
const NEON_BOX_INSET = 10;
/** Soft glow behind the line and the boxes. */
const GLOW_BLUR = 10;

/** Each winning line builds left to right over LINE_DRAW_MS, stays LINE_HOLD_MS, then the next. */
const LINE_DRAW_MS = 450;
const LINE_HOLD_MS = 900;
/** One fade-out-and-back-in of the winning boxes (ms), and the lowest opacity they fade to. */
const BOX_PULSE_MS = 900;
const BOX_PULSE_MIN_ALPHA = 0.05;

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

type Point = { x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };

export class Crazy7Scene {
  private root: Container;
  private reels: Reel[] = [];
  private allLinesGraphics: Graphics;
  /** Blurred copies under the sharp strokes = the neon glow. */
  private boxGlow: Graphics;
  private boxes: Graphics;
  private lineGlow: Graphics;
  private line: Graphics;
  /** Cancels the line show in progress (a new spin, or clearWinHighlights). */
  private stopLineShow: (() => void) | null = null;
  private allLinesVisible = false;
  private lastPaylines: readonly PaylinePattern[] = [];
  private lastLineColors: string[] = [];
  /** Every winning cell of the current spin (they keep their box for the whole show). */
  private winningCells: [number, number][] = [];
  /** Box layers (glow + tubes) — faded together by the pulse. */
  private boxLayer: Container;
  private pulseRaf = 0;

  private constructor(app: Application, textures: Record<Crazy7Symbol, Texture>) {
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

    this.allLinesGraphics = new Graphics();
    this.lineGlow = new Graphics();
    this.lineGlow.filters = [new BlurFilter({ strength: GLOW_BLUR })];
    this.line = new Graphics();
    this.boxGlow = new Graphics();
    this.boxGlow.filters = [new BlurFilter({ strength: GLOW_BLUR })];
    this.boxes = new Graphics();
    this.boxLayer = new Container();
    this.boxLayer.addChild(this.boxGlow, this.boxes);
    // Boxes under the line: the line runs over the symbols and their boxes.
    this.root.addChild(this.allLinesGraphics, this.boxLayer, this.lineGlow, this.line);
  }

  static async create(app: Application): Promise<Crazy7Scene> {
    return new Crazy7Scene(app, await loadSymbolTextures());
  }

  /** Spins all reels and lands on the predetermined grid. `grid[reel][row]`. `turbo` compresses
   * every reel's duration by the same factor (see Crazy7Game.tsx's FAST toggle). */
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

  async spin(grid: Crazy7Symbol[][], turbo = false, onReelLand?: (index: number) => void): Promise<void> {
    this.clearWinHighlights();
    this.setAllPaylinesVisible(false);
    const speed = turbo ? 0.4 : 1;
    // every spin takes 3s from SPIN (shared/pixi/freeScroll.ts): a quick answer keeps the reels
    // scrolling until their usual landing; a late one lands them right away
    await preSpinHold(this.preSpunAt, REEL_COUNT, speed);
    const land = preSpinLanding(this.preSpunAt, REEL_COUNT, speed);
    this.preSpunAt = null;
    const spins = this.reels.map((reel, i) =>
      reel.spinTo(grid[i] as [Crazy7Symbol, Crazy7Symbol, Crazy7Symbol], land(i), 0, () => onReelLand?.(i))
    );
    await Promise.all(spins);
  }

  private cellCenter(reel: number, row: number): Point {
    return {
      x: reel * (CELL_WIDTH + COLUMN_GAP) + CELL_WIDTH / 2,
      y: row * CELL_HEIGHT + CELL_HEIGHT / 2,
    };
  }

  private boxRect(reel: number, row: number): Rect {
    return {
      x: reel * (CELL_WIDTH + COLUMN_GAP) + NEON_BOX_INSET,
      y: row * CELL_HEIGHT + NEON_BOX_INSET,
      w: CELL_WIDTH - NEON_BOX_INSET * 2,
      h: CELL_HEIGHT - NEON_BOX_INSET * 2,
    };
  }

  /** One WinHighlightGroup per line win plus one for the free games symbols, if any; every winning
   * cell gets its neon box right away (kept until the next spin). */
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
      groups.push({ lineNumber: null, color: NEON_BOX_COLOR, positions: scatterPositions, fullPath: null });
    }

    const seen = new Set<string>();
    this.winningCells = [];
    groups.forEach((g) =>
      g.positions.forEach(([reel, row]) => {
        const key = `${reel},${row}`;
        if (seen.has(key)) return;
        seen.add(key);
        this.winningCells.push([reel, row]);
      })
    );
    this.drawBoxes();
    return groups;
  }

  /** Neon rounded box around every winning cell: a glow, the colored tube and a bright core. */
  private drawBoxes(): void {
    this.boxes.clear();
    this.boxGlow.clear();
    for (const [reel, row] of this.winningCells) {
      const r = this.boxRect(reel, row);
      this.boxGlow.roundRect(r.x, r.y, r.w, r.h, NEON_BOX_RADIUS).stroke({ color: NEON_BOX_COLOR, width: NEON_BOX_WIDTH * 3, alpha: 0.9 });
      this.boxes.roundRect(r.x, r.y, r.w, r.h, NEON_BOX_RADIUS).fill({ color: NEON_BOX_COLOR, alpha: 0.08 });
      this.boxes.roundRect(r.x, r.y, r.w, r.h, NEON_BOX_RADIUS).stroke({ color: NEON_BOX_COLOR, width: NEON_BOX_WIDTH });
      this.boxes.roundRect(r.x, r.y, r.w, r.h, NEON_BOX_RADIUS).stroke({ color: NEON_BOX_CORE, width: 1.5, alpha: 0.9 });
    }
    this.startPulse();
  }

  /** Fades the boxes out and back in, over and over, until they're cleared. */
  private startPulse(): void {
    this.stopPulse();
    if (this.winningCells.length === 0) return;
    const start = performance.now();
    const tick = (now: number) => {
      const phase = ((now - start) % BOX_PULSE_MS) / BOX_PULSE_MS;
      // 1 -> min -> 1 over one pulse (starts fully lit).
      const wave = 0.5 + 0.5 * Math.cos(phase * Math.PI * 2);
      this.boxLayer.alpha = BOX_PULSE_MIN_ALPHA + (1 - BOX_PULSE_MIN_ALPHA) * wave;
      this.pulseRaf = requestAnimationFrame(tick);
    };
    this.pulseRaf = requestAnimationFrame(tick);
  }

  private stopPulse(): void {
    cancelAnimationFrame(this.pulseRaf);
    this.pulseRaf = 0;
    this.boxLayer.alpha = 1;
  }

  /**
   * Shows each winning line once, one after another: the neon line builds from left to right,
   * holds, then gives way to the next. The boxes stay for the whole show. `onLine` reports the line
   * on show (null at the end). Resolves when done or cancelled.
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

  /** Draws `group`'s neon line built up to `progress` (0..1) of its length. */
  private drawLine(group: WinHighlightGroup | null, progress: number): void {
    this.line.clear();
    this.lineGlow.clear();
    if (!group || !group.fullPath) return;

    const centers = group.fullPath.map(([reel, row]) => this.cellCenter(reel, row));
    const points = [{ x: 0, y: centers[0].y }, ...centers, { x: GRID_WIDTH, y: centers[centers.length - 1].y }];
    const total = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0);
    const shown = this.truncate(points, total * progress);
    this.stroke(this.lineGlow, shown, NEON_LINE_COLOR, NEON_LINE_WIDTH * 3, 0.9);
    this.stroke(this.line, shown, NEON_LINE_COLOR, NEON_LINE_WIDTH, 1);
    this.stroke(this.line, shown, NEON_LINE_CORE, NEON_LINE_WIDTH * 0.35, 0.95);
  }

  private stroke(g: Graphics, run: Point[], color: number, width: number, alpha: number): void {
    if (run.length < 2) return;
    g.moveTo(run[0].x, run[0].y);
    for (let i = 1; i < run.length; i++) g.lineTo(run[i].x, run[i].y);
    g.stroke({ color, width, alpha, cap: "round", join: "round" });
  }

  /** The polyline cut off after `length` px. */
  private truncate(points: Point[], length: number): Point[] {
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

  clearWinHighlights(): void {
    this.stopLineShow?.();
    this.line.clear();
    this.lineGlow.clear();
    this.stopPulse();
    this.boxes.clear();
    this.boxGlow.clear();
    this.winningCells = [];
  }

  /** Draws (or clears) every payline pattern at once, each in its own color — a quiet reference
   * overlay of "where every line runs", independent of any win. Also registers the patterns that
   * buildWinGroups traces lines with. */
  setAllPaylinesVisible(visible: boolean, paylines: readonly PaylinePattern[] = this.lastPaylines, lineColors: string[] = this.lastLineColors): void {
    this.allLinesVisible = visible;
    this.lastPaylines = paylines;
    this.lastLineColors = lineColors;
    this.allLinesGraphics.clear();
    if (!visible) return;

    paylines.forEach((line, i) => {
      const colorNum = Number.parseInt(lineColors[i % lineColors.length].replace("#", ""), 16);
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
    cancelAnimationFrame(this.pulseRaf);
    this.reels.forEach((r) => r.destroy());
    this.root.destroy({ children: true });
  }
}
