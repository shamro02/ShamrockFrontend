import { Container, Sprite } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import {
  COUPLINGS, LEFT_PIPE_BOX, PIPE_SECTIONS, ROUTE, TOP_PIPE_BOX,
} from '../config/route.js';
import { bakedSprite } from '../utils/display.js';
import { approach } from '../utils/tween.js';

const FLOW_SPACING = 26; // route units between light dashes
const FLOW_SPEED = 0.12; // units per ms
const BALL_REACH = 90; // dashes this close to a ball light up with it
const COMET_SPEED = 1.5;
const COMET_TRAIL = 12;
const COMET_GAP = 8;
const COUPLING_FLASH_MS = 450;
const COMET_TINT = 0xff7a3a;

const inSection = (d, [from, to]) => d >= from && d <= to;
/** 0 outside the glass, ramping to 1 a little way inside each section (hidden under the orb). */
function visibility(d) {
  for (const [from, to] of Object.values(PIPE_SECTIONS)) {
    if (inSection(d, [from, to])) return Math.min(1, (d - from) / 14, (to - d) / 14);
  }
  return 0;
}

/** A point on the route, pushed sideways by `side` units. */
function routePoint(d, side = 0) {
  const p = ROUTE.at(d);
  return { x: p.x - Math.sin(p.angle) * side, y: p.y + Math.cos(p.angle) * side, angle: p.angle };
}

/**
 * The glass pipes the balls travel through, with their lighting (only during a ball drop):
 *   - light dashes flowing continuously through the pipes along the route
 *   - an energy pulse that runs the whole route every few seconds (neon red-orange)
 *   - a warm light carried by every travelling ball, which also brightens nearby dashes
 *   - coupling lights that flash as a ball passes through them
 * `back` (interiors, dashes, ball lights) goes under the travelling balls and
 * `front` (glass, couplings, pulses) over them.
 */
export class PipeSystem {
  constructor(textures) {
    const { pipe, fx } = textures;
    this.time = 0;
    this.cometClock = 0;
    this.activity = 0;

    this.back = new Container();
    this.front = new Container();

    const flowLayer = new Container();
    // ball lights sit behind the balls: they light the pipe around a ball, not the ball itself
    this.glowLayer = new Container();
    this.back.addChild(
      bakedSprite(pipe.left.back, LEFT_PIPE_BOX.x, LEFT_PIPE_BOX.y),
      bakedSprite(pipe.top.back, TOP_PIPE_BOX.x, TOP_PIPE_BOX.y),
      flowLayer,
      this.glowLayer,
    );

    const makeAdd = (baked, layer) => {
      const s = new Sprite(baked.texture);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      layer.addChild(s);
      return s;
    };

    // flowing dashes, each with its own lane across the pipe
    const count = Math.floor(ROUTE.length / FLOW_SPACING);
    this.flow = Array.from({ length: count }, (_, i) => {
      const s = makeAdd(fx.flow, flowLayer);
      s.offset = i * FLOW_SPACING;
      s.lane = ((i * 7) % 5) - 2; // -2..2
      s.phase = i * 1.37;
      return s;
    });

    const couplingLayer = new Container();
    this.cometLayer = new Container();
    this.front.addChild(
      bakedSprite(pipe.left.front, LEFT_PIPE_BOX.x, LEFT_PIPE_BOX.y),
      bakedSprite(pipe.top.front, TOP_PIPE_BOX.x, TOP_PIPE_BOX.y),
      couplingLayer,
      this.cometLayer,
    );

    this.couplings = COUPLINGS.map((d, i) => {
      const s = makeAdd(fx.pipeGlow, couplingLayer);
      const p = ROUTE.at(d);
      s.position.set(p.x, p.y);
      s.rotation = p.angle;
      s.d = d;
      s.flash = 0;
      s.phase = i * 2.1;
      return s;
    });

    this.textures = textures;
    this.ballGlows = [];
    this.comets = [];
  }

  /** Ball lights: one per travelling ball, reused between frames. */
  syncBallGlows(travellers) {
    while (this.ballGlows.length < travellers.length) {
      const s = new Sprite(this.textures.fx.pipeGlow.texture);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      this.glowLayer.addChild(s);
      this.ballGlows.push(s);
    }
    this.ballGlows.forEach((s, i) => {
      const t = travellers[i];
      s.visible = Boolean(t);
      if (!t) return;
      s.position.set(t.x, t.y);
      const flicker = 0.9 + 0.1 * Math.sin(this.time * 0.03 + i);
      s.alpha = 0.95 * visibility(t.d) * t.alpha * flicker;
      s.scale.set(0.95 * flicker);
    });
  }

  spawnComet() {
    const parts = Array.from({ length: COMET_TRAIL }, (_, i) => {
      const s = new Sprite(this.textures.fx.flow.texture);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.tint = COMET_TINT;
      s.trailIndex = i;
      this.cometLayer.addChild(s);
      return s;
    });
    const head = new Sprite(this.textures.fx.sparkle.texture);
    head.anchor.set(0.5);
    head.blendMode = 'add';
    head.tint = 0xffb070;
    this.cometLayer.addChild(head);
    this.comets.push({ d: 0, head, parts });
  }

  tickComets(deltaMS, dropping) {
    // pulses are sent only during a drop: the first leads the first ball out
    const every = LAYOUT.pipes.cometEvery * 1000;
    if (dropping) {
      this.cometClock += deltaMS;
      if (this.cometClock >= every) {
        this.cometClock = 0;
        this.spawnComet();
      }
    } else {
      this.cometClock = every;
    }
    this.comets = this.comets.filter((c) => {
      c.d += COMET_SPEED * deltaMS;
      const hp = routePoint(c.d);
      c.head.position.set(hp.x, hp.y);
      c.head.alpha = visibility(c.d);
      c.head.scale.set(0.6 + 0.08 * Math.sin(this.time * 0.05));
      c.parts.forEach((s) => {
        const d = c.d - (s.trailIndex + 1) * COMET_GAP;
        const p = routePoint(d);
        s.position.set(p.x, p.y);
        s.rotation = p.angle;
        const fade = 1 - s.trailIndex / COMET_TRAIL;
        s.alpha = d > 0 ? visibility(d) * fade : 0;
        s.scale.set(1.5, 1.3 * fade + 0.4);
      });
      const done = c.d - (COMET_TRAIL + 1) * COMET_GAP > ROUTE.length;
      if (done) {
        c.head.destroy();
        c.parts.forEach((s) => s.destroy());
      }
      return !done;
    });
  }

  /**
   * @param travellers [{ d, x, y, alpha }] balls currently moving through the pipes
   * @param dropping   true while a ball drop is in progress. Everything here runs only
   *                   then: it fades in when a ball sets off and, once the drop is over,
   *                   fades out and resets until the next one.
   */
  tick(deltaMS, travellers = [], dropping = false) {
    this.activity = approach(this.activity, dropping ? 1 : 0, deltaMS / (dropping ? 200 : 500));
    const a = this.activity;
    if (a === 0 && !this.comets.length) {
      this.time = 0;
      this.flow.forEach((s) => { s.visible = false; });
      this.couplings.forEach((s) => { s.visible = false; s.flash = 0; });
      this.syncBallGlows([]);
      this.cometClock = LAYOUT.pipes.cometEvery * 1000;
      return;
    }
    this.time += deltaMS;
    const t = this.time;
    const nearestBall = (d) => travellers.reduce((m, b) => Math.min(m, Math.abs(b.d - d)), Infinity);

    this.flow.forEach((s) => {
      const d = (s.offset + t * FLOW_SPEED) % ROUTE.length;
      const narrow = inSection(d, PIPE_SECTIONS.left) ? 0.55 : 1;
      const p = routePoint(d, s.lane * 4.5 * narrow);
      s.position.set(p.x, p.y);
      s.rotation = p.angle;
      const boost = Math.max(0, 1 - nearestBall(d) / BALL_REACH);
      const flicker = 0.5 + 0.5 * Math.sin(t * 0.006 + s.phase);
      s.alpha = a * visibility(d) * Math.min(1, 0.22 + 0.16 * flicker + 0.75 * boost);
      s.visible = s.alpha > 0.002;
      s.scale.set((0.8 + 0.9 * boost) * narrow + 0.2, 0.8 + 0.4 * boost);
    });

    this.couplings.forEach((s) => {
      if (travellers.some((b) => Math.abs(b.d - s.d) < 24)) s.flash = 1;
      else s.flash = Math.max(0, s.flash - deltaMS / COUPLING_FLASH_MS);
      const idle = 0.12 + 0.08 * Math.sin(t * 0.003 + s.phase);
      s.alpha = Math.min(1, a * idle + 0.9 * s.flash);
      s.visible = s.alpha > 0.002;
      s.scale.set(0.24 + 0.08 * s.flash, 0.62 + 0.25 * s.flash);
    });

    this.syncBallGlows(travellers);
    this.tickComets(deltaMS, dropping);
  }
}
