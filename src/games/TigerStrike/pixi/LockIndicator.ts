import { Container, Graphics } from "pixi.js";
import type { AimDirection } from "./Gun";

const RADIUS = 50;
const ROTATE_SPEED = 1.4; // rad/sec
const ZOOM_MS = 380;
const ZOOM_FROM = 4.5; // times its size, when it has just found a creature
const GREEN = 0x4dff3a;
const YELLOW = 0xffd91a;

/**
 * The target over the creature LOCK is holding: a green ring with four yellow arrows. It starts big on a new
 * creature and closes in on it (`startZoom`).
 */
export class LockIndicator extends Container {
  private ring = new Graphics();
  private zoomLeftMs = 0;

  constructor() {
    super();
    this.addChild(this.ring);
    this.visible = false;

    const g = this.ring;
    g.circle(0, 0, RADIUS).stroke({ color: GREEN, width: 15, alpha: 0.25 });
    g.circle(0, 0, RADIUS).stroke({ color: GREEN, width: 6 });
    g.circle(0, 0, RADIUS - 11).stroke({ color: 0xd8ff5a, width: 2.5, alpha: 0.8 });
    for (let i = 0; i < 4; i++) {
      const angle = (Math.PI / 2) * i + Math.PI / 4;
      const at = (r: number, turn: number) => [Math.cos(angle + turn) * r, Math.sin(angle + turn) * r];
      g.poly([...at(RADIUS - 8, 0), ...at(RADIUS + 17, -0.2), ...at(RADIUS + 17, 0.2)])
        .fill(YELLOW)
        .stroke({ color: 0x7a5200, width: 2 });
    }
    g.moveTo(-11, 0).lineTo(11, 0).moveTo(0, -11).lineTo(0, 11).stroke({ color: YELLOW, width: 3 });
  }

  startZoom(): void {
    this.zoomLeftMs = ZOOM_MS;
  }

  update(deltaMS: number): void {
    this.ring.rotation += (ROTATE_SPEED * deltaMS) / 1000;
    this.zoomLeftMs = Math.max(0, this.zoomLeftMs - deltaMS);
    const left = this.zoomLeftMs / ZOOM_MS;
    this.scale.set(1 + (ZOOM_FROM - 1) * left * left);
    this.alpha = 1 - left * 0.4;
  }
}

const GUN_RING_RADIUS = 232;

/** The glowing green ring around the gun while LOCK is on; its white arrow shows where the gun aims. */
export class GunRing extends Container {
  constructor() {
    super();
    this.visible = false;
    const g = new Graphics();
    this.addChild(g);
    const ring = (radius: number, width: number, alpha: number) => g.circle(0, 0, radius).stroke({ color: GREEN, width, alpha });
    ring(GUN_RING_RADIUS, 44, 0.1);
    ring(GUN_RING_RADIUS, 28, 0.22);
    ring(GUN_RING_RADIUS, 9, 0.95);
    ring(GUN_RING_RADIUS - 24, 3, 0.7);
    // thicker blocks on the ring, like a gear; the one in front holds the arrow
    for (const turn of [0, 0.85, -0.85, 1.7, -1.7]) {
      const half = turn === 0 ? 0.2 : 0.12;
      const from = -Math.PI / 2 + turn - half;
      const corners: number[] = [];
      for (const [r, dir] of [[GUN_RING_RADIUS + 17, 1], [GUN_RING_RADIUS - 24, -1]]) {
        for (let i = 0; i <= 6; i++) {
          const angle = from + half * 2 * (dir > 0 ? i / 6 : 1 - i / 6);
          corners.push(Math.cos(angle) * r, Math.sin(angle) * r);
        }
      }
      g.poly(corners).fill({ color: 0x0c5a18, alpha: 0.75 }).stroke({ color: GREEN, width: 5 });
    }
    g.poly([0, -GUN_RING_RADIUS - 11, -17, -GUN_RING_RADIUS + 15, 17, -GUN_RING_RADIUS + 15]).fill(0xffffff);
  }

  aim(direction: AimDirection): void {
    this.rotation = Math.atan2(direction.x, -direction.y);
  }
}
