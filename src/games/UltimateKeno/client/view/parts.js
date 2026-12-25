// Visual pieces of the table. Each has draw-once vector art plus an update() fed from the table state.
// Where the asset manifest supplies a texture (logo, background), it replaces the vector fallback.
import { CanvasSource, Container, DOMAdapter, FillGradient, Graphics, Sprite, Texture } from 'pixi.js';
import { CARDS } from './config.js';
import { BACKGROUND_CARD_COLORS, COLORS, WATERMARK_OPACITY } from './theme.js';
import {
  CONDENSED, CONTROL, CONTROL_BUSY, CONTROL_OFF, CONTROL_STOP, DISPLAY, MUTED, THEME, bevel, button, fit, label, pressable, slab, tween, vertical,
} from './kit.js';

const ballFill = (light, mid, dark) => new FillGradient({
  type: 'radial', center: { x: 0.4, y: 0.35 }, innerRadius: 0, outerCenter: { x: 0.5, y: 0.5 }, outerRadius: 0.52,
  textureSpace: 'local',
  colorStops: [{ offset: 0, color: light }, { offset: 0.7, color: mid }, { offset: 1, color: dark }],
});
// Shared by every ball of one game. Made per game (initFills) because destroy() frees every texture it used.
let WHITE_BALL;
let HIT_BALL;
let BOARD_BALL;
export function initFills() {
  WHITE_BALL = ballFill(0xffffff, COLORS.ballWhiteBase, COLORS.ballWhiteShadow);
  HIT_BALL = ballFill(0xffe680, COLORS.ballHitGold, COLORS.ballHitAmber);
  BOARD_BALL = ballFill(0xffffff, COLORS.ballBoardTint, COLORS.ballWhiteShadow);
}

/** Fits a sprite inside a w x h box, centred on (0, 0). */
function fitSprite(texture, w, h) {
  const s = new Sprite(texture);
  s.anchor.set(0.5);
  s.scale.set(Math.min(w / texture.width, h / texture.height));
  return s;
}

// --- background --------------------------------------------------------------------------------
const BALL_R = 48; // radius the multiplier balls are drawn at; each sprite scales it down
const MAX_BALLS = 80;

/** 0..n-1 in a random order. */
function pickOrder(rng, n) {
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const css = (c) => `#${c.toString(16).padStart(6, '0')}`;

/**
 * One texture per multiplier (2X..5X): a small rounded card, coloured like the card that earns it with all cards
 * in play (A violet 2X, B green 3X, C orange 4X, D magenta 5X). Painted once on a small 2D canvas (no render
 * target, no text objects), then shared by every falling card.
 */
/** Rounded-rectangle path (CanvasRenderingContext2D.roundRect is missing on older Safari). */
function roundPath(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function multiplierTextures() {
  const res = 2; // painted at twice the size it is drawn at, so it stays sharp on high-density screens
  return [2, 3, 4, 5].map((times, i) => {
    const bg = BACKGROUND_CARD_COLORS[i];
    const card = { light: bg.highlight, face: bg.base, dark: bg.shadow };
    const size = BALL_R * 2;
    const canvas = DOMAdapter.get().createCanvas(size * res, size * res);
    const c = canvas.getContext('2d');
    c.scale(res, res);
    // A small multiplier card: rounded box in the card's colours, a darker header band, a big multiplier.
    const pad = 3, w = size - pad * 2, rad = 16;
    const fill = c.createLinearGradient(0, pad, 0, pad + w);
    fill.addColorStop(0, css(card.light));
    fill.addColorStop(0.55, css(card.face));
    fill.addColorStop(1, css(card.dark));
    roundPath(c, pad, pad, w, w, rad);
    c.fillStyle = fill; c.fill(); // borderless
    // Header band.
    c.save();
    roundPath(c, pad, pad, w, w, rad); c.clip();
    c.fillStyle = 'rgba(0,20,60,0.25)'; c.fillRect(pad, pad, w, w * 0.26);
    // Gloss across the upper half.
    const gloss = c.createLinearGradient(0, pad, 0, pad + w * 0.55);
    gloss.addColorStop(0, 'rgba(255,255,255,0.28)');
    gloss.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = gloss; c.fillRect(pad, pad + w * 0.26, w, w * 0.3);
    c.restore();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    c.font = `800 ${Math.round(size * 0.13)}px ${DISPLAY}`;
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.fillText('BONUS', BALL_R, pad + w * 0.14);
    c.font = `900 ${Math.round(size * 0.4)}px ${DISPLAY}`;
    c.fillStyle = '#ffffff';
    c.fillText(`${times}X`, BALL_R, BALL_R + 9);
    return new Texture({ source: new CanvasSource({ resource: canvas, resolution: res }) });
  });
}

/** Frees the ball textures. */
export function freeBallTextures(textures) {
  for (const t of textures) t.destroy(true);
}

/**
 * Dark charcoal field with multiplier balls (2X..5X) that fall, sway and spin across the whole screen, spread evenly
 * (one ball per column strip), fading in at the top and out at the bottom, then starting again from the top.
 * Every UI surface is opaque and drawn above it, so balls pass behind the game and never cover it.
 * Lightweight: 4 shared textures, at most 80 sprites in one batch, nothing rebuilt per frame.
 * It never takes input.
 */
export class Backdrop extends Container {
  constructor(texture, rng) {
    super();
    this.eventMode = 'none';
    this.interactiveChildren = false;
    this.rng = rng;
    this.base = new Graphics();
    this.shade = vertical(COLORS.bgTop, COLORS.bgMid, COLORS.bgBottom); // made once, stretched on resize
    this.addChild(this.base);
    this.texture = texture;
    if (texture) {
      this.image = new Sprite(texture);
      this.image.anchor.set(0.5);
      this.addChild(this.image);
    }
    // Falling multiplier balls. Ball i owns column strip i (in shuffled order), so they spread evenly.
    this.ballTextures = multiplierTextures();
    this.ballLayer = this.addChild(new Container());
    this.count = MAX_BALLS;
    const slots = pickOrder(rng, MAX_BALLS);
    this.balls = slots.map((slot) => {
      const b = this.ballLayer.addChild(new Sprite());
      b.slot = slot;
      return this.respawn(b, -0.08 + this.rng() * 1.16);
    });
    this.still = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.clock = 0;
  }

  /** Gives a ball a new multiplier, place in its column strip, depth and motion. `y` is a share of the screen height. */
  respawn(ball, y = -0.08) {
    const r = this.rng;
    const depth = 0.55 + r() * 0.45; // far balls are smaller, slower and dimmer
    ball.texture = this.ballTextures[Math.floor(r() * this.ballTextures.length)];
    ball.anchor.set(0.5);
    Object.assign(ball, {
      depth, nx: (ball.slot + 0.15 + r() * 0.7) / this.count, ny: y,
      fall: (0.03 + r() * 0.035) * depth, // shares of the fall per second: about 15-50 s top to bottom
      spin: (r() - 0.5) * 0.9 * depth, // radians per second, either way
      sway: 6 + r() * 18, swayRate: 0.3 + r() * 0.6, swayPhase: r() * Math.PI * 2,
      glow: WATERMARK_OPACITY * (0.6 + depth * 0.4), // low-opacity watermark
    });
    ball.rotation = r() * Math.PI * 2;
    return ball;
  }

  resize(w, h) {
    this.w = w; this.h = h;
    this.base.clear().rect(0, 0, w, h).fill(this.shade);
    if (this.image) {
      this.image.position.set(w / 2, h / 2);
      this.image.scale.set(Math.max(w / this.texture.width, h / this.texture.height)); // cover
    }
    // About one ball per 20,000 px² of screen; sizes follow the shorter side.
    const count = Math.round(Math.min(MAX_BALLS, Math.max(18, (w * h) / 20000)));
    const radius = Math.min(60, Math.max(20, Math.min(w, h) * 0.055));
    for (const b of this.balls) {
      b.visible = b.slot < count;
      if (!b.visible) continue;
      // Keep balls in the same place along their fall; re-spread them across the new number of columns.
      if (count !== this.count) b.nx = (b.slot + 0.15 + this.rng() * 0.7) / count;
      b.scale.set((radius * b.depth) / BALL_R);
    }
    this.count = count;
    this.shown = this.balls.filter((b) => b.visible);
    this.tick(0);
  }

  tick(seconds) {
    const dt = Math.min(seconds, 0.1); // a hidden tab or a slow frame never makes balls jump
    this.clock += dt;
    const move = this.still ? 0 : dt;
    for (const b of this.shown ?? []) {
      b.ny += b.fall * move;
      b.rotation += b.spin * move;
      if (b.ny > 1.08) this.respawn(b); // gone below the bottom: back in above the top
      b.position.set(b.nx * this.w + Math.sin(this.clock * b.swayRate + b.swayPhase) * b.sway, b.ny * this.h);
      // Fade in over the top of the screen and out over the bottom.
      const fadeIn = Math.min(1, Math.max(0, (b.ny + 0.06) / 0.14));
      const fadeOut = Math.min(1, Math.max(0, (1.06 - b.ny) / 0.16));
      b.alpha = b.glow * fadeIn * fadeOut;
    }
  }

  /**
   * Detaches the shared ball textures so destroying the scene leaves them alone, and hands them back for the owner
   * to free once.
   */
  releaseTextures() {
    for (const b of this.balls) b.texture = Texture.EMPTY;
    const textures = this.ballTextures;
    this.ballTextures = [];
    this.balls = [];
    this.shown = [];
    this.ballLayer.visible = false;
    return textures;
  }

  destroy(options) {
    freeBallTextures(this.releaseTextures()); // nothing left to free if the owner already released them
    super.destroy(options);
  }
}

// --- logo --------------------------------------------------------------------------------------
/** Original placeholder mark: a pulse line through a ring, with the game name. A texture replaces it entirely. */
export function buildLogo({ x, y, scale, image }, name, texture) {
  if (texture) {
    const [ix, iy, w, h] = image;
    texture.source.autoGenerateMipmaps = true; // drawn much smaller than the picture: stays smooth
    const picture = new Container({ x: ix + w / 2, y: iy + h / 2 });
    picture.addChild(fitSprite(texture, w, h));
    return picture;
  }
  const logo = new Container({ x, y, scale });
  // Emblem: a dark lens inside a ring of four arcs in the card colours, crossed by a glowing pulse line.
  const cy = -10, R = 40;
  const g = new Graphics();
  // Dark glass plate, so the falling background balls never clutter the name.
  g.roundRect(-128, -48, 256, 140, 22).fill({ color: 0x000000, alpha: 0.4 }); // drop shadow
  g.roundRect(-128, -52, 256, 140, 22).fill(vertical(COLORS.panelBgTop, COLORS.panelBg))
    .stroke({ color: THEME.accent, width: 1.5, alpha: 0.35 });
  g.roundRect(-122, -46, 244, 128, 18).stroke({ color: 0xffffff, width: 1, alpha: 0.06 });
  g.circle(0, cy, R + 4).fill({ color: THEME.accent, alpha: 0.06 });
  CARDS.forEach((card, i) => {
    const a0 = -Math.PI / 2 + (i * Math.PI) / 2 + 0.16, a1 = a0 + Math.PI / 2 - 0.32;
    g.moveTo(Math.cos(a0) * R, cy + Math.sin(a0) * R).arc(0, cy, R, a0, a1)
      .stroke({ color: card.light, width: 6, cap: 'round' });
  });
  g.circle(0, cy, R - 7).fill(new FillGradient({
    type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local',
    colorStops: [{ offset: 0, color: 0x173550 }, { offset: 1, color: 0x050b14 }],
  })).stroke({ color: THEME.accent, width: 1.5, alpha: 0.8 });
  // Pulse line, drawn twice: a wide soft glow, then a crisp white core.
  const pts = [-74, 0, -34, 0, -24, -18, -12, 22, 0, -36, 10, 0, 74, 0].map((v, i) => (i % 2 ? v + cy : v));
  const line = (width, color, alpha) => {
    g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.stroke({ color, width, alpha, join: 'round', cap: 'round' });
  };
  line(11, THEME.hot, 0.35);
  line(4, 0xffffff, 1);
  logo.addChild(g);
  // Name: white with a cyan glow, over a gradient KENO plate.
  const title = label(name.title, 22, 0xffffff, {
    fontFamily: DISPLAY, letterSpacing: 2, stroke: { color: 0x04121f, width: 4, join: 'round' },
    dropShadow: { color: THEME.accent, alpha: 0.75, blur: 7, distance: 0 },
  });
  title.y = 46;
  const sub = label(name.subtitle, 16, 0xffffff, { fontFamily: DISPLAY, letterSpacing: 8 });
  sub.y = 72;
  fit(title, 250);
  fit(sub, 180);
  const plateW = Math.min(190, sub.width + 44), plateH = 24;
  const plate = new Graphics().roundRect(-plateW / 2, sub.y - plateH / 2, plateW, plateH, plateH / 2).fill(new FillGradient({
    type: 'linear', start: { x: 0, y: 0 }, end: { x: 1, y: 0 }, textureSpace: 'local',
    colorStops: [{ offset: 0, color: CARDS[0].face }, { offset: 0.5, color: THEME.hot }, { offset: 1, color: CARDS[2].face }],
  })).stroke({ color: 0xffffff, width: 1.5, alpha: 0.6 });
  sub.x = 4; // letter spacing adds room after the last letter: centre the visible word
  logo.addChild(plate, title, sub);
  return logo;
}

// --- all-cards button and card tabs ------------------------------------------------------------
export function buildAllCards([x, y, w, h], onTap) {
  const view = new Container({ x, y });
  const g = slab(new Graphics(), 0, 0, w, h, MUTED);
  view.addChild(g);
  const gx = w * 0.14, gy = h * 0.12, cw = (w - gx * 2) / 2, ch = h * 0.25;
  CARDS.forEach((c, i) => {
    const px = gx + (i % 2) * cw, py = gy + (i >> 1) * ch;
    g.roundRect(px + 1, py + 1, cw - 2, ch - 2, 4).fill(c.face);
    const t = label(c.id, ch * 0.8);
    t.position.set(px + cw / 2, py + ch / 2);
    view.addChild(t);
  });
  const t = label('ALL CARDS', w * 0.16, THEME.text);
  t.position.set(w / 2, h * 0.8);
  view.addChild(fit(t, w - 12));
  return pressable(view, [0, 0, w, h], onTap, { shape: 'rect' });
}

/** Premium glossy face in a card's colours: rich three-stop fill, bright rim, strong top gloss, shaded base. */
export function glossy(g, x, y, w, h, card, r = Math.min(14, h / 3)) {
  g.roundRect(x, y + 3, w, h, r).fill({ color: 0x000000, alpha: 0.4 }); // drop shadow
  g.roundRect(x, y, w, h, r).fill(vertical(card.light, card.face, card.dark)).stroke({ color: card.dark, width: 1.5 });
  g.roundRect(x + 1.5, y + 1.5, w - 3, h - 3, r - 1.5).stroke({ color: card.borderLight, width: 1.5, alpha: 0.85 });
  g.roundRect(x + 4, y + 3, w - 8, h * 0.42, r - 3).fill({ color: 0xffffff, alpha: 0.3 }); // gloss
  g.roundRect(x + 6, y + h - 5, w - 12, 2, 1).fill({ color: 0x000000, alpha: 0.18 }); // shaded base
  return g;
}

export function buildTab([x, y, w, h], card, onTap) {
  const view = new Container({ x, y });
  const t = label(`CARD ${card.id}`, h * 0.45, 0xffffff, {
    fontWeight: '800', stroke: { color: card.dark, width: 3, join: 'round' },
    dropShadow: { color: 0x000000, alpha: 0.35, blur: 2, distance: 1.5, angle: Math.PI / 2 },
  });
  t.position.set(w / 2, h / 2);
  const ring = new Graphics()
    .roundRect(-6, -6, w + 12, h + 12, 17).stroke({ color: THEME.accent, width: 4, alpha: 0.3 }) // soft glow
    .roundRect(-3, -3, w + 6, h + 6, 14).stroke({ color: 0xffffff, width: 2.5 });
  view.addChild(glossy(new Graphics(), 0, 0, w, h, card), t, ring);
  view.setSelected = (on) => { ring.visible = on; };
  return pressable(view, [0, 0, w, h], onTap, { shape: 'rect' });
}

// --- "NEXT GAME 2X" tag inside a card ----------------------------------------------------------
/** Right-aligned at (right, y). setTimes(2) shows it with a small pop; setTimes(0) hides it. */
function buildNextGame(right, y) {
  const view = new Container({ x: right, y });
  view.visible = false;
  const big = label('', 30, THEME.gold, { anchor: [1, 0.5], fontFamily: DISPLAY, stroke: { color: 0x1a1000, width: 3, join: 'round' } });
  const top = label('', 12, THEME.gold, { anchor: [1, 0.5] });
  const bottom = label('', 12, THEME.gold, { anchor: [1, 0.5] });
  view.addChild(top, bottom, big);
  let shown = '';
  /** times: the multiplier (0 hides it); live: true while it is being played for now. */
  view.setTimes = (times, live) => {
    const key = `${times}${live}`;
    if (key === shown) return;
    shown = key;
    view.visible = times > 0;
    if (!times) return;
    big.text = `${times}X`;
    top.text = live ? 'BONUS' : 'NEXT';
    bottom.text = live ? 'ACTIVE' : 'GAME';
    top.position.set(-big.width - 6, -7);
    bottom.position.set(-big.width - 6, 7);
    tween(420, (k) => { if (!view.destroyed) view.scale.set(1 - Math.cos(k * Math.PI * 2.5) * (1 - k) ** 2); });
  };
  return view;
}

// --- "ALL CARDS BONUS 3X" label inside a card -------------------------------------------------
/** Right-aligned at (right, y). Shows the card's ALL CARDS bonus level while all cards are in play; 0 hides it. */
function buildLevelChip(right, y, card) {
  const view = new Container({ x: right, y });
  view.visible = false;
  const g = new Graphics();
  const small = label('ALL CARDS', 10, COLORS.textWhite, { anchor: [1, 0.5], letterSpacing: 1 });
  const big = label('', 15, COLORS.textWhite, { anchor: [1, 0.5], fontFamily: DISPLAY });
  view.addChild(g, small, big);
  let shown = -1;
  view.setLevel = (level) => {
    if (level === shown) return;
    shown = level;
    view.visible = level > 0;
    if (!level) return;
    big.text = `${level}X BONUS`;
    big.position.set(-10, 0);
    small.position.set(-big.width - 18, 0);
    const width = big.width + small.width + 30;
    g.clear().roundRect(-width, -12, width, 24, 12).fill(card.dark).stroke({ color: card.light, width: 1.5 });
  };
  return view;
}

// --- card information panel --------------------------------------------------------------------
export class CardPanel extends Container {
  constructor([x, y, w, h], card, maxPicks, onTap) {
    super({ x, y });
    const badge = 76;
    const g = new Graphics();
    g.roundRect(0, 4, w, h, 12).fill({ color: 0x000000, alpha: 0.4 }); // soft drop shadow
    g.roundRect(0, 0, w, h, 12).fill(vertical(COLORS.panelBgTop, COLORS.panelBg)).stroke({ color: card.border, width: 2 });
    g.roundRect(2, 1.5, w - 4, 3, 1.5).fill({ color: card.borderLight, alpha: 0.8 }); // lit top edge
    g.roundRect(0, 0, badge, h, 12).fill(vertical(card.light, card.face, card.dark));
    g.rect(badge - 12, 0, 12, h).fill(card.dark);
    g.roundRect(1.5, 1.5, badge - 3, h - 3, 11).stroke({ color: card.borderLight, width: 1.5, alpha: 0.6 }); // bright rim
    g.roundRect(4, 4, badge - 12, h * 0.42, 9).fill({ color: 0xffffff, alpha: 0.28 }); // gloss on the badge
    g.rect(badge, 6, 1, h - 12).fill({ color: 0xffffff, alpha: 0.08 }); // divider
    this.ring = new Graphics()
      .roundRect(-5, -5, w + 10, h + 10, 16).stroke({ color: THEME.accent, width: 4, alpha: 0.3 })
      .roundRect(-2, -2, w + 4, h + 4, 14).stroke({ color: 0xffffff, width: 2.5 });

    const cardText = label('CARD', 15);
    cardText.position.set(badge / 2 - 5, h * 0.3);
    const letter = label(card.id, 44);
    letter.position.set(badge / 2 - 5, h * 0.62);
    this.addChild(g, cardText, letter);

    const size = 15, row = (h - 44) / 3.4;
    const line = (name, i) => {
      const left = label(name, size, COLORS.textWhite, { anchor: 0 });
      const right = label('', size, THEME.text, { anchor: 1 });
      left.position.set(badge + 8, 16 + i * row);
      right.position.set(badge + 120, left.y);
      this.addChild(left, right);
      return { left, right };
    };
    this.marked = line('PICKED:', 0);
    this.hits = line('HITS:', 1);
    this.won = line('WIN:', 2);

    this.balls = Array.from({ length: maxPicks }, (_, i) => {
      const step = Math.min(29.3, (w - badge - 10) / maxPicks);
      const b = new Container({ x: badge + 19 + i * step, y: h - 18 });
      b.white = new Graphics().circle(0, 0, 11.5).fill(WHITE_BALL);
      b.gold = new Graphics().circle(0, 0, 11.5).fill(HIT_BALL);
      b.text = label('', 12.5, COLORS.textBlack);
      b.addChild(b.white, b.gold, b.text);
      return this.addChild(b);
    });

    // Everything so far dims when the card is not in play; the notice and ring stay bright.
    this.art = new Container();
    this.art.addChild(...[...this.children]);
    this.out = label('NOT IN PLAY', 17, THEME.text, { anchor: 0 });
    this.out.position.set(badge + 8, 16 + row * 1.4);
    this.nextGame = buildNextGame(w - 10, 22);
    this.level = buildLevelChip(w - 10, 16 + row * 2, card);
    this.art.addChild(this.nextGame, this.level);
    this.won.right.anchor.set(0, 0.5);
    this.won.right.style.fill = THEME.gold;
    // WIN indicator: yellow, bold, with a glow, shown only on a card that won this round.
    this.won.left.text = 'WIN';
    Object.assign(this.won.left.style, { fill: THEME.gold, fontWeight: '900', dropShadow: { color: THEME.gold, alpha: 0.7, blur: 6, distance: 0 } });
    this.won.right.style.fontWeight = '900';
    this.won.right.x = this.won.left.x + this.won.left.width + 8;
    this.winRoom = w - 10 - this.won.right.x;
    // Solid backing, not dimmed: the moving background never shows through a card that is not in play.
    const back = new Graphics().roundRect(0, 0, w, h, 12).fill(COLORS.panelBg);
    this.addChild(back, this.art, this.out, this.ring);
    pressable(this, [0, 0, w, h], onTap, { squeeze: 0.985 });
  }

  update({ marks, playing, drawn, hits, win, bonus, bonusLive, level = 0, selected, showHits }) {
    this.nextGame.setTimes(bonus, bonusLive);
    this.level.setLevel(level);
    const set = (t, v) => { if (t.text !== `${v}`) t.text = `${v}`; };
    set(this.marked.right, marks.length);
    set(this.hits.right, hits);
    if (this.won.right.text !== win || this.won.level !== level) {
      if (win && !this.won.right.text) {
        // Pop in when the round's win is shown.
        tween(450, (k) => {
          if (this.destroyed) return;
          const pop = 1 + 0.35 * Math.sin(k * Math.PI) * (1 - k * 0.5);
          this.won.left.scale.set(pop);
        });
      }
      this.won.right.text = win;
      this.won.level = level;
      fit(this.won.right, this.winRoom - (level ? this.level.width + 8 : 0)); // stays clear of the bonus label
    }
    this.hits.left.visible = this.hits.right.visible = showHits;
    this.won.left.visible = this.won.right.visible = win !== '';
    this.balls.forEach((b, i) => {
      b.visible = i < marks.length;
      if (!b.visible) return;
      set(b.text, marks[i]);
      b.gold.visible = drawn.has(marks[i]);
      b.white.visible = !b.gold.visible;
    });
    this.ring.visible = selected;
    this.out.visible = !playing;
    this.art.alpha = playing ? 1 : 0.7; // still clearly dimmed when not in play, without washing the colours out
  }
}

// --- number board ------------------------------------------------------------------------------
export class Cell extends Container {
  constructor(n, x, y, w, h, onTap) {
    super({ x: x + w / 2, y: y + h / 2 });
    this.n = n;
    const face = (top, bottom, edge) => new Graphics()
      .roundRect(-w / 2, -h / 2, w, h, 9).fill(vertical(top, bottom)).stroke({ color: edge, width: 1.5 })
      .roundRect(-w / 2 + 4, -h / 2 + 3, w - 8, h * 0.4, 7).fill({ color: 0xffffff, alpha: 0.07 }); // glass highlight
    this.plain = face(COLORS.tileTop, COLORS.tileBottom, COLORS.tileEdge);
    this.lit = face(COLORS.tileDrawnTop, COLORS.tileDrawnBottom, COLORS.tileDrawnEdge);
    this.number = label(`${n}`, h * 0.5, THEME.text);
    this.ball = new Container();
    // White fill with a dark edge, so a tint colours the letter and leaves the edge dark.
    this.letter = label('', h * 0.45, 0xffffff, { stroke: { color: 0x000000, width: 2.5, join: 'round' } });
    this.star = new Graphics();
    for (let i = 0; i < 5; i++) {
      const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
      this.star.moveTo(0, 0).lineTo(Math.cos(a) * h * 0.2, Math.sin(a) * h * 0.2);
    }
    this.star.stroke({ color: 0x1a2a3a, width: h * 0.09 });
    this.ball.addChild(new Graphics().circle(0, 0, h * 0.37).fill(BOARD_BALL), this.letter, this.star);
    this.addChild(this.plain, this.lit, this.number, this.ball);
    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.on('pointertap', onTap);
  }

  /** `mark` is '', a card letter or '*' for a number on several cards; `flash` cross-fades the ball with the number. */
  update(mark, color, drawn, flash) {
    this.lit.visible = drawn;
    this.plain.visible = !drawn;
    this.number.tint = drawn ? COLORS.tileDrawnInk : 0xffffff; // dark figures on the bright drawn tile
    this.mark = mark;
    this.flash = flash;
    this.ball.visible = mark !== '';
    if (mark) {
      if (this.letter.text !== mark) this.letter.text = mark;
      this.letter.visible = mark !== '*';
      this.star.visible = mark === '*';
      this.letter.tint = color;
    }
    this.fade(1);
  }
  fade(ballAlpha) {
    const a = this.mark ? (this.flash ? ballAlpha : 1) : 0;
    this.ball.alpha = a;
    this.number.alpha = 1 - a;
    this.number.visible = a < 1;
  }
}

export function buildBoard({ x, y, cw, ch, gap }, onTap) {
  const view = new Container({ x, y });
  const g = new Graphics();
  const cells = [];
  view.addChild(g);
  for (let half = 0; half < 2; half++) {
    const top = half * (ch * 4 + gap);
    g.roundRect(-6, top - 1, cw * 10 + 12, ch * 4 + 12, 14).fill({ color: 0x000000, alpha: 0.4 }); // drop shadow
    g.roundRect(-6, top - 6, cw * 10 + 12, ch * 4 + 12, 14).fill(vertical(COLORS.boardTop, COLORS.boardBg))
      .stroke({ color: COLORS.boardEdge, width: 1.5, alpha: 0.6 });
  }
  for (let n = 1; n <= 80; n++) {
    const i = n - 1, row = Math.floor(i / 10);
    const cy = row * ch + (row > 3 ? gap : 0);
    const cell = new Cell(n, (i % 10) * cw + 2, cy + 2, cw - 4, ch - 4, () => onTap(n));
    cells[n] = view.addChild(cell);
  }
  return { view, cells };
}

// --- bottom controls ---------------------------------------------------------------------------
/** The controller's displays (win, balance, bet per card). `[x, y, w, h]` is the controller area, kept for callers. */
export function buildConsole([x, y, w, h], wells) {
  // Clean and borderless: no outer box or strip, just the displays (win, balance, bet) as plain panels.
  const g = new Graphics();
  for (const [wx, wy, ww, wh] of wells) g.roundRect(wx, wy, ww, wh, 10).fill(COLORS.wellBg);
  return g;
}

/** The bet per card in a pill. Touching it steps to the next allowed bet. */
export function buildBetAmount({ x, y, rx, ry, scale }, onTap) {
  const view = new Container({ x, y });
  view.addChild(new Graphics()
    .roundRect(-rx, -ry, rx * 2, ry * 2, ry).fill(COLORS.coinBtnRim)
    .roundRect(-rx + 4, -ry + 4, rx * 2 - 8, ry * 2 - 8, ry - 4).fill(vertical(0xfff59d, COLORS.coinBtnYellow, COLORS.coinBtnYellow)));
  const amount = label('', 30 * scale, CONTROL.ink, { fontWeight: '800' });
  const holder = new Container();
  holder.addChild(amount);
  view.addChild(holder);
  let stop = () => {};
  view.setAmount = (text) => {
    if (amount.text === text) return;
    const first = amount.text === '';
    amount.text = text;
    amount.scale.set(1);
    amount.scale.set(Math.min(1, (rx * 1.7) / amount.width));
    if (first) return;
    stop();
    stop = tween(240, (k) => { if (!view.destroyed) holder.scale.set(1 - 0.18 * Math.sin(k * Math.PI)); });
  };
  return pressable(view, [-rx, -ry, rx * 2, ry * 2], onTap, { shape: 'rect' });
}


/** Small + or - button. */
export function buildStep(rect, sign, onTap) {
  const [x, y, w, h] = rect;
  const view = new Container({ x, y });
  const arm = Math.min(w, h) * 0.24, thick = Math.min(w, h) * 0.12;
  const g = bevel(new Graphics(), 0, 0, w, h, CONTROL);
  g.rect(w / 2 - arm, h / 2 - thick / 2, arm * 2, thick).fill(CONTROL.ink);
  if (sign > 0) g.rect(w / 2 - thick / 2, h / 2 - arm, thick, arm * 2).fill(CONTROL.ink);
  view.addChild(g);
  view.setEnabled = (on) => { view.alpha = on ? 1 : 0.4; view.cursor = on ? 'pointer' : 'default'; };
  return pressable(view, [0, 0, w, h], onTap, { shape: 'rect', pad: 5, squeeze: 0.9 });
}

/** The host's menu button: three bars. */
export function buildMenu([x, y, w, h], onTap) {
  const view = new Container({ x, y });
  const g = bevel(new Graphics(), 0, 0, w, h, CONTROL);
  const bar = h * 0.09, half = h * 0.25;
  for (const row of [-1, 0, 1]) g.roundRect(w / 2 - half, h / 2 + row * h * 0.18 - bar / 2, half * 2, bar, bar / 2).fill(CONTROL.ink);
  view.addChild(g);
  return pressable(view, [0, 0, w, h], onTap, { shape: 'rect', pad: 4, squeeze: 0.9 });
}

/** Diagonal stripes that slide along inside a button. */
function buildStripes(w, h, color, alpha) {
  const view = new Container();
  const step = h * 0.62;
  const g = new Graphics();
  for (let x = -h - step * 2; x < w + step; x += step) {
    g.poly([x + h, 0, x + h + step / 2, 0, x + step / 2, h, x, h]).fill({ color, alpha });
  }
  const mask = new Graphics().roundRect(4, 4, w - 8, h - 8, 10).fill(0xffffff);
  g.mask = mask;
  view.addChild(mask, g);
  view.slide = (clock) => { g.x = (clock * step * 0.9) % step; };
  return view;
}

/** PLAY. 'ready', 'off' (nothing to play yet) or 'busy' (waiting for the host, then revealing). */
export function buildStart(rect, onTap, size) {
  const [, , w, h] = rect;
  const view = button(rect, 'PLAY', onTap, size, CONTROL);
  const off = bevel(new Graphics(), 0, 0, w, h, CONTROL_OFF);
  view.addChildAt(off, 1);
  const busy = new Container();
  const stripes = buildStripes(w, h, 0xffffff, 0.12);
  const text = label('PLAYING', size * 0.92, CONTROL_BUSY.ink, { fontWeight: '800' });
  fit(text, w - 30);
  text.position.set(w / 2, h / 2 + 1);
  busy.addChild(bevel(new Graphics(), 0, 0, w, h, CONTROL_BUSY), stripes, text);
  view.addChild(busy);
  view.raiseFx();
  view.setState = (state) => {
    off.visible = state === 'off';
    view.text.visible = state !== 'busy';
    view.text.alpha = state === 'off' ? 0.5 : 1;
    view.text.style.fill = state === 'off' ? CONTROL_OFF.ink : CONTROL.ink;
    busy.visible = state === 'busy';
  };
  view.animate = (clock) => { if (busy.visible) stripes.slide(clock); };
  return view;
}

/** AUTO PLAY. While it runs it turns into a STOP AUTO button with a gentle pulse. */
export function buildAuto(rect, onTap, size) {
  const [, , w, h] = rect;
  const view = button(rect, 'AUTO PLAY', onTap, size, CONTROL);
  const on = new Container();
  const stripes = buildStripes(w, h, 0xffffff, 0.1);
  const text = label('STOP AUTO', size, CONTROL_STOP.ink, { fontWeight: '800' });
  text.position.set(w / 2, h / 2 + 1);
  fit(text, w - 20);
  on.addChild(bevel(new Graphics(), 0, 0, w, h, CONTROL_STOP), stripes, text);
  view.addChild(on);
  view.raiseFx();
  view.setActive = (active) => { on.visible = active; view.text.visible = !active; };
  view.animate = (clock) => { if (on.visible) stripes.slide(clock); };
  return view;
}
