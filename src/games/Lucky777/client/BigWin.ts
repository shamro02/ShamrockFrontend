import { Container, Rectangle, Sprite, Texture } from 'pixi.js';
import type { FrameLight } from './FrameLight';
import { BIG_WIN_SECONDS } from './winShow';

const WORD = 'INCREDIBLE';
const FONT = '"Lilita One"';
const POP_S = 0.55;
const FADE_S = 0.8;

const COINS = 110;
/** Thrown out from behind the banner at the start. */
const BURST = 46;
/** Then this many a second fall from above. */
const RAIN = 24;
const COIN_FRAMES = 24;
const COIN_PX = 96;

interface Coin { sprite: Sprite; vx: number; vy: number; angle: number; spin: number; roll: number; size: number; live: boolean }
/** The reel frame on the screen: its middle, top edge and size. */
interface FrameBox { x: number; top: number; width: number; height: number }

/** The banner is drawn with the game's title font, so that has to be there first. */
export const loadBannerFont = () => document.fonts.load(`100px ${FONT}`, WORD).catch(() => []);

/** The Big Win celebration: INCREDIBLE banner, gold coins over the whole screen, and the frame light. */
export class BigWin {
  readonly view = new Container();
  private readonly banner = new Sprite(bannerTexture());
  private readonly coins: Coin[] = [];
  private readonly frames = coinTextures();
  private readonly light: FrameLight;
  private readonly onChange: (on: boolean) => void;
  private width = 1;
  private height = 1;
  private frame: FrameBox = { x: 0, top: 0, width: 1, height: 1 };
  private bannerScale = 1;
  private running = false;
  private fading = false;
  private time = 0;
  private due = 0;

  /** `onChange` hears when the banner comes and goes. */
  constructor(light: FrameLight, onChange: (on: boolean) => void) {
    this.light = light;
    this.onChange = onChange;
    this.view.visible = false;
    this.banner.anchor.set(0.5);
    for (let i = 0; i < COINS; i++) {
      const sprite = new Sprite(this.frames[0]);
      sprite.anchor.set(0.5);
      sprite.visible = false;
      this.coins.push({ sprite, vx: 0, vy: 0, angle: 0, spin: 0, roll: 0, size: 1, live: false });
    }
    // some coins pass behind the banner, most in front
    const behind = this.coins.slice(0, COINS / 4).map((c) => c.sprite);
    const front = this.coins.slice(COINS / 4).map((c) => c.sprite);
    this.view.addChild(...behind, this.banner, ...front);
  }

  layout(width: number, height: number, frame: FrameBox): void {
    this.width = width;
    this.height = height;
    this.frame = frame;
    const { texture } = this.banner;
    this.bannerScale = Math.min((frame.width * 0.74) / texture.width, (frame.height * 0.27) / texture.height);
    const half = (texture.height * this.bannerScale) / 2;
    this.banner.position.set(frame.x, Math.max(half + 2, frame.top - half * 0.3));
  }

  start(): void {
    this.stop();
    this.running = true;
    this.view.visible = true;
    this.view.alpha = 1;
    this.light.start();
    this.onChange(true);
    for (let i = 0; i < BURST; i++) this.throwCoin(true);
    this.update(0);
  }

  /** Everything gone at once. */
  stop(): void {
    this.light.stop();
    if (!this.running) return;
    this.running = false;
    this.fading = false;
    this.time = 0;
    this.due = 0;
    this.view.visible = false;
    for (const coin of this.coins) coin.live = coin.sprite.visible = false;
    this.onChange(false);
  }

  /** The pictures drawn here belong to it. */
  destroy(): void {
    this.banner.texture.destroy(true);
    this.frames.forEach((t, i) => t.destroy(i === 0));
  }

  update(dt: number): void {
    if (!this.running) return;
    this.time += dt;
    const over = this.time - BIG_WIN_SECONDS;
    if (over >= FADE_S) return this.stop();
    if (over >= 0 && !this.fading) {
      this.fading = true;
      this.light.finish();
    }
    this.view.alpha = Math.min(1, 1 - over / FADE_S);

    // pops past its size and settles, then breathes
    const u = Math.min(1, this.time / POP_S) - 1;
    const pop = 1 + 3.4 * u ** 3 + 2.4 * u ** 2;
    this.banner.scale.set(this.bannerScale * Math.max(0, pop) * (1 + 0.025 * Math.sin(this.time * 5)));
    this.banner.rotation = 0.012 * Math.sin(this.time * 2.6);

    if (!this.fading) {
      this.due += dt * RAIN;
      for (; this.due >= 1; this.due--) this.throwCoin(false);
    }
    this.moveCoins(dt);
  }

  private throwCoin(burst: boolean): void {
    const free = this.coins.filter((c) => !c.live);
    if (!free.length) return;
    const coin = free[Math.floor(Math.random() * free.length)];
    const { width, height, frame } = this;
    const size = Math.min(54, Math.max(22, Math.min(width, height * 1.4) * 0.05)) * (0.65 + Math.random() * 0.6);
    coin.live = coin.sprite.visible = true;
    coin.size = size / COIN_PX;
    coin.angle = Math.random() * Math.PI;
    coin.spin = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 7);
    coin.roll = (Math.random() - 0.5) * 3;
    coin.sprite.rotation = Math.random() * Math.PI * 2;
    coin.sprite.scale.set(coin.size);
    if (burst) {
      const way = Math.random() * Math.PI * 2;
      const speed = (0.35 + Math.random() * 0.75) * height;
      coin.vx = Math.cos(way) * speed * Math.max(1, (0.7 * width) / height);
      coin.vy = Math.sin(way) * speed * 0.7 - height * 0.3;
      coin.sprite.position.set(frame.x + (Math.random() - 0.5) * frame.width * 0.5, frame.top + frame.height * 0.3);
    } else {
      coin.vx = (Math.random() - 0.5) * width * 0.12;
      coin.vy = height * (0.1 + Math.random() * 0.25);
      coin.sprite.position.set(Math.random() * width, -size);
    }
  }

  private moveCoins(dt: number): void {
    const edge = 60;
    for (const coin of this.coins) {
      if (!coin.live) continue;
      const { sprite } = coin;
      coin.vy += this.height * 0.75 * dt;
      sprite.x += coin.vx * dt;
      sprite.y += coin.vy * dt;
      sprite.rotation += coin.roll * dt;
      coin.angle += coin.spin * dt;
      const half = coin.angle / Math.PI; // both faces look the same
      sprite.texture = this.frames[Math.floor((half - Math.floor(half)) * COIN_FRAMES) % COIN_FRAMES];
      if (sprite.y > this.height + edge || sprite.x < -edge || sprite.x > this.width + edge) coin.live = sprite.visible = false;
    }
  }
}

function canvas2d(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')!];
}

/** Chunky gold letters on a deep green side, with a gold glow. */
function bannerTexture(): Texture {
  const font = `220px ${FONT}, "Arial Black", sans-serif`;
  const [canvas, g] = canvas2d(1480, 340);
  const setup = () => {
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    g.letterSpacing = '6px';
  };
  setup();
  const fit = Math.min(1, 1340 / g.measureText(WORD).width);
  const x = canvas.width / 2;
  const y = 232;
  const write = (how: 'fill' | 'stroke', dy: number) => {
    g.save();
    g.translate(x, y + dy);
    g.scale(fit, 1);
    if (how === 'fill') g.fillText(WORD, 0, 0);
    else g.strokeText(WORD, 0, 0);
    g.restore();
  };

  g.shadowColor = 'rgba(255, 205, 70, .95)';
  g.shadowBlur = 42;
  g.lineWidth = 34;
  g.strokeStyle = '#06361a';
  write('stroke', 12);
  g.shadowBlur = 0;
  g.shadowColor = 'transparent';

  const DEPTH = 26;
  for (let i = DEPTH; i >= 0; i--) {
    g.strokeStyle = i > DEPTH - 5 ? '#04270f' : i > 6 ? '#0c6b2e' : '#1fa64a';
    g.lineWidth = 30;
    write('stroke', i);
  }
  g.lineWidth = 15;
  g.strokeStyle = '#fff3b0';
  write('stroke', 0);
  g.lineWidth = 8;
  g.strokeStyle = '#a65c00';
  write('stroke', 0);
  const gold = g.createLinearGradient(0, -158, 0, 4);
  for (const [at, color] of [[0, '#fffbe0'], [0.3, '#ffe873'], [0.52, '#ffc527'], [0.55, '#f29a0c'], [0.8, '#ffc838'], [1, '#fff0a0']] as const) gold.addColorStop(at, color);
  g.fillStyle = gold;
  write('fill', 0);

  const texture = Texture.from(canvas, true);
  texture.source.autoGenerateMipmaps = true;
  return texture;
}

/** A thick gold coin, half a turn of it in COIN_FRAMES steps. */
function coinTextures(): Texture[] {
  const [canvas, g] = canvas2d(COIN_PX * COIN_FRAMES, COIN_PX);
  const R = 42;
  const THICK = 11;
  for (let i = 0; i < COIN_FRAMES; i++) {
    const turn = ((i + 0.5) / COIN_FRAMES) * Math.PI;
    const sin = Math.sin(turn);
    const flat = Math.abs(Math.cos(turn));
    const near = Math.cos(turn) > 0 ? 1 : -1; // which side the visible face is on
    const disc = (r: number) => {
      g.beginPath();
      g.ellipse(0, 0, r * flat, r, 0, 0, Math.PI * 2);
    };
    g.save();
    g.translate((i + 0.5) * COIN_PX, COIN_PX / 2);

    // the edge, from the far side to the near one
    for (let k = 0; k <= THICK; k++) {
      g.save();
      g.translate((k - THICK / 2) * sin * near, 0);
      disc(R);
      const edge = g.createLinearGradient(0, -R, 0, R);
      edge.addColorStop(0, '#ffd964');
      edge.addColorStop(0.35, k % 3 ? '#d98a10' : '#a85f05');
      edge.addColorStop(1, '#6e3a02');
      g.fillStyle = edge;
      g.fill();
      g.restore();
    }

    g.translate((THICK / 2) * sin * near, 0);
    const face = g.createLinearGradient(-R * flat, -R, R * flat, R);
    face.addColorStop(0, '#fff6b8');
    face.addColorStop(0.35, '#ffd23e');
    face.addColorStop(0.7, '#f0a013');
    face.addColorStop(1, '#ffdf70');
    disc(R);
    g.fillStyle = face;
    g.fill();
    disc(R * 0.76);
    g.fillStyle = 'rgba(196, 112, 0, .38)';
    g.fill();
    g.lineWidth = 2.5;
    g.strokeStyle = '#b26a04';
    g.stroke();
    g.scale(flat, 1);
    g.font = `50px ${FONT}, "Arial Black", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#9a5600';
    g.fillText('7', 2, 5);
    g.fillStyle = '#fff0a0';
    g.fillText('7', 0, 3);
    g.restore();
  }
  const { source } = Texture.from(canvas, true);
  source.autoGenerateMipmaps = true;
  return Array.from({ length: COIN_FRAMES }, (_, i) => new Texture({ source, frame: new Rectangle(i * COIN_PX, 0, COIN_PX, COIN_PX) }));
}
