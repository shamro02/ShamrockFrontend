import { Graphics } from "pixi.js";

/** Filter-free stand-in for a BlurFilter'd rectangle: stacked rounded rects, each `feather /
 * steps` further inset and translucent, so the overlap builds a soft edge that fades outward.
 * Avoids BlurFilter's render targets (pooled at power-of-two sizes, kept alive in GPU memory) and
 * its extra render passes every frame. The rect's solid core sits at (x, y, w, h); the fade
 * reaches `feather` px outside it. */
export function drawSoftRect(
  g: Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  color: number,
  feather: number,
  radius = 12,
  steps = 6
): Graphics {
  const stepPx = (feather * 2) / steps;
  const alpha = 1 - Math.pow(0.15, 1 / steps); // core ends up ~85% opaque
  for (let i = 0; i < steps; i++) {
    const grow = feather - i * stepPx;
    g.roundRect(x - grow, y - grow, w + grow * 2, h + grow * 2, radius + Math.max(grow, 0));
    g.fill({ color, alpha });
  }
  return g;
}
