/** Design resolution. The whole scene is laid out in these units and scaled to fit. */
export const DESIGN = { width: 1100, height: 768 };

const TUBE_CX = 763;
const PAIR_LEFT = 744;
const PAIR_RIGHT = 782;
const ROW_PITCH = 43.3;

/** Ball slots, top to bottom. `featured` is the size of the highlight shown when that ball is a hit. */
const tubeSlots = [
  { x: TUBE_CX, y: 135, featured: 1 },
  ...Array.from({ length: 9 }, (_, row) => [
    { x: PAIR_LEFT, y: 172 + row * ROW_PITCH },
    { x: PAIR_RIGHT, y: 172 + row * ROW_PITCH },
  ]).flat(),
  { x: TUBE_CX, y: 558, featured: 0.6 },
];

export const LAYOUT = {
  topBar: { h: 42 },
  boardFrame: { x: 40, y: 38, w: 782, h: 592, r: 46 },
  gridPanel: { x: 55, y: 110, w: 640, h: 507, r: 20 },
  grid: { cols: 10, rows: 8, x: 96, y: 149, pitchX: 61.55, pitchY: 61.3, cell: 54 },

  tube: { x: 718, y: 98, w: 90, h: 498, ball: 36, slots: tubeSlots },

  /**
   * Route of a newly drawn ball, all inside pipes: it rises up the left conduit
   * (`riser`) into the launcher orb, comes out along the chrome arm, runs through
   * the top pipe and curves down into the tube mouth (`segments`).
   * Speeds in design units per ms; the ball accelerates from `speed` to `maxSpeed`.
   */
  ballPath: {
    start: [24, 632],
    riser: [
      ['line', 24, 122],
      ['quad', 24, 88, 34, 82],
    ],
    segments: [
      ['quad', 120, 64, 214, 66],
      ['line', 732, 66],
      ['quad', 763, 66, 763, 100],
      ['line', 763, 106],
    ],
    speed: 0.5,
    accel: 0.002,
    maxSpeed: 1.25,
    /** Ball size inside the narrow left conduit, and the distance over which it grows after the orb. */
    riserScale: 0.8,
    emerge: 40,
    /** Distance over which a ball fades in at the bottom of the conduit. */
    fadeIn: 36,
  },

  /** Glass pipes around the ball route. */
  pipes: {
    width: 42,
    leftWidth: 32,
    /** Chrome collars on the left conduit (top y of each 18-unit collar, as in the background art). */
    leftCollars: [210, 340, 470, 600],
    /** Spacing of the couplings on the top pipe. */
    couplingGap: 128,
    /** Seconds between energy pulses sent along the whole route. */
    cometEvery: 1.9,
  },

  /** Inside the tube: gravity fall onto the stack, then damped bounces (units/ms). */
  tubeFall: { gravity: 0.0032, bounce: 0.32, minBounceSpeed: 0.12 },

  /** Ball-machine structures around the board. */
  machine: {
    orb: { x: 34, y: 82, size: 60 },
    vents: { x: 0, y: 262, w: 54, h: 172 },
    sideNeon: { x: 44, y: 118, h: 500 },
    /** Twinkling lights along the bottom edge of the top arch, each lit by a beam. */
    archLights: Array.from({ length: 8 }, (_, i) => ({ x: 254 + i * 65, y: 106 })),
    /** Twinkling lights down both sides of the tube channel. */
    tubeLights: [130, 215, 300, 385, 470, 555].flatMap((y) => [{ x: 709, y }, { x: 817, y }]),
  },

  rightBay: { x: 806, y: 36, w: 294, h: 600 },
  progressive: { x: 816, y: 44, w: 158, h: 108 },
  paytable: {
    x: 830, y: 160, w: 142, h: 396,
    headerH: 30, divideX: 36,
    hitX: 18, payX: 88,
    firstRowY: 82, rowPitch: 30.6,
    highlight: { x: -7, w: 154, h: 34 },
  },
  logo: { x: 978, y: 58, w: 116, h: 490 },
  menu: { x: 1046, y: 0, w: 52, h: 78 },

  /** Win celebration, centred on the number board. */
  win: { x: 375, y: 363, panel: { w: 470, h: 168 }, rays: 480 },

  /** HIT WIN: burning sun and text over the board. Text positions are relative to (x, y), then scaled by textScale. */
  hitWin: {
    x: 520, y: 352, ball: 400, textScale: 1.12,
    // plate of joined hexagon tiles [x, y, radius]
    plate: {
      x: 0, y: 0, w: 310, h: 200,
      tiles: [[20, 54, 40], [-56, 46, 22], [-86, 2, 66], [-40, -10, 54], [44, -2, 64], [108, -42, 44], [98, 4, 56]],
    },
    /** Loose tiles around the plate. */
    hexes: [[-164, 14, 14], [-108, 76, 12], [-90, 90, 14], [-33, 106, 29], [66, 100, 23], [88, 92, 11]],
    title: { x: -62, y: -90, w: 92, h: 48 },
    win: { x: -8, y: 0, w: 244, h: 60 },
    prize: { x: 0, y: 122, w: 236, h: 54 },
  },

  /** Flaming x4 badge at the left end of the winning pay row. Positions are relative to the badge. */
  rowBadge: {
    x: 810, w: 62, h: 54,
    /** Flames behind the badge [x, y of the foot, height, width, direction]. */
    flames: [[-15, -2, 50, 22, 1], [17, -2, 46, 21, -1], [-5, -8, 60, 26, 1], [9, -8, 54, 24, 1]],
    /** Star glints on the gold edge. */
    glints: [[-13, -25], [6, 24]],
  },

  messageBar: {
    x: 110, y: 620, w: 878, h: 62,
    messageX: 380,
    tag: { x: 623, y: 624, w: 100, h: 54 },
    matchedX: 730,
  },
  bottomPanel: { y: 684, tabW: 112, tabY: 648 },
  entriesLabel: { x: 58, y: 668 },
  infoBoxes: [
    { id: 'entries', x: 5, y: 688, w: 116, h: 68 },
    { id: 'gameWin', x: 130, y: 688, w: 114, h: 68, label: 'GAME WIN' },
    { id: 'totalBet', x: 253, y: 688, w: 114, h: 68, label: 'TOTAL BET' },
  ],
  buttons: [
    { id: 'erase', label: 'ERASE', x: 495 },
    { id: 'quickPick', label: 'QUICK PICK', x: 613 },
    { id: 'max', label: 'MAX', x: 731 },
    { id: 'autoPlay', label: 'AUTO PLAY', x: 849 },
  ],
  button: { y: 697, w: 107, h: 55 },
  /** Round - / + bet controls in the first slot of the button row (x 378-485). */
  betStepper: {
    size: 46,
    minus: { id: 'betDown', x: 382, y: 701.5 },
    plus: { id: 'betUp', x: 435, y: 701.5 },
  },
  /** Inside area of each button shape, filled by its light panel: gap to the edge and corner radius. */
  buttonLights: {
    button: { inset: 1.5, radius: 9 },
    reveal: { inset: 5, radius: 10 },
    stepper: { inset: 2, radius: 21 },
  },
  reveal: { id: 'reveal', label: 'PLAY', x: 978, y: 664, w: 116, h: 92 },
};
