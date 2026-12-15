/**
 * Builds a walkable path from a start point and segments:
 *   ['line', x, y]           straight line to (x, y)
 *   ['quad', cx, cy, x, y]   quadratic curve through control (cx, cy) to (x, y)
 * Returns { length, at(distance) -> { x, y, angle } } with distance measured along the path
 * (angle is the direction of travel in radians).
 */
export function createPath(start, segments, curveSteps = 16) {
  const pts = [{ x: start[0], y: start[1] }];
  segments.forEach(([kind, ...a]) => {
    const p0 = pts[pts.length - 1];
    if (kind === 'line') {
      pts.push({ x: a[0], y: a[1] });
    } else if (kind === 'quad') {
      const [cx, cy, x, y] = a;
      for (let i = 1; i <= curveSteps; i++) {
        const t = i / curveSteps;
        const u = 1 - t;
        pts.push({
          x: u * u * p0.x + 2 * u * t * cx + t * t * x,
          y: u * u * p0.y + 2 * u * t * cy + t * t * y,
        });
      }
    }
  });

  const cumulative = [0];
  for (let i = 1; i < pts.length; i++) {
    cumulative.push(cumulative[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  }
  const length = cumulative[cumulative.length - 1];

  function at(distance) {
    const d = Math.max(0, Math.min(length, distance));
    let i = 1;
    while (i < cumulative.length - 1 && cumulative[i] < d) i++;
    const span = cumulative[i] - cumulative[i - 1] || 1;
    const t = (d - cumulative[i - 1]) / span;
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    return {
      x: pts[i - 1].x + dx * t,
      y: pts[i - 1].y + dy * t,
      angle: Math.atan2(dy, dx),
    };
  }

  return { length, at };
}
