import { Container, Sprite } from "pixi.js";
import { reelLanding } from "../../shared/pixi/reelLanding";
import type { PGSymbol, ReelSymbol } from "../engine";
import type { SymbolTextures } from "./symbols";

/** How far (design px) the strip runs past its stop before settling back. */
const BOUNCE_PX = 22;
const BOUNCE_BACK_MS = 170;
/** While the result isn't known yet (spinWhenKnown), filler cells kept ready above the window. */
export const FILLER_AHEAD = 4;

/** What scrolls past while a reel spins (WILD rarer, like on the real reels). */
const FILLER: ReelSymbol[] = ["BEER", "HAT", "HORSESHOE", "PIPE", "PIPE", "A", "K", "Q", "J", "TEN", "A", "K", "Q", "J", "TEN", "WILD"];

/** A built cell: `content` is centred in the cell so it can be scaled (pulsed / flipped) about its centre. */
export interface ReelCell {
  view: Container;
  content: Container;
  sprite: Sprite;
}

/**
 * One reel showing 3 full rows (every cell holds a symbol). Spins like Gold Bar 7s' reel: timed in
 * cells, so every reel given the same `speed` and `startTime` scrolls in lockstep —
 *  1. constant speed for `spinCells` cells (later reels get more: the staggered stop), then
 *  2. a cubic ease-out that starts at exactly `speed`, runs BOUNCE_PX past the stop and settles.
 */
export class Reel {
  public readonly container: Container;
  private pendingFrames: Array<() => void> = [];
  /** Rows 0-2 on screen. */
  private visible: ReelCell[] = [];
  private nextSlotAbove = 0;
  /** [top, middle, bottom] on screen (or being landed). */
  private shown: PGSymbol[] = [];

  constructor(
    private textures: SymbolTextures,
    private cellWidth: number,
    private cellHeight: number,
    /** The box a symbol is fitted into, centred in its cell. */
    private symbolW: number,
    private symbolH: number
  ) {
    this.container = new Container();
  }

  private randomSymbol(): ReelSymbol {
    return FILLER[Math.floor(Math.random() * FILLER.length)];
  }

  private fit(sprite: Sprite): void {
    sprite.scale.set(Math.min(this.symbolW / sprite.texture.width, this.symbolH / sprite.texture.height));
  }

  private buildCell(symbol: PGSymbol): ReelCell {
    const view = new Container();
    view.label = symbol;
    const content = new Container();
    content.x = this.cellWidth / 2;
    content.y = this.cellHeight / 2;
    view.addChild(content);
    const sprite = new Sprite(this.textures[symbol]);
    sprite.anchor.set(0.5);
    this.fit(sprite);
    content.addChild(sprite);
    return { view, content, sprite };
  }

  private prependCells(symbols: PGSymbol[]): ReelCell[] {
    return symbols.map((symbol) => {
      this.nextSlotAbove -= 1;
      const built = this.buildCell(symbol);
      built.view.y = this.nextSlotAbove * this.cellHeight;
      this.container.addChild(built.view);
      return built;
    });
  }

  /** Shows exactly these 3 symbols (top/middle/bottom), no animation. */
  showStatic(target: PGSymbol[]): void {
    this.container.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.container.y = 0;
    this.visible = target.map((symbol, row) => {
      const built = this.buildCell(symbol);
      built.view.y = row * this.cellHeight;
      this.container.addChild(built.view);
      return built;
    });
    this.nextSlotAbove = 0;
    this.shown = target;
  }

  /** [top, middle, bottom] on screen (or being landed). */
  shownSymbols(): PGSymbol[] {
    return this.shown;
  }

  showRandomIdle(): void {
    // No WILD at rest — a resting WILD would read as an unexplained multiplier-to-be.
    const pick = () => {
      let s = this.randomSymbol();
      while (s === "WILD") s = this.randomSymbol();
      return s;
    };
    this.showStatic([pick(), pick(), pick()]);
  }

  /** Spins and lands exactly on `target` ([top, middle, bottom]), scrolling top to bottom.
   * `onLand` fires the moment the strip reaches its stop (for the reel-stop sound). */
  spinTo(target: PGSymbol[], spinCells: number, speed: number, decelCells: number, startTime: number, onLand?: () => void): Promise<void> {
    return this.spinWhenKnown(() => ({ target, spinCells }), speed, decelCells, startTime, onLand);
  }

  /**
   * spinTo for a result that may not be known yet (SPIN was just pressed, the server's answer is on
   * its way — shared/pixi/freeScroll.ts): phase 1 runs at `speed` for as many cells as it takes until
   * `plan()` gives the result, then for at least its `spinCells`, and the reel lands as spinTo does.
   */
  spinWhenKnown(
    plan: () => { target: PGSymbol[]; spinCells: number } | null,
    speed: number,
    decelCells: number,
    startTime: number,
    onLand?: () => void
  ): Promise<void> {
    if (this.visible.length === 0) this.showRandomIdle();
    this.resetWinLook();

    const startY = this.container.y;
    let added = 0;
    const addFiller = (upTo: number) => {
      if (upTo <= added) return;
      this.prependCells(Array.from({ length: upTo - added }, () => this.randomSymbol()));
      added = upTo;
    };
    let known: { target: PGSymbol[]; spinCells: number } | null = null;
    /** Phase 1's length in cells, once the result is known. */
    let spinCells = 0;
    const decide = (elapsed: number) => {
      known = plan();
      if (!known) return;
      // never back: at least the cells already scrolled through and already added
      spinCells = Math.max(known.spinCells, added, Math.ceil((speed * elapsed) / this.cellHeight));
      addFiller(spinCells);
      this.shown = known.target;
    };
    decide(0);
    if (!known) addFiller(FILLER_AHEAD);

    return new Promise((resolve) => {
      let rafId = 0;

      const runDecelPhase = (decelStartY: number) => {
        const target = known!.target;
        const extra = Math.max(decelCells, 3) - 3;
        this.prependCells(Array.from({ length: extra }, () => this.randomSymbol()));
        const targetCells = this.prependCells([target[2], target[1], target[0]]).reverse();
        // Brings target[0] down to row 0: the extra filler plus the 3 landing cells.
        const distance = (extra + 3) * this.cellHeight;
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
            const b = Math.min((elapsed - decelMs) / BOUNCE_BACK_MS, 1);
            const eased = b * b * (3 - 2 * b);
            this.container.y = finalY + BOUNCE_PX * (1 - eased);
            if (b >= 1) {
              this.container.y = finalY;
              land(finalY);
              this.keepOnly(targetCells);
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

  private keepOnly(keep: ReelCell[]): void {
    const views = keep.map((c) => c.view);
    this.container.children
      .filter((c) => !views.includes(c as Container))
      .forEach((c) => {
        this.container.removeChild(c);
        c.destroy({ children: true });
      });
    keep.forEach((cell, row) => (cell.view.y = row * this.cellHeight));
    this.container.y = 0;
    this.pendingFrames = [];
    this.visible = keep;
    this.nextSlotAbove = 0;
  }

  /** The on-screen cell at `row` (0-2). */
  cellAt(row: number): ReelCell | undefined {
    return this.visible[row];
  }

  /** Swaps the symbol shown at `row` (e.g. a WILD turning into its multiplier). */
  setSymbol(row: number, symbol: PGSymbol): void {
    const cell = this.visible[row];
    if (!cell) return;
    cell.view.label = symbol;
    cell.sprite.texture = this.textures[symbol];
    this.fit(cell.sprite);
  }

  /** Dims every symbol on this reel except the given rows. */
  dimExcept(rows: Set<number>, alpha: number): void {
    this.visible.forEach((cell, row) => (cell.view.alpha = rows.has(row) ? 1 : alpha));
  }

  /** Puts every cell back to full size and full brightness. */
  resetWinLook(): void {
    for (const cell of this.visible) {
      cell.content.scale.set(1);
      cell.content.rotation = 0;
      cell.view.alpha = 1;
    }
  }

  destroy(): void {
    this.pendingFrames.forEach((cancel) => cancel());
    this.container.destroy({ children: true });
  }
}
