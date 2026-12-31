import { Container, Graphics, Text } from 'pixi.js';
import { REELS, ROWS } from '../math';
import type { Cell, PlayedSpin } from '../math';
import { FONT, symbolScale, symbolTex } from './assets';
import { BOARD, CELL_H, CELL_W, cellCenter, money } from './layout';
import type { ReelSet } from './ReelSet';
import { WildWin } from './WildWin';

const key = (c: Cell) => c.reel * ROWS + c.row;
/** `scatter` is the scatter pay, or null for a line win. */
const wholeReel = (reel: number): Cell[] => Array.from({ length: ROWS }, (_, row) => ({ reel, row }));

const shade = (x: number, y: number, h: number) => new Graphics().rect(x, y, CELL_W, h).fill({ color: 0x140d04, alpha: 0.62 });
/** The glowing green frame around a cell, or around a whole reel. */
function winFrame(x: number, y: number, h: number) {
  const f = new Graphics();
  const box = (inset: number, r: number) => f.roundRect(x + inset + 5, y + inset + 1, CELL_W - inset * 2 - 10, h - inset * 2 - 2, r);
  for (const [w, a] of [[26, 0.12], [18, 0.2], [12, 0.34]] as const) box(8, 16).stroke({ width: w, color: 0x4dff3c, alpha: a });
  box(8, 16).stroke({ width: 8, color: 0x1fae33 });
  box(8, 16).stroke({ width: 4, color: 0x7dff6a });
  box(7, 16).stroke({ width: 1.6, color: 0xf0ffe8 });
  return f;
}

interface Step { cells: Cell[]; scatter: number | null }

/** Dims losing cells and frames winners in glowing green, one win at a time. Paylines are never drawn. */
export class WinOverlay {
  readonly view = new Container();
  private dim: Graphics[] = [];
  private frames: Graphics[] = [];
  /** One per reel, for a full-reel WILD: it is lit, framed and dimmed as one picture, with no lines across it. */
  private tallDim: Graphics[] = [];
  private tallFrames: Graphics[] = [];
  private tag = new Container();
  private tagText: Text;
  private tagBg = new Graphics();
  /** One per cell, built the first time a WILD wins there. */
  private wilds = new Map<number, WildWin>();
  private wildSymbols = new Container();
  private wildFrames = new Container();
  private steps: Step[] = [];
  private step = -1;
  private stepTime = 0;
  private time = 0;
  private lit: Cell[] = [];
  /** Winning WILDs, and every cell of an expanded WILD that helped a win, stay lit while the wins take turns. */
  private pinned: Cell[] = [];
  private tall = new Set<number>();
  private readonly reels: ReelSet;

  constructor(reels: ReelSet) {
    this.reels = reels;
    for (let reel = 0; reel < REELS; reel++) {
      const x = BOARD.x + reel * CELL_W;
      for (let row = 0; row < ROWS; row++) {
        this.dim.push(shade(x, BOARD.y + row * CELL_H, CELL_H));
        this.frames.push(winFrame(x, BOARD.y + row * CELL_H, CELL_H));
      }
      this.tallDim.push(shade(x, BOARD.y, BOARD.h));
      this.tallFrames.push(winFrame(x, BOARD.y, BOARD.h));
    }
    this.tagText = new Text({ text: '', style: { fontFamily: FONT, fontSize: 32, fill: 0xfff3a0, stroke: { color: 0x3b1d00, width: 5 } } });
    this.tagText.anchor.set(0.5);
    this.tag.addChild(this.tagBg, this.tagText);
    this.view.addChild(...this.dim, ...this.tallDim, this.wildSymbols, ...this.frames, ...this.tallFrames, this.wildFrames, this.tag);
    this.clear();
  }

  show(ev: PlayedSpin, turbo: boolean) {
    const expandedReels = ev.expanded;
    const used = new Set(ev.lines.flatMap((l) => l.cells.map((c) => c.reel)));
    this.tall = new Set(expandedReels);
    this.pinned = expandedReels.filter((r) => used.has(r)).flatMap(wholeReel);
    const all = new Map<number, Cell>();
    for (const c of [...ev.lines.flatMap((l) => l.cells), ...(ev.scatter?.cells ?? []), ...this.pinned]) all.set(key(c), c);
    this.steps = ev.lines.map((l) => ({ cells: l.cells, scatter: null }));
    if (ev.scatter) this.steps.push({ cells: ev.scatter.cells, scatter: ev.scatter.amount });
    this.view.visible = true;
    this.step = -1;
    this.stepTime = 0;
    this.time = 0;
    this.light([...all.values()]);
    for (const c of this.lit) { const w = this.wildAt(c); if (w) { w.play(turbo); this.pinned.push(c); } }
    this.tag.visible = false;
  }

  clear() {
    this.light([]);
    this.steps = [];
    this.view.visible = false;
  }

  /** The WILD effect for a cell, or null if it holds another symbol or a full-reel WILD, which has its own art. */
  private wildAt(c: Cell): WildWin | null {
    if (this.reels.spriteAt(c.reel, c.row).texture !== symbolTex('wild') || this.tall.has(c.reel)) return null;
    let w = this.wilds.get(key(c));
    if (!w) {
      const { x, y } = cellCenter(c.reel, c.row);
      w = new WildWin(x, y);
      this.wilds.set(key(c), w);
      this.wildSymbols.addChild(w.symbol);
      this.wildFrames.addChild(w.frame);
    }
    return w;
  }

  private light(cells: Cell[]) {
    for (const c of this.lit) this.reels.spriteAt(c.reel, c.row).scale.set(this.baseScale(c));
    this.lit = cells;
    const on = new Set(cells.map(key));
    const isTall = (i: number) => this.tall.has(Math.floor(i / ROWS));
    this.dim.forEach((d, i) => { d.visible = !isTall(i) && !on.has(i); });
    this.frames.forEach((f, i) => { f.visible = !isTall(i) && on.has(i); });
    // one winning cell lights the whole tall WILD
    const reelsOn = new Set(cells.map((c) => c.reel));
    this.tallDim.forEach((d, reel) => { d.visible = this.tall.has(reel) && !reelsOn.has(reel); });
    this.tallFrames.forEach((f, reel) => { f.visible = this.tall.has(reel) && reelsOn.has(reel); });
    for (const w of this.wilds.values()) w.visible = false;
    for (const c of cells) { const w = this.wildAt(c); if (w) { w.visible = true; w.symbol.scale.set(this.baseScale(c)); } }
  }

  private baseScale(c: Cell) { return symbolScale(this.reels.spriteAt(c.reel, c.row).texture); }

  private next() {
    this.step = (this.step + 1) % this.steps.length;
    const s = this.steps[this.step]!;
    this.light([...new Map([...s.cells, ...this.pinned].map((c) => [key(c), c])).values()]);
    // Only a scatter win is labelled; winning line numbers are not shown.
    this.tag.visible = s.scatter !== null;
    if (s.scatter === null) return;
    this.tagText.text = `RAINBOWS PAY ${money(s.scatter)}`;
    const w = this.tagText.width + 44;
    this.tagBg.clear().roundRect(-w / 2, -24, w, 48, 24).fill({ color: 0x0d3517, alpha: 0.94 }).stroke({ width: 3, color: 0xffd23e });
    const last = s.cells[s.cells.length - 1]!;
    const c = cellCenter(last.reel, last.row);
    this.tag.position.set(c.x, c.y + CELL_H * 0.36);
  }

  update(dt: number) {
    if (!this.view.visible) return;
    this.time += dt;
    this.stepTime += dt;
    if (this.steps.length && this.stepTime > 1.5) { this.stepTime = 0; this.next(); }
    const pulse = Math.sin(this.time * 6);
    for (const f of this.tallFrames) f.alpha = 0.86 + pulse * 0.14;
    for (const c of this.lit) {
      this.frames[key(c)]!.alpha = 0.86 + pulse * 0.14;
      const scale = this.baseScale(c) * (0.965 + pulse * 0.025);
      this.reels.spriteAt(c.reel, c.row).scale.set(scale);
      const w = this.wilds.get(key(c));
      if (w?.visible) w.symbol.scale.set(scale);
    }
    for (const w of this.wilds.values()) w.update(dt);
  }
}
