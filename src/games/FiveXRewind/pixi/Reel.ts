import { BlurFilter, Container, Graphics, Sprite, Texture } from "pixi.js";
import { FiveXSymbol } from "../api";
import { FreeScroll, fillerToMatch, startSpeed, type FreeScrollReel } from "../../shared/pixi/freeScroll";

export const FILLER_COUNT = 20;
const SYMBOL_PADDING = 50;
const GLOW_PULSE_PERIOD_MS = 520;
const BORDER_RADIUS = 30;
const IDLE_BORDER_WIDTH = 9;
const WIN_BORDER_COLOR = 0xff2020;
/** The payline: black at rest, blue (with a glow) while a winning combination sits on it. */
const PAYLINE_COLOR_IDLE = 0x000000;
const PAYLINE_COLOR_WIN = 0x2ea3ff;
/** Layers in the win glow's soft edge (see the constructor). */
const GLOW_STEPS = 5;
/** Win: how long the payline takes to draw itself across this reel, left to right. */
const PAYLINE_SWEEP_MS = 220;
/** Win: a shine band crosses the symbol for SHINE_SWEEP_MS, once every SHINE_PERIOD_MS. */
const SHINE_SWEEP_MS = 650;
const SHINE_PERIOD_MS = 1800;
/** Suspense glow on the last reel while it spins longer (see startAnticipation). */
const ANTICIPATION_COLOR = 0xffd23f;
const ANTICIPATION_PULSE_MS = 320;
/** The little "thunk" the whole reel gives as it lands: how far down (px) and for how long. */
const LAND_KICK_PX = 10;
const LAND_KICK_MS = 200;
/** A coin's pulse when its multiplier is counted (see pulseSymbol). */
const PULSE_MS = 520;
const PULSE_COLOR = 0xffc83a;

/** Runs `step(t)` with t going 0 → 1 over `durationMs` on requestAnimationFrame, then `done`.
 * Returns a cancel function. */
function tween(durationMs: number, step: (t: number) => void, done?: () => void): () => void {
  let rafId = 0;
  const start = performance.now();
  const frame = (now: number) => {
    const t = Math.min(Math.max((now - start) / durationMs, 0), 1);
    step(t);
    if (t < 1) rafId = requestAnimationFrame(frame);
    else done?.();
  };
  rafId = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(rafId);
}

/** Vertical hue-shift stops matching the reference frame art: magenta at the top, through
 * red/maroon in the middle, down to orange/yellow/green at the bottom. */
const IDLE_BORDER_GRADIENT_STOPS: Array<[number, string]> = [
  [0, "#ff2fa0"],
  [0.18, "#e6396f"],
  [0.38, "#8a2a3a"],
  [0.5, "#6b3a2a"],
  [0.65, "#d9701f"],
  [0.82, "#f2c11f"],
  [1, "#3fbf5f"],
];

/** easeOutBack's starting speed, in full distances per unit of t (its slope at t = 0). */
const EASE_OUT_BACK_START = 2.55;

function easeOutBack(t: number): number {
  // Overshoots past 1 then eases back — "spins a little past the stop, then settles" — same
  // landing feel as Crazy777's Reel.
  const c1 = 0.15;
  const c3 = c1 + 0.8;
  const x = t - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

/**
 * A single, self-contained reel: its own gradient-filled frame, rainbow-pink border, a
 * single-row window of scrolling symbols, and a black payline through the middle — matches
 * the reference art (one row per reel, not 3 like the other games). On a win the frame border
 * shifts to red and pulses, the payline draws itself across, and a shine sweeps over the symbol —
 * no background wash. Coins swell (pulseSymbol) only while their multiplier is counted in.
 */
export class Reel {
  /** Root display object — what the Scene positions/adds to the stage. */
  public readonly view: Container;
  /** Scrolling single-column strip of symbol cells. */
  private readonly strip: Container;
  private textures: Record<FiveXSymbol, Texture>;
  private fillerPool: FiveXSymbol[];
  private pendingTimeouts: number[] = [];
  /** Scrolling while the spin's result is on its way (startFree). */
  private free: FreeScroll | null = null;
  /** The symbol on the payline (or being landed) — what cancelFree lands back on. */
  private shown: FiveXSymbol | null = null;
  /** Whether the reel rests half-stopped (no symbol on the payline). */
  private shownHalf = false;
  private pendingFrames: Array<() => void> = [];
  private border: Graphics;
  private glowBackdrop: Graphics;
  /** The payline segment across this reel (tinted black / blue) and its win glow. */
  private payline!: Graphics;
  private paylineGlow!: Graphics;
  private glowRafId: number | null = null;
  private idleBorderTexture: Texture;
  /** Win: a diagonal light band that sweeps across the symbol (inside the window mask). */
  private shine: Sprite;
  /** Suspense: gold glow around the frame while this reel spins on longer than usual. */
  private anticipationGlow: Graphics;
  private anticipationRafId: number | null = null;
  /** Short one-off animations (landing kick, coin pulse), cancelled on destroy. */
  private effects = new Set<() => void>();
  private cancelKick: (() => void) | null = null;
  /** The reel's resting y, set by the scene — the landing kick bounces relative to it. */
  private restY: number | null = null;

  constructor(
    textures: Record<FiveXSymbol, Texture>,
    private cellWidth: number,
    private cellHeight: number
  ) {
    this.textures = textures;
    this.fillerPool = Object.keys(textures) as FiveXSymbol[];

    this.view = new Container();

    const background = new Graphics();
    background.roundRect(0, 0, cellWidth, cellHeight, BORDER_RADIUS);
    // Vertical black -> white -> black gradient fill, matching the reference frame art.
    // Built as a texture sized exactly to cellHeight (not tiled) and filled in a single
    // .fill() call — Graphics.fill() consumes the current path, so a second .fill() call on
    // the same roundRect() would just no-op instead of layering on top of the first.
    const gradCanvas = document.createElement("canvas");
    gradCanvas.width = 1;
    gradCanvas.height = Math.max(1, Math.round(cellHeight));
    const ctx = gradCanvas.getContext("2d")!;
    const grad = ctx.createLinearGradient(0, 0, 0, gradCanvas.height);
    grad.addColorStop(0, "#000000");
    grad.addColorStop(0.12, "#b6b6b6");
    grad.addColorStop(0.5, "#ffffff");
    grad.addColorStop(0.2, "#ffffff");
    grad.addColorStop(1, "#000000");
    ctx.fillStyle = grad;
    ctx.fillRect(0,  1, 1, gradCanvas.height);
    background.fill({ texture: Texture.from(gradCanvas) });
    this.view.addChild(background);

    const windowMask = new Graphics();
    windowMask.roundRect(0, 0, cellWidth, cellHeight, BORDER_RADIUS);
    windowMask.fill({ color: 0xffffff });

    const symbolWindow = new Container();
    symbolWindow.addChild(windowMask);
    symbolWindow.mask = windowMask;
    this.strip = new Container();
    symbolWindow.addChild(this.strip);

    // Shine: a soft white band (transparent → white → transparent), tilted, masked by the window.
    const shineCanvas = document.createElement("canvas");
    shineCanvas.width = 64;
    shineCanvas.height = 1;
    const sctx = shineCanvas.getContext("2d")!;
    const sgrad = sctx.createLinearGradient(0, 0, 64, 0);
    sgrad.addColorStop(0, "rgba(255,255,255,0)");
    sgrad.addColorStop(0.5, "rgba(255,255,255,1)");
    sgrad.addColorStop(1, "rgba(255,255,255,0)");
    sctx.fillStyle = sgrad;
    sctx.fillRect(0, 0, 64, 1);
    this.shine = new Sprite(Texture.from(shineCanvas));
    this.shine.anchor.set(0.5);
    this.shine.width = 120;
    this.shine.height = cellHeight * 1.6;
    this.shine.rotation = 0.35;
    this.shine.y = cellHeight / 2;
    this.shine.alpha = 0.75;
    this.shine.visible = false;
    symbolWindow.addChild(this.shine);
    this.view.addChild(symbolWindow);

    // Stroke-only (not filled) so it reads as a glow hugging the border, not a wash across the
    // whole reel. The soft edge comes from stacked translucent strokes, widest/faintest first,
    // instead of a BlurFilter — whose render targets would stay in GPU memory and cost an extra
    // pass every frame on all 3 reels.
    this.glowBackdrop = new Graphics();
    for (let i = 0; i < GLOW_STEPS; i++) {
      const width = 22 + 20 * (1 - i / (GLOW_STEPS - 1));
      this.glowBackdrop.roundRect(-8, -8, cellWidth + 16, cellHeight + 16, BORDER_RADIUS + 6);
      this.glowBackdrop.stroke({ color: WIN_BORDER_COLOR, width, alpha: 1 / GLOW_STEPS + 0.05 });
    }
    this.glowBackdrop.alpha = 0;
    this.view.addChild(this.glowBackdrop);

    this.anticipationGlow = new Graphics();
    for (let i = 0; i < GLOW_STEPS; i++) {
      const width = 18 + 22 * (1 - i / (GLOW_STEPS - 1));
      this.anticipationGlow.roundRect(-8, -8, cellWidth + 16, cellHeight + 16, BORDER_RADIUS + 6);
      this.anticipationGlow.stroke({ color: ANTICIPATION_COLOR, width, alpha: 1 / GLOW_STEPS + 0.07 });
    }
    this.anticipationGlow.visible = false;
    this.view.addChild(this.anticipationGlow);

    // Payline — thin line through the vertical center, drawn white and tinted (black at rest, blue
    // on a win — see startWinGlow), over a soft glow only shown on a win.
    this.paylineGlow = new Graphics().moveTo(0, cellHeight / 2).lineTo(cellWidth, cellHeight / 2).stroke({ color: 0xffffff, width: 16, alpha: 0.7 });
    this.paylineGlow.filters = [new BlurFilter({ strength: 6 })];
    this.paylineGlow.tint = PAYLINE_COLOR_WIN;
    this.paylineGlow.visible = false;
    this.view.addChild(this.paylineGlow);
    this.payline = new Graphics().moveTo(0, cellHeight / 2).lineTo(cellWidth, cellHeight / 2).stroke({ color: 0xffffff, width: 4, alpha: 0.9 });
    this.payline.tint = PAYLINE_COLOR_IDLE;
    this.view.addChild(this.payline);

    // Idle border gradient — same "1px-wide, cellHeight-tall canvas gradient stretched over
    // the shape's local bounds" technique as the background fill above, applied to a stroke
    // instead of a fill so it maps top-to-bottom along the border ring.
    const borderGradCanvas = document.createElement("canvas");
    borderGradCanvas.width = 1;
    borderGradCanvas.height = Math.max(1, Math.round(cellHeight));
    const bctx = borderGradCanvas.getContext("2d")!;
    const bgrad = bctx.createLinearGradient(0, 0, 0, borderGradCanvas.height);
    IDLE_BORDER_GRADIENT_STOPS.forEach(([offset, color]) => bgrad.addColorStop(offset, color));
    bctx.fillStyle = bgrad;
    bctx.fillRect(0, 0, 1, borderGradCanvas.height);
    this.idleBorderTexture = Texture.from(borderGradCanvas);

    this.border = new Graphics();
    this.drawIdleBorder();
    this.view.addChild(this.border);
  }

  private drawIdleBorder(): void {
    this.border.clear();
    this.border.roundRect(0, 0, this.cellWidth, this.cellHeight, BORDER_RADIUS);
    this.border.stroke({ texture: this.idleBorderTexture, width: IDLE_BORDER_WIDTH, alpha: 1 });
  }

  private drawBorder(color: number, width: number, alpha: number): void {
    this.border.clear();
    this.border.roundRect(0, 0, this.cellWidth, this.cellHeight, BORDER_RADIUS);
    this.border.stroke({ color, width, alpha });
  }

  private randomSymbol(): FiveXSymbol {
    return this.fillerPool[Math.floor(Math.random() * this.fillerPool.length)];
  }

  private buildCell(symbol: FiveXSymbol): Container {
    const cell = new Container();
    cell.label = symbol;
    const sprite = new Sprite(this.textures[symbol]);
    sprite.anchor.set(0.5);
    const maxW = this.cellWidth - SYMBOL_PADDING * 2;
    const maxH = this.cellHeight - SYMBOL_PADDING * 2;
    const scale = Math.min(maxW / sprite.texture.width, maxH / sprite.texture.height);
    sprite.scale.set(scale);
    sprite.x = this.cellWidth / 2;
    sprite.y = this.cellHeight / 2;
    cell.addChild(sprite);
    return cell;
  }

  private buildCellAt(symbol: FiveXSymbol, y: number): Container {
    const cell = this.buildCell(symbol);
    cell.y = y;
    this.strip.addChild(cell);
    return cell;
  }

  showStatic(target: FiveXSymbol): void {
    this.stopWinGlow();
    this.strip.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.strip.y = 0;
    this.buildCellAt(target, 0);
  }

  /** Spins and lands exactly on `target` — scrolls top-to-bottom (new symbols enter above
   * the visible window and travel down, old ones exit at the bottom), matching Crazy777's
   * Reel. Continues from whatever's currently displayed so there's no jump at the start.
   *
   * `halfStop`: lands half a symbol short, so `target`'s lower half peeks in at the top of the
   * window, the next symbol's upper half at the bottom, and the payline runs through the empty
   * gap between them — how Mega 10X Pay shows a loss. Only ever passed on a losing spin. */
  /** The strip as FreeScroll moves it. */
  private scrollable(): FreeScrollReel {
    const topY = () => Math.min(...this.strip.children.map((c) => c.y));
    return {
      container: this.strip,
      cellHeight: this.cellHeight,
      topY,
      addAbove: (count) => {
        const top = topY();
        return Array.from({ length: count }, (_, i) => this.buildCellAt(this.randomSymbol(), top - (i + 1) * this.cellHeight));
      },
    };
  }

  /** Starts scrolling right away, before the result is known (SPIN was just pressed) — at the speed
   * a `duration` ms spinTo starts at; spinTo then lands from there (shared/pixi/freeScroll.ts). */
  startFree(duration: number): void {
    this.stopWinGlow();
    if (this.strip.children.length === 0) this.buildCellAt(this.randomSymbol(), 0);
    this.free?.stop();
    this.free = new FreeScroll(this.scrollable(), startSpeed(FILLER_COUNT + 1, this.cellHeight, duration, EASE_OUT_BACK_START));
  }

  /** The spin didn't happen: lands back on what the reel showed before startFree. */
  cancelFree(duration: number): Promise<void> {
    if (!this.free) return Promise.resolve();
    return this.spinTo(this.shown ?? this.randomSymbol(), duration, 0, this.shownHalf);
  }

  spinTo(target: FiveXSymbol, duration: number, delay: number, halfStop = false, fillerCount = FILLER_COUNT): Promise<void> {
    this.stopWinGlow();
    if (this.strip.children.length === 0) {
      this.buildCellAt(this.randomSymbol(), 0);
    }
    // carrying on from startFree: the landing starts at the speed the reel already has
    const free = this.free;
    this.free = null;
    free?.stop();
    this.shown = target;
    this.shownHalf = halfStop;
    if (free) fillerCount = fillerToMatch(this.scrollable(), free.speed, duration, 1, EASE_OUT_BACK_START);

    // (a reel at rest sits at y 0 — so did this one when startFree began)
    const startY = this.strip.y;
    const restY = free ? 0 : startY;
    // Top edge of what's on screen now: 0 after a normal landing, -cellHeight/2 after a
    // half-stop. New cells stack above it, so they never overlap the cells already showing.
    const top = Math.min(...this.strip.children.map((c) => c.y));
    const filler: FiveXSymbol[] = Array.from({ length: fillerCount }, () => this.randomSymbol());
    const total = filler.length + 1;

    // Filler cells fill the slots closest to the top (arrive soonest); the target cell takes
    // the topmost (most negative) slot, so it's the last to arrive and lands exactly in view.
    const fillerCells = filler.map((sym, i) => this.buildCellAt(sym, top - (i + 1) * this.cellHeight));
    const targetCell = this.buildCellAt(target, top - total * this.cellHeight);
    // The symbol right below the target — its top half shows under the payline on a half-stop.
    const belowTargetCell = fillerCells[fillerCells.length - 1];

    const finalY = restY - top + (halfStop ? total - 0.5 : total) * this.cellHeight;

    return new Promise((resolve) => {
      let rafId = 0;
      const timeoutId = window.setTimeout(() => {
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(Math.max((now - start) / duration, 0), 1);
          const eased = easeOutBack(t);
          this.strip.y = startY + (finalY - startY) * eased;
          if (t < 1) {
            rafId = requestAnimationFrame(tick);
          } else {
            this.strip.y = finalY;
            if (halfStop) {
              this.keepOnlyHalfStop(targetCell, belowTargetCell);
            } else {
              this.keepOnly(targetCell);
            }
            this.landKick();
            resolve();
          }
        };
        rafId = requestAnimationFrame(tick);
      }, delay);

      this.pendingTimeouts.push(timeoutId);
      this.pendingFrames.push(() => cancelAnimationFrame(rafId));
    });
  }

  private keepOnly(keep: Container): void {
    const toRemove = this.strip.children.filter((c) => c !== keep);
    toRemove.forEach((c) => {
      this.strip.removeChild(c);
      c.destroy({ children: true });
    });
    keep.y = 0;
    this.strip.y = 0;
  }

  /** keepOnly for a half-stop landing: keeps the two half-visible cells (target above the
   * payline, the next symbol below it) and rebases the strip to y=0 without moving them. */
  private keepOnlyHalfStop(target: Container, below: Container): void {
    const toRemove = this.strip.children.filter((c) => c !== target && c !== below);
    toRemove.forEach((c) => {
      this.strip.removeChild(c);
      c.destroy({ children: true });
    });
    const offset = this.strip.y;
    target.y += offset;
    below.y += offset;
    this.strip.y = 0;
  }

  /** Win: after `delayMs` (so the 3 reels light up one after another, left to right), the
   * payline draws itself across the reel, the frame border turns red and pulses, and a shine
   * sweeps across the symbol every SHINE_PERIOD_MS until stopWinGlow. */
  startWinGlow(delayMs = 0): void {
    this.stopWinGlow();
    this.glowBackdrop.alpha = 0.001; // marks "active" for stopWinGlow's early-out check below
    this.payline.scale.x = 0;
    this.paylineGlow.scale.x = 0;

    const start = performance.now() + delayMs;
    let lit = false;
    const animate = () => {
      const elapsed = performance.now() - start;
      if (elapsed >= 0) {
        if (!lit) {
          lit = true;
          this.payline.tint = PAYLINE_COLOR_WIN;
          this.paylineGlow.visible = true;
        }
        const sweep = Math.min(elapsed / PAYLINE_SWEEP_MS, 1);
        this.payline.scale.x = sweep;
        this.paylineGlow.scale.x = sweep;

        const pulse = 0.5 + 0.5 * Math.sin((elapsed / GLOW_PULSE_PERIOD_MS) * Math.PI * 2);
        this.glowBackdrop.alpha = 0.55 + pulse * 0.45;
        this.drawBorder(WIN_BORDER_COLOR, 4 + pulse * 3, 0.85 + pulse * 0.15);

        const phase = elapsed % SHINE_PERIOD_MS;
        if (phase < SHINE_SWEEP_MS) {
          this.shine.visible = true;
          this.shine.x = -150 + (this.cellWidth + 300) * (phase / SHINE_SWEEP_MS);
        } else {
          this.shine.visible = false;
        }
      }
      this.glowRafId = requestAnimationFrame(animate);
    };
    this.glowRafId = requestAnimationFrame(animate);
  }

  stopWinGlow(): void {
    if (this.glowRafId !== null) {
      cancelAnimationFrame(this.glowRafId);
      this.glowRafId = null;
    }
    this.glowBackdrop.alpha = 0;
    this.drawIdleBorder();
    this.payline.tint = PAYLINE_COLOR_IDLE;
    this.payline.scale.x = 1;
    this.paylineGlow.scale.x = 1;
    this.paylineGlow.visible = false;
    this.shine.visible = false;
  }

  /** Suspense: a fast-pulsing gold glow around the frame, while this reel spins on. */
  startAnticipation(): void {
    this.stopAnticipation();
    this.anticipationGlow.visible = true;
    const start = performance.now();
    const animate = () => {
      const pulse = 0.5 + 0.5 * Math.sin(((performance.now() - start) / ANTICIPATION_PULSE_MS) * Math.PI * 2);
      this.anticipationGlow.alpha = 0.45 + pulse * 0.55;
      this.anticipationRafId = requestAnimationFrame(animate);
    };
    this.anticipationRafId = requestAnimationFrame(animate);
  }

  stopAnticipation(): void {
    if (this.anticipationRafId !== null) {
      cancelAnimationFrame(this.anticipationRafId);
      this.anticipationRafId = null;
    }
    this.anticipationGlow.visible = false;
  }

  /** The landed symbol swells and settles while a gold ring bursts out from it — used when a
   * coin's multiplier is counted into the win. */
  pulseSymbol(): void {
    const cell = this.strip.children[0] as Container | undefined;
    const sprite = cell?.children[0] as Sprite | undefined;
    if (!sprite) return;
    const baseScale = sprite.scale.x;

    const ring = new Graphics().circle(0, 0, 100).stroke({ color: PULSE_COLOR, width: 12 });
    ring.x = this.cellWidth / 2;
    ring.y = this.cellHeight / 2;
    this.view.addChild(ring);

    let cancel: () => void = () => {};
    const finish = () => {
      if (!sprite.destroyed) sprite.scale.set(baseScale);
      ring.destroy();
      this.effects.delete(cancel);
    };
    cancel = tween(
      PULSE_MS,
      (t) => {
        if (!sprite.destroyed) sprite.scale.set(baseScale * (1 + 0.28 * Math.sin(Math.PI * t)));
        ring.scale.set(1 + 1.6 * t);
        ring.alpha = 1 - t;
      },
      finish
    );
    const cancelAndFinish = () => {
      cancel();
      finish();
    };
    this.effects.add(cancelAndFinish);
    cancel = cancelAndFinish;
  }

  /** The whole reel dips LAND_KICK_PX and springs back as it lands. */
  private landKick(): void {
    this.cancelKick?.();
    if (this.restY === null) this.restY = this.view.y;
    const restY = this.restY;
    const cancel = tween(
      LAND_KICK_MS,
      (t) => {
        this.view.y = restY + LAND_KICK_PX * Math.sin(Math.PI * t) * (1 - t * 0.4);
      },
      () => {
        this.view.y = restY;
        this.effects.delete(stop);
        this.cancelKick = null;
      }
    );
    const stop = () => {
      cancel();
      this.view.y = restY;
    };
    this.cancelKick = stop;
    this.effects.add(stop);
  }

  destroy(): void {
    this.free?.stop();
    this.stopWinGlow();
    this.stopAnticipation();
    this.effects.forEach((cancel) => cancel());
    this.effects.clear();
    this.pendingTimeouts.forEach((id) => window.clearTimeout(id));
    this.pendingFrames.forEach((cancel) => cancel());
    this.view.destroy({ children: true });
  }
}
