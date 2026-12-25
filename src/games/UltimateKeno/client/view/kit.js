// Drawing building blocks shared by the whole scene. System font stacks only: no font files to license or load.
import { Container, FillGradient, Graphics, Rectangle, Text } from 'pixi.js';
import { COLORS, PALETTE, shade } from './theme.js';

export const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
export const CONDENSED = '"Arial Narrow", "Helvetica Neue", system-ui, -apple-system, sans-serif';
export const DISPLAY = '"Arial Black", "Helvetica Neue", system-ui, -apple-system, sans-serif';

export const THEME = {
  bg: COLORS.bgMain,
  panel: 0x161a21, // dialogs: charcoal, to match the background
  panelLight: 0x262c36,
  line: 0x2fd3ff,
  accent: 0x2fd3ff, // pulse cyan
  hot: 0xff4fa3, // pulse magenta
  gold: PALETTE.uiBrightYellow, // NEXT GAME 2X-5X badges, WIN figures
  text: 0xeaf6ff,
  dim: 0x8fb2cc,
};
/** Primary (cyan) and muted (slate) button colours. */
export const PRIMARY = { top: 0x5fe3ff, bottom: 0x1693c8, edge: 0xb8f3ff, ink: 0x032033 };
export const MUTED = { top: 0x3d5873, bottom: 0x253a50, edge: 0x6f8ba6, ink: 0xd6e6f5 };
/** Controller (bottom console) buttons: bevelled faces, borderless (set `outline` to a colour to frame them). */
export const CONTROL = {
  bevel: true, face: COLORS.btnYellowBase, light: COLORS.btnYellowHighlight, side: shade(PALETTE.uiBrightYellow, -0.12), dark: COLORS.btnYellowShadow,
  outline: null, ink: COLORS.textBlack,
};
export const CONTROL_OFF = { bevel: true, face: 0x8a8f99, light: 0xc4c8d0, side: 0x707580, dark: 0x4f535a, outline: null, ink: 0x2a2d33 };
export const CONTROL_BUSY = { bevel: true, face: 0xe08a00, light: 0xffb84a, side: 0xb46c00, dark: 0x7a4400, outline: null, ink: 0xffffff };
export const CONTROL_STOP = { bevel: true, face: 0xcc1c10, light: 0xff7a6a, side: 0x941008, dark: 0x5e0802, outline: null, ink: 0xffffff };

export const vertical = (...colors) => new FillGradient({
  type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local',
  colorStops: colors.map((color, i) => ({ offset: i / (colors.length - 1), color })),
});

export function label(text, size, fill = THEME.text, options = {}) {
  const { anchor = 0.5, ...style } = options;
  const t = new Text({
    text,
    style: { fontFamily: SANS, fontWeight: '700', fontSize: size, fill, padding: 4, ...style },
  });
  if (typeof anchor === 'number') t.anchor.set(anchor, 0.5); else t.anchor.set(...anchor);
  return t;
}

/** Squeezes text sideways when it is wider than the room it has. */
export function fit(text, width) {
  text.scale.x = 1;
  if (text.width > width) text.scale.x = width / text.width;
  return text;
}

/** Bright display figures for the WIN and TOTAL BET meters. */
export class MeterText extends Container {
  constructor(size, anchorX) {
    super();
    this.text = label('', size, THEME.text, {
      fontFamily: CONDENSED, letterSpacing: 1, anchor: anchorX, dropShadow: { color: THEME.accent, alpha: 0.6, blur: 6, distance: 0 },
    });
    this.addChild(this.text);
  }
  set(value, maxWidth) {
    if (this.text.text !== value) this.text.text = value;
    this.scale.x = Math.min(1, maxWidth / this.text.width);
  }
}

/** Rounded, softly lit slab used for buttons and tabs. */
export function slab(g, x, y, w, h, c, r = Math.min(14, h / 3)) {
  g.roundRect(x, y + 3, w, h, r).fill({ color: 0x000000, alpha: 0.35 });
  g.roundRect(x, y, w, h, r).fill(vertical(c.top, c.bottom));
  g.roundRect(x + 1.5, y + 1.5, w - 3, h - 3, r - 1.5).stroke({ color: c.edge, width: 1.5, alpha: 0.7 });
  g.roundRect(x + 4, y + 3, w - 8, h * 0.38, r - 3).fill({ color: 0xffffff, alpha: 0.12 });
  return g;
}

/** Raised button face: dark outline, flat face, lit top and left edges, shaded bottom and right edges. */
export function bevel(g, x, y, w, h, c) {
  const b = Math.max(3, Math.min(7, h * 0.13));
  const r = x + w, d = y + h;
  if (c.outline != null) g.roundRect(x - 2.5, y - 2.5, w + 5, h + 5, 6).fill(c.outline);
  g.rect(x, y, w, h).fill(c.face);
  g.poly([x, y, r, y, r - b, y + b, x + b, y + b]).fill(c.light);
  g.poly([x, y, x + b, y + b, x + b, d - b, x, d]).fill(c.light);
  g.poly([r, y, r, d, r - b, d - b, r - b, y + b]).fill(c.side);
  g.poly([x, d, x + b, d - b, r - b, d - b, r, d]).fill(c.dark);
  return g;
}

/** Draws a button face in either style: bevelled (controller) or rounded slab. */
export const face = (g, x, y, w, h, c, r) => (c.bevel ? bevel(g, x, y, w, h, c) : slab(g, x, y, w, h, c, r));

/**
 * Makes any container behave as a button: it sinks while held and settles back. With `shape` ('rect' or 'ellipse')
 * it also gets a hover glow and a ripple from the point touched, clipped to the button.
 * view.bump() plays the press for keyboard users; view.raiseFx() keeps the light above parts added later.
 */
export function pressable(view, hit, onTap, { squeeze = 0.95, shape = null, pad = 0 } = {}) {
  const [hx, hy, hw, hh] = hit;
  const cx = hx + hw / 2, cy = hy + hh / 2;
  const { x, y } = view;
  view.eventMode = 'static';
  view.cursor = 'pointer';
  view.hitArea = new Rectangle(hx - pad, hy - pad, hw + pad * 2, hh + pad * 2);

  const light = shape ? buildLight(view, hit, shape) : null;
  view.raiseFx = () => light?.raise();

  let size = 1;
  let stop = () => {};
  const place = (s, drop) => {
    size = s;
    if (squeeze < 1) view.scale.set(s);
    view.position.set(x + cx * (1 - s), y + cy * (1 - s) + drop);
  };
  const down = () => {
    stop();
    view.tint = 0xdcdcdc;
    const from = size;
    stop = tween(70, (k) => { if (!view.destroyed) place(from + (squeeze - from) * k, 1.5 * k); });
  };
  const up = () => {
    stop();
    view.tint = 0xffffff;
    const from = size;
    stop = tween(300, (k) => {
      if (!view.destroyed) place(k === 1 ? 1 : 1 - (1 - from) * Math.abs(Math.cos(k * Math.PI * 1.5)) * (1 - k), 0);
    });
  };
  let held = false;
  const release = () => { if (held) { held = false; up(); } };
  view.on('pointerdown', (e) => {
    held = true;
    down();
    const p = e.getLocalPosition(view);
    light?.ripple(p.x, p.y);
  });
  view.on('pointerup', release).on('pointerupoutside', release).on('pointercancel', release);
  // Touch screens have no hover; reacting there would leave the button lit after a tap.
  view.on('pointerover', (e) => { if (e.pointerType === 'mouse') light?.hover(true); });
  view.on('pointerout', () => light?.hover(false));
  view.on('pointertap', onTap);
  view.bump = () => { stop(); if (squeeze < 1) place(squeeze, 0); up(); light?.ripple(cx, cy); };
  return view;
}

/** The light effects of one button, masked to its shape and switched off entirely when idle. */
function buildLight(view, [x, y, w, h], shape) {
  const r = Math.min(14, h / 3);
  const outline = () => (shape === 'ellipse'
    ? new Graphics().ellipse(x + w / 2, y + h / 2, w / 2, h / 2) : new Graphics().roundRect(x, y, w, h, r));
  const fx = new Container();
  const mask = outline().fill(0xffffff);
  const glow = outline().fill(0xffffff);
  const ring = new Graphics().circle(0, 0, 100).fill(0xffffff);
  fx.eventMode = 'none';
  mask.eventMode = 'none';
  fx.addChild(glow, ring);
  fx.mask = mask;
  view.addChild(mask, fx);

  let lit = 0;
  glow.alpha = ring.alpha = 0;
  const refresh = () => {
    glow.alpha = 0.1 * lit;
    fx.visible = mask.visible = lit > 0 || ring.alpha > 0;
  };
  refresh();
  let stopHover = () => {};
  let stopRipple = () => {};
  const reach = Math.hypot(w, h);
  return {
    raise: () => view.addChild(mask, fx),
    hover(on) {
      if (!on && !lit) return;
      stopHover();
      const from = lit;
      stopHover = tween(on ? 200 : 180, (k) => {
        if (view.destroyed) return;
        lit = on ? Math.max(from, k) : from * (1 - k);
        refresh();
      });
    },
    ripple(px, py) {
      stopRipple();
      ring.position.set(px, py);
      stopRipple = tween(450, (k) => {
        if (view.destroyed) return;
        ring.scale.set((reach * (1 - (1 - k) ** 2)) / 100 + 0.05);
        ring.alpha = 0.4 * (1 - k);
        refresh();
      });
    },
  };
}

/** Standard button. */
export function button([x, y, w, h], text, onTap, size = 25, colors = PRIMARY) {
  const view = new Container({ x, y });
  view.face = face(new Graphics(), 0, 0, w, h, colors);
  view.text = label(text, size, colors.ink, colors.bevel ? { fontWeight: '800' } : { fontFamily: CONDENSED });
  view.text.position.set(w / 2, h / 2 + 1);
  fit(view.text, w - 20);
  view.addChild(view.face, view.text);
  return pressable(view, [0, 0, w, h], onTap, { shape: 'rect' });
}

// --- tiny tween runner -------------------------------------------------------------------------
// Shared by the one game on the page; the game clears it when it is rebuilt or destroyed.
const running = new Set();
export function tween(ms, step) {
  const job = { t: 0, ms, step };
  running.add(job);
  step(0);
  return () => running.delete(job);
}
export function runTweens(deltaMs) {
  for (const job of running) {
    job.t = Math.min(1, job.t + deltaMs / job.ms);
    if (job.t === 1) running.delete(job);
    job.step(job.t);
  }
}
export const stopTweens = () => running.clear();
