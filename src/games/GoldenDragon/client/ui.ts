// Small display helpers shared by the HUD and panels.
import { Container, Graphics, Text, type TextStyleOptions } from 'pixi.js';
import { GAME, THEME } from './config';
import type { Tweens } from './tween';
import { ease } from './tween';

export const DEFAULT_FONT = ['Trebuchet MS', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'];

export interface LabelOptions extends TextStyleOptions {
  anchor?: [number, number];
  shadow?: boolean;
}

/** Text with a soft drop shadow, centred by default. */
export function label(text: string, size: number, color: number, font: string[], opts: LabelOptions = {}): Text {
  const { anchor = [0.5, 0.5], shadow = true, ...style } = opts;
  const t = new Text({
    text,
    resolution: 2,
    style: {
      fontFamily: font,
      fontSize: size,
      fontWeight: 'bold',
      fill: color,
      padding: 6,
      ...(shadow ? { dropShadow: { color: 0x000000, alpha: 0.6, blur: 2, distance: 2, angle: Math.PI / 2 } } : {}),
      ...style,
    },
  });
  t.anchor.set(...anchor);
  return t;
}

export interface Pressable extends Container {
  setEnabled(on: boolean): void;
}

/** Makes `c` a button: press feedback, tap handler, and an enabled state. */
export function pressable<T extends Container>(c: T, tweens: Tweens, onTap?: () => void): T & Pressable {
  const b = c as T & Pressable;
  b.eventMode = 'static';
  b.cursor = 'pointer';
  const up = () => tweens.to(b.scale, { x: 1, y: 1 }, { duration: 0.18, ease: (t) => ease.outBack(t, 3) });
  b.on('pointerdown', () => {
    tweens.killOf(b.scale);
    b.scale.set(0.93);
  });
  b.on('pointerup', up).on('pointerupoutside', up).on('pointercancel', up);
  if (onTap) b.on('pointertap', onTap);
  b.setEnabled = (on: boolean) => {
    b.eventMode = on ? 'static' : 'none';
    b.alpha = on ? 1 : 0.45;
  };
  return b;
}

/** A flat rounded text button for panels. */
export function textButton(text: string, w: number, h: number, font: string[], tweens: Tweens, onTap: () => void): Container & Pressable & { caption: Text } {
  const c = new Container() as Container & { caption: Text };
  c.addChild(new Graphics()
    .roundRect(-w / 2, -h / 2, w, h, h / 3).fill(THEME.gold)
    .roundRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6, h / 3).fill(THEME.slate)
    .roundRect(-w / 2 + 5, -h / 2 + 5, w - 10, h / 2 - 5, h / 4).fill({ color: 0xffffff, alpha: 0.08 }));
  c.caption = label(text, h * 0.4, THEME.amber, font, { shadow: false });
  c.addChild(c.caption);
  return pressable(c, tweens, onTap);
}

/** A soft round glow texture source, drawn once per instance. */
export function glowCanvas(size = 128): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const m = size / 2;
  const r = g.createRadialGradient(m, m, 0, m, m, m);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.5, 'rgba(255,255,255,.35)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, size, size);
  return c;
}

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: GAME.currency });

/** Amounts in US dollars: $0.10, $1,234.50. */
export const defaultFormat = (n: number) => USD.format(n);
