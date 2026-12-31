import { Container, Graphics, Text, TextStyle } from "pixi.js";

const WIDTH = 330;
const HEIGHT = 150;
const BULBS = 8; // per row
const BLINK_MS = 110;
const POP_MS = 200;
const COUNT_MIN_MS = 1000;
const COUNT_MAX_MS = 2200;
const HOLD_MS = 900;
const FADE_MS = 250;
const TEXT_EVERY_MS = 60; // a new number is a new picture of the text: not on every frame
const COLORS = [0xff2d6f, 0xff7a1a, 0xc23bff];

const TEXT_STYLE = new TextStyle({
  fontFamily: "Arial Black, Arial, sans-serif",
  fontWeight: "900",
  fontSize: 58,
  fill: 0xffe04a,
  stroke: { color: 0x7a2600, width: 9 },
});

/**
 * The sign for a big catch: rows of blinking lights with the win counting up from zero. When the count is
 * done, `onCounted` runs once (the coins). Driven like WinPopup.
 */
export class WinSign extends Container {
  private elapsed = 0;
  private lights = new Graphics();
  private text: Text;
  private countMs: number;
  private blink = -1;
  private textAt = -Infinity;
  private counted = false;

  constructor(x: number, y: number, private amount: number, multiplier: number, private onCounted: () => void) {
    super();
    this.x = x;
    this.y = y;
    this.countMs = Math.min(COUNT_MAX_MS, COUNT_MIN_MS + multiplier * 10);
    this.text = new Text({ text: "0.00", style: TEXT_STYLE });
    this.text.anchor.set(0.5);
    this.addChild(this.lights, this.text);
    this.scale.set(0.3);
  }

  update(deltaMS: number): void {
    this.elapsed += deltaMS;

    const blink = Math.floor(this.elapsed / BLINK_MS);
    if (blink !== this.blink) {
      this.blink = blink;
      this.drawLights();
    }

    if (!this.counted && this.elapsed >= this.countMs) {
      this.counted = true;
      this.show(this.amount);
      this.onCounted();
    } else if (!this.counted && this.elapsed - this.textAt >= TEXT_EVERY_MS) {
      this.textAt = this.elapsed;
      this.show((this.amount * this.elapsed) / this.countMs);
    }

    const pop = Math.min(1, this.elapsed / POP_MS);
    const bump = this.counted ? 0.18 * Math.max(0, 1 - (this.elapsed - this.countMs) / 250) : 0;
    this.scale.set(0.3 + 0.7 * (1 - (1 - pop) * (1 - pop)) + bump);
    this.alpha = Math.min(1, Math.max(0, (this.countMs + HOLD_MS + FADE_MS - this.elapsed) / FADE_MS));
  }

  private show(amount: number): void {
    this.text.text = amount.toFixed(2);
    this.text.scale.set(Math.min(1, (WIDTH - 30) / (this.text.width / this.text.scale.x)));
  }

  private drawLights(): void {
    const color = COLORS[Math.floor(this.blink / 4) % COLORS.length];
    const g = this.lights.clear();
    g.roundRect(-WIDTH / 2 - 12, -HEIGHT / 2 - 12, WIDTH + 24, HEIGHT + 24, 34).fill({ color, alpha: 0.28 });
    g.roundRect(-WIDTH / 2, -HEIGHT / 2, WIDTH, HEIGHT, 24).fill({ color, alpha: 0.8 }).stroke({ color: 0xffd76a, width: 5 });
    for (let i = 0; i < BULBS; i++) {
      const x = -WIDTH / 2 + ((i + 0.5) * WIDTH) / BULBS;
      for (const side of [-1, 1]) {
        const on = (i + this.blink + (side > 0 ? 1 : 0)) % 2 === 0;
        const y = side * (HEIGHT / 2 - 24);
        if (on) g.circle(x, y, 16).fill({ color: 0xffffff, alpha: 0.35 });
        g.circle(x, y, 10).fill(on ? 0xffffff : 0xffb0c8);
      }
    }
  }

  isFinished(): boolean {
    return this.elapsed >= this.countMs + HOLD_MS + FADE_MS;
  }
}
