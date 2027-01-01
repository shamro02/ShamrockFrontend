import { Container, Rectangle, Sprite, Texture } from 'pixi.js';

/** reel_frame.webp, in the pixels it was drawn in (the file is smaller: files.ts): the clear opening, and the outer edge without the soft glow. */
const OPENING = { x0: 540, y0: 278, x1: 2180, y1: 1265 };
const OUTER = { x0: 318, y0: 41, x1: 2405, y1: 1372 };
/** The arch on top; the title sits on it when the screen is wide. */
const ARCH = { x0: 992, x1: 1730, bottom: 212 };
/** The middle of the foot, where the message is written. */
const FOOT = 1322;
/** The middle of the outermost blue line, clockwise from the top left. */
const EDGE = [[347, 200], [540, 206], [1360, 232], [2180, 206], [2373, 200], [2373, 1341], [2180, 1335], [1360, 1310], [540, 1335], [347, 1341]] as const;

/** Drawn this much over the window, so no gap shows between them. */
const OVERLAP = 2;

/** The blue frame, fitted around the reel window. Its sides can be narrower than drawn, to leave the reels more room. */
export class ReelFrame {
  readonly view = new Container();
  private readonly parts: { sprite: Sprite; x0: number; x1: number }[];
  private readonly picture: Texture;
  private window = { x: 0, y: 0, width: 1, height: 1 };
  private sides = 1;

  constructor(picture: Texture) {
    this.picture = picture;
    const cuts = [0, OPENING.x0, OPENING.x1, picture.width];
    this.parts = [0, 1, 2].map((i) => {
      const x0 = cuts[i];
      const x1 = cuts[i + 1];
      const sprite = new Sprite(new Texture({ source: picture.source, frame: new Rectangle(x0, 0, x1 - x0, picture.height) }));
      this.view.addChild(sprite);
      return { sprite, x0, x1 };
    });
  }

  /** How wide the whole frame gets around a window of this size. */
  static outerWidth(windowW: number, windowH: number, sides: number): number {
    const k = (windowH / (OPENING.y1 - OPENING.y0)) * sides;
    return windowW + (OPENING.x0 - OUTER.x0 + OUTER.x1 - OPENING.x1) * k;
  }

  static outerHeight(windowH: number): number {
    return (windowH * (OUTER.y1 - OUTER.y0)) / (OPENING.y1 - OPENING.y0);
  }

  /** `sides`: width of the left and right parts, 1 as drawn. */
  fit(x: number, y: number, width: number, height: number, sides: number): void {
    this.window = { x: x + OVERLAP, y: y + OVERLAP, width: width - OVERLAP * 2, height: height - OVERLAP * 2 };
    this.sides = sides;
    const top = this.mapY(0);
    for (const { sprite, x0, x1 } of this.parts) {
      sprite.position.set(this.mapX(x0), top);
      sprite.setSize(this.mapX(x1) - this.mapX(x0), this.mapY(this.picture.height) - top);
    }
  }

  get outer() {
    return { x0: this.mapX(OUTER.x0), y0: this.mapY(OUTER.y0), x1: this.mapX(OUTER.x1), y1: this.mapY(OUTER.y1) };
  }

  get arch() {
    return { x0: this.mapX(ARCH.x0), x1: this.mapX(ARCH.x1), bottom: this.mapY(ARCH.bottom) };
  }

  get foot() {
    return this.mapY(FOOT);
  }

  get edge() {
    return EDGE.map(([x, y]) => ({ x: this.mapX(x), y: this.mapY(y) }));
  }

  private mapY(y: number): number {
    return this.window.y + ((y - OPENING.y0) * this.window.height) / (OPENING.y1 - OPENING.y0);
  }

  private mapX(x: number): number {
    const side = (this.window.height / (OPENING.y1 - OPENING.y0)) * this.sides;
    if (x < OPENING.x0) return this.window.x - (OPENING.x0 - x) * side;
    if (x > OPENING.x1) return this.window.x + this.window.width + (x - OPENING.x1) * side;
    return this.window.x + ((x - OPENING.x0) * this.window.width) / (OPENING.x1 - OPENING.x0);
  }
}
