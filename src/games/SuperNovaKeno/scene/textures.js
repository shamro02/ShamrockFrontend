import { Assets } from 'pixi.js';
import { FONT_FACES } from './config/theme.js';

/** WebP spritesheets in public/symbols/superNovaKeno (2x). */
const SPRITESHEETS = ['background@2x.json', 'ui@2x.json', 'win@2x.json'].map((f) => `/symbols/superNovaKeno/${f}`);

/** Open games using the sheets; their memory is freed once none is (see releaseTextures). */
let users = 0;

export async function loadFonts() {
  await Promise.all(FONT_FACES.map((face) => document.fonts.load(face).catch(() => null)));
}

/** Writes `value` at a dotted path, e.g. 'cell.normal' -> textures.cell.normal. */
function setPath(target, id, value) {
  const keys = id.split('.');
  const last = keys.pop();
  const node = keys.reduce((obj, key) => (obj[key] ??= {}), target);
  node[last] = value;
}

/**
 * Loads every spritesheet and returns textures keyed by sprite id.
 * Each entry is { texture, w, h, pad }: w/h are the art size in design units,
 * pad is the transparent margin baked around it for glows.
 */
export async function loadTextures() {
  const sheets = await Assets.load(SPRITESHEETS);
  const textures = {};
  Object.values(sheets).forEach((sheet) => {
    Object.entries(sheet.data.meta.sprites).forEach(([id, info]) => {
      setPath(textures, id, { texture: sheet.textures[id], ...info });
    });
  });
  return textures;
}

/** Call when the game mounts; the returned function (call it after the app is destroyed) frees the
 * sheets a moment later, unless the game has been opened again by then. */
export function holdTextures() {
  users += 1;
  return () => {
    users -= 1;
    setTimeout(() => {
      if (users === 0) Assets.unload(SPRITESHEETS).catch(() => {});
    }, 500);
  };
}
