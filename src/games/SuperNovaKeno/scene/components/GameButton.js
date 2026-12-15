import { Container, Rectangle, Sprite } from 'pixi.js';
import { makeText } from '../utils/display.js';
import { ButtonLights } from './ButtonLights.js';

const DISABLED_ALPHA = 0.5;
/** Labels of disabled buttons while the light panel runs behind them, so they stay readable. */
const LIT_LABEL_ALPHA = 1;

/** Face scale targets for the spring. */
const SCALE = { rest: 1, hover: 1.035, pressed: 0.92 };
/** Under-damped spring so a release overshoots and settles (stiffness /s², damping /s). */
const SPRING = { k: 620, c: 17, step: 1 / 240 };
/** Extra outward velocity on release, for the "pop". */
const RELEASE_KICK = 1.6;
const FLASH_PRESS = 0.55;
const FLASH_DECAY_MS = 320;
const SHEEN_MS = 520;
const ACTIVE_PULSE_MS = 1100;
/** Internal effects: ripple from the press point, light pooled under the finger, rising sparkles. */
const RIPPLE_MS = 620;
const SPARK_COUNT = 7;
const SPARK_MS = [550, 900];
const ACTIVE_SPARK_MS = 280; // sparkle rate inside an active toggle (auto play)
const rand = (a, b) => a + Math.random() * (b - a);

/**
 * Button with normal / hover / pressed sprite states and tick-driven animation:
 * hover lift (mouse only), press sink with a light flash, springy release with a
 * gloss sweep, and a breathing glow while active (toggles such as auto play).
 * With `internal` effects, light also moves inside the button: a ripple spreads
 * from where it was pressed, a soft light pools under the finger while held, and
 * sparkles rise through the face; each button runs its own.
 * With `lights`, an LED light panel runs inside the button during play (setPlaying),
 * while the button is active, and briefly after each press.
 * Positioned by its top-left corner; presses call `onPress(id)`.
 */
export class GameButton extends Container {
  constructor({
    id, label = '', textures, width, height, textStyle, skew = 0, onPress, sheen, internal, lights,
  }) {
    super();
    this.id = id;
    this.stateTextures = textures;
    this.onPress = onPress;
    this.enabled = true;
    this.dim = 1;
    this.active = false;
    this.playing = false;
    this.w = width;
    this.h = height;

    this.face = new Container();
    this.face.pivot.set(width / 2, height / 2);
    this.face.position.set(width / 2, height / 2);
    this.addChild(this.face);

    const { pad } = textures.normal;
    this.bg = new Sprite(textures.normal.texture);
    this.bg.position.set(-pad, -pad);
    this.face.addChild(this.bg);

    // additive copy of the face: brightens the button on press / while active
    this.flashSprite = new Sprite(textures.normal.texture);
    this.flashSprite.position.set(-pad, -pad);
    this.flashSprite.blendMode = 'add';
    this.flashSprite.alpha = 0;
    this.face.addChild(this.flashSprite);

    if (lights) {
      this.lights = new ButtonLights({ ...lights, width, height });
      this.face.addChild(this.lights);
    }

    if (sheen || internal) {
      // effects layer clipped to the button's own shape
      this.fxMask = new Sprite(textures.normal.texture);
      this.fxMask.position.set(-pad, -pad);
      this.fxLayer = new Container();
      this.fxLayer.mask = this.fxMask;
      this.face.addChild(this.fxMask, this.fxLayer);
    }

    if (internal) {
      this.fx = internal;
      this.ripples = [];
      this.sparks = [];
      this.sparkClock = 0;
      this.hold = this.addFx(internal.softGlow, 0xffffff);
      this.hold.alpha = 0;
      this.hold.visible = false;
    }

    if (sheen) {
      // gloss band swept across on release
      this.sheen = new Sprite(sheen.texture);
      this.sheen.anchor.set(0.5);
      this.sheen.blendMode = 'add';
      this.sheen.scale.set(Math.max(0.35, height / 70), (height * 1.4) / sheen.texture.height);
      this.sheen.skew.x = -0.35;
      this.sheen.y = height / 2;
      this.sheen.visible = false;
      this.fxLayer.addChild(this.sheen);
    }

    if (label) {
      this.label = makeText(label, textStyle);
      this.label.position.set(width / 2, height / 2);
      this.label.skew.x = skew;
      this.face.addChild(this.label);
    }

    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.hitArea = new Rectangle(0, 0, width, height);
    this.hovered = false;
    this.pressed = false;

    this.scaleValue = 1;
    this.scaleVelocity = 0;
    this.flash = 0;
    this.sheenTime = -1;
    this.pulseTime = 0;
    this.activeGlow = 0;

    this.on('pointerover', (e) => { this.hovered = e.pointerType === 'mouse'; this.refresh(); });
    this.on('pointerout', () => { this.hovered = false; this.pressed = false; this.refresh(); });
    this.on('pointerdown', (e) => {
      if (!this.enabled) return;
      this.pressed = true;
      this.flash = Math.max(this.flash, FLASH_PRESS);
      if (this.fx) this.playPress(this.face.toLocal(e.global));
      this.refresh();
    });
    this.on('pointerup', () => this.release());
    this.on('pointerupoutside', () => { this.pressed = false; this.refresh(); });
    this.on('pointertap', () => {
      if (!this.enabled) return;
      this.playActivate();
      this.onPress?.(this.id);
    });
  }

  addFx(baked, tint) {
    const s = new Sprite(baked.texture);
    s.anchor.set(0.5);
    s.blendMode = 'add';
    s.tint = tint;
    this.fxLayer.addChild(s);
    return s;
  }

  /** Light ripples out from the press point and sparkles burst up from it. */
  playPress(point) {
    const x = Math.max(0, Math.min(this.w, point.x));
    const y = Math.max(0, Math.min(this.h, point.y));
    const ring = this.addFx(this.fx.ring, 0xffffff);
    ring.position.set(x, y);
    const core = this.addFx(this.fx.softGlow, 0xffe6f2);
    core.position.set(x, y);
    this.ripples.push({ ring, core, time: 0, reach: (Math.hypot(this.w, this.h) * 1.1) / 64 });
    this.hold.position.set(x, y);
    this.hold.visible = true;
    for (let i = 0; i < SPARK_COUNT; i++) this.spawnSpark(x + rand(-10, 10), y + rand(-6, 6), 1);
  }

  spawnSpark(x, y, power) {
    const s = this.addFx(this.fx.sparkle, 0xfff4fa);
    s.position.set(x, y);
    s.vx = rand(-0.035, 0.035) * power;
    s.vy = -rand(0.025, 0.06) * power;
    s.life = rand(...SPARK_MS);
    s.time = 0;
    s.size = rand(0.22, 0.4);
    s.spin = rand(-0.004, 0.004);
    this.sparks.push(s);
  }

  tickInternal(deltaMS) {
    // light pooled under the finger, breathing while held
    const holdTarget = this.pressed ? 0.75 + 0.15 * Math.sin(this.pulseTime * 0.012) : 0;
    this.hold.alpha += (holdTarget - this.hold.alpha) * Math.min(1, deltaMS / 90);
    this.hold.scale.set((this.h / 64) * (1.1 + 0.25 * this.hold.alpha));
    this.hold.visible = this.hold.alpha > 0.01;

    this.ripples = this.ripples.filter((r) => {
      r.time += deltaMS;
      const p = Math.min(1, r.time / RIPPLE_MS);
      const ease = 1 - (1 - p) ** 3;
      r.ring.scale.set(0.15 + r.reach * ease);
      r.ring.alpha = (1 - p) * 0.9;
      r.core.scale.set((this.h / 64) * (0.6 + 1.2 * ease));
      r.core.alpha = (1 - p) ** 2 * 0.8;
      if (p >= 1) {
        r.ring.destroy();
        r.core.destroy();
        return false;
      }
      return true;
    });

    // an active toggle keeps sparkling from inside
    if (this.active && this.enabled) {
      this.sparkClock += deltaMS;
      if (this.sparkClock >= ACTIVE_SPARK_MS) {
        this.sparkClock = 0;
        this.spawnSpark(rand(this.w * 0.15, this.w * 0.85), this.h * rand(0.6, 0.9), 0.6);
      }
    }

    this.sparks = this.sparks.filter((s) => {
      s.time += deltaMS;
      const p = s.time / s.life;
      s.x += s.vx * deltaMS;
      s.y += s.vy * deltaMS;
      s.rotation += s.spin * deltaMS;
      s.alpha = Math.sin(Math.min(1, p) * Math.PI);
      s.scale.set(s.size * (1 - 0.4 * p));
      if (p >= 1) {
        s.destroy();
        return false;
      }
      return true;
    });
  }

  release() {
    if (!this.pressed) return;
    this.pressed = false;
    this.refresh();
  }

  /** Springy pop, light burst and gloss sweep. */
  playActivate() {
    this.scaleVelocity += RELEASE_KICK;
    this.flash = 1;
    this.lights?.burst();
    if (this.sheen) {
      this.sheenTime = 0;
      this.sheen.visible = true;
    }
  }

  refresh() {
    let state = 'normal';
    if (this.enabled) {
      if (this.pressed) state = 'pressed';
      else if (this.hovered || this.active) state = 'hover';
    }
    const { texture } = this.stateTextures[state];
    this.bg.texture = texture;
    this.flashSprite.texture = texture;
  }

  get scaleTarget() {
    if (!this.enabled) return SCALE.rest;
    if (this.pressed) return SCALE.pressed;
    return this.hovered ? SCALE.hover : SCALE.rest;
  }

  tick(deltaMS) {
    const dt = Math.min(deltaMS, 64) / 1000;

    // damped spring on the face scale (fixed sub-steps for stability)
    const target = this.scaleTarget;
    for (let t = 0; t < dt; t += SPRING.step) {
      const h = Math.min(SPRING.step, dt - t);
      const accel = SPRING.k * (target - this.scaleValue) - SPRING.c * this.scaleVelocity;
      this.scaleVelocity += accel * h;
      this.scaleValue += this.scaleVelocity * h;
    }
    if (Math.abs(target - this.scaleValue) < 1e-4 && Math.abs(this.scaleVelocity) < 1e-3) {
      this.scaleValue = target;
      this.scaleVelocity = 0;
    }
    this.face.scale.set(this.scaleValue);

    // flash decays; active toggles breathe
    if (!this.pressed) this.flash = Math.max(0, this.flash - deltaMS / FLASH_DECAY_MS);
    const glowTarget = this.active && this.enabled ? 1 : 0;
    this.activeGlow += (glowTarget - this.activeGlow) * Math.min(1, deltaMS / 180);
    this.pulseTime = (this.pulseTime + deltaMS) % ACTIVE_PULSE_MS;
    const pulse = 0.5 - 0.5 * Math.cos((this.pulseTime / ACTIVE_PULSE_MS) * Math.PI * 2);
    this.flashSprite.alpha = this.dim * Math.min(1, this.flash * 0.6 + this.activeGlow * (0.12 + 0.28 * pulse));
    this.flashSprite.visible = this.flashSprite.alpha > 0.002;

    this.lights?.tick(deltaMS);
    const lit = this.lights?.level ?? 0;
    const textAlpha = this.dim + Math.max(0, LIT_LABEL_ALPHA - this.dim) * lit;
    if (this.label) this.label.alpha = textAlpha;
    if (this.lights?.glyph) this.lights.glyph.alpha = textAlpha;
    if (this.fx) this.tickInternal(deltaMS);

    // gloss sweep, left to right
    if (this.sheen && this.sheenTime >= 0) {
      this.sheenTime += deltaMS;
      const p = Math.min(1, this.sheenTime / SHEEN_MS);
      const eased = 1 - (1 - p) ** 3;
      const span = this.w + this.sheen.width;
      this.sheen.x = -this.sheen.width / 2 + eased * span;
      this.sheen.alpha = Math.sin(p * Math.PI) * 0.9;
      if (p >= 1) {
        this.sheenTime = -1;
        this.sheen.visible = false;
      }
    }
  }

  setLabel(text) {
    if (this.label && this.label.text !== text) this.label.text = text;
  }

  /** Lit state for toggles such as auto play. */
  setActive(active) {
    if (active === this.active) return;
    this.active = active;
    if (active) this.pulseTime = 0;
    this.lights?.setRunning(this.playing || active);
    this.refresh();
  }

  /** Runs the light panel for as long as the game is being played. */
  setPlaying(playing) {
    this.playing = playing;
    this.lights?.setRunning(playing || this.active);
  }

  setEnabled(enabled) {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.cursor = enabled ? 'pointer' : 'default';
    // dims the button's parts rather than the whole container, so the light panel keeps its brightness
    this.dim = enabled ? 1 : DISABLED_ALPHA;
    this.bg.alpha = this.dim;
    if (this.fxLayer) this.fxLayer.alpha = this.dim;
    if (!enabled) this.pressed = false;
    this.refresh();
  }
}
