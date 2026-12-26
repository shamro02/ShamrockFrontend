// INFO pop-up: pay table, NEXT GAME bonus and how to play. It shows the profile's pay table for reference only;
// every prize actually paid comes from the host's round result.
import { Container, Graphics } from 'pixi.js';
import { CARDS } from './config.js';
import {
  DISPLAY, MUTED, PRIMARY, THEME, button, fit, label, vertical,
} from './kit.js';

const TAB_H = 44;

/** `tabs` ({ names, page, onTab }) adds page tabs under the title; the content area then starts below them. */
function frame(L, title, height, onClose, tabs) {
  if (tabs) height += TAB_H;
  const view = new Container();
  const w = Math.min(L.w - 40, 940);
  const h = Math.min(height, L.h - 24);
  const x = (L.w - w) / 2, y = (L.h - h) / 2;
  // Oversized so it also covers the screen around the design area; swallows taps behind it.
  const shade = new Graphics().rect(-4000, -4000, 9000, 9000).fill({ color: 0x000000, alpha: 0.72 });
  shade.eventMode = 'static';
  shade.on('pointertap', onClose);
  const box = new Graphics()
    .roundRect(x, y, w, h, 16).fill(vertical(THEME.panelLight, THEME.panel)).stroke({ color: THEME.line, width: 2 });
  box.eventMode = 'static';
  const heading = label(title, 30, THEME.accent, { fontFamily: DISPLAY });
  heading.position.set(x + w / 2, y + 32);
  view.addChild(shade, box, heading);
  view.addChild(button([x + w / 2 - 80, y + h - 62, 160, 50], 'CLOSE', onClose, 25));
  if (!tabs) return { view, x, y, w, h };
  const tabW = Math.min(250, (w - 60) / tabs.names.length);
  tabs.names.forEach((name, i) => {
    const tx = x + w / 2 + (i - tabs.names.length / 2) * (tabW + 10) + 5;
    view.addChild(button([tx, y + 56, tabW, 38], name, () => { if (i !== tabs.page) tabs.onTab(i); }, 19, i === tabs.page ? PRIMARY : MUTED));
  });
  return { view, x, y: y + TAB_H, w, h: h - TAB_H };
}

const PAGES = ['PAY TABLE', 'NEXT GAME BONUS', 'HOW TO PLAY'];

/**
 * @param {object} api { page, setPage, picks, setPicks, close, money, betPerCard, rules, payTables, sound(), toggleSound }
 */
function info(L, table, api) {
  const tall = L.name === 'tall';
  const height = tall ? 1100 : 700;
  const page = api.page();
  const f = frame(L, 'INFO', height, api.close, { names: PAGES, page, onTab: api.setPage });
  const g = new Graphics();
  f.view.addChild(g);
  const put = (text, x, y, size, color, room, options) => {
    const t = label(text, size, color, options);
    t.position.set(x, y);
    if (room) fit(t, room);
    return f.view.addChild(t);
  };
  [payTablePage, bonusPage, howToPage][page](L, table, api, f, g, put);

  const soundText = () => `SOUND: ${api.sound() ? 'ON' : 'OFF'}`;
  const toggle = button([f.x + f.w - 184, f.y + f.h - 62, 170, 50], soundText(), () => {
    api.toggleSound();
    toggle.text.text = soundText();
  }, 21, MUTED);
  f.view.addChild(toggle);
  return f.view;
}

const times = (v) => `${v.toLocaleString('en-US', { maximumFractionDigits: 1 })}X`;

/**
 * One pick count at a time, chosen with the 3..10 buttons. One column per bonus level: the standard tables (any
 * card with fewer than all cards in play, and card A with all cards), then cards B, C and D with all cards in play.
 */
function payTablePage(L, table, api, f, g, put) {
  const tall = L.name === 'tall';
  const { rules, payTables, betPerCard, money } = api;
  const mid = f.x + f.w / 2, pad = 16, left = f.x + pad, width = f.w - pad * 2;
  put(`PRIZE = BET PER CARD × PAY  •  YOUR BET PER CARD: ${money(betPerCard)}`, mid, f.y + (tall ? 72 : 61), tall ? 17 : 15, THEME.dim, f.w - 40);

  // Pick count selector.
  const picks = api.picks();
  const counts = [];
  for (let p = rules.minPicks; p <= rules.maxPicks; p++) counts.push(p);
  const bw = Math.min(70, (width - 10 * (counts.length - 1)) / counts.length), by = f.y + (tall ? 96 : 84);
  const bx0 = mid - (counts.length * bw + (counts.length - 1) * 10) / 2;
  put('NUMBERS PICKED', mid, by - 2, 13, THEME.dim);
  counts.forEach((p, i) => {
    f.view.addChild(button([bx0 + i * (bw + 10), by + 10, bw, 40], `${p}`, () => api.setPicks(p), 20, p === picks ? PRIMARY : MUTED));
  });

  // Columns: the standard level, then each ALL CARDS level other than the standard one.
  const std = rules.bonusMultiplier;
  const columns = [{ head: '1, 2 OR 3 CARDS', sub: std > 1 ? `${std}X BONUS` : 'NO BONUS', level: std, color: THEME.gold }];
  (rules.allCardsBonus ?? []).forEach((level, i) => {
    if (level !== std && payTables[level]) columns.push({ head: `CARD ${CARDS[i].id}`, sub: `ALL 4: ${level}X BONUS`, level, color: CARDS[i].light });
  });
  const hitsList = [...new Set(columns.flatMap((c) => Object.keys(payTables[c.level][picks]).map(Number)))].sort((a, b) => b - a);
  const top = by + (tall ? 108 : 98);
  const rowH = Math.min(tall ? 80 : 46, (f.y + f.h - (tall ? 190 : 150) - top) / Math.max(hitsList.length, 1));
  const firstW = width * 0.16, colW = (width - firstW) / columns.length;
  const colX = (i) => left + firstW + colW * (i + 0.5);
  put('HITS', left + firstW / 2, top - 22, 14, THEME.dim);
  columns.forEach((c, i) => {
    put(c.head, colX(i), top - 30, tall ? 15 : 14, c.color, colW - 10);
    put(c.sub, colX(i), top - 12, tall ? 13 : 12, THEME.dim, colW - 10);
  });
  hitsList.forEach((hits, r) => {
    const y = top + 4 + r * rowH, cy = y + rowH / 2;
    g.roundRect(left, y + 2, width, rowH - 4, 9).fill({ color: 0xffffff, alpha: r % 2 ? 0.04 : 0.08 });
    put(`${hits} OF ${picks}`, left + firstW / 2, cy, tall ? 22 : 18, THEME.text, firstW - 8);
    columns.forEach((c, i) => {
      const pay = payTables[c.level][picks][hits];
      put(pay ? times(pay) : '–', colX(i), cy, tall ? 22 : 19, pay ? THEME.gold : THEME.dim, colW - 12);
    });
  });
  const below = top + 4 + hitsList.length * rowH;
  const notes = [
    `With all ${rules.maxCards} cards in play, each card pays its own column; with 1, 2 or 3 cards, every card pays the first column.`,
    'A NEXT GAME bonus round multiplies the prize by that card\'s bonus. Hit counts not listed pay nothing.',
  ];
  notes.forEach((t, i) => put(t, mid, below + 16 + i * (tall ? 28 : 22), tall ? 16 : 14, THEME.dim, f.w - 40, { fontWeight: '400' }));
}

function bonusPage(L, table, api, f, g, put) {
  const tall = L.name === 'tall';
  const pad = 16, left = f.x + pad, width = f.w - pad * 2, mid = f.x + f.w / 2;
  const { rules } = api;
  const levels = rules.allCardsBonus ?? CARDS.map(() => rules.bonusMultiplier);
  const n = rules.maxCards;
  put(`THE BONUS WORKS ONLY WHEN ALL ${n} CARDS ARE SELECTED`, mid, f.y + (tall ? 72 : 61), tall ? 19 : 16, THEME.gold, f.w - 40, { fontFamily: DISPLAY });

  // Two columns: all 4 cards (bonus) and 1-3 cards (no bonus).
  const gap = 12, colW = (width - gap) / 2, top = f.y + (tall ? 96 : 82), boxH = tall ? 200 : 138, band = tall ? 40 : 30;
  const box = (x, head, color, lines) => {
    g.roundRect(x, top, colW, boxH, 10).fill({ color: 0x000000, alpha: 0.25 }).stroke({ color, width: 1.5, alpha: 0.8 });
    g.roundRect(x + 3, top + 3, colW - 6, band, 8).fill(color);
    put(head, x + colW / 2, top + 3 + band / 2, tall ? 19 : 16, 0xffffff, colW - 16, { fontFamily: DISPLAY });
    const lh = (boxH - band - 12) / lines.length;
    lines.forEach((t, i) => put(t, x + colW / 2, top + band + 8 + lh * (i + 0.5), tall ? 17 : 14, THEME.text, colW - 20, { fontWeight: i === 0 ? '700' : '400' }));
  };
  box(left, `ALL ${n} CARDS SELECTED`, 0x13a383, [
    'BONUS MULTIPLIER APPLIES',
    'A card that wins earns its NEXT GAME bonus.',
    'If it wins again in the next round, that',
    'winning amount is multiplied by its bonus.',
  ]);
  box(left + colW + gap, '1, 2 OR 3 CARDS SELECTED', 0xb3200f, [
    'NO BONUS MULTIPLIER',
    'Each card pays only the normal prize',
    'from the pay table.',
    'No NEXT GAME bonus is earned or used.',
  ]);

  // Each card's multiplier with all 4 cards, and its bonus right now.
  const all = table.allCardsActive;
  const headY = top + boxH + (tall ? 30 : 20);
  put(`BONUS MULTIPLIER PER CARD (ALL ${n} CARDS ONLY)`, mid, headY, tall ? 18 : 15, THEME.accent, width, { fontFamily: DISPLAY });
  const nowY = headY + (tall ? 20 : 14), nowH = tall ? 88 : 60, nowW = (width - gap * 3) / 4;
  CARDS.forEach((card, i) => {
    const x = left + i * (nowW + gap), cx = x + nowW / 2;
    const earned = table.pendingBonus(i);
    g.roundRect(x, nowY, nowW, nowH, 10).fill(vertical(card.light, card.face, card.dark))
      .stroke({ color: earned ? 0xffffff : card.borderLight, width: earned ? 3 : 1.5 });
    put(`CARD ${card.id}: ${levels[i]}X BONUS`, cx, nowY + nowH * 0.36, tall ? 21 : 17, 0xffffff, nowW - 14, { fontFamily: DISPLAY });
    const status = earned ? `NEXT GAME ${earned.multiplier}X WAITING` : all ? 'ACTIVE NOW' : `NEEDS ALL ${n} CARDS`;
    put(status, cx, nowY + nowH * 0.74, tall ? 15 : 13, 0xffffff, nowW - 14);
  });

  const lines = [
    `Example (all ${n} cards): Card D wins, so its next round is 5X. It wins $2.00 next round: you are paid 5 × $2.00 = $10.00.`,
    `The bonus counts only if the next round again has all ${n} cards, the same bet per card and the same number of picks.`,
    'If the card does not win in that round, the bonus ends with no extra payment. A bonus round does not earn another bonus.',
    `With all ${n} cards, at most ${rules.maxTotalPicks} numbers can be selected in total.`,
  ];
  const stepH = tall ? 50 : 28, stepY = nowY + nowH + 12 + stepH / 2;
  lines.forEach((text, i) => {
    put(`${i + 1}.  ${text}`, left + 10, stepY + i * stepH, tall ? 16 : 14, i === 0 ? THEME.text : THEME.dim, width - 20, { anchor: 0, fontWeight: i === 0 ? '700' : '400' });
  });
}

function howToPage(L, table, api, f, g, put) {
  const tall = L.name === 'tall';
  const { rules } = api;
  const pad = 16, left = f.x + pad, width = f.w - pad * 2, mid = f.x + f.w / 2;
  put('PICK NUMBERS, PLAY, MATCH THE DRAW', mid, f.y + (tall ? 72 : 61), tall ? 18 : 15, THEME.dim, f.w - 40);
  const steps = [
    'Touch CARD A, B, C or D, then touch numbers on the board. Touch a number again to remove it.',
    `A card plays with ${rules.minPicks} to ${rules.maxPicks} numbers. QUICK PICK chooses numbers for you.`,
    'ALL CARDS plays every card that has numbers; touch it again to deal new numbers to every card.',
    `Maximum ${rules.maxTotalPicks} numbers can be selected when all ${rules.maxCards} cards are active (all cards together).`,
    `Each round draws ${rules.drawCount} balls from 1 to ${rules.poolSize}. Each card is paid from the pay table for its own picks.`,
    'The bet is per card: the total bet is the bet per card times the number of cards in play.',
    'Malfunction voids all pays and plays.',
  ];
  const stepH = tall ? 70 : 50, stepY = f.y + (tall ? 130 : 104);
  steps.forEach((text, i) => {
    const y = stepY + i * stepH;
    g.circle(left + 22, y, tall ? 16 : 13).fill(THEME.accent);
    put(`${i + 1}`, left + 22, y, tall ? 18 : 15, 0x032033);
    put(text, left + 50, y, tall ? 18 : 16, THEME.text, width - 60, { anchor: 0, fontWeight: i === 3 ? '700' : '400' });
  });
}

export const dialogs = { info };
