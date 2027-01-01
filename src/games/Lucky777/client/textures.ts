import { Assets, BlurFilter, Container, Rectangle, Sprite, Texture, type Renderer } from 'pixi.js';
import { SYMBOL_IDS, type SymbolId } from '../math';
import { assetUrl, DRAWN_W, PICTURE_W, symbolUrl } from './files';

export type SymbolTextures = Record<SymbolId, Texture>;
export const BACKGROUND = assetUrl('background');
export const FRAME = assetUrl('reel_frame');
const PICTURES = [BACKGROUND, FRAME];
const SYMBOLS = SYMBOL_IDS.map(symbolUrl);

export async function loadPictures(): Promise<void> {
  await Assets.load<Texture>([
    ...PICTURES.map((src) => ({ alias: src, src, data: { resolution: PICTURE_W / DRAWN_W } })),
    // stays clean when drawn small on phones
    ...SYMBOLS.map((src) => ({ alias: src, src, data: { autoGenerateMipmaps: true } })),
  ]);
}
export const unloadPictures = () => Assets.unload([...PICTURES, ...SYMBOLS]);
export const allPictures = (): Texture[] => [...PICTURES, ...SYMBOLS].map((url) => Assets.get<Texture>(url));

const bySymbol = (make: (id: SymbolId) => Texture) => Object.fromEntries(SYMBOL_IDS.map((id) => [id, make(id)])) as SymbolTextures;
export const symbolTextures = () => bySymbol((id) => Assets.get<Texture>(symbolUrl(id)));

/** The symbols as they rush past, blurred once here so a spin needs no live filter. Same scale as the sharp
 * ones, with room above and below. */
export const blurredTextures = (renderer: Renderer, sharp: SymbolTextures) =>
  bySymbol((id) => {
    const pad = 130;
    const sprite = new Sprite(sharp[id]);
    sprite.y = pad;
    const { width, height } = sprite;
    const blur = new BlurFilter({ strengthX: 0, strengthY: 22, quality: 5 });
    blur.padding = pad;
    sprite.filters = [blur];
    const holder = new Container();
    holder.addChild(sprite);
    const out = renderer.generateTexture({ target: holder, frame: new Rectangle(0, 0, width, height + pad * 2), resolution: 0.5 });
    holder.destroy({ children: true });
    return out;
  });

/** A soft white dot; tint it for lights and sparks. */
export function dotTexture(): Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const glow = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.18, 'rgba(255,255,255,.75)');
  glow.addColorStop(0.45, 'rgba(255,255,255,.18)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, size, size);
  return Texture.from(canvas, true);
}
