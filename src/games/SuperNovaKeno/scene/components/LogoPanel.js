import { Container } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { bakedSprite } from '../utils/display.js';

export class LogoPanel extends Container {
  constructor(textures) {
    super();
    const { x, y } = LAYOUT.logo;
    this.addChild(bakedSprite(textures.logo, x, y));
  }
}
