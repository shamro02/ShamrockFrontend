import { Container, Sprite, type Texture } from 'pixi.js';

const LIGHTS = 24;
const LIGHT_COLORS = [0x5fb8ff, 0x8f8bff, 0x5ff5e2, 0xffd77a];

interface Light { sprite: Sprite; x: number; y: number; speed: number; sway: number; phase: number; size: number }

/** background.webp, filling the screen (cover, centred), with slowly drifting lights. */
export class Backdrop {
  readonly view = new Container();
  private readonly picture: Sprite;
  private readonly lights: Light[] = [];
  private width = 1;
  private height = 1;
  private time = 0;

  constructor(picture: Texture, dot: Texture) {
    this.picture = new Sprite(picture);
    this.picture.anchor.set(0.5);
    this.view.addChild(this.picture);

    for (let i = 0; i < LIGHTS; i++) {
      const sprite = new Sprite(dot);
      sprite.anchor.set(0.5);
      sprite.tint = LIGHT_COLORS[i % LIGHT_COLORS.length];
      sprite.blendMode = 'add';
      this.view.addChild(sprite);
      this.lights.push({
        sprite,
        x: Math.random(),
        y: Math.random(),
        speed: 0.006 + Math.random() * 0.018,
        sway: 6 + Math.random() * 18,
        phase: Math.random() * 6.28,
        size: 0.1 + Math.random() * 0.22,
      });
    }
  }

  layout(width: number, height: number): void {
    this.width = width;
    this.height = height;
    const { texture } = this.picture;
    this.picture.scale.set(Math.max(width / texture.width, height / texture.height));
    this.picture.position.set(width / 2, height / 2);
  }

  update(dt: number): void {
    this.time += dt;
    for (const l of this.lights) {
      l.y -= l.speed * dt;
      if (l.y < -0.05) l.y = 1.05;
      l.sprite.position.set(l.x * this.width + Math.sin(this.time * 0.35 + l.phase) * l.sway, l.y * this.height);
      l.sprite.scale.set(l.size);
      l.sprite.alpha = 0.5 * (0.65 + 0.35 * Math.sin(this.time * 1.3 + l.phase));
    }
  }
}
