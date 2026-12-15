import { createPath } from '../utils/path.js';
import { LAYOUT } from './layout.js';

/**
 * Geometry of the ball route and the pipes drawn around it. Shared by the sprite
 * generator (pipe art) and the game (ball movement, pipe lights), so the art and
 * the animation always line up.
 */
const { start, riser, segments } = LAYOUT.ballPath;
const { leftCollars, couplingGap } = LAYOUT.pipes;
const ORB_R = LAYOUT.machine.orb.size / 2;

/** Whole route: bottom of the left conduit → orb → top pipe → tube mouth. */
export const ROUTE = createPath(start, [...riser, ...segments]);

/** Distance along ROUTE at which a ball passes the centre of the launcher orb. */
export const ORB_DISTANCE = createPath(start, riser).length;

/** Visible glass sections, as distance ranges along ROUTE (the orb hides the join). */
export const PIPE_SECTIONS = {
  left: [0, ORB_DISTANCE - ORB_R],
  top: [ORB_DISTANCE + ORB_R - 8, ROUTE.length],
};

/** Left conduit: a straight vertical run under the orb, drawn as a rectangle. */
export const LEFT_PIPE = { x: start[0], top: riser[0][2] - 8, bottom: start[1] + 30 };

/** Areas covered by the pipe sprites, in design units. */
export const TOP_PIPE_BOX = { x: 0, y: 28, w: 800, h: 92 };
export const LEFT_PIPE_BOX = { x: 0, y: LEFT_PIPE.top, w: 48, h: LEFT_PIPE.bottom - LEFT_PIPE.top };

/** Chrome rings round the pipes, as distances along ROUTE (where lights flash as a ball passes). */
export const COUPLINGS = [
  ...leftCollars.map((y) => start[1] - (y + 9)),
  ...(() => {
    const [from, to] = PIPE_SECTIONS.top;
    const out = [];
    for (let d = from + 60; d < to - 40; d += couplingGap) out.push(d);
    return out;
  })(),
];

/** Points along ROUTE between two distances, for drawing. */
export function sampleRoute(from, to, step = 3) {
  const pts = [];
  for (let d = from; d < to; d += step) pts.push(ROUTE.at(d));
  pts.push(ROUTE.at(to));
  return pts;
}
