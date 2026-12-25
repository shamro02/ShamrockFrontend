// The short celebration shown over the board after a winning draw.
import { Container, FillGradient, Graphics } from 'pixi.js';
import { DISPLAY, fit, label, tween, vertical } from './kit.js';

const W = 560;
const H = 190;
export const LIFE_MS = 3400;

/**
 * `wins` is one entry per winning card: { card, hits, base, mult, bonus, times }: `base` is the multiplier for the
 * number correct, `mult` the card's own multiplier, `bonus` the NEXT GAME bonus (1 if none) and `times` their
 * product, the total it won (already worked out by the game).
 * `amount(k)` gives the text for the total won when the count-up is at k (0 to 1).
 */
export function showWinBanner(layer, { x, y, scale, wins, amount }) {
  const view = new Container({ x, y });
  view.eventMode = 'none'; // never blocks the controls or the board
  layer.addChild(view);

  const glow = new Graphics().ellipse(0, 0, W * 0.72, H * 1.05).fill(new FillGradient({
    type: 'radial', center: { x: 0.5, y: 0.5 }, innerRadius: 0, outerCenter: { x: 0.5, y: 0.5 }, outerRadius: 0.5,
    textureSpace: 'local',
    colorStops: [{ offset: 0, color: 'rgba(47,211,255,0.6)' }, { offset: 1, color: 'rgba(47,211,255,0)' }],
  }));

  const sparks = new Container();
  const colors = [0xffd24a, 0xffffff, 0xff4fa3, 0x7fe6cf, 0xffc08a, 0xb79cff];
  const pieces = Array.from({ length: 30 }, (_, i) => {
    const p = new Graphics();
    if (i % 3) p.star(0, 0, 5, 10, 4.5); else p.circle(0, 0, 5);
    p.fill(colors[i % colors.length]);
    const angle = (i / 30) * Math.PI * 2 + (i % 4) * 0.12;
    const reach = 0.85 + ((i * 0.618) % 1) * 0.55;
    p.dx = Math.cos(angle) * W * 0.58 * reach;
    p.dy = Math.sin(angle) * H * 0.95 * reach;
    p.spin = (i % 2 ? 1 : -1) * (2 + (i % 3));
    return sparks.addChild(p);
  });

  const box = new Container();
  box.addChild(
    new Graphics()
      .roundRect(-W / 2 + 3, -H / 2 + 7, W, H, 22).fill({ color: 0x000010, alpha: 0.45 })
      .roundRect(-W / 2, -H / 2, W, H, 22).fill(vertical(0x9ff0ff, 0x2fd3ff, 0x1080b0))
      .roundRect(-W / 2 + 5, -H / 2 + 5, W - 10, H - 10, 18).fill(vertical(0x183453, 0x0f2136, 0x07111f))
      .roundRect(-W / 2 + 12, -H / 2 + 10, W - 24, H * 0.3, 14).fill({ color: 0xffffff, alpha: 0.07 }),
  );
  const put = (text, size, color, py, options) => {
    const t = label(text, size, color, options);
    t.y = py;
    fit(t, W - 50);
    return box.addChild(t);
  };
  const single = wins.length === 1 ? wins[0] : null;
  put('CONGRATULATIONS!', 23, 0xffe66a, -H / 2 + 32, { letterSpacing: 2 });
  const total = put(`YOU WON ${amount(1)}`, 40, vertical(0xffffff, 0xffe66a, 0xf0a818), -4, {
    fontFamily: DISPLAY, stroke: { color: 0x3a1600, width: 5, join: 'round' },
  });
  const details = wins.map((w) => (single ? `CARD ${w.card}:  ${w.hits} CORRECT` : `${w.card}: ${w.hits} CORRECT`));
  put(details.join('    '), 17, 0x8fb2cc, H / 2 - 34);
  view.addChild(glow, sparks, box);

  // Ease past full size, then settle.
  const pop = (k) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2;
  tween(LIFE_MS, (k) => {
    if (view.destroyed) return;
    const ms = k * LIFE_MS;
    const enter = Math.min(1, ms / 420);
    const leave = Math.max(0, (ms - (LIFE_MS - 450)) / 450);
    view.alpha = Math.min(1, enter * 2.5) * (1 - leave);
    view.scale.set(scale);
    box.scale.set(pop(enter) * (1 - 0.08 * leave));
    glow.alpha = 0.65 + 0.35 * Math.sin(ms / 190);
    const fly = Math.min(1, ms / 1500);
    const out = 1 - (1 - fly) ** 3;
    for (const p of pieces) {
      p.position.set(p.dx * out, p.dy * out + 70 * fly * fly);
      p.rotation = p.spin * fly;
      p.alpha = 1 - fly * fly;
    }
    const text = `YOU WON ${amount(Math.min(1, ms / 1000))}`;
    if (total.text !== text) { total.text = text; fit(total, W - 50); }
    if (k === 1) view.destroy({ children: true });
  });
}
