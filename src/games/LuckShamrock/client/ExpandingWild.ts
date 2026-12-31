import { Container, Graphics, Sprite } from 'pixi.js';
import { REELS } from '../math';
import { tex } from './assets';
import { fire, type Clock } from './clock';
import { BOARD, CELL_W, STAGE_H, SYMBOL_W } from './layout';

/** Timeline in seconds at normal speed. */
const DROP = 1.5;
const SWEEP_AT = 0.72, SWEEP = 0.6;
const FADE_AT = 1.75, FADE = 0.5;
const TOTAL = FADE_AT + FADE;
const TURBO = 0.45;

/** The Leprechaun is slimmer when several reels turn, so each one drops down its own reel. */
const LEP_W = 470, LEP_W_SHARED = 320;
/** The beam picture is 840 tall: 720 of rainbow, then golden mist. */
const BEAM_H = (BOARD.h * 840) / 720;
const TWINKLES = 16;
/** Glint stops on the tall picture (0-1): the pot, then W, I, L and D. */
const GLINTS = [0.13, 0.35, 0.54, 0.71, 0.89];

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

interface Column { tall: Sprite; beam: Sprite; stars: Graphics[]; glint: Sprite; faller: Sprite }

/** Leprechaun drop, rainbow wipe and the full-reel WILD. Every sprite is built once and reused. */
export class ExpandingWild {
  readonly view = new Container();
  private columns: Column[] = [];
  private active: Column[] = [];
  private time = 0;
  private readonly clock: Clock;

  constructor(clock: Clock) {
    this.clock = clock;
    const board = new Container();
    const mask = new Graphics().rect(BOARD.x, BOARD.y, BOARD.w, BOARD.h).fill(0xffffff);
    board.mask = mask;
    const fallers: Sprite[] = [];
    for (let reel = 0; reel < REELS; reel++) {
      const x = BOARD.x + (reel + 0.5) * CELL_W;
      const sprite = (name: Parameters<typeof tex>[0], w: number, h: number) => {
        const s = new Sprite(tex(name));
        s.anchor.set(0.5, 0);
        s.setSize(w, h);
        s.position.set(x, BOARD.y);
        s.visible = false;
        return s;
      };
      const tall = sprite('sym_wild_expanded_reel', SYMBOL_W, BOARD.h);
      const beam = sprite('fx_rainbow_beam', CELL_W - 4, BEAM_H);
      const glint = sprite('fx_glow', 250, 250);
      glint.anchor.set(0.5);
      glint.tint = 0xffd86a;
      glint.blendMode = 'add';
      const stars = Array.from({ length: TWINKLES }, (_, i) => {
        const g = new Graphics().star(0, 0, 4, 13, 2.4).fill(i % 3 ? 0xffffff : 0xffe98a);
        g.position.set(x + (((i * 0.618) % 1) - 0.5) * (CELL_W - 50), BOARD.y + 30 + ((i * 0.377 + reel * 0.13) % 1) * (BOARD.h - 60));
        g.visible = false;
        return g;
      });
      board.addChild(tall, glint, beam, ...stars);
      const faller = new Sprite(tex('fx_leprechaun_fall'));
      faller.anchor.set(0.5);
      faller.x = x;
      faller.visible = false;
      fallers.push(faller);
      this.columns.push({ tall, beam, stars, glint, faller });
    }
    this.view.addChild(board, mask, ...fallers);
  }

  /**
   * Turns one reel wild as soon as it has stopped, while the others spin on. `shared` when more than one reel turns
   * this spin. onCovered fires once while the rainbow hides the reel. Skippable.
   */
  play(reel: number, shared: boolean, turbo: boolean, onCovered: () => void): Promise<void> {
    const column = this.columns[reel]!;
    this.active.push(column);
    column.faller.scale.set((shared ? LEP_W_SHARED : LEP_W) / column.faller.texture.width);
    const { height } = column.faller;
    let covered = false;
    return this.clock.tween(TOTAL * (turbo ? TURBO : 1), (p) => {
      const t = p * TOTAL;
      if (!covered && t >= (SWEEP_AT + SWEEP + FADE_AT) / 2) {
        covered = true;
        column.tall.visible = true;
        column.tall.alpha = 1;
        onCovered();
      }
      this.drop(column.faller, clamp(t / DROP), height, shared ? LEP_W_SHARED : LEP_W);
      this.rainbow(column, t);
    }, { skippable: true });
  }

  /** Falls to mid-board, bobs up in surprise, then tumbles out below the grid. */
  private drop(f: Sprite, p: number, height: number, width: number) {
    const half = height / 2;
    const from = -half, mid = BOARD.y + BOARD.h * 0.42, to = STAGE_H + half;
    f.visible = p > 0 && p < 1;
    if (p < 0.42) f.y = from + (mid - from) * Math.sin((p / 0.42) * Math.PI * 0.5);
    else if (p < 0.6) f.y = mid - Math.sin(((p - 0.42) / 0.18) * Math.PI) * 34;
    else f.y = mid + (to - mid) * ((p - 0.6) / 0.4) ** 1.7;
    f.rotation = Math.sin(p * Math.PI * 3) * 0.13;
    const squash = p > 0.42 && p < 0.6 ? Math.sin(((p - 0.42) / 0.18) * Math.PI * 2) * 0.05 : 0;
    const base = width / f.texture.width;
    f.scale.set(base * (1 + squash), base * (1 - squash));
  }

  private rainbow(c: Column, t: number) {
    const sweep = clamp((t - SWEEP_AT) / SWEEP), alpha = 1 - smooth(clamp((t - FADE_AT) / FADE));
    const on = sweep > 0 && alpha > 0;
    // The golden mist leads the way down and settles on the bottom edge.
    const top = BOARD.h - BEAM_H * 0.89;
    c.beam.y = BOARD.y - BEAM_H + (BEAM_H + top) * smooth(sweep);
    c.beam.visible = on;
    c.beam.alpha = alpha;
    const front = c.beam.y + BEAM_H * 0.85;
    c.stars.forEach((s, i) => {
      s.visible = on && s.y < front;
      s.alpha = alpha * Math.max(0, Math.sin(t * 11 + i * 2.4));
      s.scale.set(0.6 + s.alpha * 0.7);
    });
  }

  /** The tall WILDs leave as the next spin begins. */
  hide() {
    const leaving = this.active;
    this.active = [];
    if (!leaving.length) return;
    for (const c of leaving) c.glint.visible = false;
    fire(this.clock.tween(0.16, (p) => {
      for (const c of leaving) if (!this.active.includes(c)) { c.tall.alpha = 1 - p; c.tall.visible = p < 1; }
    }));
  }

  /** A soft golden glint drifts down the pot and the letters. */
  update(dt: number) {
    this.time += dt;
    const t = (this.time * 0.42) % 1.25;
    for (const c of this.active) {
      c.glint.visible = c.tall.visible && t < 1;
      if (!c.glint.visible) continue;
      const at = t * (GLINTS.length - 1), i = Math.min(GLINTS.length - 2, Math.floor(at));
      c.glint.y = BOARD.y + BOARD.h * (GLINTS[i]! + (GLINTS[i + 1]! - GLINTS[i]!) * (at - i));
      c.glint.alpha = 0.5 * Math.sin(t * Math.PI);
    }
  }
}
