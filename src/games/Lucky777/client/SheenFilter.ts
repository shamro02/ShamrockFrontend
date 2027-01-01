import { defaultFilterVert, Filter, GlProgram } from 'pixi.js';

const FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform highp vec4 uInputSize;
uniform highp vec4 uOutputFrame;
uniform float uSweep;

void main() {
  float alpha = texture(uTexture, vTextureCoord).a;
  vec2 at = vTextureCoord * uInputSize.xy / uOutputFrame.zw;
  // distance to a slanted line crossing the face
  float d = at.x + (at.y - 0.5) * 0.45 - uSweep;
  float wide = smoothstep(0.24, 0.13, abs(d));
  float thin = smoothstep(0.05, 0.02, abs(d + 0.34));
  float light = alpha * (0.78 * wide + 0.5 * thin);
  finalColor = vec4(light);
}`;

/** Turns what it is put on into a slanted band of white light, in that thing's own shape. */
export class SheenFilter extends Filter {
  constructor() {
    super({
      glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: FRAGMENT, name: 'sheen' }),
      resources: { sheen: { uSweep: { value: 0, type: 'f32' } } },
      resolution: 'inherit',
      blendMode: 'add',
    });
  }

  /** 0 is the left edge of the face, 1 the right. */
  set sweep(at: number) {
    this.resources.sheen.uniforms.uSweep = at;
  }
}
