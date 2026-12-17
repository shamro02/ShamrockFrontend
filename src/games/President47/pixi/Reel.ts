import { Container, Sprite, Texture } from "pixi.js";
import { reelLanding } from "../../shared/pixi/reelLanding";
import { FreeScroll, fillerToMatch, startSpeed, type FreeScrollReel } from "../../shared/pixi/freeScroll";
import { President47Symbol } from "../api";

const FILLER_COUNT = 78;
const CELL_PADDING = 5;

/**
 * A single reel, always showing exactly 3 rows (top/middle/bottom) — a plain classic grid, no
 * 2-state empty-row shape. Mechanics mirror Fruity777's Reel.ts (prepend-above + ease the strip
 * down into place, top-to-bottom scroll), with all of its win-glow/star-sweep effects dropped —
 * this game's win treatment is a simple line + box-border overlay drawn once at the Scene level
 * (see President47Scene.showWinHighlights), not a per-symbol animation on the reel itself.
 */
export class Reel {
  public readonly container: Container;
  private textures: Record<President47Symbol, Texture>;
  private fillerPool: President47Symbol[];
  private pendingTimeouts: number[] = [];
  private pendingFrames: Array<() => void> = [];
  /** [top, middle, bottom] cells currently on screen. */
  private visibleCells: Container[] = [];
  /** y-index (in cellHeight units) the *next* prepended cell will take — see Fruity777's
   * Reel.ts's identical field for the full explanation of the top-to-bottom scroll trick. */
  private nextSlotAbove = 0;
  /** Scrolling while the spin's result is on its way (startFree). */
  private free: FreeScroll | null = null;
  /** The column on screen (or being landed). */
  private shown: [President47Symbol, President47Symbol, President47Symbol] | null = null;

  constructor(
    textures: Record<President47Symbol, Texture>,
    private cellWidth: number,
    private cellHeight: number
  ) {
    this.textures = textures;
    this.fillerPool = Object.keys(textures) as President47Symbol[];
    this.container = new Container();
  }

  private randomSymbol(): President47Symbol {
    return this.fillerPool[Math.floor(Math.random() * this.fillerPool.length)];
  }

  /** Symbols are framed tiles (500x427 art) — fitted inside the cell with a small margin
   * (object-contain) over the dark reel panel. */
  private buildCell(symbol: President47Symbol): Container {
    const cell = new Container();
    cell.label = symbol;
    const sprite = new Sprite(this.textures[symbol]);
    sprite.anchor.set(0.5);
    const scale = Math.min((this.cellWidth - CELL_PADDING * 2) / sprite.texture.width, (this.cellHeight - CELL_PADDING * 2) / sprite.texture.height);
    sprite.scale.set(scale);
    sprite.x = this.cellWidth / 2;
    sprite.y = this.cellHeight / 2;
    cell.addChild(sprite);
    return cell;
  }

  private prependCells(symbols: President47Symbol[]): Container[] {
    const cells: Container[] = [];
    symbols.forEach((sym) => {
      this.nextSlotAbove -= 1;
      const cell = this.buildCell(sym);
      cell.y = this.nextSlotAbove * this.cellHeight;
      this.container.addChild(cell);
      cells.push(cell);
    });
    return cells;
  }

  /** Renders the reel showing exactly these 3 symbols (top/middle/bottom), no animation. */
  showStatic(target: [President47Symbol, President47Symbol, President47Symbol]): void {
    this.container.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.container.y = 0;
    this.nextSlotAbove = 0;
    const cells = target.map((sym, i) => {
      const cell = this.buildCell(sym);
      cell.y = i * this.cellHeight;
      this.container.addChild(cell);
      return cell;
    });
    this.visibleCells = cells;
    this.shown = target;
  }

  showRandomIdle(): void {
    this.showStatic([this.randomSymbol(), this.randomSymbol(), this.randomSymbol()]);
  }

  /** Spins and lands exactly on `target` (server-predetermined). Continues from whatever is
   * currently displayed, scrolling top-to-bottom with an ease-out landing. */
  spinTo(target: [President47Symbol, President47Symbol, President47Symbol], duration: number, delay: number, onLand?: () => void): Promise<void> {
    if (this.visibleCells.length === 0) {
      this.showStatic([this.randomSymbol(), this.randomSymbol(), this.randomSymbol()]);
    }

    // carrying on from startFree: the landing starts at the speed the reel already has
    const free = this.free;
    this.free = null;
    free?.stop();
    this.shown = target;
    const startY = this.container.y;
    const fillerCount = free ? fillerToMatch(this.scrollable(), free.speed, duration, 3) : FILLER_COUNT;
    const filler: President47Symbol[] = Array.from({ length: fillerCount }, () => this.randomSymbol());
    this.prependCells(filler);
    const targetCells = this.prependCells([target[2], target[1], target[0]]).reverse(); // -> [top, middle, bottom]

    const finalY = -this.nextSlotAbove * this.cellHeight;

    return new Promise((resolve) => {
      let rafId = 0;
      const timeoutId = window.setTimeout(() => {
        const start = performance.now();
        const land = reelLanding(startY, finalY, onLand);
        const tick = (now: number) => {
          const t = Math.min(Math.max((now - start) / duration, 0), 1);
          const eased = 1 - Math.pow(1 - t, 3);
          this.container.y = startY + (finalY - startY) * eased;
          land(this.container.y);
          if (t < 1) {
            rafId = requestAnimationFrame(tick);
          } else {
            this.container.y = finalY;
            land(finalY);
            this.keepOnly(targetCells);
            resolve();
          }
        };
        rafId = requestAnimationFrame(tick);
      }, delay);

      this.pendingTimeouts.push(timeoutId);
      this.pendingFrames.push(() => cancelAnimationFrame(rafId));
    });
  }

  /** The strip as FreeScroll moves it. */
  private scrollable(): FreeScrollReel {
    return {
      container: this.container,
      cellHeight: this.cellHeight,
      topY: () => this.nextSlotAbove * this.cellHeight,
      addAbove: (count) => this.prependCells(Array.from({ length: count }, () => this.randomSymbol())),
    };
  }

  /** Starts scrolling right away, before the result is known (SPIN was just pressed) — at the speed
   * a `duration` ms spinTo starts at; spinTo then lands from there (shared/pixi/freeScroll.ts). */
  startFree(duration: number): void {
    if (this.visibleCells.length === 0) this.showRandomIdle();
    this.free?.stop();
    this.free = new FreeScroll(this.scrollable(), startSpeed(FILLER_COUNT + 3, this.cellHeight, duration));
  }

  /** The spin didn't happen: lands back on the column shown before startFree. */
  cancelFree(duration: number): Promise<void> {
    if (!this.free || !this.shown) return Promise.resolve();
    return this.spinTo(this.shown, duration, 0);
  }

  private keepOnly(keep: Container[]): void {
    const toRemove = this.container.children.filter((c) => !keep.includes(c));
    toRemove.forEach((c) => {
      this.container.removeChild(c);
      c.destroy({ children: true });
    });
    keep.forEach((cell, i) => {
      cell.y = i * this.cellHeight;
    });
    this.container.y = 0;
    this.nextSlotAbove = 0;
    this.visibleCells = keep;
  }

  /** Local y (in `container`'s coordinate space) of row `row`'s top edge. */
  rowY(row: number): number {
    return row * this.cellHeight;
  }

  destroy(): void {
    this.free?.stop();
    this.pendingTimeouts.forEach((id) => window.clearTimeout(id));
    this.pendingFrames.forEach((cancel) => cancel());
    this.container.destroy({ children: true });
  }
}
