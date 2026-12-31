import { Container, FillGradient, Graphics, Sprite, Text } from 'pixi.js';
import { FONT, tex } from './assets';
import { outBack, outCubic, type Clock } from './clock';
import { turnCoin } from './CoinToss';
import { BOARD, money, STAGE_H, STAGE_W } from './layout';

/** Seconds at normal speed. */
const ENTER = 0.45, COUNT = 0.8, HOLD = 1.4, LEAVE = 0.3;
const TURBO = 0.6;
const COINS = 30, IN_FRONT = 8, GRAVITY = 1500;
const AMOUNT_W = 740;

interface Coin { sprite: Sprite; vx: number; vy: number; spin: number; turn: number; flip: number; size: number }
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** YOU WIN title over a glowing pill with the amount, and gold coins flying out from behind it. */
export class YouWinCard {
  readonly view = new Container();
  private shade = new Graphics().rect(-STAGE_W, -STAGE_H, STAGE_W * 3, STAGE_H * 3).fill({ color: 0x020804, alpha: 0.66 });
  private card = new Container();
  private title = picture('fx_youwin_title', 940);
  private pill = picture('fx_youwin_pill', 1040);
  private amount: Text;
  private coins: Coin[] = [];
  private time = 0;
  private readonly clock: Clock;

  constructor(clock: Clock) {
    this.clock = clock;
    const gold = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local', colorStops: [{ offset: 0, color: 0xfff6b0 }, { offset: 0.42, color: 0xffd53a }, { offset: 0.56, color: 0xe88a12 }, { offset: 1, color: 0xffdf6a }] });
    this.amount = new Text({ text: '', style: { fontFamily: FONT, fontSize: 104, fill: gold, stroke: { color: 0x4a1c00, width: 10, join: 'round' } } });
    this.amount.anchor.set(0.5);
    this.title.y = -118;
    this.pill.y = this.amount.y = 104;
    this.card.addChild(this.pill, this.title, this.amount);
    this.card.position.set(BOARD.x + BOARD.w / 2, BOARD.y + BOARD.h / 2);
    this.view.addChild(this.shade);
    for (let i = 0; i < COINS; i++) {
      const sprite = new Sprite(tex('fx_youwin_coin'));
      sprite.anchor.set(0.5);
      this.coins.push({ sprite, vx: 0, vy: 0, spin: 0, turn: 0, flip: 0, size: 1 });
    }
    // A few coins pass in front of the card, the rest behind it.
    this.view.addChild(...this.coins.slice(IN_FRONT).map((c) => c.sprite), this.card, ...this.coins.slice(0, IN_FRONT).map((c) => c.sprite));
    this.view.visible = false;
  }

  /** Counts up to exactly `total`, holds and leaves. Skippable. */
  async show(total: number, turbo: boolean) {
    const k = turbo ? TURBO : 1;
    const write = (v: number) => {
      this.amount.text = money(v);
      this.amount.scale.set(1);
      this.amount.scale.set(Math.min(1, AMOUNT_W / this.amount.width));
    };
    write(0);
    this.time = 0;
    this.coins.forEach((c, i) => this.launch(c, i));
    this.view.alpha = 1;
    this.view.visible = true;
    const pop = this.clock.tween(ENTER * k, (p) => { this.card.scale.set(0.25 + 0.75 * p); this.shade.alpha = Math.min(1, p); }, { ease: outBack, skippable: true });
    const count = this.clock.tween(COUNT * k, (p) => write(p < 1 ? total * p : total), { ease: outCubic, skippable: true });
    await Promise.all([pop, count]);
    await this.clock.wait(HOLD * k, true);
    await this.clock.tween(LEAVE * k, (p) => { this.view.alpha = 1 - p; this.card.scale.set(1 + p * 0.12); }, { skippable: true });
    this.view.visible = false;
  }

  private launch(c: Coin, i: number) {
    const side = i % 2 ? 1 : -1;
    // Those in front start beside the card and fly outwards, so they never cover the words or the amount.
    c.sprite.position.set(this.card.x + side * (i < IN_FRONT ? between(500, 600) : between(0, 380)), this.card.y + between(-60, 160));
    c.vx = side * between(120, 760);
    c.vy = -between(450, 1250);
    c.spin = between(-3, 3);
    c.turn = between(5, 12);
    c.flip = between(0, 6);
    c.size = between(0.5, 0.85);
  }

  update(dt: number) {
    if (!this.view.visible) return;
    this.time += dt;
    this.pill.alpha = 0.92 + 0.08 * Math.sin(this.time * 7);
    this.coins.forEach((c, i) => {
      c.vy += GRAVITY * dt;
      c.sprite.x += c.vx * dt;
      c.sprite.y += c.vy * dt;
      c.sprite.rotation += c.spin * dt;
      c.flip += c.turn * dt;
      turnCoin(c.sprite, c.flip, c.size);
      if (c.sprite.y > STAGE_H + 90) this.launch(c, i);
    });
  }
}

function picture(name: Parameters<typeof tex>[0], width: number) {
  const s = new Sprite(tex(name));
  s.anchor.set(0.5);
  s.scale.set(width / s.texture.width);
  return s;
}
