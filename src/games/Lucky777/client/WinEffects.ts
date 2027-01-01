import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { PAYLINES, ROWS, symbolInRow, type LineWin, type ReelStop } from '../math';
import type { Reel } from './Reel';
import { SpinningSymbol } from './SpinningSymbol';
import { LINE_SECONDS } from './winShow';

const LINE_COLOR = 0x22f5e0;
const GOLD = [0xffd65a, 0xffb52e, 0xfff1b8];
const DIM_TINT = 0x3a3f4d;
const DIM_S = 0.2;
const SPARKS = 48;

interface Point { x: number; y: number }
interface Spark { sprite: Sprite; vx: number; vy: number; life: number; age: number; size: number }
/** One symbol on the reels. `turning` is there when it is part of a win, `dark` goes from 0 to 1. */
interface Cell { sprite: Sprite; turning: SpinningSymbol | null; lit: boolean; dark: number }
interface Line { cells: Cell[]; path: Point[] }

/** Shows the winning lines, all at once and then one by one: their symbols spin and the rest go dark. */
export class WinEffects {
  readonly view = new Container();
  private readonly line = new Graphics();
  private readonly symbols = new Container();
  private readonly sparkLayer = new Container();
  private readonly sparks: Spark[] = [];
  private cells: Cell[] = [];
  private lines: Line[] = [];
  private shown: Line[] = [];
  private turn = -1;
  private time = 0;

  constructor(dot: Texture) {
    this.line.blendMode = 'add';
    this.view.addChild(this.line, this.symbols, this.sparkLayer);
    for (let i = 0; i < SPARKS; i++) {
      const sprite = new Sprite(dot);
      sprite.anchor.set(0.5);
      sprite.blendMode = 'add';
      sprite.visible = false;
      this.sparkLayer.addChild(sprite);
      this.sparks.push({ sprite, vx: 0, vy: 0, life: 0, age: 0, size: 0 });
    }
  }

  /** `reels` rest on `stops`. */
  show(wins: readonly LineWin[], stops: readonly ReelStop[], reels: readonly Reel[]): void {
    this.clear();
    if (!wins.length) return;
    const columns = reels.map((reel) => reel.restingSprites().map((sprite): Cell => ({ sprite, turning: null, lit: false, dark: 0 })));
    const at = (reel: number, { sprite }: Cell) => ({ x: reels[reel].view.x + sprite.x, y: sprite.y });
    for (let row = 0; row < ROWS; row++)
      columns.forEach((column, reel) => {
        const cell = column[symbolInRow(stops[reel], row)];
        if (!cell || !wins.some(({ line }) => PAYLINES[line][reel] === row)) return;
        cell.turning = new SpinningSymbol(cell.sprite.texture, cell.sprite.scale.x);
        cell.turning.view.position.copyFrom(at(reel, cell));
        this.symbols.addChild(cell.turning.view);
      });
    this.cells = columns.flat();
    this.lines = wins.map(({ line }) => {
      const cells = PAYLINES[line].map((row, reel) => columns[reel][symbolInRow(stops[reel], row)]);
      return { cells, path: cells.map((cell, reel) => at(reel, cell)) };
    });
    this.time = 0;
    this.update(0);
  }

  /** Back to a still, fully lit board. */
  clear(): void {
    for (const { sprite, turning } of this.cells) {
      turning?.destroy();
      sprite.visible = true;
      sprite.tint = 0xffffff;
    }
    this.sparks.forEach((s) => (s.sprite.visible = false));
    this.cells = [];
    this.lines = [];
    this.shown = [];
    this.turn = -1;
    this.line.clear();
  }

  update(dt: number): void {
    if (!this.lines.length) return;
    this.time += dt;
    const turn = this.lines.length === 1 ? 0 : Math.floor(this.time / LINE_SECONDS);
    if (turn !== this.turn) this.light(turn);
    for (const cell of this.cells) {
      cell.dark = cell.lit ? 0 : Math.min(1, cell.dark + dt / DIM_S);
      cell.sprite.tint = mix(0xffffff, DIM_TINT, cell.dark);
      if (cell.lit) cell.turning?.update(dt);
    }
    this.drawLines();
    this.updateSparks(dt);
  }

  /** Turn 0 shows every line, the next ones a single line each. */
  private light(turn: number): void {
    this.turn = turn;
    this.shown = turn === 0 ? this.lines : [this.lines[(turn - 1) % this.lines.length]];
    for (const cell of this.cells) {
      cell.lit = this.shown.some(({ cells }) => cells.includes(cell));
      cell.sprite.visible = !cell.lit;
      if (!cell.turning) continue;
      cell.turning.view.visible = cell.lit;
      cell.turning.reset(); // a full turn has just ended, so it faces front anyway
    }
  }

  private drawLines(): void {
    const pulse = 0.8 + 0.2 * Math.sin(this.time * 6);
    this.line.clear();
    for (const [width, alpha, color] of [[34, 0.07, LINE_COLOR], [22, 0.13, LINE_COLOR], [13, 0.3, LINE_COLOR], [7, 0.95, LINE_COLOR], [2.5, 0.9, 0xeafffb]]) {
      for (const { path: [a, b, c] } of this.shown) this.line.moveTo(a.x, a.y).lineTo(b.x, b.y).lineTo(c.x, c.y);
      this.line.stroke({ width, color, alpha: alpha * pulse, cap: 'round', join: 'round' });
    }
  }

  private updateSparks(dt: number): void {
    for (const s of this.sparks) {
      s.age += dt;
      if (!s.sprite.visible || s.age >= s.life) {
        // a few at a time, anywhere along a shown line
        s.sprite.visible = Math.random() < dt * 5;
        if (!s.sprite.visible) continue;
        const { path } = this.shown[Math.floor(Math.random() * this.shown.length)];
        const i = Math.random() < 0.5 ? 0 : 1;
        const t = Math.random();
        s.sprite.position.set(path[i].x + (path[i + 1].x - path[i].x) * t, path[i].y + (path[i + 1].y - path[i].y) * t);
        s.sprite.tint = GOLD[Math.floor(Math.random() * GOLD.length)];
        s.vx = (Math.random() - 0.5) * 90;
        s.vy = (Math.random() - 0.65) * 110;
        s.life = 0.5 + Math.random() * 0.7;
        s.size = 0.16 + Math.random() * 0.3;
        s.age = 0;
      }
      s.vy += 90 * dt;
      s.sprite.x += s.vx * dt;
      s.sprite.y += s.vy * dt;
      const left = 1 - s.age / s.life;
      s.sprite.alpha = left * (0.65 + 0.35 * Math.sin(s.age * 40));
      s.sprite.scale.set(s.size * (0.5 + 0.5 * left));
    }
  }
}

function mix(a: number, b: number, t: number): number {
  const channel = (shift: number) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t) << shift;
  return channel(16) | channel(8) | channel(0);
}
