import { Container, Sprite, type Point } from 'pixi.js';
import { tex } from './assets';
import { LEPRECHAUN_FEET, type Placement } from './layout';

/** Joints in the 320x770 cut-out (the arm pictures are drawn to the same size). */
const FEET = { x: 145, y: 750 }, SHOULDER = { x: 90, y: 412 };
const ARM = { shoulder: { x: 58, y: 28 }, elbow: { x: 23, y: 61 } };
const FOREARM = { elbow: { x: 19, y: 18 }, hand: { x: 14, y: 132 } };

/** Degrees the arm and the forearm are turned from how they were drawn, and how far he leans (radians). */
interface Pose { arm: number; forearm: number; lean: number }
/** Behind his back, as in the still picture. */
const REST: Pose = { arm: -25, forearm: -5, lean: 0 };
const BACK: Pose = { arm: 50, forearm: 205, lean: 0.07 };
const RELEASE: Pose = { arm: 62, forearm: 135, lean: -0.05 };
const FOLLOW: Pose = { arm: 45, forearm: 95, lean: -0.08 };
/** Seconds to get to each pose. */
const WIND_UP = 0.3, HOLD = 0.06, WHIP = 0.1, THROUGH = 0.12, RETURN = 0.4;

interface Step { to: Pose; time: number; release?: boolean }
const smooth = (t: number) => t * t * (3 - 2 * t);
const mix = (a: Pose, b: Pose, p: number): Pose => ({ arm: a.arm + (b.arm - a.arm) * p, forearm: a.forearm + (b.forearm - a.forearm) * p, lean: a.lean + (b.lean - a.lean) * p });

/** The mascot on the ledge. He breathes and sways gently, and throws coins at the reels when a win lands. */
export class Leprechaun {
  readonly view = new Container();
  private rig = new Container();
  private body = new Sprite(tex('char_leprechaun_standing'));
  /** Turns at the shoulder; holds the sleeve and, behind it, the forearm. */
  private arm = new Container();
  /** Turns at the elbow, with the coin in its hand. */
  private forearm = new Container();
  private coin = new Sprite(tex('fx_youwin_coin'));
  private readonly base = 240 / 730;
  private time = 0;
  private steps: Step[] = [];
  private from = REST;
  private pose = REST;
  private stepTime = 0;
  private speed = 1;

  /** `onRelease`: coins leave his hand, at this point of the screen. */
  constructor(private onRelease: (hand: Point) => void) {
    this.body.position.set(-FEET.x, -FEET.y);
    this.arm.pivot.copyFrom(ARM.shoulder);
    this.arm.position.set(SHOULDER.x - FEET.x, SHOULDER.y - FEET.y);
    this.forearm.pivot.copyFrom(FOREARM.elbow);
    this.forearm.position.copyFrom(ARM.elbow);
    this.coin.anchor.set(0.5);
    this.coin.position.copyFrom(FOREARM.hand);
    this.coin.setSize(46);
    this.forearm.addChild(new Sprite(tex('char_leprechaun_forearm')), this.coin);
    // the sleeve lies over the forearm, and the body over both: this is his far arm
    this.arm.addChild(this.forearm, new Sprite(tex('char_leprechaun_arm')));
    this.rig.addChild(this.arm, this.body);
    this.view.addChild(this.rig);
    this.setThrowing(false);
  }

  /** Between throws he is the one still picture; to throw, the picture without that arm and the arm itself. */
  private setThrowing(on: boolean) {
    this.body.texture = tex(on ? 'char_leprechaun_body' : 'char_leprechaun_standing');
    this.arm.visible = on;
  }

  /** Keeps him on the ledge of the forest picture, which is `at` on this screen. */
  place(at: Placement) {
    this.view.position.set(at.x + LEPRECHAUN_FEET.x * at.scale, at.y + LEPRECHAUN_FEET.y * at.scale);
    this.view.scale.set(at.scale);
  }

  /** Throws `times` handfuls, one after the other. */
  throwCoins(times: number, turbo: boolean) {
    if (!this.view.visible) return; // the Free Games are played up in the sky, without him
    this.speed = turbo ? 1.5 : 1;
    this.steps = Array.from({ length: times }, (): Step[] => [
      { to: BACK, time: WIND_UP }, { to: BACK, time: HOLD }, { to: RELEASE, time: WHIP, release: true }, { to: FOLLOW, time: THROUGH },
    ]).flat();
    this.steps.push({ to: REST, time: RETURN });
    this.from = this.pose;
    this.stepTime = 0;
    this.setThrowing(true);
  }

  /** No more throws: the arm goes back down. */
  stop() {
    if (!this.steps.length) return;
    this.from = this.pose;
    this.stepTime = 0;
    this.steps = [{ to: REST, time: RETURN }];
  }

  private animate(dt: number) {
    const step = this.steps[0];
    if (!step) return;
    this.stepTime += dt * this.speed;
    const p = Math.min(1, this.stepTime / step.time);
    this.pose = mix(this.from, step.to, smooth(p));
    // he holds a coin from the moment his hand comes up until he lets go
    if (step.to === BACK) this.coin.visible = this.pose.forearm > 90;
    else this.coin.visible = !!step.release;
    if (p < 1) return;
    this.from = this.pose = step.to;
    this.stepTime = 0;
    this.steps.shift();
    if (step.release) {
      this.applyPose();
      this.onRelease(this.coin.getGlobalPosition());
      this.coin.visible = false;
    }
    if (!this.steps.length) this.setThrowing(false);
  }

  private applyPose() {
    this.arm.angle = this.pose.arm;
    this.forearm.angle = this.pose.forearm - this.pose.arm;
  }

  update(dt: number) {
    this.time += dt;
    this.animate(dt);
    this.applyPose();
    const breathe = Math.sin(this.time * 2.3) * 0.012;
    this.rig.rotation = Math.sin(this.time * 1.15) * 0.022 + this.pose.lean;
    this.rig.scale.set(this.base * (1 - breathe), this.base * (1 + breathe));
  }
}
