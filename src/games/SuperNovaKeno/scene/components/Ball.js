import { Container, Sprite } from 'pixi.js';
import { TEXT } from '../config/theme.js';
import { makeText } from '../utils/display.js';

/** A drawn ball. Anchored at its centre. */
export class Ball extends Container {
  constructor(textures) {
    super();
    this.textures = textures;
    this.body = new Sprite(textures.normal.texture);
    this.body.anchor.set(0.5);
    this.label = makeText('', TEXT.ball.normal);
    this.label.y = 0.5;
    this.addChild(this.body, this.label);
    this.kind = 'normal';
  }

  set(number, hit) {
    this.number = number;
    const kind = hit ? 'hit' : 'normal';
    if (kind !== this.kind) {
      this.kind = kind;
      this.body.texture = this.textures[kind].texture;
      this.label.style = TEXT.ball[kind];
    }
    const text = String(number);
    if (this.label.text !== text) this.label.text = text;
  }
}
