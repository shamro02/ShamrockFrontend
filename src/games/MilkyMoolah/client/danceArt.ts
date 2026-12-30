import { CanvasSource, Texture } from 'pixi.js';

/** Dancer artwork is described on a 1000-unit square, whatever the size of the image file. */
export const UNITS = 1000;
/** The cut-outs carry this much extra art on each side, so cropped parts still reach the tile edge when tilted. */
export const PAD = 100;

const canvas = (w: number, h = w) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d', { willReadFrequently: true })! };
};
const toTexture = (resource: HTMLCanvasElement) => new Texture({ source: new CanvasSource({ resource }) });

// ------------------------------------------------------------ cow eyelids

/** Eyelid positions from open (0) to shut. */
export const LID_STEPS = 3;
/** `left` and `right` are as the player sees them. Lid colours match the fur around each eye. */
const EYES = {
  left: { x: 361, y: 321, rx: 84, ry: 58, tilt: -0.1, top: '#4a3138', bottom: '#6d4d56', lash: '#150b0e' },
  right: { x: 527, y: 274, rx: 57, ry: 63, tilt: 0.12, top: '#a3979a', bottom: '#d9cbc6', lash: '#33242a' },
};
export type Eye = keyof typeof EYES;

function drawLid(g: CanvasRenderingContext2D, size: number, eye: Eye, closed: number) {
  const e = EYES[eye];
  const unit = size / (UNITS + 2 * PAD);
  g.scale(unit, unit);
  g.translate(PAD + e.x, PAD + e.y);
  g.rotate(e.tilt);
  g.beginPath();
  g.ellipse(0, 0, e.rx, e.ry, 0, 0, Math.PI * 2);
  g.clip();
  const y = -2 * e.ry * (1 - closed) - (closed === 1 ? 5 : 0);
  const fur = g.createLinearGradient(0, -e.ry, 0, e.ry);
  fur.addColorStop(0, e.top);
  fur.addColorStop(1, e.bottom);
  g.fillStyle = fur;
  if (closed === 1) g.fillRect(-e.rx, -e.ry, e.rx * 2, e.ry * 2);
  g.beginPath();
  g.ellipse(0, y, e.rx * 1.04, e.ry, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = e.lash;
  g.lineWidth = 11;
  g.lineCap = 'round';
  g.beginPath();
  g.ellipse(0, y - 4, e.rx * 0.98, e.ry * 0.86, 0, 0.12 * Math.PI, 0.88 * Math.PI);
  g.stroke();
}

/** Copies of the cow with one eye closing, a frame per eyelid step. */
export function bakeWinks(cow: Texture): Record<Eye, Texture[]> {
  const frames = (eye: Eye) => Array.from({ length: LID_STEPS }, (_, i) => {
    const { c, g } = canvas(cow.source.pixelWidth);
    g.drawImage(cow.source.resource as CanvasImageSource, 0, 0);
    drawLid(g, c.width, eye, (i + 1) / LID_STEPS);
    return toTexture(c);
  });
  return { left: frames('left'), right: frames('right') };
}

// ---------------------------------------------------------- WILD lettering

/** Where the lettering sits on the WILD tile, in units. */
export const LETTERS = { x: 110, y: 690, w: 790, h: 240 };
export const SHIMMER_STEPS = 18;

export interface Shimmer { glow: Texture; bands: Texture[] }

/** White copies of the blue letters: one solid for the glow, the rest crossed by a moving band of light. */
export function bakeShimmer(wild: Texture): Shimmer {
  const image = wild.source.resource as CanvasImageSource;
  const sx = wild.source.pixelWidth / UNITS, sy = wild.source.pixelHeight / UNITS;
  const { c: mask, g } = canvas(Math.round(LETTERS.w * sx), Math.round(LETTERS.h * sy));
  g.drawImage(image, -LETTERS.x * sx, -LETTERS.y * sy);
  const img = g.getImageData(0, 0, mask.width, mask.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const blue = d[i + 2] - d[i]; // the only strongly blue thing inside the frame
    d[i + 3] = Math.min(1, Math.max(0, (blue - 45) / 50)) * Math.min(1, Math.max(0, (d[i + 2] - 110) / 60)) * 255;
    d[i] = d[i + 1] = d[i + 2] = 255;
  }
  g.putImageData(img, 0, 0);

  const bands = Array.from({ length: SHIMMER_STEPS }, (_, i) => {
    const { c, g: b } = canvas(mask.width, mask.height);
    const width = c.width * 0.16, slant = c.height * 0.5;
    const x = -width - slant + ((c.width + 2 * (width + slant)) * i) / (SHIMMER_STEPS - 1);
    const light = b.createLinearGradient(x - width, 0, x + width, slant);
    light.addColorStop(0, 'rgba(255,255,255,0)');
    light.addColorStop(0.5, 'rgba(255,255,255,1)');
    light.addColorStop(1, 'rgba(255,255,255,0)');
    b.fillStyle = light;
    b.fillRect(0, 0, c.width, c.height);
    b.globalCompositeOperation = 'destination-in';
    b.drawImage(mask, 0, 0);
    return toTexture(c);
  });
  return { glow: toTexture(mask), bands };
}
