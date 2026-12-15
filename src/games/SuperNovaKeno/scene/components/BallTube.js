import { Container, Sprite } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { bakedSprite } from '../utils/display.js';
import { ORB_DISTANCE, ROUTE } from '../config/route.js';
import { approach, smoothing } from '../utils/tween.js';
import { Ball } from './Ball.js';

const SETTLE_SPEED = 0.014; // smoothing for balls resting in a slot
const FADE_MS = 180;
const UPRIGHT_SPEED = 0.008; // how fast a ball turns its number upright while falling
/** Longest physics step (ms). Slow frames are split up so the bounce settles at any frame rate. */
const PHYSICS_STEP = 8;

/** Wraps an angle to (-PI, PI]. */
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Glass tube holding the drawn balls. The tube fills from the bottom: draw #1 rests
 * in the bottom slot and the newest ball ends on top.
 *
 * A newly drawn ball goes through three phases:
 *   roll  – rises up the left pipe into the launcher orb, comes out of it and rolls
 *           (spinning, accelerating) along the top pipe into the tube mouth
 *           (LAYOUT.ballPath). Travelling balls live in `travelLayer`, which the
 *           scene places between the pipe interiors and the pipe glass.
 *   fall  – drops under gravity onto its slot, drifting into its column and turning
 *           its number upright, then bounces with damping
 *   rest  – sits in its slot
 */
export class BallTube extends Container {
  constructor(textures, { onLaunch, onFall, onLand } = {}) {
    super();
    const { x, y, slots, ball } = LAYOUT.tube;
    const route = LAYOUT.ballPath;
    this.route = route;
    this.path = ROUTE;
    this.fall = LAYOUT.tubeFall;
    this.radius = ball / 2;
    this.slotDefs = slots;
    this.textures = textures;
    this.onLaunch = onLaunch;
    this.onFall = onFall;
    this.onLand = onLand;
    this.hasContent = false;
    this.addChild(bakedSprite(textures.tube, x, y));

    this.travelLayer = new Container();
    this.burstLayer = new Container();
    this.ballLayer = new Container();
    this.addChild(this.burstLayer, this.ballLayer);

    this.bursts = slots.map((slot) => {
      if (!slot.featured) return null;
      const burst = new Sprite(textures.ball.burst.texture);
      burst.anchor.set(0.5);
      burst.position.set(slot.x, slot.y);
      burst.baseScale = slot.featured;
      burst.alpha = 0;
      burst.hit = false;
      burst.ball = null;
      this.burstLayer.addChild(burst);
      return burst;
    });

    /** number -> Ball currently in the tube or on its way */
    this.balls = new Map();
    /** balls fading out after the tube was cleared */
    this.leaving = new Set();
    this.time = 0;
  }

  /** @param balls [{ number, hit }] newest first */
  update(balls) {
    const present = new Set(balls.map((b) => b.number));
    this.balls.forEach((ball, number) => {
      if (!present.has(number)) {
        this.balls.delete(number);
        this.leaving.add(ball);
      }
    });

    // bottom-up filling: the oldest ball takes the last slot
    const offset = this.slotDefs.length - balls.length;
    balls.forEach((data, index) => {
      const slot = this.slotDefs[offset + index];
      if (!slot) return;
      let ball = this.balls.get(data.number);
      if (!ball) {
        ball = new Ball(this.textures.ball);
        if (this.hasContent) {
          this.launch(ball);
          this.travelLayer.addChild(ball);
        } else {
          // balls present when the scene opens are simply shown in place
          ball.position.set(slot.x, slot.y);
          ball.phase = 'rest';
          this.ballLayer.addChild(ball);
        }
        this.balls.set(data.number, ball);
      }
      ball.set(data.number, data.hit);
      ball.target = slot;
    });

    // a featured slot lights up once the hit ball occupying it has landed (see tick)
    this.bursts.forEach((burst, i) => {
      if (!burst) return;
      const data = balls[i - offset];
      burst.hit = Boolean(data?.hit);
      burst.ball = data ? this.balls.get(data.number) : null;
    });
    this.hasContent = true;
  }

  /** True while the ball for `number` is still rolling or falling. */
  isInFlight(number) {
    const ball = this.balls.get(number);
    return Boolean(ball && ball.phase !== 'rest');
  }

  /** True while any ball is travelling through the pipes or dropping into the tube. */
  isMoving() {
    for (const ball of this.balls.values()) if (ball.phase !== 'rest') return true;
    return false;
  }

  /** True while any ball is up in the top pipe or falling into the tube. */
  isFalling() {
    for (const ball of this.balls.values()) if (ball.phase !== 'rest' && ball.passedOrb) return true;
    return false;
  }

  /** Balls moving through the pipes, for the pipe lighting. */
  travellers() {
    const out = [];
    this.balls.forEach((ball) => {
      if (ball.phase === 'roll') out.push({ d: ball.travelled, x: ball.x, y: ball.y, alpha: ball.alpha });
    });
    return out;
  }

  launch(ball) {
    const p = this.path.at(0);
    ball.position.set(p.x, p.y);
    ball.phase = 'roll';
    ball.travelled = 0;
    ball.passedOrb = false;
    ball.speed = this.route.speed;
    ball.alpha = 0;
    ball.scale.set(this.route.riserScale);
    ball.rotation = 0;
  }

  roll(ball, deltaMS) {
    const { accel, maxSpeed, emerge, riserScale, fadeIn } = this.route;
    ball.speed = Math.min(maxSpeed, ball.speed + accel * deltaMS);
    const step = ball.speed * deltaMS;
    ball.travelled += step;
    const p = this.path.at(ball.travelled);
    // spin in the direction of travel: angle = distance / radius
    ball.rotation += (step / this.radius) * Math.sign(p.x - ball.x || 1);
    ball.position.set(p.x, p.y);

    // fades in at the bottom of the left pipe, small enough for the narrow conduit,
    // and grows to full size after passing through the orb
    ball.alpha = Math.min(1, ball.travelled / fadeIn);
    const grow = Math.max(0, Math.min(1, (ball.travelled - ORB_DISTANCE) / emerge));
    ball.scale.set(riserScale + (1 - riserScale) * grow);
    if (!ball.passedOrb && ball.travelled >= ORB_DISTANCE) {
      ball.passedOrb = true;
      this.onLaunch?.();
    }

    if (ball.travelled >= this.path.length) {
      this.ballLayer.addChild(ball);
      ball.phase = 'fall';
      ball.vy = ball.speed; // keeps its momentum into the tube
      this.onFall?.(ball.number);
    }
  }

  drop(ball, deltaMS) {
    const { gravity, bounce, minBounceSpeed } = this.fall;
    const target = ball.target;
    ball.vy += gravity * deltaMS;
    ball.y += ball.vy * deltaMS;
    ball.x += (target.x - ball.x) * smoothing(deltaMS, 0.012);
    ball.rotation = wrapAngle(ball.rotation);
    ball.rotation += (0 - ball.rotation) * smoothing(deltaMS, UPRIGHT_SPEED);

    if (ball.y >= target.y) {
      ball.y = target.y;
      if (ball.vy > minBounceSpeed) {
        ball.vy = -ball.vy * bounce;
      } else {
        ball.phase = 'rest';
        ball.vy = 0;
        this.onLand?.(ball.number);
      }
    }
  }

  tick(deltaMS) {
    this.time += deltaMS;
    const k = smoothing(deltaMS, SETTLE_SPEED);
    const fade = deltaMS / FADE_MS;

    const steps = Math.max(1, Math.ceil(deltaMS / PHYSICS_STEP));
    const step = deltaMS / steps;
    this.balls.forEach((ball) => {
      if (ball.phase === 'roll' || ball.phase === 'fall') {
        for (let i = 0; i < steps && ball.phase !== 'rest'; i++) {
          if (ball.phase === 'roll') this.roll(ball, step);
          else this.drop(ball, step);
        }
      } else {
        ball.x += (ball.target.x - ball.x) * k;
        ball.y += (ball.target.y - ball.y) * k;
        ball.rotation += (0 - ball.rotation) * k;
        ball.alpha = approach(ball.alpha, 1, fade);
      }
    });

    this.leaving.forEach((ball) => {
      ball.alpha = approach(ball.alpha, 0, fade);
      if (ball.alpha === 0) {
        this.leaving.delete(ball);
        ball.destroy({ children: true });
      }
    });

    this.bursts.forEach((burst) => {
      if (!burst) return;
      const landed = burst.ball?.phase === 'rest';
      burst.alpha = approach(burst.alpha, burst.hit && landed ? 1 : 0, fade);
      burst.visible = burst.alpha > 0;
      burst.rotation = this.time * 0.0006;
      burst.scale.set(burst.baseScale * (0.94 + 0.06 * Math.sin(this.time * 0.005)));
    });
  }
}
