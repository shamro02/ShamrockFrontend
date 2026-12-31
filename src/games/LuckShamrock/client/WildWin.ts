import { Container, Graphics, Sprite } from 'pixi.js';
import { tex } from './assets';
import { CELL_H, CELL_W } from './layout';

/** Timeline in seconds at normal speed. */
const FLIP = 0.42;
const BOUNCE_END = 0.66;
const SHINE_AT = 0.5, SHINE = 0.42;
const PULSE_AT = 0.78, PULSE = 0.5;
const TURBO = 1.7;
/** The lettering repeats its flip and shine this often until the win is cleared. */
const CYCLE = 3.4;

/** The pot rocks around its base: degrees each way, sideways shift in art pixels, seconds per swing there and back. */
const ROCK = 4.5 * Math.PI / 180, SHIFT = 5, SWING = 1.5;
const POT_BASE = { x: 325 - 293, y: 425 - 240 };

/** Middle of the lettering in the 586x480 symbol, measured from its centre. The text turns around this line. */
const TEXT_Y = 376 - 240;
const GOLD = 0xffd24a;

const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** 0 -> 1 -> 0 over the span. */
const hump = (t: number, at: number, span: number) => Math.sin(clamp((t - at) / span) * Math.PI);

/** The winning WILD in one cell: its lettering flips over, bounces, flashes and settles while the pot rocks, inside a glowing frame.
 *  Everything loops until the next spin. */
export class WildWin {
  /** Sits over the symbol; the caller keeps its scale equal to the symbol's. */
  readonly symbol = new Container();
  /** White-and-green glowing border, drawn over the normal win frame. */
  readonly frame = new Container();
  private pot = sprite('fx_wild_pot');
  private text = new Container();
  private glow = sprite('fx_wild_glow');
  private flash = sprite('fx_wild_white');
  private band = new Graphics();
  private bandMask = sprite('fx_wild_white');
  private halo = new Graphics();
  private rim = new Graphics();
  private time = 0;
  private swing = 0;
  private speed = 1;

  constructor(x: number, y: number) {
    this.symbol.position.set(x, y);
    this.frame.position.set(x, y);
    this.glow.tint = GOLD;
    this.glow.blendMode = this.flash.blendMode = this.band.blendMode = 'add';
    // A slanted streak: soft at the sides, bright in the middle.
    for (const [w, a] of [[120, 0.25], [74, 0.45], [30, 0.9]] as const) this.band.poly([-w / 2 + 40, -120, w / 2 + 40, -120, w / 2 - 40, 120, -w / 2 - 40, 120]).fill({ color: 0xffffff, alpha: a });
    this.band.y = TEXT_Y;
    this.band.mask = this.bandMask;
    this.text.pivot.y = this.text.y = TEXT_Y;
    this.text.addChild(this.glow, sprite('fx_wild_text'), this.flash, this.band, this.bandMask);
    this.pot.pivot.copyFrom(POT_BASE);
    this.symbol.addChild(sprite('fx_wild_plate'), this.pot, this.text);

    const box = (g: Graphics, inset: number) => g.roundRect(-CELL_W / 2 + inset + 5, -CELL_H / 2 + inset + 1, CELL_W - inset * 2 - 10, CELL_H - inset * 2 - 2, 16);
    for (const [w, a] of [[34, 0.14], [24, 0.22], [15, 0.4]] as const) box(this.halo, 8).stroke({ width: w, color: 0x3dff2e, alpha: a });
    this.halo.blendMode = 'add';
    box(this.rim, 8).stroke({ width: 7, color: 0xffffff, alpha: 0.95 });
    box(this.rim, 8).stroke({ width: 13, color: 0xbfffb0, alpha: 0.35 });
    this.frame.addChild(this.halo, this.rim);
    this.visible = false;
  }

  get visible() { return this.symbol.visible; }
  set visible(on: boolean) { this.symbol.visible = this.frame.visible = on; }

  play(turbo: boolean) {
    this.time = this.swing = 0;
    this.speed = turbo ? TURBO : 1;
    this.update(0);
  }

  update(dt: number) {
    this.time += dt * this.speed;
    const t = this.time % CYCLE;

    // Starts from rest, so it takes over from the still symbol without a jump.
    this.swing += dt;
    const sway = Math.sin((this.swing / SWING) * Math.PI * 2) * clamp(this.swing / 0.4);
    this.pot.rotation = ROCK * sway;
    this.pot.position.set(POT_BASE.x + SHIFT * sway, POT_BASE.y);

    // One full turn (upright, upside down, upright), then a squash-and-stretch bounce.
    let sx = 1, sy = 1;
    if (t < FLIP) {
      sy = Math.cos((t / FLIP) * Math.PI * 2);
      sx = 1 + 0.07 * (1 - Math.abs(sy));
    } else if (t < BOUNCE_END) {
      const p = (t - FLIP) / (BOUNCE_END - FLIP);
      const spring = Math.sin(p * Math.PI * 2) * (1 - p);
      sy = 1 + 0.32 * spring;
      sx = 1 - 0.09 * spring;
    }
    const pop = hump(t, PULSE_AT, PULSE);
    this.text.scale.set(sx * (1 + 0.05 * pop), sy * (1 + 0.05 * pop));

    const sweep = (t - SHINE_AT) / SHINE;
    this.band.visible = this.bandMask.visible = sweep > 0 && sweep < 1;
    this.band.x = -330 + 660 * clamp(sweep);
    this.flash.alpha = 0.75 * hump(t, SHINE_AT + SHINE * 0.45, 0.38);
    this.flash.visible = this.flash.alpha > 0;

    const settled = clamp((this.time - PULSE_AT) / PULSE), breathe = 0.5 + 0.5 * Math.sin(this.time * 5);
    this.glow.alpha = Math.max(pop, settled * (0.38 + 0.2 * breathe));

    // The border flares with the flip and the flash, then keeps pulsing.
    const flare = Math.max(hump(t, 0, FLIP), hump(t, SHINE_AT, SHINE + 0.2));
    this.halo.alpha = 0.55 + 0.45 * Math.max(flare, breathe);
    this.rim.alpha = Math.max(flare, 0.35 + 0.45 * breathe);
  }
}

function sprite(name: Parameters<typeof tex>[0]) {
  const s = new Sprite(tex(name));
  s.anchor.set(0.5);
  return s;
}
