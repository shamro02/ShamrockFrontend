import { Container, Graphics } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { TEXT } from '../config/theme.js';
import { bakedSprite, centeredSprite, makeText } from '../utils/display.js';
import { money } from '../utils/money.js';
import { approach } from '../utils/tween.js';

const FADE_MS = 220;
const POP_MS = 480;
const COUNT_MS = 900;
const SHOW_MS = 3800;
const SPARKS = 22;
const TEXT_MARGIN = 34;

const easeOutBack = (p) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;
const easeOut = (p) => 1 - (1 - p) ** 3;

/**
 * Win celebration over the number board: the panel pops in, the amount counts up to
 * exactly what the round paid, and gold sparks fly. It closes by itself, or at once
 * through hide(). It ignores pointer events, so the board stays usable underneath.
 */
export class WinBanner extends Container {
  constructor(textures) {
    super();
    this.eventMode = 'none';
    this.visible = false;
    const { x, y, panel } = LAYOUT.win;
    const g = LAYOUT.gridPanel;

    const shade = new Graphics().roundRect(g.x, g.y, g.w, g.h, g.r).fill({ color: 0x0a0006, alpha: 0.62 });
    this.rays = centeredSprite(textures.win.rays, x, y);
    this.rays.blendMode = 'add';
    this.rays.width = LAYOUT.win.rays;
    this.rays.height = LAYOUT.win.rays;

    this.box = new Container();
    this.box.position.set(x, y);
    this.title = makeText('CONGRATULATIONS!', TEXT.winTitle);
    this.title.y = -panel.h * 0.23;
    this.amountText = makeText('', TEXT.winAmount);
    this.amountText.y = panel.h * 0.15;
    this.box.addChild(bakedSprite(textures.win.panel, -panel.w / 2, -panel.h / 2), this.title, this.amountText);

    this.sparks = Array.from({ length: SPARKS }, (_, i) => {
      const s = centeredSprite(textures.fx.sparkle, 0, 0);
      s.blendMode = 'add';
      s.tint = [0xffd24a, 0xfff3c4, 0xff9a30][i % 3];
      return s;
    });
    this.addChild(shade, this.rays, this.box, ...this.sparks);
    this.maxText = panel.w - TEXT_MARGIN * 2;
    this.level = 0;
    this.open = false;
    this.time = 0;
    this.amount = 0;
  }

  /** @param amount what the round paid, as credited to the player */
  show(amount) {
    this.amount = amount;
    this.time = 0;
    this.open = true;
    // size the text for the final amount, so it does not change while counting
    this.amountText.scale.set(1);
    this.amountText.text = `YOU WON ${money(amount)}`;
    this.fit = Math.min(1, this.maxText / this.amountText.width);
    this.sparks.forEach((s) => this.launchSpark(s, Math.random() * 500));
  }

  hide() {
    this.open = false;
  }

  launchSpark(s, delay) {
    const angle = Math.random() * Math.PI * 2;
    s.age = -delay;
    s.life = 700 + Math.random() * 700;
    s.dx = Math.cos(angle);
    s.dy = Math.sin(angle);
    s.reach = 60 + Math.random() * 90;
    s.size = 0.35 + Math.random() * 0.55;
  }

  tick(deltaMS) {
    if (this.open && this.time > SHOW_MS) this.open = false;
    this.level = approach(this.level, this.open ? 1 : 0, deltaMS / FADE_MS);
    this.visible = this.level > 0;
    if (!this.visible) return;
    this.alpha = this.level;
    this.time += deltaMS;
    const t = this.time;

    this.box.scale.set(0.4 + 0.6 * easeOutBack(Math.min(1, t / POP_MS)));
    const counted = Math.min(1, t / COUNT_MS);
    const value = counted < 1 ? Math.floor(this.amount * easeOut(counted) * 100) / 100 : this.amount;
    const text = `YOU WON ${money(value)}`;
    if (this.amountText.text !== text) this.amountText.text = text;
    // a beat when the count arrives, then a gentle pulse
    const beat = counted < 1 ? 0 : Math.max(0, 1 - (t - COUNT_MS) / 260) * 0.14 + 0.02 * Math.sin((t - COUNT_MS) * 0.006);
    this.amountText.scale.set(this.fit * (1 + beat));

    this.rays.rotation = t * 0.0004;
    this.rays.alpha = 0.75 + 0.2 * Math.sin(t * 0.005);

    const { x, y, panel } = LAYOUT.win;
    this.sparks.forEach((s) => {
      s.age += deltaMS;
      const p = Math.max(0, s.age / s.life);
      if (p >= 1) this.launchSpark(s, Math.random() * 300);
      // they start on the panel's outline and fly outwards
      const k = easeOut(Math.min(1, p));
      s.position.set(x + s.dx * (panel.w * 0.46 + s.reach * k * 0.5), y + s.dy * (panel.h * 0.46 + s.reach * k));
      s.alpha = p > 0 && p < 1 ? Math.sin(p * Math.PI) : 0;
      s.scale.set(s.size);
      s.rotation = p;
    });
  }
}
