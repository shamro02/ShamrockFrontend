import { Sprite, Text } from 'pixi.js';

const texts = new Set();
let textResolution = 2;

/** Creates a Text that is kept crisp when the stage is rescaled. */
export function makeText(text, style, anchor = 0.5) {
  const t = new Text({ text: String(text), style, resolution: textResolution });
  if (Array.isArray(anchor)) t.anchor.set(anchor[0], anchor[1]);
  else t.anchor.set(anchor);
  texts.add(t);
  t.once('destroyed', () => texts.delete(t));
  return t;
}

export function setTextResolution(resolution) {
  if (resolution === textResolution) return;
  textResolution = resolution;
  texts.forEach((t) => {
    t.resolution = resolution;
  });
}

/** Sprite from a baked texture, positioned so (x, y) is the top-left of the unpadded art. */
export function bakedSprite(baked, x = 0, y = 0) {
  const s = new Sprite(baked.texture);
  s.position.set(x - baked.pad, y - baked.pad);
  return s;
}

/** Sprite from a baked texture, centred on (x, y). */
export function centeredSprite(baked, x = 0, y = 0) {
  const s = new Sprite(baked.texture);
  s.anchor.set(0.5);
  s.position.set(x, y);
  return s;
}
