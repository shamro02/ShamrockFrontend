/**
 * How a bonus round opens, straight after the wave, measured from the user's reference video. Everything
 * swims from right to left:
 *  - little fish along four wavy lines that cross like a twisted rope: a tall green pair, and a lower blue
 *    pair in between. They come in twos, one on each line of a pair, evenly spaced.
 *  - big fish straight through the middle, one after the other.
 * When they've gone, a circle of fish bursts out of one spot, and then the usual creatures come in. All in
 * canvas px (1920×1080). Only creatures that are always loaded, not the rare visitors.
 */

/** A line across the pond: its height at x, and how steep it is there. */
export type Lane = (x: number) => { y: number; slope: number };

export interface Crossing {
  /** When it comes in, after the start of the bonus round. */
  atMs: number;
  /** Species id (species.ts folder). */
  folder: string;
  lane: Lane;
  /** px/sec to the left. */
  speed: number;
  /** Drawn this much of its usual size. */
  scale: number;
}

const MIDDLE_Y = 540;

/** The lines of a pair cross at `crossX` and again every HALF_WAVE px. `side` 1 and -1 are the two lines. */
const HALF_WAVE = 1050;
function wavyLane(crossX: number, height: number, side: 1 | -1): Lane {
  const k = Math.PI / HALF_WAVE;
  return (x) => ({
    y: MIDDLE_Y + side * height * Math.sin(k * (x - crossX)),
    slope: side * height * k * Math.cos(k * (x - crossX)),
  });
}
const straightLane: Lane = () => ({ y: MIDDLE_Y, slope: 0 });

/** The two ropes. The blue one crosses where the green one is widest. */
const ROPES = [
  { folder: "fish3", scale: 0.62, crossX: 430, height: 395, delayMs: 0 },
  { folder: "fish16", scale: 0.88, crossX: 955, height: 280, delayMs: 470 },
];
const LITTLE_FROM_MS = 3_000;
const LITTLE_UNTIL_MS = 58_000;
const LITTLE_EVERY_MS = 940; // ~155 px apart
const LITTLE_SPEED = 165;

const BIG = ["fish10", "fish14", "fish14", "fish15", "fish15", "fish10"];
const BIG_FIRST_MS = 6_000;
const BIG_EVERY_MS = 8_200;
const BIG_SPEED = 118;

/** The little and the big ones, in the order they come in. */
export function bonusCrossings(): Crossing[] {
  const list: Crossing[] = BIG.map((folder, i) => ({
    atMs: BIG_FIRST_MS + i * BIG_EVERY_MS,
    folder,
    lane: straightLane,
    speed: BIG_SPEED,
    scale: folder === "fish14" ? 0.8 : 1, // the ray would hide the little ones
  }));
  for (const { folder, scale, crossX, height, delayMs } of ROPES) {
    const lanes = [wavyLane(crossX, height, 1), wavyLane(crossX, height, -1)];
    for (let atMs = LITTLE_FROM_MS + delayMs; atMs < LITTLE_UNTIL_MS; atMs += LITTLE_EVERY_MS) {
      for (const lane of lanes) list.push({ atMs, folder, lane, speed: LITTLE_SPEED, scale });
    }
  }
  return list.sort((a, b) => a.atMs - b.atMs);
}

/** The circle of fish, all swimming outward. The pond is empty for a moment before it. */
export const CIRCLE = { atMs: 72_500, folder: "fish9", count: 40, x: 800, y: 510, startRadius: 70, speed: 260 };

/** From here on the bonus round is like normal play, on its own background, until its time is up. */
export const CREATURES_BACK_MS = CIRCLE.atMs + 1_500;
