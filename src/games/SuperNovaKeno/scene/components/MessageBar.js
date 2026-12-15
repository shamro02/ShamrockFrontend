import { Container } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { TEXT } from '../config/theme.js';
import { bakedSprite, makeText } from '../utils/display.js';

/** Status message plus the "numbers matched" readout. The bar's frame is part of the background. */
export class MessageBar extends Container {
  constructor(textures) {
    super();
    const { y, h, messageX, tag, matchedX } = LAYOUT.messageBar;
    const cy = y + h / 2;

    this.message = makeText('', TEXT.message);
    this.message.position.set(messageX, cy);

    const tagSprite = bakedSprite(textures.matchedTag, tag.x, tag.y);
    const tagText = makeText('NUMBERS\nMATCHED', TEXT.matchedTag);
    tagText.position.set(tag.x + tag.w / 2, tag.y + tag.h / 2);

    this.matched = makeText('', TEXT.matchedValue, [0, 0.5]);
    this.matched.position.set(matchedX, cy);

    this.addChild(this.message, tagSprite, tagText, this.matched);
  }

  update({ message, matchedText }) {
    this.message.text = message;
    this.matched.text = matchedText;
  }
}
