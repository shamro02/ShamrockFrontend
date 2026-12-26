// Where everything sits. Rectangles are [x, y, width, height] in design units; the stage is scaled to fit the
// container. `wide` is for landscape screens, `tall` re-flows the same parts for upright phones.

export const wide = {
  name: 'wide', w: 1366, h: 786,
  logo: { x: 288, y: 54, scale: 0.85, image: [156, 3, 264, 152] }, // image: the box a logo picture fits in
  all: [447, 26, 80, 68],
  tabs: [0, 1, 2, 3].map((i) => [541 + i * 179, 45, 171, 46]),
  panels: [0, 1, 2, 3].map((i) => [133, 160 + i * 112, 398, 104]),
  board: { x: 547, y: 104, cw: 70.9, ch: 57.6, gap: 24 },
  console: [133, 610, 1126, 166],
  // Sunken boxes: the win, the total bet, and the bet per card with its - and + buttons.
  wells: [[151, 624, 292, 46], [631, 624, 610, 46], [453, 624, 168, 138]],
  win: { x: 165, y: 648, size: 34, max: 262 },
  total: { x: 1229, y: 648, size: 30, max: 580 },
  minus: [457, 674, 40, 42], plus: [577, 674, 40, 42],
  bet: { x: 537, y: 643, size: 15, max: 150 },
  menu: [151, 682, 62, 54], info: [222, 682, 150, 54],
  betPill: { x: 537, y: 695, rx: 34, ry: 24, scale: 0.72 },
  betNote: { x: 537, y: 745, size: 13, max: 152 },
  quick: [631, 682, 140, 54], erase: [781, 682, 140, 54], auto: [931, 682, 145, 54], start: [1086, 682, 155, 54],
  buttonText: 24,
  footer: { y: 754, size: 15, status: 300, win: 1096 },
};

export const tall = {
  name: 'tall', w: 800, h: 1478,
  logo: { x: 310, y: 56, scale: 1.1, image: [160, -18, 300, 168] },
  all: [634, 20, 146, 118],
  tabs: [0, 1, 2, 3].map((i) => [20 + i * 192, 156, 184, 64]),
  panels: [0, 1, 2, 3].map((i) => [20 + (i % 2) * 385, 834 + (i >> 1) * 142, 375, 134]),
  board: { x: 20, y: 236, cw: 76, ch: 71, gap: 18 },
  console: [14, 1124, 772, 342],
  wells: [[32, 1142, 270, 60], [314, 1142, 454, 60], [32, 1302, 270, 148]],
  win: { x: 46, y: 1173, size: 42, max: 242 },
  total: { x: 756, y: 1173, size: 36, max: 430 },
  minus: [40, 1347, 64, 64], plus: [230, 1347, 64, 64],
  bet: { x: 167, y: 1323, size: 21, max: 240 },
  menu: [32, 1216, 72, 72], info: [116, 1216, 152, 72], quick: [280, 1216, 238, 72], erase: [530, 1216, 238, 72],
  betPill: { x: 167, y: 1379, rx: 54, ry: 32, scale: 1.0 },
  betNote: { x: 167, y: 1433, size: 18, max: 246 },
  auto: [314, 1302, 218, 114], start: [544, 1302, 224, 114],
  buttonText: 32,
  footer: { y: 1437, size: 21, status: 423, win: 606 },
};
