import { Container, Graphics, Sprite, Text, TextStyle, type Texture } from "pixi.js";

/**
 * What the special creatures and the laser look like when they go off. Only pictures: who gets caught and
 * when is TigerStrikeScene.startBlast. All driven like HitEffect: update(deltaMS) each tick, removed once
 * isFinished(). All sizes in canvas px.
 */

export type BlastKind = "bomb" | "missile" | "lightning" | "whirlwind" | "current" | "wheel" | "laser";

abstract class Timed extends Container {
  protected elapsed = 0;
  constructor(protected lifeMs: number) {
    super();
  }
  update(deltaMS: number): void {
    this.elapsed += deltaMS;
    this.draw(Math.min(1, this.elapsed / this.lifeMs), deltaMS);
  }
  isFinished(): boolean {
    return this.elapsed >= this.lifeMs;
  }
  protected abstract draw(t: number, deltaMS: number): void;
}

const TITLES: Record<BlastKind, { text: string; fill: number; edge: number }> = {
  bomb: { text: "BOMB!", fill: 0xffc21a, edge: 0x8a1500 },
  missile: { text: "MISSILES!", fill: 0xff6a3d, edge: 0x5a0508 },
  lightning: { text: "LIGHTNING!", fill: 0x9df1ff, edge: 0x0a3f9a },
  whirlwind: { text: "WHIRLWIND!", fill: 0xffa126, edge: 0x7a0d0d },
  current: { text: "SHOCK WAVE!", fill: 0x8dfff0, edge: 0x04506e },
  wheel: { text: "ALL CAUGHT!", fill: 0xffe04a, edge: 0x7a2600 },
  laser: { text: "LASER!", fill: 0xe4a3ff, edge: 0x4a0a9a },
};

/** The name of the blast, popping up big and fading out. */
export class BlastTitle extends Timed {
  constructor(kind: BlastKind, x: number, y: number) {
    super(1700);
    const { text, fill, edge } = TITLES[kind];
    const style = new TextStyle({
      fontFamily: "Arial Black, Arial, sans-serif",
      fontWeight: "900",
      fontStyle: "italic",
      fontSize: 92,
      fill,
      stroke: { color: edge, width: 16, join: "round" },
      padding: 14,
    });
    const label = new Text({ text, style });
    label.anchor.set(0.5);
    this.addChild(label);
    this.position.set(x, y);
    this.scale.set(0.2);
  }
  protected draw(t: number): void {
    const pop = Math.min(1, t / 0.14);
    this.scale.set(0.2 + 0.8 * pop + 0.25 * Math.sin(pop * Math.PI));
    this.alpha = t < 0.8 ? 1 : (1 - t) / 0.2;
  }
}

/** The ring of pressure that runs out from a big explosion. */
export class ShockWave extends Timed {
  private g = new Graphics();
  constructor(x: number, y: number, private reach: number, private color: number, lifeMs = 550) {
    super(lifeMs);
    this.position.set(x, y);
    this.addChild(this.g);
  }
  protected draw(t: number): void {
    const r = this.reach * (1 - (1 - t) * (1 - t));
    this.g.clear();
    this.g.circle(0, 0, r).stroke({ color: this.color, width: 46 * (1 - t) + 4, alpha: 0.35 * (1 - t) });
    this.g.circle(0, 0, r).stroke({ color: 0xffffff, width: 12 * (1 - t) + 2, alpha: 0.8 * (1 - t) });
  }
}

/** The whirlwind grown big, turning until everything is inside. */
export class Vortex extends Timed {
  private sprite: Sprite;
  constructor(private frames: Texture[], x: number, y: number, lifeMs: number) {
    super(lifeMs);
    this.sprite = new Sprite(frames[0]);
    this.sprite.anchor.set(0.5);
    this.addChild(this.sprite);
    this.position.set(x, y);
    this.draw(0, 0);
  }
  protected draw(t: number, deltaMS: number): void {
    this.sprite.texture = this.frames[Math.floor(this.elapsed / 40) % this.frames.length];
    this.sprite.rotation += deltaMS * 0.005;
    const grow = Math.min(1, t / 0.15);
    const close = Math.max(0, (t - 0.88) / 0.12);
    this.scale.set((0.7 + 1.1 * grow) * (1 - close));
  }
}

