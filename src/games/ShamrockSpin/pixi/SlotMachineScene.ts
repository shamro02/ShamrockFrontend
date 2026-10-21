import { Application, Container, Graphics, Sprite, Texture } from "pixi.js";
import { SlotSymbol } from "../api";
import { loadSymbolTextures, loadBackgroundTexture, loadFreeSpinBackgroundTexture } from "./symbols";
import { Reel } from "./Reel";
import { FireEffect, PANEL_FIRE, SIDE_FIRE } from "./FireEffect";

const REEL_COUNT = 3;
const VISIBLE_ROWS = 3;
/** Base spin duration for the first reel to land; each subsequent reel lands REEL_STOP_STAGGER_MS
 * later than the previous one — all 3 start spinning at the same instant (right after the shared
 * nudge-up), only their stop times are staggered. */
const SPIN_DURATION_MS = 900;
const REEL_STOP_STAGGER_MS = 300;

const BG_ASPECT = 1484 / 1060;

export const CANVAS_WIDTH = 1300;
export const CANVAS_HEIGHT = Math.round(CANVAS_WIDTH / BG_ASPECT); // 929

/**
 * Pixel-perfect reel window metrics mapped from the master 1484x1060 art (bg.webp)
 * scaled to the 1300x929 canvas:
 * - Reel 0: x = 268, width = 236
 * - Divider 0-1: x = 504..531 (fully preserved chrome divider with vertical green neon line)
 * - Reel 1: x = 531, width = 237
 * - Divider 1-2: x = 768..794 (fully preserved chrome divider with vertical green neon line)
 * - Reel 2: x = 794, width = 237
 */
interface ReelGeometry {
  x: number;
  width: number;
}

const REEL_WINDOWS: ReelGeometry[] = [
  { x: 268, width: 236 }, // Reel 0 (left)
  { x: 531, width: 237 }, // Reel 1 (center)
  { x: 794, width: 237 }, // Reel 2 (right)
];

const REEL_WINDOW_TOP = 229;
const REEL_WINDOW_HEIGHT = 564;
export const CELL_HEIGHT = REEL_WINDOW_HEIGHT / VISIBLE_ROWS; // 188
export const CELL_WIDTH = 236;

export class SlotMachineScene {
  private reels: Reel[] = [];
  private root: Container;
  private bgSprite: Sprite;
  private bgNormalTexture: Texture;
  private bgFreeSpinTexture: Texture;
  /** Free-spin fire, layered over the background and under the reels: the side panels / bottom
   * strip, and a red one inside the top counter panel. */
  private fires: FireEffect[];

  private constructor(
    app: Application,
    bgSprite: Sprite,
    bgNormalTexture: Texture,
    bgFreeSpinTexture: Texture,
    textures: Awaited<ReturnType<typeof loadSymbolTextures>>
  ) {
    this.root = new Container();
    app.stage.addChild(this.root);

    this.bgSprite = bgSprite;
    this.bgNormalTexture = bgNormalTexture;
    this.bgFreeSpinTexture = bgFreeSpinTexture;
    this.root.addChild(this.bgSprite);

    this.fires = [new FireEffect(app, SIDE_FIRE), new FireEffect(app, PANEL_FIRE)];
    this.fires.forEach((fire) => this.root.addChild(fire.view));

    for (let i = 0; i < REEL_COUNT; i++) {
      const geo = REEL_WINDOWS[i];

      const reelWindow = new Container();
      reelWindow.x = geo.x;
      reelWindow.y = REEL_WINDOW_TOP;

      const mask = new Graphics();
      mask.rect(0, 0, geo.width, REEL_WINDOW_HEIGHT);
      mask.fill({ color: 0xffffff });
      reelWindow.addChild(mask);
      reelWindow.mask = mask;

      const reel = new Reel(textures, geo.width, CELL_HEIGHT);
      reelWindow.addChild(reel.container);

      const idleTarget: [SlotSymbol, SlotSymbol, SlotSymbol] = ["SINGLE_BAR", "SHAMROCK_1", "GREEN_SEVEN"];
      reel.showStatic(idleTarget);

      this.root.addChild(reelWindow);
      this.reels.push(reel);
    }

    // Payline across the middle row (payline center y = 511)
    const paylineY = REEL_WINDOW_TOP + 1.5 * CELL_HEIGHT;
    const paylineLeft = REEL_WINDOWS[0].x - 18;
    const paylineRight = REEL_WINDOWS[2].x + REEL_WINDOWS[2].width + 18;

    const payline = new Graphics();
    // Golden payline wire
    payline.moveTo(paylineLeft, paylineY);
    payline.lineTo(paylineRight, paylineY);
    payline.stroke({ color: 0xe8c15a, width: 3, alpha: 0.95 });

    // Left ruby indicator gem matching user reference screenshot
    payline.circle(paylineLeft, paylineY, 8);
    payline.fill({ color: 0xd32f2f });
    payline.circle(paylineLeft, paylineY, 8);
    payline.stroke({ color: 0xe8c15a, width: 2 });
    payline.circle(paylineLeft - 2, paylineY - 2, 2.5);
    payline.fill({ color: 0xffffff, alpha: 0.85 });

    // Right ruby indicator gem matching user reference screenshot
    payline.circle(paylineRight, paylineY, 8);
    payline.fill({ color: 0xd32f2f });
    payline.circle(paylineRight, paylineY, 8);
    payline.stroke({ color: 0xe8c15a, width: 2 });
    payline.circle(paylineRight - 2, paylineY - 2, 2.5);
    payline.fill({ color: 0xffffff, alpha: 0.85 });

    this.root.addChild(payline);
  }

  static async create(app: Application): Promise<SlotMachineScene> {
    const [background, freeSpinBg, textures] = await Promise.all([
      loadBackgroundTexture(),
      loadFreeSpinBackgroundTexture(),
      loadSymbolTextures(),
    ]);
    const bgSprite = new Sprite(background);
    bgSprite.width = app.screen.width;
    bgSprite.height = app.screen.height;
    return new SlotMachineScene(app, bgSprite, background, freeSpinBg, textures);
  }

  /**
   * Spins all reels and lands on the given result. All 3 reels first lift together (nudgeUp),
   * then start spinning at the same instant; reel 0 stops after SPIN_DURATION_MS, reel 1 stops
   * REEL_STOP_STAGGER_MS after that, reel 2 another REEL_STOP_STAGGER_MS after that. Resolves once
   * every reel has stopped. onReelLand fires as each individual reel stops (for a per-reel landing sound).
   */
  async spin(reelsResult: [SlotSymbol, SlotSymbol, SlotSymbol][], onReelLand?: (index: number) => void): Promise<void> {
    await Promise.all(this.reels.map((reel) => reel.nudgeUp()));
    const spins = this.reels.map((reel, i) =>
      reel.spinTo(reelsResult[i], SPIN_DURATION_MS + i * REEL_STOP_STAGGER_MS, 0).then(() => onReelLand?.(i))
    );
    await Promise.all(spins);
  }

  /** Glow + pulse on the payline symbols (any win) — call with false to stop, e.g. when the next spin starts. */
  setWinGlow(active: boolean): void {
    this.reels.forEach((reel) => (active ? reel.startWinGlow() : reel.stopWinGlow()));
  }

  /**
   * Switches to the free-spin background (bg_freespin.webp) and lights the fire for the whole
   * free-spin bonus round; reverts to the regular background (the fire dies out) during regular play.
   */
  setFreeSpinOverlay(active: boolean): void {
    this.bgSprite.texture = active ? this.bgFreeSpinTexture : this.bgNormalTexture;
    this.fires.forEach((fire) => fire.setActive(active));
  }

  destroy(): void {
    this.reels.forEach((r) => r.destroy());
    this.fires.forEach((fire) => fire.destroy());
    this.root.destroy({ children: true });
  }
}
