import { Container, Sprite, type PointData } from 'pixi.js';
import { tex } from './assets';
import { BOARD, STAGE_H } from './layout';

const HANDFUL = 9;
/** Enough for four handfuls in the air at once. */
const COINS = HANDFUL * 4;
const GRAVITY = 1700;

interface Coin { sprite: Sprite; vx: number; vy: number; spin: number; turn: number; flip: number; size: number }
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** Shows a coin part-way through turning over. */
export function turnCoin(sprite: Sprite, flip: number, size: number) {
  // Squeezing the width reads as the coin turning over; it never gets thinner than its edge.
  const face = Math.cos(flip);
  sprite.scale.set(size * Math.max(0.14, Math.abs(face)), size);
  sprite.tint = face < 0 ? 0xf0c890 : 0xffffff;
}

/** The Leprechaun's coins: they fly from his hand in an arc over the reels and drop out below. */
export class CoinToss {
  readonly view = new Container();
  private coins: Coin[] = [];
  private next = 0;

  constructor() {
    for (let i = 0; i < COINS; i++) {
      const sprite = new Sprite(tex('fx_youwin_coin'));
      sprite.anchor.set(0.5);
      sprite.visible = false;
      this.coins.push({ sprite, vx: 0, vy: 0, spin: 0, turn: 0, flip: 0, size: 1 });
      this.view.addChild(sprite);
    }
  }

  /** One handful from `hand` (stage pixels), spread over the whole board. */
  toss(hand: PointData) {
    for (let i = 0; i < HANDFUL; i++) {
      const c = this.coins[this.next]!;
      this.next = (this.next + 1) % COINS;
      // where it crosses the middle of the board, and after how long
      const x = BOARD.x + BOARD.w * ((i + between(0.1, 0.9)) / HANDFUL), y = BOARD.y + BOARD.h * 0.5, time = between(0.75, 1.1);
      c.sprite.position.set(hand.x + between(-8, 8), hand.y + between(-8, 8));
      c.sprite.visible = true;
      c.vx = (x - hand.x) / time;
      c.vy = (y - hand.y) / time - (GRAVITY * time) / 2;
      c.spin = between(-3, 3);
      c.turn = between(7, 14);
      c.flip = between(0, 6);
      c.size = between(0.3, 0.46);
    }
  }

  update(dt: number) {
    for (const c of this.coins) {
      if (!c.sprite.visible) continue;
      c.vy += GRAVITY * dt;
      c.sprite.x += c.vx * dt;
      c.sprite.y += c.vy * dt;
      c.sprite.rotation += c.spin * dt;
      c.flip += c.turn * dt;
      turnCoin(c.sprite, c.flip, c.size);
      if (c.sprite.y > STAGE_H + 60) c.sprite.visible = false;
    }
  }
}
