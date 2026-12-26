import { Container, Graphics, Sprite } from 'pixi.js';
import type { AssetStore } from './loader';
import { symbolKey } from './manifest';
import { THEME } from './config';
import { label } from './ui';

/** One card in the box: the reel symbol whose artwork it shows, and the name written under it. */
export interface AnimalCard {
  symbol: string;
  name: string;
}

/**
 * The four animal cards, top to bottom. The symbol sheet has no eagle of its own, so the Eagle card
 * shows the golden bird (phoenix) artwork; swap `symbol` here when dedicated art is added.
 */
export const ANIMAL_CARDS: AnimalCard[] = [
  { symbol: 'dragon', name: 'DRAGON' },
  { symbol: 'phoenix', name: 'EAGLE' },
  { symbol: 'tiger', name: 'TIGER' },
  { symbol: 'pig', name: 'PIG' },
];

/**
 * A compact framed box with a row of cards side by side, drawn in the same royal-blue and gold as
 * the panels. The container's origin is the box's top-left corner; `w`×`h` is its outer size.
 */
export class CardBox extends Container {
  constructor(store: AssetStore, w: number, h: number, font: string[], cards: AnimalCard[] = ANIMAL_CARDS) {
    super();
    const frame = new Graphics()
      .roundRect(0, 0, w, h, 10).fill(0x7a5a1c)
      .roundRect(2, 2, w - 4, h - 4, 8).fill(THEME.gold)
      .roundRect(4, 4, w - 8, h - 8, 7).fill(THEME.royal);
    this.addChild(frame);

    const pad = 6;
    const gap = 5;
    const cw = (w - pad * 2 - gap * (cards.length - 1)) / cards.length;
    const ch = h - pad * 2;
    const nameSize = Math.max(10, Math.round(ch * 0.14));
    cards.forEach((card, i) => {
      const slot = new Container();
      slot.position.set(pad + i * (cw + gap), pad);
      slot.addChild(new Graphics()
        .roundRect(0, 0, cw, ch, 6).fill(THEME.slate)
        .roundRect(0.5, 0.5, cw - 1, ch - 1, 6).stroke({ color: THEME.gold, width: 1.5, alpha: 0.85 }));

      // The icon, fitted inside the card above the name (contain: aspect ratio kept).
      const name = label(card.name, nameSize, THEME.amber, font);
      const iconH = ch - nameSize - 4;
      const icon = new Sprite(store.get(symbolKey(card.symbol)));
      icon.anchor.set(0.5);
      const fit = Math.min((cw - 4) / icon.texture.width, iconH / icon.texture.height);
      icon.scale.set(fit);
      icon.position.set(cw / 2, 2 + iconH / 2);
      name.position.set(cw / 2, ch - nameSize / 2 - 3);
      slot.addChild(icon, name);
      this.addChild(slot);
    });
  }
}
