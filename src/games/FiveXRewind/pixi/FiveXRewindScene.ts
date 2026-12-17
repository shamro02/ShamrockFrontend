import { Application, Container, Texture } from "pixi.js";
import { preSpinHold, preSpinLanding } from "../../shared/pixi/freeScroll";
import { FiveXSymbol } from "../api";
import { loadSymbolTextures } from "./symbols";
import { FILLER_COUNT, Reel } from "./Reel";
import { BgAnimation } from "./BgAnimation";

const REEL_COUNT = 3;

// No cabinet bg image to derive an aspect ratio from — the background fills the whole screen
// behind the (transparent) canvas, see FiveXRewindGame.tsx. Clean reference resolution;
// reel positions are first-pass estimates from the reference screenshot, hand-tuned after.
export const CANVAS_WIDTH = 1920;
export const CANVAS_HEIGHT = 1080;

const REEL_TOP_FRAC = 0.15;
const REEL_BOTTOM_FRAC = 0.85;
const REEL_LEFT_FRAC = 0.10;
const REEL_RIGHT_FRAC = 0.90;
const REEL_GAP_PX = 18;
/** Reel i lands REEL_BASE_MS + i * REEL_STAGGER_MS after the spin starts. */
const REEL_BASE_MS = 1050;
const REEL_STAGGER_MS = 250;
/** Suspense: how much longer the last reel keeps spinning when the first two could still win. */
const ANTICIPATION_EXTRA_MS = 1700;
/** Win: delay between each reel lighting up, so the payline sweeps left to right. */
const WIN_GLOW_STAGGER_MS = 160;

const COINS: ReadonlySet<FiveXSymbol> = new Set(["COIN_2X", "COIN_3X", "COIN_4X", "COIN_5X"]);
const SEVENS: ReadonlySet<FiveXSymbol> = new Set(["SEVEN_BAR", "RED_7", "PURPLE_7", "BLUE_7"]);

/** True when the first two reels (both landed squarely) could still make a good win with the last
 * reel: a coin among them, the same symbol twice, or two sevens. Visual only — the result is
 * already decided. */
export function shouldAnticipate(reels: readonly FiveXSymbol[], halfStopReels: readonly boolean[]): boolean {
  if (halfStopReels[0] || halfStopReels[1]) return false;
  const [a, b] = reels;
  return COINS.has(a) || COINS.has(b) || a === b || (SEVENS.has(a) && SEVENS.has(b));
}

const REEL_AREA_WIDTH = (REEL_RIGHT_FRAC - REEL_LEFT_FRAC) * CANVAS_WIDTH;
export const CELL_WIDTH = (REEL_AREA_WIDTH - (REEL_COUNT - 1) * REEL_GAP_PX) / REEL_COUNT;
export const CELL_HEIGHT = (REEL_BOTTOM_FRAC - REEL_TOP_FRAC) * CANVAS_HEIGHT;

export class FiveXRewindScene {
  private reels: Reel[] = [];
  private root: Container;
  /** Cancels a running spin's suspense timer/sound (on destroy). */
  private pendingSuspense: (() => void) | null = null;

  private constructor(
    app: Application,
    textures: Record<FiveXSymbol, Texture>,
    private readonly background: BgAnimation | null
  ) {
    this.root = new Container();
    app.stage.addChild(this.root);

    const areaLeft = REEL_LEFT_FRAC * app.screen.width;
    const areaTop = REEL_TOP_FRAC * app.screen.height;

    for (let i = 0; i < REEL_COUNT; i++) {
      const reel = new Reel(textures, CELL_WIDTH, CELL_HEIGHT);
      reel.view.x = areaLeft + i * (CELL_WIDTH + REEL_GAP_PX);
      reel.view.y = areaTop;
      reel.showStatic("WHITE_BAR");
      this.root.addChild(reel.view);
      this.reels.push(reel);
    }
  }

  /** `backgroundUrl`: the animated bg.webp, played on its own canvas when the browser can (see
   * BgAnimation) — check `backgroundCanvas` and show it as an <img> otherwise. */
  static async create(app: Application, backgroundUrl: string): Promise<FiveXRewindScene> {
    const [textures, background] = await Promise.all([
      loadSymbolTextures(),
      BgAnimation.create(app, backgroundUrl).catch((err) => {
        console.warn("5x Rewind: canvas background unavailable, using <img>", err);
        return null;
      }),
    ]);
    return new FiveXRewindScene(app, textures, background);
  }

  /** The background animation's element to show behind the game, or null if it needs an <img>. */
  get backgroundCanvas(): HTMLCanvasElement | null {
    return this.background?.canvas ?? null;
  }

  /** Spins all reels and lands on the given result. Reels flagged in `halfStopReels` stop
   * between two symbols, leaving their payline spot empty (losses only — see the api's
   * pickLossHalfStops); every other reel lands its symbol squarely on the payline.
   *
   * Suspense (see shouldAnticipate): the last reel spins on ANTICIPATION_EXTRA_MS longer at full
   * speed with a gold glow; `onAnticipate(ms)` is called as it starts (for a riser sound) and the
   * function it returns is called when the reel lands. */
  /** When startSpin started the reels (null: not scrolling ahead of a result). */
  private preSpunAt: number | null = null;

  /** SPIN was pressed: every reel starts scrolling now, while the result is on its way; spin() then
   * lands them on it (shared/pixi/freeScroll.ts). */
  startSpin(turbo = false): void {
    const speed = turbo ? 0.9 : 1;
    this.reels.forEach((reel, i) => reel.startFree((REEL_BASE_MS + i * REEL_STAGGER_MS) * speed));
    this.preSpunAt = performance.now();
  }

  /** The spin didn't happen: the reels land back on what they showed before. */
  async cancelSpin(): Promise<void> {
    if (this.preSpunAt === null) return;
    this.preSpunAt = null;
    await Promise.all(this.reels.map((reel) => reel.cancelFree(500)));
  }

  async spin(
    reelsResult: [FiveXSymbol, FiveXSymbol, FiveXSymbol],
    halfStopReels: readonly boolean[],
    onReelLand?: (index: number) => void,
    turbo = false,
    onAnticipate?: (durationMs: number) => (() => void) | void
  ): Promise<void> {
    const speed = turbo ? 0.9 : 1;
    const last = REEL_COUNT - 1;
    const anticipate = shouldAnticipate(reelsResult, halfStopReels);
    // every spin takes 3s from SPIN (shared/pixi/freeScroll.ts): a quick answer keeps the reels
    // scrolling until their usual landing; a late one lands them right away
    await preSpinHold(this.preSpunAt, REEL_COUNT, speed);
    const land = preSpinLanding(this.preSpunAt, REEL_COUNT, speed);
    this.preSpunAt = null;
    const durations = this.reels.map((_, i) => land(i));
    let fillers = FILLER_COUNT;
    let stopSuspense: (() => void) | void;
    let suspenseTimer = 0;
    if (anticipate) {
      const normal = durations[last];
      // starts when the reel before it lands, at the same scroll speed (more filler symbols)
      const suspenseStart = durations[last - 1];
      durations[last] = suspenseStart + ANTICIPATION_EXTRA_MS * speed;
      fillers = Math.round((FILLER_COUNT * durations[last]) / normal);
      suspenseTimer = window.setTimeout(() => {
        this.reels[last].startAnticipation();
        stopSuspense = onAnticipate?.(durations[last] - suspenseStart);
      }, suspenseStart);
    }

    const spins = this.reels.map((reel, i) =>
      reel.spinTo(reelsResult[i], durations[i], 0, halfStopReels[i], i === last ? fillers : FILLER_COUNT).then(() => {
        if (i === last && anticipate) {
          window.clearTimeout(suspenseTimer);
          reel.stopAnticipation();
          stopSuspense?.();
        }
        onReelLand?.(i);
      })
    );
    this.pendingSuspense = () => {
      window.clearTimeout(suspenseTimer);
      stopSuspense?.();
    };
    await Promise.all(spins);
    this.pendingSuspense = null;
  }

  /** Win: the reels light up one after another, left to right. */
  setWinGlow(active: boolean): void {
    this.reels.forEach((reel, i) => (active ? reel.startWinGlow(i * WIN_GLOW_STAGGER_MS) : reel.stopWinGlow()));
  }

  /** The coin (or symbol) on reel `index` swells with a gold ring burst. */
  pulseReel(index: number): void {
    this.reels[index]?.pulseSymbol();
  }

  destroy(): void {
    this.pendingSuspense?.();
    this.reels.forEach((r) => r.destroy());
    this.background?.destroy();
    this.root.destroy({ children: true });
  }
}
