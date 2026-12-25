// Short controller and board animations. Everything is drawn into layers that ignore touches.
import { Container, Graphics } from 'pixi.js';
import { DISPLAY, label, tween, vertical } from './kit.js';

const GOLD = 0xffd24a;
const CYAN = 0x2fd3ff;
const easeOut = (k) => 1 - (1 - k) ** 3;

/** Runs a tween that stops touching its view once that view has been removed. */
const animate = (view, ms, step) => tween(ms, (k) => {
  if (view.destroyed) return;
  step(k);
  if (k === 1) view.destroy({ children: true });
});

/** A game starts: the edge of the controller box lights up. */
export function lightConsole(layer, [cx, cy, cw, ch]) {
  const edge = layer.addChild(new Graphics()
    .roundRect(cx - 4, cy - 4, cw + 8, ch + 8, 22).stroke({ color: GOLD, width: 10, alpha: 0.35 })
    .roundRect(cx, cy, cw, ch, 18).stroke({ color: CYAN, width: 3, alpha: 0.9 }));
  animate(edge, 750, (k) => { edge.alpha = Math.sin(Math.PI * Math.min(1, k * 1.15 + 0.02)) ** 2 * (k < 0.87 ? 1 : 0); });
}

/** A ripple that crosses the number board from corner to corner. Returns a function that stops it. */
export function boardWave(cells, ms) {
  const set = (k) => {
    if (cells[1].destroyed) return; // the screen was rebuilt, e.g. the phone was turned
    for (let n = 1; n <= 80; n++) {
      const i = n - 1;
      const delay = ((i % 10) + Math.floor(i / 10)) / 16; // 0 top left, 1 bottom right
      const t = Math.min(1, Math.max(0, (k * 1.6 - delay) / 0.6));
      cells[n].scale.set(1 - 0.14 * Math.sin(t * Math.PI));
    }
  };
  const cancel = tween(ms, set);
  return () => { cancel(); set(0); };
}

/** "GOOD LUCK!" sweeping across the middle of the board as a game starts. */
export function startBanner(layer, { x, y, width, scale, ms }) {
  const view = layer.addChild(new Container({ x, y }));
  const h = 84 * scale;
  const band = new Graphics()
    .rect(-width / 2, -h / 2, width, h).fill({ color: 0x07111f, alpha: 0.9 })
    .rect(-width / 2, -h / 2, width, 3).fill(GOLD)
    .rect(-width / 2, h / 2 - 3, width, 3).fill(GOLD);
  const text = label('GOOD LUCK!', 50 * scale, vertical(0xffffff, 0xffe66a, 0xf0a818), {
    fontFamily: DISPLAY, stroke: { color: 0x3a1600, width: 5, join: 'round' },
  });
  view.addChild(band, text);
  animate(view, ms, (k) => {
    const enter = easeOut(Math.min(1, k / 0.3));
    const leave = Math.max(0, (k - 0.72) / 0.28) ** 2;
    band.scale.y = enter * (1 - leave);
    text.x = (enter - 1) * width * 0.3 + leave * width * 0.3;
    text.alpha = enter * (1 - leave);
  });
}

/** Winning points: "+12" lifts off a winning card and lands in the WIN display. */
export function flyPoints(layer, { from, to, points, delay, scale, onLand }) {
  const text = layer.addChild(label(`+${points}`, 46 * scale, vertical(0xffffff, 0xffe66a, 0xf0a818), {
    fontFamily: DISPLAY, stroke: { color: 0x3a1600, width: 6, join: 'round' },
  }));
  const ms = 950;
  const lift = 50 * scale;
  animate(text, delay + ms, (k) => {
    const t = Math.max(0, (k * (delay + ms) - delay) / ms);
    const pop = Math.min(1, t / 0.25);
    const go = Math.max(0, (t - 0.4) / 0.6) ** 2;
    text.visible = t > 0;
    text.position.set(from.x + (to.x - from.x) * go, from.y - lift * easeOut(pop) * (1 - go) + (to.y - from.y) * go);
    text.scale.set((0.3 + 0.7 * easeOut(pop) + 0.25 * Math.sin(pop * Math.PI)) * (1 - 0.45 * go));
    if (t === 1) onLand();
  });
}

/** Gold light pulsing around the WIN display while a win is shown. */
export function glowBox(layer, [x, y, w, h], ms) {
  const glow = layer.addChild(new Graphics()
    .roundRect(x - 3, y - 3, w + 6, h + 6, 11).stroke({ color: GOLD, width: 8, alpha: 0.35 })
    .roundRect(x, y, w, h, 9).stroke({ color: GOLD, width: 3 }));
  animate(glow, ms, (k) => {
    glow.alpha = (0.55 + 0.45 * Math.sin((k * ms) / 130)) * Math.min(1, k * 12, (1 - k) * 8);
  });
}
