import { Application, BlurFilter, Container, Graphics, Sprite, Texture } from "pixi.js";
import { preSpinHold, preSpinLanding } from "../../shared/pixi/freeScroll";
import { SlotSymbol, isShamrockSymbol } from "../api";
import { loadSymbolTextures, loadBackgroundTexture, loadFreeSpinBackgroundTexture, loadCharacterTexture } from "./symbols";
import { Reel } from "./Reel";
import { FireEffect, PANEL_FIRE } from "./FireEffect";
import { SceneEffects } from "./SceneEffects";

const REEL_COUNT = 3;
const VISIBLE_ROWS = 3;
/** Base spin duration for the first reel to land; each subsequent reel lands REEL_STOP_STAGGER_MS
 * later than the previous one — all 3 start spinning at the same instant (right after the shared
 * nudge-up), only their stop times are staggered. */
const SPIN_DURATION_MS = 900;
const REEL_STOP_STAGGER_MS = 300;
/** Suspense: how much longer the last reel spins when the first two payline symbols match — with
 * its stagger, the suspense runs about 1.5 s. */
const ANTICIPATION_EXTRA_MS = 1200;
/** The payline wire: gold at rest, blue while a winning combination sits on it (like Crazy 777). */
const PAYLINE_COLOR_IDLE = 0xe8c15a;
const PAYLINE_COLOR_WIN = 0x2ea3ff;

/** bg.webp is 1920x1060: the original 1484x1060 machine art centred, with 218px of scenery
 * added on each side. The canvas keeps the machine's old 929px height and widens to match. */
const BG_ASPECT = 1920 / 1060;

export const CANVAS_HEIGHT = 929;
export const CANVAS_WIDTH = Math.round(CANVAS_HEIGHT * BG_ASPECT); // 1683
/** Where the machine (formerly the whole 1300px-wide canvas) starts horizontally. */
export const MACHINE_OFFSET_X = Math.round((218 * CANVAS_HEIGHT) / 1060); // 191

/**
 * Pixel-perfect reel window metrics mapped from the machine art, given relative to the
 * machine (1300x929) and shifted by MACHINE_OFFSET_X:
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
  { x: MACHINE_OFFSET_X + 268, width: 236 }, // Reel 0 (left)
  { x: MACHINE_OFFSET_X + 531, width: 237 }, // Reel 1 (center)
  { x: MACHINE_OFFSET_X + 794, width: 237 }, // Reel 2 (right)
];

const REEL_WINDOW_TOP = 229;
const REEL_WINDOW_HEIGHT = 564;
export const CELL_HEIGHT = REEL_WINDOW_HEIGHT / VISIBLE_ROWS; // 188
export const CELL_WIDTH = 236;

/** Same symbol family (both wild, both sevens or both bars) — purely decides the anticipation
 * animation; the spin's result is already fixed by the time this is asked. */
function sameFamily(a: SlotSymbol, b: SlotSymbol): boolean {
  if (isShamrockSymbol(a) || isShamrockSymbol(b)) return isShamrockSymbol(a) && isShamrockSymbol(b);
  return a.endsWith("_SEVEN") === b.endsWith("_SEVEN");
}

export class SlotMachineScene {
  private reels: Reel[] = [];
  private root: Container;
  private bgSprite: Sprite;
  /** The payline wire (tinted gold / blue) and its win glow — see setWinGlow. */
  private paylineWire!: Graphics;
  private paylineGlow!: Graphics;
  private bgNormalTexture: Texture;
  private bgFreeSpinTexture: Texture;
  /** Free-spin fire, layered over the background and under the reels: a red one inside the top
   * counter panel. */
  private fires: FireEffect[];
  private effects: SceneEffects;

  private constructor(
    app: Application,
    bgSprite: Sprite,
    bgNormalTexture: Texture,
    bgFreeSpinTexture: Texture,
    characterTexture: Texture,
    textures: Awaited<ReturnType<typeof loadSymbolTextures>>
  ) {
    this.root = new Container();
    app.stage.addChild(this.root);

    this.bgSprite = bgSprite;
    this.bgNormalTexture = bgNormalTexture;
    this.bgFreeSpinTexture = bgFreeSpinTexture;
    this.root.addChild(this.bgSprite);

    this.effects = new SceneEffects(app, this.root, characterTexture, {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      reelCenters: REEL_WINDOWS.map((geo) => geo.x + geo.width / 2),
      paylineY: REEL_WINDOW_TOP + 1.5 * CELL_HEIGHT,
      reelTop: REEL_WINDOW_TOP,
      reelBottom: REEL_WINDOW_TOP + REEL_WINDOW_HEIGHT,
    });
    this.root.addChild(this.effects.behind);

    this.fires = [new FireEffect(app, PANEL_FIRE)];
    this.fires.forEach((fire) => this.root.addChild(fire.view));

    this.root.addChild(this.effects.actor);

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
    // Payline wire — drawn white and tinted, so a win can turn it blue (setWinGlow): gold at rest.
    // Under it, a soft glow only shown on a win.
    this.paylineGlow = new Graphics().moveTo(paylineLeft, paylineY).lineTo(paylineRight, paylineY).stroke({ color: 0xffffff, width: 14, alpha: 0.75 });
    this.paylineGlow.filters = [new BlurFilter({ strength: 6 })];
    this.paylineGlow.tint = PAYLINE_COLOR_WIN;
    this.paylineGlow.visible = false;
    payline.addChild(this.paylineGlow);
    this.paylineWire = new Graphics().moveTo(paylineLeft, paylineY).lineTo(paylineRight, paylineY).stroke({ color: 0xffffff, width: 3, alpha: 0.95 });
    this.paylineWire.tint = PAYLINE_COLOR_IDLE;
    payline.addChild(this.paylineWire);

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
    this.effects.attachPayline(payline);
    this.root.addChild(this.effects.front);
  }

  static async create(app: Application): Promise<SlotMachineScene> {
    const [background, freeSpinBg, character, textures] = await Promise.all([
      loadBackgroundTexture(),
      loadFreeSpinBackgroundTexture(),
      loadCharacterTexture(),
      loadSymbolTextures(),
    ]);
    const bgSprite = new Sprite(background);
    bgSprite.width = app.screen.width;
    bgSprite.height = app.screen.height;
    return new SlotMachineScene(app, bgSprite, background, freeSpinBg, character, textures);
  }

  /**
   * Spins all reels and lands on the given result. All 3 reels first lift together (nudgeUp),
   * then start spinning at the same instant; reel 0 stops after SPIN_DURATION_MS, reel 1 stops
   * REEL_STOP_STAGGER_MS after that, reel 2 another REEL_STOP_STAGGER_MS after that. Resolves once
   * every reel has stopped. onReelLand fires as each individual reel stops (for a per-reel landing sound).
   * When the first two payline symbols match, the last reel takes ANTICIPATION_EXTRA_MS longer —
   * the suspense: a glowing frame round it, and `onSuspense(ms)` (e.g. a drum roll) from the moment
   * reel 2 lands until the last reel lands; its returned stop function is called then.
   */
  /** startSpin's wind-up, then every reel scrolling — resolves once they scroll (null: not started). */
  private preSpin: Promise<void> | null = null;
  /** When the reels started scrolling ahead of the result. */
  private preSpunAt: number | null = null;

  /** SPIN was pressed: the reels wind up and start scrolling now, while the result is on its way;
   * spin() then lands them on it (shared/pixi/freeScroll.ts). */
  startSpin(): void {
    if (this.preSpin) return;
    this.effects.setSpinning(true);
    this.preSpin = Promise.all(this.reels.map((reel) => reel.nudgeUp())).then(() => {
      this.reels.forEach((reel, i) => reel.startFree(SPIN_DURATION_MS + i * REEL_STOP_STAGGER_MS));
      this.preSpunAt = performance.now();
    });
  }

  /** The spin didn't happen: the reels land back on the board they showed before. */
  async cancelSpin(): Promise<void> {
    const pre = this.preSpin;
    if (!pre) return;
    this.preSpin = null;
    this.preSpunAt = null;
    await pre;
    await Promise.all(this.reels.map((reel) => reel.cancelFree(500)));
    this.effects.setSpinning(false);
  }

  async spin(
    reelsResult: [SlotSymbol, SlotSymbol, SlotSymbol][],
    onReelLand?: (index: number) => void,
    onSuspense?: (durationMs: number) => () => void
  ): Promise<void> {
    this.effects.setSpinning(true);
    const anticipate = sameFamily(reelsResult[0][1], reelsResult[1][1]);
    let stopSuspense: (() => void) | null = null;
    const pre = this.preSpin;
    this.preSpin = null;
    try {
      // started by startSpin: the wind-up already played and the reels are scrolling
      if (pre) await pre;
      else await Promise.all(this.reels.map((reel) => reel.nudgeUp()));
      // every spin takes 3s from SPIN (shared/pixi/freeScroll.ts): a quick answer keeps the reels
      // scrolling until their usual landing; a late one lands them right away
      await preSpinHold(this.preSpunAt, REEL_COUNT);
      const land = preSpinLanding(this.preSpunAt, REEL_COUNT);
      this.preSpunAt = null;
      const spins = this.reels.map((reel, i) => {
        const last = i === REEL_COUNT - 1;
        const duration = land(i, last && anticipate ? ANTICIPATION_EXTRA_MS : 0);
        return reel.spinTo(reelsResult[i], duration, 0, () => {
          onReelLand?.(i);
          this.effects.reelLanded(i);
          if (anticipate && i === REEL_COUNT - 2) {
            this.effects.setAnticipation(REEL_COUNT - 1);
            // The last reel still has its stagger plus the suspense time to go.
            stopSuspense = onSuspense?.(REEL_STOP_STAGGER_MS + ANTICIPATION_EXTRA_MS) ?? null;
          }
          if (last) {
            this.effects.setAnticipation(null);
            stopSuspense?.();
            stopSuspense = null;
          }
        });
      });
      await Promise.all(spins);
    } finally {
      // Never leave the drum roll or the glow running (e.g. the scene closed mid-spin).
      (stopSuspense as (() => void) | null)?.();
      this.effects.setAnticipation(null);
      this.effects.setSpinning(false);
    }
  }

  /** Coins, jumps and lights for a win — `multiple` is the win divided by the stake. */
  celebrateWin(multiple: number): void {
    this.effects.celebrateWin(multiple);
  }

  /** Glow + pulse on the payline symbols (any win) — call with false to stop, e.g. when the next spin starts. */
  setWinGlow(active: boolean): void {
    this.reels.forEach((reel) => (active ? reel.startWinGlow() : reel.stopWinGlow()));
    // The payline turns blue (with a glow) while a winning combination sits on it.
    this.paylineWire.tint = active ? PAYLINE_COLOR_WIN : PAYLINE_COLOR_IDLE;
    this.paylineGlow.visible = active;
  }

  /**
   * Switches to the free-spin background (bg_freespin.webp) and lights the fire for the whole
   * free-spin bonus round; reverts to the regular background (the fire dies out) during regular play.
   */
  setFreeSpinOverlay(active: boolean): void {
    this.bgSprite.texture = active ? this.bgFreeSpinTexture : this.bgNormalTexture;
    this.fires.forEach((fire) => fire.setActive(active));
    this.effects.setFreeSpins(active);
  }

  destroy(): void {
    this.reels.forEach((r) => r.destroy());
    this.fires.forEach((fire) => fire.destroy());
    this.effects.destroy();
    this.root.destroy({ children: true });
  }
}
