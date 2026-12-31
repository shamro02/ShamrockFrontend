/**
 * The fish patterns that open a bonus round, straight after the wave: groups that swim from right to
 * left in a fixed shape, one group after another. All in canvas px (1920×1080).
 */

export interface FormationFish {
  /** Species id (species.ts folder). Only fish that are always loaded, not the rare visitors. */
  folder: string;
  /** How far behind the front of its group it swims. */
  behind: number;
  y: number;
}

export interface Formation {
  /** When it comes in, after the start of the bonus round. */
  atMs: number;
  fish: FormationFish[];
}

/** Every fish of a formation swims this fast (px/sec), so the shape holds. */
export const FORMATION_SPEED = 120;

const UPPER = 290;
const LOWER = 710;

/** An arrowhead: a leader and two arms trailing behind it. */
function arrow(y: number, leader: string, follower: string): FormationFish[] {
  const fish: FormationFish[] = [{ folder: leader, behind: 0, y }];
  for (let i = 1; i <= 4; i++) {
    for (const side of [-1, 1]) fish.push({ folder: follower, behind: 130 + i * 115, y: y + side * i * 52 });
  }
  return fish;
}

/** A ring of fish around one in the middle. */
function ring(y: number, middle: string, around: string): FormationFish[] {
  const radius = 195;
  const count = 8;
  const fish: FormationFish[] = [{ folder: middle, behind: radius, y }];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    fish.push({ folder: around, behind: radius - Math.cos(angle) * radius, y: y + Math.sin(angle) * radius });
  }
  return fish;
}

/** A long zigzag line. */
function line(y: number, folder: string): FormationFish[] {
  return Array.from({ length: 6 }, (_, i) => ({ folder, behind: i * 210, y: y + (i % 2 ? 35 : -35) }));
}

export const FORMATIONS: Formation[] = [
  { atMs: 0, fish: arrow(500, "fish10", "GoldenFish") },
  { atMs: 8_500, fish: ring(UPPER, "turtle", "fish4") },
  { atMs: 15_000, fish: ring(LOWER, "turtle", "fish4") },
  { atMs: 22_500, fish: arrow(500, "fish12", "fish3") },
  { atMs: 31_000, fish: line(UPPER, "fish8") },
  { atMs: 37_000, fish: line(LOWER, "fish9") },
];

/** The last pattern is in by now: the other creatures start coming, one by one. */
export const FORMATIONS_MS = 47_500;
