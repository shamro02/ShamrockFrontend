import { Container } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { TEXT } from '../config/theme.js';
import { centeredSprite, makeText } from '../utils/display.js';
import { money } from '../utils/money.js';
import { approach } from '../utils/tween.js';
import { TIMING } from '../rules.js';

const { wait: WAIT, spin: SPIN, show: SHOW, fade: FADE_OUT_MS } = TIMING.hitWin;
const TEXT_AT = WAIT + SPIN;
const END = TEXT_AT + SHOW;
const PUFFS = 26;
const EMBERS = 18;
const PRIZE_AT = TEXT_AT + 420;
const COUNT_MS = 700;
const PRIZE_MARGIN = 30;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** Progress of a step that starts at `from` and lasts `ms`. */
const step = (t, from, ms) => clamp01((t - from) / ms);
const easeInOut = (p) => p * p * (3 - 2 * p);
const easeOut = (p) => 1 - (1 - p) ** 3;
const easeOutBack = (p) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;
const lerp = (a, b, k) => a + (b - a) * k;

function additive(baked) {
  const s = centeredSprite(baked);
  s.blendMode = 'add';
  return s;
}

/**
 * "HIT WIN X4": the final ball catches fire where it landed in the tube and zooms up to the
 * board as a burning sun (no number), turning 360 degrees, then bursts into the win text
 * and the prize, which counts up to exactly what the round pays.
 * The real ball stays in the tube, and pointer events pass through.
 */
export class HitWin extends Container {
  /**
   * @param onLand called when the sun has reached the board
   * @param onDone called when the animation has played to its end (neither when hidden early)
   */
  constructor(textures, { onLand, onDone } = {}) {
    super();
    this.onLand = onLand;
    this.onDone = onDone;
    const t = textures;
    const { ball, plate, title, win, prize, hexes } = LAYOUT.hitWin;
    this.eventMode = 'none';
    this.visible = false;
    this.open = false;
    this.time = 0;
    this.from = { x: 0, y: 0 };

    // everything that travels from the tube to the centre
    this.ball = new Container();
    this.coronas = [additive(t.hit.corona), additive(t.hit.corona)];
    this.coronas.forEach((s, i) => { s.tint = i ? 0xff8a30 : 0xffc860; });
    this.fire = new Container();
    this.core = centeredSprite(t.hit.core);
    this.coreScale = ball / t.hit.core.w;
    this.core.scale.set(this.coreScale);
    this.hotspots = [[0.02, 0.22, 1.1], [0.36, 0.3, 0.7]].map(([x, y, size]) => {
      const s = additive(t.fx.softGlow);
      s.position.set(x * ball, y * ball);
      s.baseScale = size;
      return s;
    });
    this.fire.addChild(this.core, ...this.hotspots);
    this.puffs = Array.from({ length: PUFFS }, () => additive(t.hit.puff));
    this.ball.addChild(...this.puffs, ...this.coronas, this.fire);

    this.flash = additive(t.hit.flash);
    this.ring = additive(t.fx.ring);

    this.message = new Container();
    this.message.position.set(LAYOUT.hitWin.x, LAYOUT.hitWin.y);
    this.hexes = hexes.map(([x, y, r]) => {
      const s = centeredSprite(t.hit.hex);
      s.home = { x, y, scale: r / (t.hit.hex.w / 2) };
      return s;
    });
    this.plate = centeredSprite(t.hit.plate, plate.x, plate.y);
    this.title = centeredSprite(t.hit.title, title.x, title.y);
    this.win = centeredSprite(t.hit.win, win.x, win.y);
    this.prizeBox = new Container();
    this.prizeBox.position.set(prize.x, prize.y);
    this.prizeText = makeText('', TEXT.hitPrize);
    this.prizeBox.addChild(centeredSprite(t.hit.prize), this.prizeText);
    this.prize = 0;
    this.message.addChild(...this.hexes, this.plate, this.prizeBox, this.title, this.win);

    this.embers = Array.from({ length: EMBERS }, (_, i) => {
      const s = additive(t.fx.sparkle);
      s.tint = [0xffe27a, 0xff9a30, 0xfff3c4][i % 3];
      return s;
    });
    this.addChild(this.ball, this.flash, this.ring, this.message, ...this.embers);
  }

  /** @param from centre of the final ball, resting in the tube  @param prize what the round pays */
  play({ from, prize }) {
    this.prize = prize;
    // sized for the final amount, so it does not change while counting
    this.prizeText.scale.set(1);
    this.prizeText.text = money(prize);
    this.prizeText.scale.set(Math.min(1, (LAYOUT.hitWin.prize.w - PRIZE_MARGIN * 2) / this.prizeText.width));
    this.from = { x: from.x, y: from.y };
    this.time = 0;
    this.open = true;
    this.alpha = 1;
    this.puffs.forEach((s) => this.lightPuff(s, Math.random() * 700));
    this.embers.forEach((s) => this.lightEmber(s, Math.random() * 600));
  }

  hide() {
    this.open = false;
  }

  /** Flames start on the upper part of the rim and drift up and to the right. */
  lightPuff(s, delay) {
    s.age = -delay;
    s.life = 500 + Math.random() * 500;
    s.angle0 = -Math.PI * (0.02 + Math.random() * 0.96);
    s.size = 1 + Math.random() * 1.1;
    s.turn = (Math.random() - 0.5) * 2;
  }

  lightEmber(s, delay) {
    s.age = -delay;
    s.life = 600 + Math.random() * 700;
    s.angle0 = Math.random() * Math.PI * 2;
    s.reach = 40 + Math.random() * 70;
    s.size = 0.2 + Math.random() * 0.35;
  }

  tick(deltaMS) {
    if (!this.open && !this.visible) return;
    const before = this.time;
    this.time += deltaMS;
    const t = this.time;
    if (this.open && before < TEXT_AT && t >= TEXT_AT) this.onLand?.();
    if (t >= END && this.open) {
      this.open = false;
      this.onDone?.();
    }
    if (!this.open) this.alpha = approach(this.alpha, 0, deltaMS / FADE_OUT_MS);
    this.visible = this.alpha > 0;
    if (!this.visible) return;

    const move = easeInOut(step(t, WAIT, SPIN));
    const { x, y } = LAYOUT.hitWin;
    this.drawBall(t, move, lerp(this.from.x, x, move), lerp(this.from.y, y, move));
    this.drawMessage(t);
    this.drawEmbers(deltaMS, t, move);
    this.drawPuffs(deltaMS, t);
  }

  drawBall(t, move, x, y) {
    const { ball } = LAYOUT.hitWin;
    const burn = easeInOut(step(t, WAIT, SPIN * 0.18)); // the resting ball catches fire
    const size = lerp(LAYOUT.tube.ball, ball, move);
    this.ball.visible = t >= WAIT;
    this.ball.position.set(x, y);
    this.ball.scale.set((size / ball) * (1 + 0.012 * Math.sin(t * 0.012)));

    // exactly one full turn during the zoom; afterwards the molten surface only drifts slowly
    this.fire.rotation = move * Math.PI * 2 + Math.max(0, t - TEXT_AT) * 0.00025;
    this.fire.alpha = burn;
    this.hotspots.forEach((s, i) => s.scale.set(s.baseScale * (1 + 0.15 * Math.sin(t * 0.014 + i * 2))));

    this.coronas.forEach((s, i) => {
      const flicker = Math.sin(t * (0.013 + i * 0.006) + i * 2);
      s.rotation = (i ? -1 : 1) * t * 0.0011 + i * 1.7;
      s.alpha = burn * (0.85 + 0.15 * flicker);
      s.scale.set(this.coreScale * (1 + i * 0.05 + 0.02 * flicker));
    });
  }

  drawPuffs(deltaMS, t) {
    const burning = step(t, WAIT + SPIN * 0.1, SPIN * 0.4);
    const r = LAYOUT.hitWin.ball / 2;
    this.puffs.forEach((s) => {
      s.age += deltaMS;
      if (s.age >= s.life) this.lightPuff(s, Math.random() * 160);
      const p = clamp01(s.age / s.life);
      s.position.set(Math.cos(s.angle0) * r * 0.98 + 22 * p, Math.sin(s.angle0) * r * 0.98 - 70 * easeOut(p));
      s.rotation = s.turn * p;
      s.scale.set(s.size * (0.7 + 0.6 * p));
      s.alpha = s.age > 0 ? burning * Math.sin(p * Math.PI) * 0.55 : 0;
    });
  }

  drawMessage(t) {
    const { x, y } = LAYOUT.hitWin;
    // flash and shock ring cover the arrival of the text
    const f = step(t, TEXT_AT - 140, 560);
    this.flash.position.set(x, y);
    this.flash.scale.set(1.2 + 2 * easeOut(f));
    this.flash.alpha = Math.sin(Math.PI * Math.sqrt(f)) * 0.9;
    const ring = step(t, TEXT_AT, 520);
    this.ring.position.set(x, y);
    this.ring.scale.set(1.5 + 5 * easeOut(ring));
    this.ring.alpha = ring > 0 ? 1 - ring : 0;

    this.message.visible = t >= TEXT_AT;
    if (!this.message.visible) return;
    const pop = (s, from, ms, start, ease = easeOutBack) => {
      const k = step(t, from, ms);
      s.alpha = clamp01(k * 6);
      s.scale.set(start + (1 - start) * ease(k));
    };
    pop(this.plate, TEXT_AT, 380, 0.3);
    this.hexes.forEach((s, i) => {
      const k = easeOutBack(step(t, TEXT_AT + 120 + i * 45, 340));
      s.alpha = clamp01(k * 2);
      s.scale.set(Math.max(0, s.home.scale * k));
      s.position.set(s.home.x * k, s.home.y * k + 2 * Math.sin(t * 0.004 + i * 1.3));
    });
    pop(this.title, TEXT_AT + 150, 280, 1.9, easeOut);
    pop(this.win, TEXT_AT + 260, 300, 1.8, easeOut);
    pop(this.prizeBox, PRIZE_AT, 320, 0.4);
    const counted = step(t, PRIZE_AT, COUNT_MS);
    const text = money(counted < 1 ? Math.floor(this.prize * easeOut(counted) * 100) / 100 : this.prize);
    if (this.prizeText.text !== text) this.prizeText.text = text;
    // one beat when the text lands, then a light pulse
    const rest = t - (TEXT_AT + 560);
    const beat = rest > 0 ? 0.06 * Math.max(0, 1 - rest / 240) + 0.015 * Math.sin(rest * 0.007) : 0;
    this.message.scale.set(LAYOUT.hitWin.textScale * (1 + beat));
  }

  drawEmbers(deltaMS, t, move) {
    const { x, y, ball } = LAYOUT.hitWin;
    const cx = lerp(this.from.x, x, move);
    const cy = lerp(this.from.y, y, move);
    const r = lerp(LAYOUT.tube.ball, ball, move) / 2;
    this.embers.forEach((s) => {
      s.age += deltaMS;
      if (s.age >= s.life) this.lightEmber(s, Math.random() * 200);
      const p = clamp01(s.age / s.life);
      const d = r + s.reach * easeOut(p);
      s.position.set(cx + Math.cos(s.angle0) * d, cy + Math.sin(s.angle0) * d - 30 * p);
      s.alpha = t >= WAIT && s.age > 0 ? Math.sin(p * Math.PI) : 0;
      s.scale.set(s.size);
    });
  }
}
