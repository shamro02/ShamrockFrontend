import { Application, ColorMatrixFilter, Container, Graphics, Rectangle, Sprite, Text, type TextStyleOptions, Texture } from "pixi.js";
import { fixPointerMappingWhenRotated } from "../../shared/pixi/rotatedPointer";
import { createValuePulse } from "../../shared/pixi/valuePulse";
import { cubicBezier, keyframes, tween } from "../../shared/pixi/tween";
import {
  ballTexture,
  boardFrameTexture,
  bonusBannerTexture,
  backgroundTexture,
  cellTexture,
  railButtonTexture,
  railTexture,
  readoutPanelTexture,
  tankFloorTexture,
  titlebarTexture,
  type CellState,
} from "./textures";

/**
 * The whole cabinet is drawn on one fixed 1740x960 canvas, and the React side fit-scales the
 * canvas as a unit (same as every other game). Nothing here is DOM layout, so no screen size,
 * font fallback or browser zoom can push one panel into another.
 */
export const CANVAS_WIDTH = 1740;
export const CANVAS_HEIGHT = 960;

const FONT = "Arial, Helvetica, sans-serif";

// ---------- Layout (canvas px) ----------

const TITLE = { x: 10, y: 10, w: 1400, h: 80 };
const FRAME = { x: 10, y: 100, w: 1120, h: 850 };

const COLS = 10;
const CELL_W = 90;
const CELL_H = 85;
const CELL_GAP = 2;
const GRID_X = FRAME.x + (FRAME.w - (COLS * CELL_W + (COLS - 1) * CELL_GAP)) / 2;
const TOP_GRID_Y = FRAME.y + 24;
/** Laid out for the standard 80-ball pool: 4 rows per half. */
const ROWS_PER_HALF = 4;
const BANNER = { x: FRAME.x + 16, y: TOP_GRID_Y + ROWS_PER_HALF * CELL_H + 14, w: FRAME.w - 32, h: 94 };
const BOTTOM_GRID_Y = BANNER.y + BANNER.h + 14;

/** Ball tank, between the board frame and the cabinet's right edge. */
const TANK_CX = (FRAME.x + FRAME.w + TITLE.x + TITLE.w) / 2;
const FLOOR = { w: 200, h: 45, y: 902 };
const BALL = 74;
const BALL_PITCH = 80;
const BALL_COLS = 2;
/** Balls roll in along the titlebar's center line before dropping into the tank. */
const FLIGHT_Y = TITLE.y + TITLE.h / 2;
const FLIGHT_MS = 1000;
/** Flight phases, as fractions of FLIGHT_MS: roll in along the plaque, drop into the slot under
 * gravity, then one small bounce. The ball never rotates, so its number stays upright. */
const ROLL_START = 0.06;
const ROLL_END = 0.48;
const DROP_END = 0.72;
/** Height of the single bounce after the ball lands, in px. */
const BOUNCE_HEIGHT = Math.round(BALL * 0.6);
/** The Bonus Ball (the last ball of a full draw) takes a longer path: it rolls in, drops onto its
 * own number on the board (lighting that square), then bounces in an arc over to the tank.
 * Phases are fractions of BONUS_FLIGHT_MS. */
export const BONUS_FLIGHT_MS = 1900;
const BONUS_ROLL_START = 0.04;
const BONUS_ROLL_END = 0.28;
const BONUS_CELL_HIT = 0.42;
const BONUS_TANK_HIT = 0.8;
/** How high the arc from the board to the tank rises above the higher of its two ends, in px. */
const BONUS_ARC_HEIGHT = 200;
/** Clearing the tank for a new round: the old balls drop out through the floor and fade away —
 * the bottom row goes first, each row above DROP_OUT_ROW_DELAY_MS later. */
const DROP_OUT_MS = 650;
const DROP_OUT_ROW_DELAY_MS = 45;
const rollEase = cubicBezier(0.32, 0.6, 0.35, 1);

const RAIL = { x: 1430, y: 10, w: 300, h: 940 };
const RAIL_IN = { x: RAIL.x + 12, w: RAIL.w - 24 };
const HALF_BTN_W = (RAIL_IN.w - 6) / 2;
const RAIL_LEFT_CX = RAIL_IN.x + HALF_BTN_W / 2;
const RAIL_RIGHT_CX = RAIL_IN.x + RAIL_IN.w - HALF_BTN_W / 2;
const BTN_H = 75;
const STACK = { y: 105, h: 150, rowH: 50 };
const INFO = { y: 429, h: 426 };
const PAY_ROW_H = 32;

// ---------- Text styles ----------

const shadow = (color: string, dx: number, dy: number, alpha = 1, blur = 0) => ({
  color,
  alpha,
  blur,
  distance: Math.hypot(dx, dy),
  angle: Math.atan2(dy, dx),
});

const CELL_TEXT: Record<CellState, TextStyleOptions> = {
  idle: { fontFamily: FONT, fontSize: 42, fontWeight: "700", fill: "#ffffff", dropShadow: shadow("#000200", -4, 5, 0.3) },
  picked: { fontFamily: FONT, fontSize: 42, fontWeight: "700", fill: "#e60000", dropShadow: shadow("#8b0000", -4, 3, 0.35) },
  miss: { fontFamily: FONT, fontSize: 42, fontWeight: "700", fill: "#cbd5e1", dropShadow: shadow("#000200", -4, 5, 0.3) },
  hit: { fontFamily: FONT, fontSize: 42, fontWeight: "700", fill: "#ffe066", dropShadow: shadow("#000200", -4, 5, 0.3) },
};
const BALL_TEXT: TextStyleOptions = {
  fontFamily: FONT,
  fontSize: 50,
  fontWeight: "700",
  fill: "#16233d",
  stroke: { color: "#9d7f0f", width: 2 },
};
const BALL_HIT_TEXT: TextStyleOptions = { ...BALL_TEXT, fill: "#000000" };
const BTN_TEXT: TextStyleOptions = {
  fontFamily: FONT,
  fontSize: 30,
  fontWeight: "700",
  fill: "#fff500",
  align: "center",
  lineHeight: 30,
  dropShadow: shadow("#8a2100", 2, 2),
};
const BANNER_TEXT: TextStyleOptions = {
  fontFamily: FONT,
  fontSize: 38,
  fontWeight: "700",
  fill: "#ffb454",
  letterSpacing: 0.8,
  dropShadow: shadow("#000000", 0, 1, 0.6, 2),
};
const BANNER_STRONG: TextStyleOptions = { ...BANNER_TEXT, fontWeight: "900", fill: "#ffe066" };
const BANNER_WON: TextStyleOptions = { ...BANNER_TEXT, fill: "#ffe066", dropShadow: shadow("#ffe066", 0, 0, 0.75, 10) };
/** "GOOD LUCK!" and "WIN: $x" — a single line, so they get most of the banner's height. */
const BANNER_HEADLINE_SIZE = 60;
const BANNER_LUCK: TextStyleOptions = { ...BANNER_STRONG, fontSize: BANNER_HEADLINE_SIZE, letterSpacing: 2 };
const BANNER_WIN: TextStyleOptions = { ...BANNER_WON, fontWeight: "900", fontSize: BANNER_HEADLINE_SIZE, letterSpacing: 2 };
const BANNER_ERROR: TextStyleOptions = { ...BANNER_TEXT, fontSize: 32, fill: "#ff8a8a" };
const STACK_LABEL: TextStyleOptions = { fontFamily: FONT, fontSize: 28, fontWeight: "800", fill: "#ff6b6b", letterSpacing: 1.1 };
const STACK_VALUE: TextStyleOptions = { fontFamily: FONT, fontSize: 25, fontWeight: "700", fill: "#ffe066" };
const PAY_TEXT: TextStyleOptions = { fontFamily: FONT, fontSize: 25, fontWeight: "700", fill: "#ffe066" };
const PAY_ACTIVE_TEXT: TextStyleOptions = { ...PAY_TEXT, fill: "#fff5cf" };
const DIVIDER = { color: 0xcecfcf, alpha: 0.55, width: 1 };

export interface PaytableRowView {
  matches: number;
  payout: number;
  active: boolean;
}

/** Everything the scene draws, pushed from React on every state change. */
export interface SuperKenoBallsView {
  poolSize: number;
  picks: number[];
  /** Drawn numbers revealed so far, in draw order (the last of a full draw is the Bonus Ball). */
  revealed: number[];
  matched: number[];
  spinning: boolean;
  canPlay: boolean;
  balance: number;
  /** True while a win is counting up into CASH — the CASH value pulses meanwhile. */
  creditCounting: boolean;
  lastWin: number;
  bet: number;
  betAtMin: boolean;
  betAtMax: boolean;
  bonusMultiplier: number;
  /** Shown as "WIN: $x" in the banner once a win has finished counting in; 0 shows "GOOD LUCK!". */
  bannerWin: number;
  /** Balls in a full draw — the ball revealed at this index - 1 is the Bonus Ball. 0 when idle. */
  drawCount: number;
  /** True until the first PLAY: the banner explains the Bonus Ball instead of "GOOD LUCK!". */
  showBonusIntro: boolean;
  paytable: PaytableRowView[];
  /** Error / warning shown in the bonus banner in place of the usual text. */
  message: string | null;
}

export interface SuperKenoBallsHandlers {
  onToggle(n: number): void;
  onWipe(): void;
  onQuickPick(): void;
  onBetChange(direction: 1 | -1): void;
  onPlay(): void;
  onExit(): void;
  onHelp(): void;
  /** A drawn ball has just reached its slot in the tank. */
  /** A drawn ball lands — `drawIndex` 0-based in draw order, `isHit` if it matches a pick. */
  onBallLand(drawIndex: number, isHit: boolean): void;
}

const hoverFilter = new ColorMatrixFilter();
hoverFilter.brightness(1.08, false);
const cellHoverFilter = new ColorMatrixFilter();
cellHoverFilter.brightness(1.1, false);
const pressFilter = new ColorMatrixFilter();
pressFilter.brightness(0.9, false);

function centeredText(text: string, style: TextStyleOptions, x = 0, y = 0) {
  const t = new Text({ text, style });
  t.anchor.set(0.5);
  t.position.set(x, y);
  return t;
}

/** Red rail button with hover/press feedback and an enabled state. */
class Button extends Container {
  private readonly face = new Container();
  private enabled = true;
  private hovered = false;
  private pressed = false;

  constructor(texture: Texture, content: Container[], onTap: () => void) {
    super();
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    this.face.addChild(sprite, ...content);
    this.addChild(this.face);
    this.hitArea = new Rectangle(-texture.width / 2, -texture.height / 2, texture.width, texture.height);
    this.eventMode = "static";
    this.cursor = "pointer";
    this.on("pointerover", () => ((this.hovered = true), this.refresh()));
    this.on("pointerout", () => ((this.hovered = false), (this.pressed = false), this.refresh()));
    this.on("pointerdown", () => ((this.pressed = true), this.refresh()));
    this.on("pointerup", () => ((this.pressed = false), this.refresh()));
    this.on("pointerupoutside", () => ((this.pressed = false), this.refresh()));
    this.on("pointertap", () => {
      if (this.enabled) onTap();
    });
  }

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.eventMode = enabled ? "static" : "none";
    if (!enabled) this.hovered = this.pressed = false;
    this.refresh();
  }

  private refresh() {
    this.alpha = this.enabled ? 1 : 0.5;
    this.face.y = this.pressed ? 2 : 0;
    this.filters = this.pressed ? [pressFilter] : this.hovered ? [hoverFilter] : null;
  }
}

/** One square on the board. */
class Cell extends Container {
  state: CellState = "idle";
  private readonly sprite: Sprite;
  private readonly numberText: Text;
  private enabled = true;
  private hovered = false;
  private pressed = false;
  /** While the land-pop animation runs it owns `scale`. */
  animating = false;

  constructor(
    readonly n: number,
    private readonly textures: Record<CellState, Texture>,
    onTap: (n: number) => void
  ) {
    super();
    this.sprite = new Sprite(textures.idle);
    this.sprite.anchor.set(0.5);
    this.numberText = centeredText(String(n), CELL_TEXT.idle);
    this.addChild(this.sprite, this.numberText);
    this.hitArea = new Rectangle(-CELL_W / 2, -CELL_H / 2, CELL_W, CELL_H);
    this.eventMode = "static";
    this.cursor = "pointer";
    this.on("pointerover", () => ((this.hovered = true), this.refresh()));
    this.on("pointerout", () => ((this.hovered = false), (this.pressed = false), this.refresh()));
    this.on("pointerdown", () => ((this.pressed = true), this.refresh()));
    this.on("pointerup", () => ((this.pressed = false), this.refresh()));
    this.on("pointerupoutside", () => ((this.pressed = false), this.refresh()));
    this.on("pointertap", () => {
      if (this.enabled) onTap(this.n);
    });
  }

  get baseScale() {
    return this.state === "hit" ? 1.04 : 1;
  }

  setState(state: CellState) {
    this.state = state;
    this.sprite.texture = this.textures[state];
    this.numberText.style = CELL_TEXT[state];
    this.refresh();
  }

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.eventMode = enabled ? "static" : "none";
    if (!enabled) this.hovered = this.pressed = false;
    this.refresh();
  }

  refresh() {
    this.zIndex = this.hovered ? 2 : this.state === "picked" || this.state === "hit" ? 1 : 0;
    this.filters = this.pressed ? [pressFilter] : this.hovered ? [cellHoverFilter] : null;
    if (this.animating) return;
    this.scale.set(this.baseScale * (this.hovered && this.state === "idle" ? 1.08 : 1));
  }
}

interface Ball {
  n: number;
  view: Container;
  sprite: Sprite;
  label: Text;
  hit: boolean;
}

export class SuperKenoBallsScene {
  private alive = true;
  private readonly isAlive = () => this.alive;
  private readonly ownedTextures: Texture[] = [];
  private readonly cellTextures: Record<CellState, Texture>;
  private readonly ballTextures: { plain: Texture; hit: Texture };

  private readonly board = new Container({ sortableChildren: true });
  private readonly cells = new Map<number, Cell>();
  private boardPoolSize = 0;

  private readonly bannerContent = new Container();
  private bannerKey = "";

  private readonly ballLayer = new Container();
  /** The Bonus Ball's number while that ball is still on its way to it: its square keeps its old
   * look until the ball lands on it. */
  private heldCell: number | null = null;
  private lastView: SuperKenoBallsView | null = null;
  private balls: Ball[] = [];

  private readonly payRows = new Container();
  private paytableKey = "";

  private readonly cashValue: Text;
  private readonly cashPulse: ReturnType<typeof createValuePulse>;
  private readonly betValue: Text;
  private readonly winsValue: Text;
  private readonly picksValue: Text;

  private readonly wipeBtn: Button;
  private readonly betUpBtn: Button;
  private readonly quickBtn: Button;
  private readonly betDownBtn: Button;
  private readonly playBtn: Button;
  private readonly playCaption: Text;

  static async create(app: Application, handlers: () => SuperKenoBallsHandlers): Promise<SuperKenoBallsScene> {
    return new SuperKenoBallsScene(app, handlers);
  }

  private constructor(
    private readonly app: Application,
    private readonly handlers: () => SuperKenoBallsHandlers
  ) {
    const own = (t: Texture) => (this.ownedTextures.push(t), t);
    this.cellTextures = {
      idle: own(cellTexture("idle", CELL_W, CELL_H)),
      picked: own(cellTexture("picked", CELL_W, CELL_H)),
      hit: own(cellTexture("hit", CELL_W, CELL_H)),
      miss: own(cellTexture("miss", CELL_W, CELL_H)),
    };
    this.ballTextures = { plain: own(ballTexture(BALL, false)), hit: own(ballTexture(BALL, true)) };

    fixPointerMappingWhenRotated(app, CANVAS_WIDTH, CANVAS_HEIGHT);

    const stage = app.stage;
    const at = (tex: Texture, box: { x: number; y: number; w: number; h: number }) => {
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      s.position.set(box.x + box.w / 2, box.y + box.h / 2);
      return s;
    };
    stage.addChild(new Sprite(own(backgroundTexture(CANVAS_WIDTH, CANVAS_HEIGHT))));

    // ---- Cabinet: title plaque, board frame, bonus banner, tank floor ----
    stage.addChild(
      at(own(titlebarTexture(TITLE.w, TITLE.h)), TITLE),
      centeredText(
        "SUPER KENO BALLS",
        {
          fontFamily: 'Georgia, "Times New Roman", serif',
          fontSize: 42,
          fontWeight: "900",
          fill: "#ffffff",
          letterSpacing: 1,
          dropShadow: shadow("#000000", 2, 2),
        },
        TITLE.x + TITLE.w / 2,
        TITLE.y + TITLE.h / 2
      ),
      at(own(boardFrameTexture(FRAME.w, FRAME.h)), FRAME),
      at(own(bonusBannerTexture(BANNER.w, BANNER.h)), BANNER),
      this.bannerContent,
      this.board,
      at(own(tankFloorTexture(FLOOR.w, FLOOR.h)), { x: TANK_CX - FLOOR.w / 2, y: FLOOR.y, w: FLOOR.w, h: FLOOR.h })
    );
    this.bannerContent.position.set(BANNER.x + BANNER.w / 2, BANNER.y + BANNER.h / 2);

    // ---- Right rail ----
    stage.addChild(at(own(railTexture(RAIL.w, RAIL.h)), RAIL));
    const halfTex = own(railButtonTexture(HALF_BTN_W, BTN_H));
    const button = (lines: string, cx: number, top: number, onTap: () => void, arrows?: string) => {
      const content: Container[] = arrows
        ? [centeredText(arrows, { ...BTN_TEXT, fontSize: 14, letterSpacing: 1 }, 0, -14), centeredText(lines, BTN_TEXT, 0, 12)]
        : [centeredText(lines, BTN_TEXT)];
      const b = new Button(halfTex, content, onTap);
      b.position.set(cx, top + BTN_H / 2);
      stage.addChild(b);
      return b;
    };
    button("HELP", RAIL_LEFT_CX, 22, () => this.handlers().onHelp());
    button("EXIT", RAIL_RIGHT_CX, 22, () => this.handlers().onExit());

    // CASH / BET / WINS readouts.
    stage.addChild(at(own(readoutPanelTexture(RAIL_IN.w, STACK.h)), { x: RAIL_IN.x, y: STACK.y, w: RAIL_IN.w, h: STACK.h }));
    const readout = (label: string, centerY: number, labelColor?: string) => {
      const l = new Text({ text: label, style: labelColor ? { ...STACK_LABEL, fill: labelColor } : STACK_LABEL });
      l.anchor.set(0, 0.5);
      l.position.set(RAIL_IN.x + 10, centerY);
      const v = new Text({ text: "", style: STACK_VALUE });
      v.anchor.set(1, 0.5);
      v.position.set(RAIL_IN.x + RAIL_IN.w - 10, centerY + 2);
      stage.addChild(l, v);
      return v;
    };
    const dividers = new Graphics();
    for (let i = 0; i < 3; i++) {
      const y = STACK.y + (i + 1) * STACK.rowH - 1;
      if (i < 2) dividers.moveTo(RAIL_IN.x + 10, y).lineTo(RAIL_IN.x + RAIL_IN.w - 10, y);
    }
    this.cashValue = readout("CASH", STACK.y + STACK.rowH / 2);
    this.cashPulse = createValuePulse(this.app, this.cashValue, 0xffe066);
    this.betValue = readout("BET", STACK.y + STACK.rowH * 1.5, "#67e8f9");
    this.winsValue = readout("WINS", STACK.y + STACK.rowH * 2.5);

    this.wipeBtn = button("WIPE\nCARD", RAIL_LEFT_CX, 263, () => this.handlers().onWipe());
    this.betUpBtn = button("BET", RAIL_RIGHT_CX, 263, () => this.handlers().onBetChange(1), "▲▲");
    this.quickBtn = button("QUIK\nPICK", RAIL_LEFT_CX, 346, () => this.handlers().onQuickPick());
    this.betDownBtn = button("BET", RAIL_RIGHT_CX, 346, () => this.handlers().onBetChange(-1), "▼▼");

    // PICKS + live HITS/PAYS table.
    stage.addChild(at(own(readoutPanelTexture(RAIL_IN.w, INFO.h)), { x: RAIL_IN.x, y: INFO.y, w: RAIL_IN.w, h: INFO.h }));
    this.picksValue = readout("PICKS", INFO.y + 27);
    dividers.moveTo(RAIL_IN.x + 10, INFO.y + 53).lineTo(RAIL_IN.x + RAIL_IN.w - 10, INFO.y + 53);
    const headerY = INFO.y + 76;
    const hits = new Text({ text: "HITS", style: { ...PAY_TEXT, fontSize: 20 } });
    hits.anchor.set(0, 0.5);
    hits.position.set(RAIL_IN.x + 10, headerY);
    const pays = new Text({ text: "PAYS", style: { ...PAY_TEXT, fontSize: 20 } });
    pays.anchor.set(1, 0.5);
    pays.position.set(RAIL_IN.x + RAIL_IN.w - 10, headerY);
    dividers.moveTo(RAIL_IN.x + 10, headerY + 16).lineTo(RAIL_IN.x + RAIL_IN.w - 10, headerY + 16);
    dividers.stroke(DIVIDER);
    stage.addChild(dividers, hits, pays, this.payRows);

    const playTex = own(railButtonTexture(RAIL_IN.w, BTN_H));
    this.playCaption = centeredText("PLAY GAME", BTN_TEXT);
    this.playBtn = new Button(playTex, [this.playCaption], () => this.handlers().onPlay());
    this.playBtn.position.set(RAIL_IN.x + RAIL_IN.w / 2, RAIL.y + RAIL.h - 12 - BTN_H / 2);
    stage.addChild(this.playBtn);

    // Drawn balls fly over everything in the cabinet.
    stage.addChild(this.ballLayer);
  }

  private buildBoard(poolSize: number) {
    this.board.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.cells.clear();
    const half = poolSize / 2;
    for (let n = 1; n <= poolSize; n++) {
      const inBottom = n > half;
      const i = inBottom ? n - half - 1 : n - 1;
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const cell = new Cell(n, this.cellTextures, (picked) => this.handlers().onToggle(picked));
      cell.position.set(
        GRID_X + col * (CELL_W + CELL_GAP) + CELL_W / 2,
        (inBottom ? BOTTOM_GRID_Y : TOP_GRID_Y) + row * CELL_H + CELL_H / 2
      );
      this.board.addChild(cell);
      this.cells.set(n, cell);
    }
    this.boardPoolSize = poolSize;
  }

  render(view: SuperKenoBallsView) {
    if (!this.alive) return;
    if (view.poolSize !== this.boardPoolSize) this.buildBoard(view.poolSize);

    this.lastView = view;
    const matched = new Set(view.matched);

    // A Bonus Ball about to be launched: hold its square until the ball lands on it.
    const bonusIndex = view.drawCount - 1;
    if (view.drawCount > 0 && view.revealed.length === view.drawCount && this.balls.length === bonusIndex) {
      this.heldCell = view.revealed[bonusIndex];
    } else if (view.revealed.length < view.drawCount || view.drawCount === 0) {
      this.heldCell = null;
    }

    // ---- Board ----
    for (const cell of this.cells.values()) {
      if (cell.n !== this.heldCell) this.syncCell(cell, view);
      cell.setEnabled(!view.spinning);
    }

    // ---- Draw ----
    this.syncBalls(view.revealed, matched);
    this.syncBanner(view);

    // ---- Rail ----
    this.cashValue.text = view.balance.toFixed(2);
    this.cashPulse.setActive(view.creditCounting);
    this.betValue.text = view.bet.toFixed(2);
    this.winsValue.text = view.lastWin.toFixed(2);
    this.picksValue.text = String(view.picks.length);
    this.syncPaytable(view.paytable);

    this.wipeBtn.setEnabled(!view.spinning);
    this.quickBtn.setEnabled(!view.spinning);
    this.betUpBtn.setEnabled(!view.spinning && !view.betAtMax);
    this.betDownBtn.setEnabled(!view.spinning && !view.betAtMin);
    this.playBtn.setEnabled(view.canPlay);
    this.playCaption.text = view.spinning ? "..." : "PLAY GAME";
  }

  private syncBanner(view: SuperKenoBallsView) {
    const key = view.message
      ? `err:${view.message}`
      : view.bannerWin > 0
        ? `win:${view.bannerWin}`
        : view.showBonusIntro
          ? `intro:${view.bonusMultiplier}`
          : "luck";
    if (key === this.bannerKey) return;
    this.bannerKey = key;
    this.bannerContent.removeChildren().forEach((c) => c.destroy());

    if (view.message) {
      this.bannerContent.addChild(centeredText(view.message, { ...BANNER_ERROR, wordWrap: true, wordWrapWidth: BANNER.w - 40, align: "center" }));
    } else if (view.bannerWin > 0) {
      this.bannerContent.addChild(centeredText(`WIN: $${view.bannerWin.toFixed(2)}`, BANNER_WIN));
    } else if (view.showBonusIntro) {
      // "LAST BALL IS THE **BONUS BALL**" / "PAYS 4X ON HIT"
      const a = new Text({ text: "LAST BALL IS THE ", style: BANNER_TEXT });
      const b = new Text({ text: "BONUS BALL", style: BANNER_STRONG });
      const lineW = a.width + b.width;
      a.anchor.set(0, 0.5);
      b.anchor.set(0, 0.5);
      a.position.set(-lineW / 2, -19);
      b.position.set(-lineW / 2 + a.width, -19);
      this.bannerContent.addChild(a, b, centeredText(`PAYS ${view.bonusMultiplier}X ON HIT`, BANNER_TEXT, 0, 19));
    } else {
      this.bannerContent.addChild(centeredText("GOOD LUCK!", BANNER_LUCK));
    }
  }

  private syncCell(cell: Cell, view: SuperKenoBallsView) {
    const next: CellState = view.revealed.includes(cell.n)
      ? view.matched.includes(cell.n)
        ? "hit"
        : "miss"
      : view.picks.includes(cell.n)
        ? "picked"
        : "idle";
    if (next !== cell.state) {
      const lands = next === "hit" || next === "miss";
      cell.setState(next);
      if (lands) void this.popCell(cell, next === "hit" ? 400 : 350);
    }
  }

  /** The "land" pop when a drawn number reaches its square: 0.4 -> 1.15 -> 1. */
  private async popCell(cell: Cell, durationMs: number) {
    cell.animating = true;
    await tween(
      this.app.ticker,
      durationMs,
      (t) => {
        if (cell.destroyed) return;
        cell.scale.set(cell.baseScale * keyframes([[0, 0.4], [0.6, 1.15], [1, 1]], t));
        cell.alpha = keyframes([[0, 0.4], [0.6, 1], [1, 1]], t);
      },
      undefined,
      this.isAlive
    );
    if (cell.destroyed) return;
    cell.animating = false;
    cell.refresh();
  }

  private syncBalls(revealed: number[], matched: Set<number>) {
    // A new round (or a wiped card) empties the tank.
    const stillValid = this.balls.length <= revealed.length && this.balls.every((b, i) => b.n === revealed[i]);
    if (!stillValid) void this.clearBalls();

    for (let i = this.balls.length; i < revealed.length; i++) {
      const n = revealed[i];
      const hit = matched.has(n);
      const view = new Container();
      const sprite = new Sprite(hit ? this.ballTextures.hit : this.ballTextures.plain);
      sprite.anchor.set(0.5);
      const label = centeredText(String(n), hit ? BALL_HIT_TEXT : BALL_TEXT);
      view.addChild(sprite, label);
      const slot = ballSlot(i);
      view.position.set(slot.x, slot.y);
      this.ballLayer.addChild(view);
      this.balls.push({ n, view, sprite, label, hit });
      const cell = this.cells.get(n);
      if (n === this.heldCell && cell) void this.flyBonusBall(view, cell, slot, i, hit);
      else void this.flyBall(view, slot, i, hit);
    }

    for (const ball of this.balls) {
      const hit = matched.has(ball.n);
      if (hit !== ball.hit) {
        ball.hit = hit;
        ball.sprite.texture = hit ? this.ballTextures.hit : this.ballTextures.plain;
        ball.label.style = hit ? BALL_HIT_TEXT : BALL_TEXT;
      }
    }
  }

  /**
   * One continuous flight: the ball slides in from the left along the title plaque until it's
   * directly above its own column, drops straight into its slot (accelerating, like gravity), then
   * bounces once and settles. No rotation — the number stays upright the whole way.
   */
  private async flyBall(ball: Container, slot: { x: number; y: number }, drawIndex: number, isHit: boolean) {
    const startX = TITLE.x - BALL / 2;
    let landed = false;
    await tween(
      this.app.ticker,
      FLIGHT_MS,
      (t) => {
        if (ball.destroyed) return;
        if (!landed && t >= DROP_END) {
          landed = true;
          this.handlers().onBallLand(drawIndex, isHit);
        }

        let x = slot.x;
        let y = slot.y;
        if (t < ROLL_START) {
          x = startX;
          y = FLIGHT_Y;
        } else if (t < ROLL_END) {
          x = startX + (slot.x - startX) * rollEase((t - ROLL_START) / (ROLL_END - ROLL_START));
          y = FLIGHT_Y;
        } else if (t < DROP_END) {
          const u = (t - ROLL_END) / (DROP_END - ROLL_END);
          y = FLIGHT_Y + (slot.y - FLIGHT_Y) * u * u;
        } else {
          // One bounce: a parabola up to BOUNCE_HEIGHT and back down onto the slot.
          const u = (t - DROP_END) / (1 - DROP_END);
          y = slot.y - BOUNCE_HEIGHT * 4 * u * (1 - u);
        }
        ball.position.set(x, y);
        ball.angle = 0;
        // Small pop on impact.
        ball.scale.set(
          keyframes([[0, 0.6], [ROLL_START, 1], [DROP_END, 1], [DROP_END + 0.03, 1.08], [DROP_END + 0.08, 1], [1, 1]], t)
        );
        ball.alpha = keyframes([[0, 0], [ROLL_START, 1], [1, 1]], t);
      },
      undefined,
      this.isAlive
    );
    if (!ball.destroyed) ball.scale.set(1);
  }

  /**
   * The Bonus Ball's flight: rolls in along the plaque to above its own number, drops onto that
   * square (which lights up as it lands), bounces in an arc over the board into its slot in the
   * tank, then settles with one small bounce. No rotation, like every other ball.
   */
  private async flyBonusBall(ball: Container, cell: Cell, slot: { x: number; y: number }, drawIndex: number, isHit: boolean) {
    const startX = TITLE.x - BALL / 2;
    const target = this.ballLayer.toLocal(cell.getGlobalPosition());
    const arcTop = Math.min(target.y, slot.y) - BONUS_ARC_HEIGHT;
    let hitCell = false;
    let hitTank = false;
    await tween(
      this.app.ticker,
      BONUS_FLIGHT_MS,
      (t) => {
        if (ball.destroyed) return;
        if (!hitCell && t >= BONUS_CELL_HIT) {
          hitCell = true;
          this.handlers().onBallLand(drawIndex, isHit);
          this.releaseHeldCell(cell);
        }
        if (!hitTank && t >= BONUS_TANK_HIT) {
          hitTank = true;
          this.handlers().onBallLand(drawIndex, isHit);
        }

        let x = slot.x;
        let y = slot.y;
        if (t < BONUS_ROLL_START) {
          x = startX;
          y = FLIGHT_Y;
        } else if (t < BONUS_ROLL_END) {
          x = startX + (target.x - startX) * rollEase((t - BONUS_ROLL_START) / (BONUS_ROLL_END - BONUS_ROLL_START));
          y = FLIGHT_Y;
        } else if (t < BONUS_CELL_HIT) {
          const u = (t - BONUS_ROLL_END) / (BONUS_CELL_HIT - BONUS_ROLL_END);
          x = target.x;
          y = FLIGHT_Y + (target.y - FLIGHT_Y) * u * u;
        } else if (t < BONUS_TANK_HIT) {
          // Arc from the square to the slot: x moves steadily, y follows a parabola through arcTop.
          const u = (t - BONUS_CELL_HIT) / (BONUS_TANK_HIT - BONUS_CELL_HIT);
          x = target.x + (slot.x - target.x) * u;
          y = quadThrough(target.y, arcTop, slot.y, u);
        } else {
          const u = (t - BONUS_TANK_HIT) / (1 - BONUS_TANK_HIT);
          y = slot.y - BOUNCE_HEIGHT * 0.6 * 4 * u * (1 - u);
        }
        ball.position.set(x, y);
        ball.angle = 0;
        ball.scale.set(
          keyframes(
            [[0, 0.6], [BONUS_ROLL_START, 1], [BONUS_CELL_HIT, 1], [BONUS_CELL_HIT + 0.02, 1.12], [BONUS_CELL_HIT + 0.06, 1],
             [BONUS_TANK_HIT, 1], [BONUS_TANK_HIT + 0.02, 1.08], [BONUS_TANK_HIT + 0.06, 1], [1, 1]],
            t
          )
        );
        ball.alpha = keyframes([[0, 0], [BONUS_ROLL_START, 1], [1, 1]], t);
      },
      undefined,
      this.isAlive
    );
    // In case the flight was cut short, never leave the square held.
    this.releaseHeldCell(cell);
    if (!ball.destroyed) ball.scale.set(1);
  }

  /** The Bonus Ball has reached its square: it now shows (and pops) its real hit/miss state. */
  private releaseHeldCell(cell: Cell) {
    if (this.heldCell !== cell.n) return;
    this.heldCell = null;
    if (this.lastView && !cell.destroyed) this.syncCell(cell, this.lastView);
  }

  /** Empties the tank: every ball drops down out of it and fades, instead of vanishing on the
   * spot. Resolves once the last one is gone (at once if the tank is already empty), so a new
   * draw can wait for it before its balls start coming in. */
  clearBalls(): Promise<void> {
    const drops = this.balls.map((b, i) => this.dropOutBall(b.view, Math.floor(i / BALL_COLS)));
    this.balls = [];
    return Promise.all(drops).then(() => undefined);
  }

  /** Drops a ball straight down (accelerating) out through the tank floor while it fades out,
   * then destroys it. `row` 0 is the bottom row, which goes first. */
  private async dropOutBall(ball: Container, row: number) {
    const delayFrac = (row * DROP_OUT_ROW_DELAY_MS) / (DROP_OUT_MS + row * DROP_OUT_ROW_DELAY_MS);
    const startY = ball.y;
    const endY = CANVAS_HEIGHT + BALL;
    await tween(
      this.app.ticker,
      DROP_OUT_MS + row * DROP_OUT_ROW_DELAY_MS,
      (t) => {
        if (ball.destroyed) return;
        const u = Math.max(0, (t - delayFrac) / (1 - delayFrac));
        ball.y = startY + (endY - startY) * u * u;
        ball.alpha = u < 0.4 ? 1 : 1 - (u - 0.4) / 0.6;
      },
      undefined,
      this.isAlive
    );
    if (!ball.destroyed) ball.destroy({ children: true });
  }

  private syncPaytable(rows: PaytableRowView[]) {
    const key = JSON.stringify(rows);
    if (key === this.paytableKey) return;
    this.paytableKey = key;
    this.payRows.removeChildren().forEach((c) => c.destroy({ children: true }));

    const top = INFO.y + 104;
    if (rows.length === 0) {
      const hint = new Text({ text: "Pick numbers to see payouts", style: { fontFamily: FONT, fontSize: 14, fill: "#6b6f9c" } });
      hint.position.set(RAIL_IN.x + 10, top);
      this.payRows.addChild(hint);
      return;
    }

    rows.forEach((row, i) => {
      const cy = top + i * (PAY_ROW_H + 2) + PAY_ROW_H / 2;
      if (row.active) {
        this.payRows.addChild(
          new Graphics()
            .roundRect(RAIL_IN.x + 8, cy - PAY_ROW_H / 2, RAIL_IN.w - 16, PAY_ROW_H, 4)
            .fill({ color: 0xffe066, alpha: 0.18 })
        );
      }
      const style = row.active ? PAY_ACTIVE_TEXT : PAY_TEXT;
      const hits = new Text({ text: String(row.matches), style });
      hits.anchor.set(0, 0.5);
      hits.position.set(RAIL_IN.x + 12, cy);
      const pays = new Text({ text: row.payout.toLocaleString(), style });
      pays.anchor.set(1, 0.5);
      pays.position.set(RAIL_IN.x + RAIL_IN.w - 12, cy);
      this.payRows.addChild(hits, pays);
    });
  }

  destroy() {
    this.alive = false;
    this.cashPulse.destroy();
    for (const t of this.ownedTextures) t.destroy(true);
  }
}

/** Slot for the i-th drawn ball: 2 per row, piling up from the tank floor. */
/** A parabola through (0, a), its peak `top` (lowest y), and (1, b) — used for the Bonus Ball's
 * arc from the board to the tank. `top` must be above both ends (smaller y). */
function quadThrough(a: number, top: number, b: number, u: number): number {
  // Peak position p where the curve turns, from the two drops (top -> a) and (top -> b).
  const da = Math.sqrt(Math.max(0, a - top));
  const db = Math.sqrt(Math.max(0, b - top));
  const p = da + db === 0 ? 0.5 : da / (da + db);
  const k = p === 0 ? b - top : (a - top) / (p * p);
  return top + k * (u - p) * (u - p);
}

function ballSlot(i: number) {
  // Each row fills right-to-left, so with the even 20-ball draw the last ball (the Bonus Ball)
  // lands on the LEFT at the top of the stack.
  const col = BALL_COLS - 1 - (i % BALL_COLS);
  const row = Math.floor(i / BALL_COLS);
  return {
    x: TANK_CX + (col - (BALL_COLS - 1) / 2) * BALL_PITCH,
    y: FLOOR.y - 4 - BALL / 2 - row * BALL_PITCH,
  };
}
