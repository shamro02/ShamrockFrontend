import { Container, Graphics, Sprite, Text } from "pixi.js";
import { reelLanding } from "../../shared/pixi/reelLanding";
import type { Cell, GB7Symbol } from "../engine";
import type { SymbolTextures } from "./symbols";

/** How far (design px) the strip runs past its stop before settling back — the stepper "clunk". */
const BOUNCE_PX = 20;
const BOUNCE_BACK_MS = 170;

const BLANK: Cell = { symbol: "BLANK", value: 0 };

// --- Gold Brick landing pop (see popCell) ---------------------------------------------------
const POP_MS = 420;
/** How much the brick grows at the top of its pop. */
const POP_GROWTH = 0.32;
const GLOW_MS = 700;
const LABEL_MS = 1300;
const LABEL_RISE_PX = 46;
const isBlank = (c: Cell) => c.symbol === "BLANK";
/** While the result isn't known yet (spinWhenKnown), filler cells kept ready above the window. */
export const FILLER_AHEAD = 4;

/** A built cell: `content` is centred in the cell so it can be scaled (pulsed) about its centre. */
export interface ReelCell {
  view: Container;
  content: Container;
  blank: boolean;
  /** The symbol's sprite (absent on a blank) — popCell animates it, separately from the win pulse. */
  sprite?: Sprite;
}

/**
 * One stepper reel. The strip strictly alternates symbol / blank, so a stop always shows either
 * [blank, symbol, blank] or [symbol, blank, symbol] — the alternation is kept across the whole strip
 * (filler and landing alike), so nothing ever shows two symbols back to back while it scrolls.
 *
 * Rows sit closer together than the window is tall, so the strip's next cell above row 0 and below
 * row 2 peeks in at the window's edges (like a real reel). Those two "peek" cells stay on screen at
 * rest too — slots -1 and 3 — so nothing pops off when a reel lands. Symbols are drawn in a
 * `symbolW` x `symbolH` box that may be taller than a row: a symbol's neighbours are always blank.
 *
 * Spins like Buffalo 777's reel: timed in cells, not milliseconds, so every reel given the same
 * `speed` and `startTime` scrolls in exact lockstep —
 *  1. constant speed for `spinCells` cells (later reels get more cells: the staggered stop), then
 *  2. a deceleration whose starting speed is exactly `speed` (no snap at the hand-off), running
 *     BOUNCE_PX past the stop and easing back onto it.
 */
export class Reel {
  public readonly container: Container;
  private pendingFrames: Array<() => void> = [];
  /** Rows 0-2 on screen. */
  private visible: ReelCell[] = [];
  /** Rows 0-2 of the stop the reel is landing on — on screen from the moment it lands, before the
   * bounce settles and they become `visible`. */
  private landing: ReelCell[] = [];
  /** Running pop / glow / label animations, cancelled on destroy. */
  private effectFrames = new Set<number>();
  /** Everything kept on screen at rest: the peek above, rows 0-2, the peek below. */
  private kept: ReelCell[] = [];
  /** Whether the topmost cell on the strip at rest (the peek above row 0) is a blank. */
  private topBlank = true;
  private nextSlotAbove = 0;
  /** [top, middle, bottom] of the stop on screen (or being landed). */
  private shown: Cell[] = [];
  private fillerPool: GB7Symbol[] = ["GOLD_SEVEN", "SILVER_SEVEN", "BAR3", "BAR2", "BAR2", "BAR1", "BAR1", "BAR1", "WILD", "BRICK"];

  constructor(
    private textures: SymbolTextures,
    private cellWidth: number,
    /** Row pitch: the distance between row centres. */
    private cellHeight: number,
    /** The box a symbol is fitted into, centred on its row. */
    private symbolW: number,
    private symbolH: number
  ) {
    this.container = new Container();
  }

  private randomCell(): Cell {
    const symbol = this.fillerPool[Math.floor(Math.random() * this.fillerPool.length)];
    return { symbol, value: symbol === "BRICK" ? [1, 1, 2, 2, 3, 5, 10][Math.floor(Math.random() * 7)] : 0 };
  }

  /** A random cell of the kind that must sit next to `neighbour` (blank next to a symbol and vice versa). */
  private oppositeOf(neighbour: Cell): Cell {
    return isBlank(neighbour) ? this.randomCell() : BLANK;
  }

  private buildCell(cell: Cell): ReelCell {
    const view = new Container();
    view.label = cell.symbol;
    const content = new Container();
    content.x = this.cellWidth / 2;
    content.y = this.cellHeight / 2;
    view.addChild(content);
    if (cell.symbol === "BLANK") return { view, content, blank: true };

    const sprite = new Sprite(this.textures[cell.symbol]);
    sprite.anchor.set(0.5);
    sprite.scale.set(Math.min(this.symbolW / sprite.texture.width, this.symbolH / sprite.texture.height));
    content.addChild(sprite);
    return { view, content, blank: false, sprite };
  }

  /** Adds cells above whatever is on the strip, each one slot higher than the last. */
  private prependCells(cells: Cell[]): ReelCell[] {
    return cells.map((cell) => {
      this.nextSlotAbove -= 1;
      const built = this.buildCell(cell);
      built.view.y = this.nextSlotAbove * this.cellHeight;
      this.container.addChild(built.view);
      return built;
    });
  }

  /** Renders the reel showing exactly these 3 cells (top/middle/bottom) plus edge peeks, no animation. */
  showStatic(target: Cell[]): void {
    this.container.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.container.y = 0;
    const above = this.oppositeOf(target[0]);
    const below = this.oppositeOf(target[2]);
    const cells = [above, ...target, below].map((cell, i) => {
      const built = this.buildCell(cell);
      built.view.y = (i - 1) * this.cellHeight;
      this.container.addChild(built.view);
      return built;
    });
    this.settle(cells, isBlank(above));
    this.shown = target;
  }

  /** [top, middle, bottom] of the stop on screen (or being landed). */
  shownCells(): Cell[] {
    return this.shown;
  }

  showRandomIdle(): void {
    this.showStatic(Math.random() < 0.6 ? [BLANK, this.randomCell(), BLANK] : [this.randomCell(), BLANK, this.randomCell()]);
  }

  /** Alternating filler, bottom-up, starting with a blank when `firstBlank`. */
  private filler(count: number, firstBlank: boolean): Cell[] {
    return Array.from({ length: count }, (_, k) => ((k % 2 === 0) === firstBlank ? BLANK : this.randomCell()));
  }

  /**
   * Spins and lands exactly on `target` ([top, middle, bottom]), scrolling top to bottom.
   * See the class comment for the two phases. `onLand` fires the moment the strip reaches its stop
   * (before the bounce settles) — for the reel-stop sound.
   */
  spinTo(target: Cell[], spinCells: number, speed: number, decelCells: number, startTime: number, onLand?: () => void): Promise<void> {
    return this.spinWhenKnown(() => ({ target, spinCells }), speed, decelCells, startTime, onLand);
  }

  /**
   * spinTo for a result that may not be known yet (SPIN was just pressed, the server's answer is on
   * its way — shared/pixi/freeScroll.ts): phase 1 runs at `speed` for as many cells as it takes until
   * `plan()` gives the result, then for at least its `spinCells`, and the reel lands as spinTo does.
   */
  spinWhenKnown(
    plan: () => { target: Cell[]; spinCells: number } | null,
    speed: number,
    decelCells: number,
    startTime: number,
    onLand?: () => void
  ): Promise<void> {
    if (this.kept.length === 0) this.showRandomIdle();
    this.resetWinLook();

    const startY = this.container.y;
    // The filler starts just above the peek cell, as its opposite kind, and alternates from there.
    const firstBlank = !this.topBlank;
    const kindOf = (k: number) => (k % 2 === 0) === firstBlank; // filler index k: true = blank
    const spinFiller: ReelCell[] = [];
    const addFiller = (upTo: number) => {
      if (upTo > spinFiller.length) spinFiller.push(...this.prependCells(this.filler(upTo - spinFiller.length, kindOf(spinFiller.length))));
    };
    let known: { target: Cell[]; spinCells: number } | null = null;
    /** Phase 1's length in cells, once the result is known. */
    let spinCells = 0;
    const decide = (elapsed: number) => {
      known = plan();
      if (!known) return;
      // never back: at least the cells already scrolled through and already added
      spinCells = Math.max(known.spinCells, spinFiller.length, Math.ceil((speed * elapsed) / this.cellHeight));
      addFiller(spinCells);
      this.shown = known.target;
    };
    decide(0);
    if (!known) addFiller(FILLER_AHEAD);

    return new Promise((resolve) => {
      let rafId = 0;

      const runDecelPhase = (decelStartY: number) => {
        const target = known!.target;
        let extra = Math.max(decelCells, 3) - 3;
        // The last filler cell (it ends up as the peek below row 2) must be the opposite kind of target[2].
        if (kindOf(spinCells + extra - 1) === isBlank(target[2])) extra += 1;
        const extraFiller = this.prependCells(this.filler(extra, kindOf(spinCells)));
        const belowPeek = extraFiller.length > 0 ? extraFiller[extraFiller.length - 1] : spinFiller[spinFiller.length - 1];
        const targetCells = this.prependCells([target[2], target[1], target[0]]).reverse();
        this.landing = targetCells;
        const [abovePeek] = this.prependCells([this.oppositeOf(target[0])]);
        // Brings target[0] down to row 0: the extra filler, the 3 landing cells and the old peek's slot.
        const distance = (extra + 4) * this.cellHeight;
        const finalY = decelStartY + distance;
        const overshoot = distance + BOUNCE_PX;
        // A cubic ease-out starts at 3x its average speed: this duration makes it start at `speed`.
        const decelMs = (3 * overshoot) / speed;
        const land = reelLanding(decelStartY, finalY, onLand);

        const phase2Start = performance.now();
        const tick = (now: number) => {
          const elapsed = now - phase2Start;
          if (elapsed < decelMs) {
            const t = elapsed / decelMs;
            this.container.y = decelStartY + overshoot * (1 - Math.pow(1 - t, 3));
          } else {
            // Settle back from the overshoot onto the stop.
            const b = Math.min((elapsed - decelMs) / BOUNCE_BACK_MS, 1);
            const eased = b * b * (3 - 2 * b);
            this.container.y = finalY + BOUNCE_PX * (1 - eased);
            if (b >= 1) {
              this.container.y = finalY;
              land(finalY);
              this.keepOnly([abovePeek, ...targetCells, belowPeek], !isBlank(target[0]));
              resolve();
              return;
            }
          }
          land(this.container.y);
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      };

      const tickPhase1 = (now: number) => {
        const elapsed = Math.max(now - startTime, 0);
        if (!known) decide(elapsed);
        if (!known) {
          // the result isn't in yet: keep scrolling at `speed`
          addFiller(Math.floor((speed * elapsed) / this.cellHeight) + FILLER_AHEAD);
          this.container.y = startY + speed * elapsed;
          rafId = requestAnimationFrame(tickPhase1);
          return;
        }
        const spinMs = (spinCells * this.cellHeight) / speed;
        if (elapsed < spinMs) {
          this.container.y = startY + speed * elapsed;
          rafId = requestAnimationFrame(tickPhase1);
        } else {
          const decelStartY = startY + speed * spinMs;
          this.container.y = decelStartY;
          runDecelPhase(decelStartY);
        }
      };
      rafId = requestAnimationFrame(tickPhase1);
      this.pendingFrames.push(() => cancelAnimationFrame(rafId));
    });
  }

  /** Destroys everything but `keep` ([peek above, top, middle, bottom, peek below]) and puts those on
   * slots -1..3. */
  private keepOnly(keep: ReelCell[], topBlank: boolean): void {
    const views = keep.map((c) => c.view);
    this.container.children
      .filter((c) => !views.includes(c as Container))
      .forEach((c) => {
        this.container.removeChild(c);
        c.destroy({ children: true });
      });
    keep.forEach((cell, i) => (cell.view.y = (i - 1) * this.cellHeight));
    this.container.y = 0;
    this.pendingFrames = [];
    this.settle(keep, topBlank);
  }

  private settle(kept: ReelCell[], topBlank: boolean): void {
    this.kept = kept;
    this.visible = kept.slice(1, 4);
    this.topBlank = topBlank;
    // The peek above sits at slot -1; new cells go above it.
    this.nextSlotAbove = -1;
  }

  /** Gold Brick landing effect on `row` of the stop this reel is landing on (call from its land
   * callback): a gold flash behind the brick, the brick pops, and `label` (its value) floats up and
   * fades. Display only — it changes nothing about the result. */
  popCell(row: number, label: string): void {
    const cell = this.landing[row] ?? this.visible[row];
    if (!cell || cell.blank || !cell.sprite) return;
    const { sprite, content, view } = cell;
    const baseScale = sprite.scale.x;

    const glow = new Graphics()
      .ellipse(0, 0, this.symbolW * 0.62, this.symbolH * 0.5)
      .fill({ color: 0xffd23f, alpha: 0.55 })
      .ellipse(0, 0, this.symbolW * 0.4, this.symbolH * 0.32)
      .fill({ color: 0xfff6c8, alpha: 0.7 });
    glow.blendMode = "add";
    content.addChildAt(glow, 0);

    const text = new Text({
      text: label,
      style: {
        fontFamily: "Arial Black, Arial, Helvetica, sans-serif",
        fontSize: 40,
        fontWeight: "900",
        fill: "#fff3b0",
        stroke: { color: "#5a1a00", width: 7 },
        dropShadow: { color: "#000000", alpha: 0.6, blur: 4, distance: 3, angle: Math.PI / 2 },
      },
    });
    text.anchor.set(0.5);
    text.x = this.cellWidth / 2;
    text.y = this.cellHeight / 2;
    text.visible = label !== "";
    view.addChild(text);

    const start = performance.now();
    const tick = (now: number) => {
      this.effectFrames.delete(id);
      // the strip moved on (next spin) and destroyed this cell — nothing left to animate
      if (sprite.destroyed || text.destroyed) return;
      const t = now - start;
      const p = Math.min(t / POP_MS, 1);
      sprite.scale.set(baseScale * (1 + POP_GROWTH * Math.sin(p * Math.PI)));
      const g = Math.min(t / GLOW_MS, 1);
      glow.alpha = 1 - g;
      glow.scale.set(0.7 + 0.6 * g);
      const l = Math.min(t / LABEL_MS, 1);
      text.y = this.cellHeight / 2 - LABEL_RISE_PX * (1 - Math.pow(1 - l, 2));
      text.alpha = l < 0.6 ? 1 : 1 - (l - 0.6) / 0.4;
      text.scale.set(l < 0.15 ? 0.6 + (0.4 * l) / 0.15 : 1);
      if (t < LABEL_MS) {
        id = requestAnimationFrame(tick);
        this.effectFrames.add(id);
        return;
      }
      sprite.scale.set(baseScale);
      glow.destroy();
      text.destroy();
    };
    let id = requestAnimationFrame(tick);
    this.effectFrames.add(id);
  }

  /** The on-screen cell at `row` (0-2). */
  cellAt(row: number): ReelCell | undefined {
    return this.visible[row];
  }

  /** Dims every symbol on this reel except the given rows. */
  dimExcept(rows: Set<number>, alpha: number): void {
    this.kept.forEach((cell, i) => {
      if (!cell.blank) cell.view.alpha = rows.has(i - 1) ? 1 : alpha;
    });
  }

  /** Puts every cell back to full size and full brightness. */
  resetWinLook(): void {
    for (const cell of this.kept) {
      cell.content.scale.set(1);
      cell.view.alpha = 1;
    }
  }

  destroy(): void {
    this.pendingFrames.forEach((cancel) => cancel());
    this.effectFrames.forEach((id) => cancelAnimationFrame(id));
    this.effectFrames.clear();
    this.container.destroy({ children: true });
  }
}
