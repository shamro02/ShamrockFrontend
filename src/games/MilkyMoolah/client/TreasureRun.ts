import { Container, FillGradient, Graphics, Rectangle, Sprite, Text, Texture, type Renderer, type Ticker } from 'pixi.js';
import { BONUS_SLOTS, cents, fruitPrize, type Bonus, type BonusFruit, type Lane } from '../math';
import type { Textures } from './assets';
import { sfx } from './audio';
import { Farmer } from './Farmer';
import { BOARD_CX, money, STAGE_H, STAGE_W } from './layout';
import { Particles } from './Particles';
import { fire, inQuad, linear, outBack, outCubic, type Ease, type Tweens } from './tween';

// Sub-images inside bonus_bg_farm_track.webp and bonus_fruit_pile.webp.
const FAR = new Rectangle(0, 0, 1706, 420);
const TRACK = new Rectangle(0, 420, 796, 660);
const FORK = new Rectangle(796, 420, 796, 660);
const PILE = new Rectangle(0, 0, 640, 400);
const FRUITS = ['watermelon', 'grapes', 'strawberry', 'pepper', 'banana', 'apple', 'tomato', 'pear'] as const;
type Fruit = (typeof FRUITS)[number];

const LANES = [598, 785, 975];         // fruit centre line of each lane
const TRACTOR_X = 32;
const TRACTOR_Y = 397;                 // top of the tractor in the middle lane
const NOSE = 430;                      // screen x where the tractor touches things
const FORK_X = 143;                    // screen x of the fork tile while the player chooses
const FIRST_FRUIT = 1960;              // just off screen when a lane is chosen
const SLOT = 150;
const CRUISE = 1.2;                    // scroll speed, px per ms
const SIZE: Record<BonusFruit, number> = { strawberry: 78, pepper: 104, grapes: 128, watermelon: 168 };
const JUICE: Record<BonusFruit, number> = { strawberry: 0xff3b45, pepper: 0xff9a1f, grapes: 0xb44bea, watermelon: 0x8fd436 };
const ART_SCALE = 0.5195;              // tractor art is 4×, shown at the 2.08× stage scale
const CAMERA_RISE = 135;
const BUMP_MS = 1300;
const LANDING = 0.7;                   // share of the bump at which the wheels touch down
/** On AUTO: how long the title and each choice of lane wait for the player (of play time). */
const AUTO_START_MS = 4000;
const AUTO_PICK_MS = 6000;
const ARROWS = [[1267, 596], [1101, 800], [925, 992]];

/** Accelerate, cruise, brake. */
const drive: Ease = (t) => {
  const a = 0.14, v = 1 / (1 - a);
  if (t < a) return (v * t * t) / (2 * a);
  if (t > 1 - a) return 1 - (v * (1 - t) ** 2) / (2 * a);
  return v * (t - a / 2);
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Tractor tilt through the crash: nose up over the mound, dip on landing, settle. */
const BUMP_TILT = [[0, 0], [0.2, -0.3], [0.45, -0.22], [LANDING, 0.07], [0.85, -0.03], [1, 0]];
const bumpTilt = (v: number) => {
  const i = Math.max(1, BUMP_TILT.findIndex(([t]) => t >= v));
  const [t0, a] = BUMP_TILT[i - 1], [t1, b] = BUMP_TILT[i];
  const k = (v - t0) / (t1 - t0);
  return mix(a, b, k * k * (3 - 2 * k));
};
/** Height over the track: one big jump, then a small bounce. */
const bumpLift = (v: number) => v < LANDING ? 165 * Math.sin((v / LANDING) * Math.PI) ** 0.85 : 14 * Math.sin(((v - LANDING) / (1 - LANDING)) * Math.PI);

/** The TREASURE RUN tractor bonus: title card, three lane choices, fruit runs and the barrier crash. */
export class TreasureRun {
  readonly view = new Container();
  private teaser = new Container();
  private teaserFruits: { s: Sprite; y: number }[] = [];
  private rays = new Graphics();
  private scene = new Container();
  /** Everything on the farm track. It moves up while the tractor is in the bottom lane, clear of the HUD. */
  private camera = new Container();
  private backdrop = new Graphics();
  private far: Sprite[] = [];
  private ground: Sprite[] = [];
  private items = new Container();
  /** Fruit thrown in front of the tractor. */
  private itemsFront = new Container();
  private tractor = new Container();
  private farmer: Farmer;
  private shadow = new Graphics().ellipse(0, 0, 215, 20).fill({ color: 0x1c0f04, alpha: 0.35 });
  private lift = 0;
  private wheels: { s: Sprite; r: number }[] = [];
  private arrows: Container[] = [];
  private title: Text;
  private choose: Text;
  private start: Text;
  private board = new Container();
  private boardText: Text;
  private flights = new Container();
  private particles: Particles;
  private frames: Texture[] = [];
  private fruit = {} as Record<Fruit, Texture>;
  private trackTex: Texture;
  private forkTex: Texture;
  private farTex: Texture;
  private pileTex: Texture;

  private scroll = 0;
  private forkTile = -1;
  private lane = 1;
  private moving = false;
  private shake = 0;
  private time = 0;
  private total = 0;
  private margin = 0;
  private pending: { s: Sprite; x: number; lane: number; fruit: BonusFruit }[] = [];
  private landings: Promise<void>[] = [];

  constructor(private tex: Textures, private tweens: Tweens, renderer: Renderer) {
    const cut = (key: keyof Textures, frame: Rectangle) => {
      const t = new Texture({ source: tex[key].source, frame });
      this.frames.push(t);
      return t;
    };
    this.farTex = cut('bonus_bg_farm_track', FAR);
    this.trackTex = cut('bonus_bg_farm_track', TRACK);
    this.forkTex = cut('bonus_bg_farm_track', FORK);
    this.pileTex = cut('bonus_fruit_pile', PILE);
    FRUITS.forEach((f, i) => { this.fruit[f] = cut('bonus_fruit_pile', new Rectangle(640 + 200 * (i % 4), 200 * Math.floor(i / 4), 200, 200)); });
    this.particles = new Particles(renderer);
    this.farmer = new Farmer(tex, tweens);
    this.view.visible = false;

    this.title = this.gold('TREASURE\nRUN', 190);
    this.choose = this.gold('CHOOSE\nDIRECTION', 128);
    this.boardText = this.gold(money(0), 150);
    this.start = this.gold('TAP TO START', 74);
    this.buildTeaser();
    this.buildScene();
    this.view.addChild(this.scene, this.teaser);
  }

  // ---------------------------------------------------------------- set-up

  private gold(text: string, size: number) {
    const fill = new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, textureSpace: 'local', colorStops: [
      { offset: 0, color: 0xffd23a }, { offset: 0.2, color: 0xfff3a8 }, { offset: 0.45, color: 0xffc21f }, { offset: 0.62, color: 0xf79a12 }, { offset: 0.85, color: 0xffd84a }, { offset: 1, color: 0xffb21c }] });
    const t = new Text({ text, style: {
      fontFamily: 'Cinzel', fontWeight: '900', fontSize: size, align: 'center', lineHeight: size * 0.98, letterSpacing: size * 0.01, padding: 30, fill,
      stroke: { color: 0xb4520a, width: size * 0.055, join: 'round' },
      dropShadow: { color: 0x3a1503, blur: 3, distance: size * 0.045, angle: Math.PI / 2, alpha: 0.95 },
    } });
    t.anchor.set(0.5);
    return t;
  }

  private sprite(texture: Texture, size: number) {
    const s = new Sprite(texture);
    s.anchor.set(0.5);
    s.scale.set(size / Math.max(texture.width, texture.height));
    return s;
  }

  private buildTeaser() {
    const wash = new Graphics().rect(-3000, -3000, 8000, 8000).fill({ color: 0x2b8f97, alpha: 0.42 });
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2, w = 0.085;
      this.rays.poly([0, 0, Math.cos(a - w) * 2600, Math.sin(a - w) * 2600, Math.cos(a + w) * 2600, Math.sin(a + w) * 2600]).fill({ color: 0xc8fff4, alpha: 0.2 });
    }
    this.rays.position.set(BOARD_CX, 540);
    this.teaser.addChild(wash, this.rays);
    // Placed around the lettering as in the reference.
    const spots: [Fruit, number, number, number, number][] = [
      ['grapes', 268, 262, 230, -0.1], ['banana', 482, 232, 200, 0], ['pear', 800, 226, 180, -0.1], ['tomato', 985, 252, 170, 0.1],
      ['apple', 1370, 262, 140, 0], ['strawberry', 1640, 268, 240, 0.25], ['watermelon', 520, 690, 250, -0.7], ['pepper', 1370, 690, 250, 0.7],
    ];
    for (const [f, x, y, size, rot] of spots) {
      const s = this.sprite(this.fruit[f], size);
      s.position.set(x, y);
      s.rotation = rot;
      this.teaserFruits.push({ s, y });
      this.teaser.addChild(s);
    }
    this.start.position.set(BOARD_CX, 800);
    this.start.visible = false;
    this.teaser.addChild(this.start);
    this.teaser.hitArea = new Rectangle(-3000, -3000, 8000, 8000);
    this.teaser.cursor = 'pointer';
    this.teaser.on('pointertap', () => this.begin?.());
    this.teaser.visible = false;
  }

  private buildScene() {
    this.camera.addChild(this.backdrop);
    for (let i = 0; i < 6; i++) { const s = new Sprite(this.farTex); this.far.push(s); this.camera.addChild(s); }
    for (let i = 0; i < 10; i++) { const s = new Sprite(this.trackTex); s.y = FAR.height; this.ground.push(s); this.camera.addChild(s); }

    const body = new Sprite(this.tex.bonus_farmer_tractor);
    body.scale.set(ART_SCALE);
    this.farmer.view.scale.set(ART_SCALE);
    this.tractor.addChild(this.farmer.view, body);
    for (const [x, y, r] of [[178, 736, 84], [637, 773, 62]]) {
      const tex = new Texture({ source: this.tex.bonus_farmer_tractor.source, frame: new Rectangle(x - r, y - r, r * 2, r * 2) });
      this.frames.push(tex);
      const hub = new Container();
      const s = new Sprite(tex);
      s.anchor.set(0.5);
      const mask = new Graphics().circle(0, 0, r).fill(0xffffff);
      hub.addChild(s, mask);
      s.mask = mask;
      hub.scale.set(ART_SCALE);
      hub.position.set(x * ART_SCALE, y * ART_SCALE);
      this.wheels.push({ s, r: x < 400 ? 76 : 62 });
      this.tractor.addChild(hub);
    }
    this.tractor.pivot.set(200, 440);

    ARROWS.forEach(([x, y], lane) => {
      const c = new Container();
      const glow = new Sprite(this.particles.glow);
      glow.anchor.set(0.5); glow.tint = 0xffc52e; glow.blendMode = 'add'; glow.scale.set(1.1);
      const badge = this.sprite(this.tex.bonus_arrow_btn, 172);
      c.addChild(glow, badge);
      c.position.set(x, y);
      c.eventMode = 'none';
      c.cursor = 'pointer';
      c.hitArea = new Rectangle(-130, -92, 260, 184);
      c.on('pointertap', () => this.pick?.(lane));
      c.visible = false;
      this.arrows.push(c);
    });

    const plate = new Sprite(this.tex.bonus_scoreboard);
    plate.anchor.set(0.5, 0);
    plate.scale.set(0.93, 0.86);
    this.boardText.position.set(0, 206);
    this.board.addChild(plate, this.boardText);
    this.camera.addChild(this.items, this.shadow, this.tractor, this.itemsFront, ...this.arrows, this.particles.view);
    this.scene.addChild(this.camera, this.board, this.flights, this.title, this.choose);
  }

  /** Fill the whole viewport (in stage units), including outside 16:9. */
  cover(w: number, h: number) {
    this.margin = Math.max(0, (w - STAGE_W) / 2);
    const top = Math.max(0, (h - STAGE_H) / 2);
    this.backdrop.clear().rect(-this.margin, -top, w + 2, top + 40).fill(0x5fabe6).rect(-this.margin, STAGE_H - 40, w + 2, top + 40 + CAMERA_RISE).fill(0x6b4818);
    this.place();
  }

  // ------------------------------------------------------------ per frame

  private place() {
    const loop = (sprites: Sprite[], width: number, offset: number, each?: (s: Sprite, tile: number) => void) => {
      const first = Math.floor((offset - this.margin) / width);
      sprites.forEach((s, i) => {
        s.x = Math.round((first + i) * width - offset);
        s.visible = s.x < STAGE_W + this.margin;
        each?.(s, first + i);
      });
    };
    loop(this.far, FAR.width, this.scroll * 0.3 + 1290);
    loop(this.ground, TRACK.width, this.scroll, (s, tile) => { s.texture = tile === this.forkTile ? this.forkTex : this.trackTex; });
    this.items.x = this.itemsFront.x = -this.scroll;
  }

  update(ticker: Ticker) {
    if (!this.view.visible) return;
    this.time += ticker.deltaMS;
    const t = this.time;
    this.particles.update(ticker, Math.min(this.tweens.speed, 1.6));
    if (this.teaser.visible) {
      this.rays.rotation = t / 6000;
      this.teaserFruits.forEach(({ s, y }, i) => { s.y = y + Math.sin(t / 420 + i) * 9; });
      this.start.scale.set(1 + 0.05 * Math.sin(t / 220));
    }
    if (!this.scene.visible) return;
    this.runEngine(ticker.deltaMS);
    this.place();
    const laneY = this.lane === Math.floor(this.lane) ? LANES[this.lane] : LANES[Math.floor(this.lane)] + (LANES[Math.ceil(this.lane)] - LANES[Math.floor(this.lane)]) * (this.lane % 1);
    this.tractor.y = TRACTOR_Y + 440 + (laneY - LANES[1]) + (this.moving ? Math.sin(t / 38) * 3 : Math.sin(t / 60));
    this.camera.y = -CAMERA_RISE * Math.max(0, this.lane - 1);
    this.shadow.position.set(this.tractor.x, this.tractor.y + 14);
    this.shadow.scale.set(1 - this.lift / 420);
    this.shadow.alpha = 1 - this.lift / 260;
    this.tractor.y -= this.lift;
    this.farmer.pose(t);
    const travelled = this.scroll + this.tractor.x;
    this.wheels.forEach(({ s, r }) => { s.rotation = travelled / r; });
    if (this.moving && this.lift < 8 && Math.random() < 0.5) this.particles.dust(this.tractor.x - 130, this.tractor.y - 6, 1);
    this.arrows.forEach((a, i) => { if (a.visible) a.children[1].scale.set((172 / this.tex.bonus_arrow_btn.height) * (1 + 0.08 * Math.sin(t / 170 - i * 0.8))); });
    this.scene.position.set(this.shake ? (Math.random() - 0.5) * this.shake : 0, this.shake ? (Math.random() - 0.5) * this.shake : 0);
    this.collect();
  }

  /** Pick up any fruit in the tractor's lane that has reached its nose. */
  private collect() {
    for (const p of [...this.pending]) {
      const x = p.x - this.scroll;
      if (x > NOSE) continue;
      this.pending.splice(this.pending.indexOf(p), 1);
      p.s.destroy();
      this.particles.juice(x, LANES[p.lane], JUICE[p.fruit]);
      this.particles.gold(x, LANES[p.lane], 7);
      sfx.fruit(this.collected++);
      this.payout(fruitPrize(p.fruit, this.linePlay), x, LANES[p.lane] - 60);
    }
  }
  /** The engine is heard from the tractor coming into view until the round is over; it follows the speed. */
  private runEngine(ms: number) {
    const at = this.scroll + this.tractor.x;
    const speed = Math.max(0, at - this.engineAt) / (Math.max(ms, 1) * CRUISE * this.tweens.speed);
    this.engineAt = at;
    if (this.engineOn) sfx.engine(Math.min(1, speed));
  }
  private engineAt = 0;
  private engineOn = false;

  private linePlay = 1;
  /** Fruit picked up so far, for the notes. */
  private collected = 0;

  /** Fly a gold number along a curve into the scoreboard, then count it. */
  private payout(amount: number, x: number, y: number, big = false) {
    const t = this.gold(money(amount), big ? 120 : 66);
    this.flights.addChild(t);
    const x1 = this.board.x, y1 = this.board.y + 206;
    y += this.camera.y;
    const cx = x + (x1 - x) * 0.25, cy = Math.min(y, y1) - 60;
    const flight = this.tweens.to(big ? 900 : 640, (v) => {
      const u = 1 - v;
      t.position.set(u * u * x + 2 * u * v * cx + v * v * x1, u * u * y + 2 * u * v * cy + v * v * y1);
      t.alpha = Math.min(1, (1 - v) * 5); // fade out over the scoreboard digits
      t.scale.set(v < 0.15 ? 0.4 + (v / 0.15) * 0.6 : 1 - Math.max(0, v - 0.8));
    }, (k) => k * k * (3 - 2 * k)).then(() => {
      t.destroy();
      this.total = cents(this.total + amount);
      this.setBoard(this.total);
      this.particles.gold(x1, y1 - this.camera.y, big ? 26 : 5);
      if (big) sfx.ding();
      fire(this.tweens.to(160, (v) => this.boardText.scale.set(this.boardFit * (1 + 0.12 * Math.sin(v * Math.PI)))));
    });
    flight.catch(() => {}); // awaited through `landings`; a destroyed stage ends the round there
    this.landings.push(flight);
  }

  private boardFit = 1;
  private setBoard(n: number) {
    this.boardText.scale.set(1);
    this.boardText.text = money(n);
    this.boardFit = Math.min(1, 640 / this.boardText.width);
    this.boardText.scale.set(this.boardFit);
  }

  // ----------------------------------------------------------------- flow

  private pop(t: Container, ms = 520, scale = 1) {
    t.visible = true;
    t.alpha = 1;
    t.scale.set(0.01);
    return this.tweens.to(ms, (v) => t.scale.set(Math.max(0.01, v * scale)), outBack);
  }
  private async fade(t: Container, ms = 260) {
    await this.tweens.to(ms, (v) => { t.alpha = 1 - v; }, linear);
    t.visible = false;
    t.alpha = 1;
  }

  /** Title card over the reels, shown until the player presses START. */
  async showTitle() {
    this.view.visible = true;
    this.view.alpha = 1;
    this.scene.visible = false;
    this.teaser.visible = true;
    this.teaser.alpha = 0;
    this.teaser.addChild(this.title);
    this.title.position.set(BOARD_CX, 500);
    this.title.style.fontSize = 230;
    this.title.style.lineHeight = 240;
    fire(this.tweens.to(260, (v) => { this.teaser.alpha = v; }));
    sfx.feature();
    this.teaserFruits.forEach(({ s }, i) => {
      fire(this.tweens.wait(260 + i * 60).then(() => sfx.pop(i)));
      const k = s.scale.x;
      s.scale.set(0);
      fire(this.tweens.to(420, (v) => s.scale.set(k * v), outBack, 260 + i * 60).then(() => s.scale.set(k)));
    });
    await this.pop(this.title, 620);
  }

  private begin: (() => void) | null = null;

  /** Resolves once the player starts the run: a tap here or the SPIN key (`startNow`). On AUTO it starts by itself. */
  async waitForStart(auto: () => boolean) {
    this.start.visible = true;
    this.teaser.eventMode = 'static';
    const pressed = new Promise<void>((resolve) => { this.begin = resolve; });
    const onAuto = async () => {
      let waited = 0;
      while (this.begin && !this.tweens.stopped && waited < AUTO_START_MS) { await this.tweens.wait(100); waited = auto() ? waited + 100 : 0; }
    };
    await Promise.race([pressed, onAuto()]);
    this.begin = null;
    sfx.press();
    this.teaser.eventMode = 'none';
    this.start.visible = false;
  }

  startNow() { this.begin?.(); }

  private pick: ((lane: number) => void) | null = null;

  private async chooseLane(first: boolean): Promise<number> {
    this.choose.position.set(first ? STAGE_W / 2 : 330, first ? 226 : 190);
    fire(this.pop(this.choose, 460, first ? 1 : 0.7));
    sfx.choose();
    this.arrows.forEach((a, i) => { fire(this.pop(a, 380 + i * 90)); a.eventMode = 'static'; });
    // While he waits, the farmer looks round at the player once.
    fire(this.tweens.wait(900).then(() => (this.pick ? this.farmer.look() : undefined)));
    const lane = await Promise.race([new Promise<number>((resolve) => { this.pick = resolve; }), this.autoPick()]);
    this.pick = null;
    sfx.chosen();
    this.arrows.forEach((a, i) => {
      a.eventMode = 'none';
      if (i === lane) this.particles.gold(a.x, a.y, 24);
      fire(this.fade(a, i === lane ? 320 : 140));
    });
    fire(this.fade(this.choose));
    return lane;
  }

  /** On AUTO nobody is there to choose: a lane is picked after a while. */
  private async autoPick(): Promise<number> {
    let waited = 0;
    while (waited < AUTO_PICK_MS) {
      await this.tweens.wait(100);
      if (!this.pick) return new Promise(() => {}); // the player did
      waited = this.auto() ? waited + 100 : 0;
    }
    return Math.floor(Math.random() * LANES.length);
  }
  private auto = () => false;

  /** Screen position the track must scroll to so that `tile` shows its fork in front of the tractor. */
  private forkScroll = (tile: number) => tile * TRACK.width - FORK_X;

  private layFruit(lanes: Lane[], from: number) {
    lanes.forEach((slots, lane) => slots.forEach((fruit, i) => {
      if (!fruit) return;
      const s = this.sprite(this.fruit[fruit], SIZE[fruit]);
      const x = from + i * SLOT;
      s.position.set(x, LANES[lane] + 38 - SIZE[fruit] / 2);
      this.items.addChild(s);
      this.pending.push({ s, x, lane, fruit });
    }));
  }

  private async steer(to: number, ms: number, delay = 0) {
    const from = this.lane;
    if (from === to) return;
    await this.tweens.to(ms, (v) => {
      this.lane = from + (to - from) * (v * v * (3 - 2 * v));
      this.tractor.rotation = Math.sign(to - from) * 0.16 * Math.sin(v * Math.PI);
    }, linear, delay);
    this.lane = to;
    this.tractor.rotation = 0;
  }

  private async scrollTo(target: number, ms: number, ease: Ease = drive) {
    const from = this.scroll;
    this.moving = true;
    await this.tweens.to(ms, (v) => { this.scroll = from + (target - from) * v; }, ease);
    this.moving = false;
  }

  /**
   * Play the whole bonus. `settle` gets the lanes picked and pays them (it's called as soon as the last one is
   * picked); the total it answers is the one the scoreboard ends on.
   */
  async play(bonus: Bonus, auto: () => boolean, settle: (picks: number[]) => Promise<number>): Promise<void> {
    this.auto = auto;
    const picks: number[] = [];
    let paid: Promise<number> = Promise.resolve(0);
    this.linePlay = bonus.linePlay;
    this.collected = 0;
    this.total = 0;
    this.landings = [];
    this.pending = [];
    [this.items, this.itemsFront].forEach((layer) => layer.removeChildren().forEach((c) => c.destroy()));
    this.farmer.reset();
    this.lift = this.tractor.rotation = 0;
    this.scroll = 0;
    this.lane = 1;
    this.forkTile = 3;
    this.setBoard(0);
    this.board.visible = this.choose.visible = false;
    this.tractor.x = -460;

    // Cross-fade from the title card to the farm track.
    this.scene.visible = true;
    this.scene.alpha = 0;
    this.moving = true;
    await this.tweens.to(420, (v) => { this.scene.alpha = v; this.teaser.alpha = 1 - v * 0.999; });
    this.teaser.visible = false;
    this.scene.addChild(this.title);
    this.title.style.fontSize = 170;
    this.title.style.lineHeight = 172;
    this.title.position.set(STAGE_W / 2, 262);
    fire(this.pop(this.title, 480));
    this.engineAt = this.tractor.x;
    this.engineOn = true;
    await this.tweens.to(1700, (v) => { this.tractor.x = -460 + (TRACTOR_X + 200 + 460) * v; }, outCubic);
    fire(this.fade(this.title));
    await this.scrollTo(this.forkScroll(this.forkTile), 1700);

    for (let stage = 0; stage < bonus.stages.length; stage++) {
      const last = stage === bonus.stages.length - 1;
      const lane = await this.chooseLane(stage === 0);
      picks.push(lane);
      if (last) { paid = settle(picks); paid.catch(() => {}); }
      if (stage === 0) {
        this.board.visible = true;
        this.board.x = 1490;
        sfx.board();
        fire(this.tweens.to(560, (v) => { this.board.y = -380 + 372 * v; }, outBack));
      }
      const start = this.scroll;
      this.layFruit(bonus.stages[stage], start + FIRST_FRUIT);
      // Only the chosen lane can be collected; the others are scenery that drives past.
      this.pending = this.pending.filter((p) => p.lane === lane);

      const fruitEnd = start + FIRST_FRUIT + BONUS_SLOTS * SLOT - NOSE;
      const nextFork = Math.ceil((fruitEnd + 900) / TRACK.width);
      const end = last ? fruitEnd + 900 : this.forkScroll(nextFork);
      const ms = (end - start) / CRUISE / (1 - 0.14);
      const run = this.scrollTo(end, ms, last ? inThenCruise : drive);
      const turns = this.steer(lane, 620, 260);
      const back = last ? Promise.resolve() : this.returnToMiddle(fruitEnd);
      const swap = this.whenScrolled(start + 1100).then(() => { if (!last) this.forkTile = nextFork; });
      // Three fruits into the run he punches the air.
      fire(this.whenScrolled(start + FIRST_FRUIT + 2.5 * SLOT - NOSE).then(() => {
        sfx.yeehaw();
        this.farmer.cheer();
      }));
      if (last) this.placeBarrier(end, lane);
      await Promise.all([run, turns, back, swap]);
      if (last) await this.crash(bonus.pile, lane);
      this.items.children.filter((c) => c.x < this.scroll - 400).forEach((c) => c.destroy());
      await Promise.all(this.landings);
    }

    this.engineOn = false;
    sfx.engineOff();
    const total = await paid;
    if (total !== this.total) this.setBoard(this.total = total);
    // The final total takes centre stage before it is paid out.
    const x0 = this.board.x;
    await this.tweens.wait(350);
    await this.tweens.to(650, (v) => { this.board.x = x0 + (STAGE_W / 2 - 16 - x0) * v; this.board.y = -8 + 46 * v; }, outCubic);
    this.particles.gold(this.board.x, this.board.y + 200 - this.camera.y, 40);
    sfx.total();
    await this.tweens.to(420, (v) => this.boardText.scale.set(this.boardFit * (1 + 0.1 * Math.sin(v * Math.PI))));
    await this.tweens.wait(1500);
  }

  async hide() {
    await this.tweens.to(420, (v) => { this.view.alpha = 1 - v; }, inQuad);
    this.view.visible = false;
  }

  private async whenScrolled(target: number) {
    while (this.scroll < target) await this.tweens.wait(30);
  }
  private async returnToMiddle(after: number) {
    await this.whenScrolled(after + 60);
    await this.steer(1, 560);
  }

  // ---------------------------------------------------------------- crash

  private barrier: Sprite | null = null;
  private pile: Sprite | null = null;

  private placeBarrier(scrollAtCrash: number, lane: number) {
    const floor = LANES[lane] + 72;
    this.pile = new Sprite(this.pileTex);
    this.pile.anchor.set(0, 1);
    this.pile.scale.set(0.68);
    this.pile.position.set(scrollAtCrash + NOSE + 88, floor);
    this.barrier = new Sprite(this.tex.bonus_barrier);
    this.barrier.anchor.set(0.35, 1);
    this.barrier.scale.set(0.72);
    this.barrier.position.set(scrollAtCrash + NOSE + 62, floor + 8);
    this.items.addChild(this.pile, this.barrier);
  }

  private async crash(prize: number, lane: number) {
    const barrier = this.barrier!, pile = this.pile!;
    const floor = LANES[lane] + 62;
    const x = NOSE + 80;
    this.moving = true;
    sfx.crash();
    this.particles.dust(x, floor - 40, 34);
    this.particles.gold(x + 120, floor - 120, 40);
    for (const f of Object.values(JUICE)) this.particles.juice(x + 150, floor - 90, f);
    this.payout(prize, x + 160, floor - 220, true);

    const thrown = [...FRUITS, 'watermelon', 'strawberry', 'grapes', 'apple'] as Fruit[];
    const from = pile.x + 170;
    pile.destroy();
    const scatter = thrown.map((f, i) => {
      const s = this.sprite(this.fruit[f], f === 'watermelon' ? 165 : 92);
      const x0 = from + (i % 4) * 40 - 60, x1 = from - 330 + (i / (thrown.length - 1)) * 1130 + (Math.random() - 0.5) * 60;
      const y0 = floor - 90, y1 = floor - (f === 'watermelon' ? 62 : 26) + (i % 3) * 9, up = 190 + Math.random() * 230;
      const spin = (Math.random() - 0.5) * 9;
      (i % 3 === 1 && f !== 'watermelon' ? this.itemsFront : this.items).addChild(s);
      return this.tweens.to(640 + Math.random() * 320, (v) => {
        s.position.set(x0 + (x1 - x0) * v, y0 + (y1 - y0) * v - Math.sin(v * Math.PI) * up);
        s.rotation = spin * v;
      });
    });
    const at = this.scroll;
    const top = barrier.y;
    await Promise.all([
      ...scatter,
      this.tweens.to(620, (v) => { this.shake = 34 * (1 - v); }),
      this.tweens.to(260, (v) => { barrier.scale.set(0.72 + 0.2 * v, 0.72 * (1 - 0.74 * v)); barrier.rotation = 0.05 * v; barrier.y = top + 10 * v; }, inQuad),
      this.tweens.to(BUMP_MS, (v) => { this.scroll = at + 360 * v; }, (v) => 1 - (1 - v) ** 2),
      this.bump(floor),
    ]);
    this.shake = 0;
    this.moving = false;
  }

  /** The tractor is thrown up over the fruit once and drops back onto its wheels. */
  private async bump(floor: number) {
    const { tractor, farmer } = this;
    let landed = false;
    const x = tractor.x;
    await this.tweens.to(BUMP_MS, (v) => {
      this.lift = bumpLift(v);
      tractor.x = x + 100 * outCubic(Math.min(1, v * 2)); // thrown forward, which also keeps the farmer in view
      tractor.rotation = bumpTilt(v);
      farmer.tilt = 1.1 * bumpTilt(Math.max(0, v - 0.05)); // the head follows a moment later
      const after = (v - LANDING) / (1 - LANDING);
      const squash = after > 0 ? 0.07 * Math.sin(Math.min(1, after * 1.6) * Math.PI) * (1 - after) : 0;
      tractor.scale.set(1 + squash * 0.6, 1 - squash);
      if (landed || after < 0) return;
      landed = true;
      sfx.bump();
      this.shake = 12;
      this.particles.dust(tractor.x - 110, floor, 14);
      this.particles.dust(tractor.x + 130, floor, 14);
    });
    tractor.scale.set(1);
    tractor.rotation = this.lift = farmer.tilt = 0;
  }

  /** Before the pictures it uses are let go. */
  destroy() {
    this.view.destroy({ children: true });
    this.farmer.destroy();
    this.particles.destroy();
    this.frames.forEach((t) => t.destroy(false)); // sources belong to Assets
  }
}

/** Last run: no braking, so the tractor hits the barrier at full speed. */
const inThenCruise: Ease = (t) => {
  const a = 0.14, v = 1 / (1 - a / 2);
  return t < a ? (v * t * t) / (2 * a) : v * (t - a / 2);
};
