// Built-in placeholder art, drawn with Canvas 2D shapes. Used for any manifest entry whose file
// is missing, so the game runs before final art exists. Deliberately plain: flat shapes and text.
import { THEME } from './config';

type Ctx = CanvasRenderingContext2D;
type Draw = (g: Ctx, w: number, h: number, title: string) => void;

const FONT = 'Georgia, "Times New Roman", serif';

function roundRect(g: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

function vGradient(g: Ctx, y0: number, y1: number, stops: string[]): CanvasGradient {
  const grad = g.createLinearGradient(0, y0, 0, y1);
  stops.forEach((c, i) => grad.addColorStop(i / (stops.length - 1), c));
  return grad;
}

function text(g: Ctx, s: string, x: number, y: number, size: number, fill: string, stroke?: string, font = FONT): void {
  g.font = `bold ${size}px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (stroke) {
    g.lineWidth = size / 8;
    g.lineJoin = 'round';
    g.strokeStyle = stroke;
    g.strokeText(s, x, y);
  }
  g.fillStyle = fill;
  g.fillText(s, x, y);
}

/** A symbol tile: coloured gem shape with an emblem or a letter. Only shown if a symbol file is missing. */
const symbol = (colors: [string, string], emblem: (g: Ctx, s: number) => void): Draw => (g, w, h) => {
  const s = Math.min(w, h);
  g.translate(w / 2, h / 2);
  roundRect(g, -s * 0.46, -s * 0.46, s * 0.92, s * 0.92, s * 0.18);
  g.fillStyle = vGradient(g, -s / 2, s / 2, colors);
  g.fill();
  g.lineWidth = s * 0.035;
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.stroke();
  emblem(g, s);
};

const letter = (ch: string, colors: [string, string]): Draw =>
  symbol(colors, (g, s) => text(g, ch, 0, s * 0.03, s * (ch.length > 1 ? 0.5 : 0.62), '#fff', 'rgba(0,0,0,0.45)'));

const emblems: Record<string, Draw> = {
  // Crown.
  dragon: symbol(['#ffe27a', '#b07a10'], (g, s) => {
    const u = s / 100;
    g.beginPath();
    g.moveTo(-30 * u, 22 * u);
    g.lineTo(-34 * u, -18 * u);
    g.lineTo(-15 * u, 2 * u);
    g.lineTo(0, -28 * u);
    g.lineTo(15 * u, 2 * u);
    g.lineTo(34 * u, -18 * u);
    g.lineTo(30 * u, 22 * u);
    g.closePath();
    g.fillStyle = THEME.crimson;
    g.fill();
    g.lineWidth = 3 * u;
    g.strokeStyle = '#fff3c4';
    g.stroke();
  }),
  // Flame feather.
  phoenix: symbol(['#ff9a3c', '#b3122b'], (g, s) => {
    const u = s / 100;
    g.beginPath();
    g.moveTo(0, -32 * u);
    g.bezierCurveTo(26 * u, -8 * u, 22 * u, 24 * u, 0, 32 * u);
    g.bezierCurveTo(-22 * u, 24 * u, -26 * u, -8 * u, 0, -32 * u);
    g.fillStyle = '#ffe9a8';
    g.fill();
    g.beginPath();
    g.moveTo(0, -12 * u);
    g.bezierCurveTo(12 * u, 2 * u, 10 * u, 18 * u, 0, 22 * u);
    g.bezierCurveTo(-10 * u, 18 * u, -12 * u, 2 * u, 0, -12 * u);
    g.fillStyle = '#ff6a1a';
    g.fill();
  }),
  // Striped disc.
  tiger: symbol(['#ffb347', '#c75b00'], (g, s) => {
    const u = s / 100;
    g.beginPath();
    g.arc(0, 0, 30 * u, 0, Math.PI * 2);
    g.fillStyle = '#ffd27a';
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = '#2a1200';
    for (let i = -3; i <= 3; i++) {
      g.beginPath();
      g.ellipse(i * 11 * u, 0, 3 * u, 30 * u, 0.35, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }),
  // Fish.
  pig: symbol(['#7fd6ff', '#1d5fa8'], (g, s) => {
    const u = s / 100;
    g.beginPath();
    g.ellipse(-4 * u, 0, 24 * u, 13 * u, 0, 0, Math.PI * 2);
    g.fillStyle = '#ff7b39';
    g.fill();
    g.beginPath();
    g.moveTo(16 * u, 0);
    g.lineTo(34 * u, -14 * u);
    g.lineTo(34 * u, 14 * u);
    g.closePath();
    g.fill();
    g.beginPath();
    g.arc(-17 * u, -3 * u, 3 * u, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
  }),
  // Lantern.
  jade: symbol(['#ff6a6a', '#8a0f1f'], (g, s) => {
    const u = s / 100;
    g.fillStyle = '#ffd34d';
    g.fillRect(-12 * u, -32 * u, 24 * u, 7 * u);
    g.fillRect(-12 * u, 25 * u, 24 * u, 7 * u);
    g.beginPath();
    g.ellipse(0, 0, 27 * u, 26 * u, 0, 0, Math.PI * 2);
    g.fillStyle = '#e8202f';
    g.fill();
    g.lineWidth = 2.5 * u;
    g.strokeStyle = '#ffd34d';
    for (const k of [-0.55, 0, 0.55]) {
      g.beginPath();
      g.ellipse(0, 0, 27 * u * Math.abs(k || 0.02), 26 * u, 0, 0, Math.PI * 2);
      g.stroke();
    }
  }),
  K: letter('K', ['#7fa8ff', '#1f3fa3']),
  Q: letter('Q', ['#6fe3d0', '#137a6b']),
  J: letter('J', ['#9be36f', '#2f7a13']),
  '8': letter('8', ['#ff8a7a', '#a3201f']),
  wild: symbol([THEME.jadeLight, THEME.jadeDark], (g, s) => text(g, 'WILD', 0, s * 0.02, s * 0.27, '#fff7d6', THEME.jadeDeep)),
};

const DRAW: Record<string, Draw> = {
  // Only drawn if the background file is missing: plain blue with a gold reel frame, so the game
  // still lines up with src/game/layout.ts.
  backdrop: (g, w, h) => {
    g.fillStyle = vGradient(g, 0, h, [THEME.slateCss, THEME.royalCss]);
    g.fillRect(0, 0, w, h);
    const x = w * 0.15811;
    const y = h * 0.16931;
    const rw = w * 0.68341;
    const rh = h * 0.59987;
    g.fillStyle = THEME.royalCss;
    g.fillRect(x, y, rw, rh);
    g.lineWidth = 6;
    g.strokeStyle = THEME.goldCss;
    g.strokeRect(x - 3, y - 3, rw + 6, rh + 6);
    g.lineWidth = 2;
    for (let i = 1; i < 5; i++) {
      g.beginPath();
      g.moveTo(x + (rw / 5) * i, y);
      g.lineTo(x + (rw / 5) * i, y + rh);
      g.stroke();
    }
  },
  title: (g, w, h, title) => {
    let size = h * 0.62;
    g.font = `bold ${size}px ${FONT}`;
    while (g.measureText(title).width > w * 0.96 && size > 8) g.font = `bold ${(size -= 1)}px ${FONT}`;
    text(g, title, w / 2, h / 2, size, THEME.amberCss, THEME.royalCss);
  },
  coin: (g, w, h) => {
    const r = Math.min(w, h) / 2;
    g.translate(w / 2, h / 2);
    g.beginPath();
    g.arc(0, 0, r - 1, 0, Math.PI * 2);
    g.fillStyle = THEME.goldDarkCss;
    g.fill();
    g.beginPath();
    g.arc(0, 0, r * 0.82, 0, Math.PI * 2);
    g.fillStyle = vGradient(g, -r, r, ['#fff1a8', THEME.amberCss]);
    g.fill();
    g.fillStyle = THEME.goldDarkCss;
    g.fillRect(-r * 0.22, -r * 0.22, r * 0.44, r * 0.44);
  },
};

/** Draws the placeholder for `key` into a new canvas of `w` x `h` design px at `res` pixels each. */
export function drawPlaceholder(key: string, w: number, h: number, res: number, title: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * res);
  canvas.height = Math.ceil(h * res);
  const g = canvas.getContext('2d')!;
  g.scale(res, res);

  const blur = key.endsWith('_blur');
  const base = key.replace(/^sym_/, '').replace(/_blur$/, '');
  const draw = key.startsWith('sym_') ? emblems[base] : DRAW[key];
  if (!draw) {
    // Unknown key: a neutral box with its name, so the gap is obvious.
    g.fillStyle = '#555';
    g.fillRect(0, 0, w, h);
    text(g, key, w / 2, h / 2, Math.min(18, h / 3), '#fff');
    return canvas;
  }
  if (!blur) {
    draw(g, w, h, title);
    return canvas;
  }
  // Spinning version: the still symbol smeared vertically.
  const still = drawPlaceholder(`sym_${base}`, w, h, res, title);
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (let i = -4; i <= 4; i++) {
    g.globalAlpha = 0.22;
    g.drawImage(still, 0, i * 7 * res);
  }
  g.globalAlpha = 1;
  return canvas;
}
