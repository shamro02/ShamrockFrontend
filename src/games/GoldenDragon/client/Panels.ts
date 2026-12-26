// The paytable / pay lines info screen (the settings menu is the site's). Tapping a line on the
// pay lines page closes the panel and shows that line on the reels.
// Display only: pay values shown here are the paytable's numbers scaled to the current bet.
import { Container, Graphics, Rectangle, Sprite } from 'pixi.js';
import { symbolKey } from './manifest';
import type { AssetStore } from './loader';
import { DESIGN, THEME } from './config';
import { LINES, SYMBOLS, SYMBOL_IDS, WILD } from '../math';
import { label, pressable, textButton } from './ui';
import { ease, type Tweens } from './tween';

export interface PanelHost {
  readonly bet: number;
  /** Shows pay line `index` (0-based) on the reels. */
  showLine(index: number): void;
  click(): void;
  format(n: number): string;
}

const BOX_W = 1120;
const BOX_H = 680;

export class Panels extends Container {
  private current: Container | null = null;
  /** Holds the open box: at the middle of the screen, as large as fits. */
  private frame: Container | null = null;
  private place = { x: DESIGN.w / 2, y: DESIGN.h / 2, scale: 1 };
  /** Called when a panel opens or closes. */
  onToggle: (() => void) | null = null;

  constructor(
    private readonly host: PanelHost,
    private readonly store: AssetStore,
    private readonly tweens: Tweens,
    private readonly font: string[],
  ) {
    super();
  }

  get isOpen(): boolean {
    return this.current !== null;
  }

  /** The screen's free area: centre and size, in design pixels. */
  fit(x: number, y: number, w: number, h: number): void {
    this.place = { x, y, scale: Math.min(1.3, w / (BOX_W + 30), h / (BOX_H + 24)) };
    this.placeFrame();
  }

  private placeFrame(): void {
    this.frame?.position.set(this.place.x, this.place.y);
    this.frame?.scale.set(this.place.scale);
  }

  close(): void {
    this.shut();
    this.onToggle?.();
  }

  private shut(): void {
    const c = this.current;
    if (!c) return;
    this.current = null;
    this.frame = null;
    c.eventMode = 'none';
    this.tweens.killOf(c);
    this.tweens.to(c, { alpha: 0 }, { duration: 0.15, onComplete: () => c.destroy({ children: true }) });
  }

  info(page = 0): void {
    const box = this.modal('PAYTABLE', BOX_W, BOX_H);
    const pages: [string, () => void][] = [
      ['SYMBOLS', () => this.paysPage(box)],
      [`${LINES.length} LINES`, () => this.linesPage(box)],
    ];
    pages.forEach(([name], i) => {
      const tab = textButton(name, 240, 40, this.font, this.tweens, () => { this.host.click(); this.info(i); });
      tab.position.set((i - 0.5) * 260, -256);
      if (i !== page) tab.alpha = 0.55;
      box.addChild(tab);
    });
    pages[page]![1]();
  }

  private paysPage(box: Container): void {
    const { bet, format } = this.host;
    const head = label(`Pays per line at a total bet of ${format(bet)}`, 17, THEME.textDim, this.font, { shadow: false });
    head.y = -214;
    box.addChild(head);
    SYMBOL_IDS.filter((id) => id !== WILD) // highest pay first
      .forEach((id, i) => {
        const { pays } = SYMBOLS[id];
        const x = -440 + (i % 5) * 220;
        const y = -120 + Math.floor(i / 5) * 200;
        const s = new Sprite(this.store.get(symbolKey(id)));
        s.anchor.set(0.5);
        s.scale.set(0.62);
        s.position.set(x, y);
        box.addChild(s);
        pays.forEach((p, k) => {
          const row = label(`${k + 3}x  ${format(p * bet)}`, 16, THEME.text, this.font, { shadow: false });
          row.position.set(x, y + 58 + k * 22);
          box.addChild(row);
        });
      });
    const w = new Sprite(this.store.get(symbolKey(WILD)));
    w.anchor.set(0.5);
    w.scale.set(0.42);
    w.position.set(-440, 256);
    const text = label(
      'WILD stands in for every symbol.\n'
      + `A line pays for 3, 4 or 5 matching symbols in a row from the leftmost reel. Wins on different lines add up.`,
      16, THEME.text, this.font, { anchor: [0, 0.5], shadow: false, lineHeight: 24, wordWrap: true, wordWrapWidth: 850, fontWeight: 'normal' },
    );
    text.position.set(-380, 256);
    box.addChild(w, text);
  }

  /** Every pay line as a small diagram, 8 to a row. Tap one to see it on the reels. */
  private linesPage(box: Container): void {
    const cw = 15;
    const ch = 10;
    const cols = 8;
    LINES.forEach((rows, i) => {
      const x = -505 + (i % cols) * 130;
      const y = -212 + Math.floor(i / cols) * 62;
      const item = pressable(new Container({ x: x + 70, y: y + 18 }), this.tweens, () => {
        this.host.click();
        this.close();
        this.host.showLine(i);
      });
      item.hitArea = new Rectangle(-68, -26, 128, 52);
      const g = new Graphics();
      g.roundRect(-68, -24, 124, 48, 8).fill({ color: THEME.slate, alpha: 0.001 }); // whole cell is tappable
      g.roundRect(-42, -18, cw * 5 + 6, ch * 3 + 6, 5).fill(THEME.royal).stroke({ width: 1.5, color: THEME.gold });
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 3; c++) {
          g.rect(-39 + r * cw + 1, -15 + c * ch + 1, cw - 2, ch - 2).fill(rows[r] === c ? THEME.amber : THEME.slate);
        }
      }
      const n = label(String(i + 1), 15, THEME.amber, this.font, { anchor: [1, 0.5] });
      n.position.set(-48, 0);
      item.addChild(g, n);
      box.addChild(item);
    });
    const hint = label('Tap a line to show it on the reels', 16, THEME.textDim, this.font, { shadow: false, fontWeight: 'normal' });
    hint.y = 306;
    box.addChild(hint);
  }

  private modal(title: string, w: number, h: number): Container {
    this.shut();
    const root = new Container();
    const dim = new Graphics().rect(-2000, -2000, 6000, 6000).fill({ color: THEME.royal, alpha: 0.78 });
    dim.eventMode = 'static';
    dim.on('pointertap', () => this.close());
    this.frame = new Container();
    this.placeFrame();
    const box = new Container();
    const bg = new Graphics()
      .roundRect(-w / 2, -h / 2, w, h, 22).fill(0x7a5a1c)
      .roundRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 19).fill(THEME.gold)
      .roundRect(-w / 2 + 10, -h / 2 + 10, w - 20, h - 20, 15).fill(THEME.royal)
      .roundRect(-w / 2 + 10, -h / 2 + 10, w - 20, 56, 15).fill(THEME.slate);
    bg.eventMode = 'static'; // taps inside the box do not close it
    const heading = label(title, 26, THEME.amber, this.font);
    heading.y = -h / 2 + 38;
    const x = pressable(new Container({ x: w / 2 - 42, y: -h / 2 + 38 }), this.tweens, () => { this.host.click(); this.close(); });
    x.hitArea = new Rectangle(-26, -26, 52, 52);
    x.addChild(new Graphics()
      .circle(0, 0, 18).fill(THEME.slate).stroke({ width: 2.5, color: THEME.gold })
      .moveTo(-7, -7).lineTo(7, 7).moveTo(7, -7).lineTo(-7, 7)
      .stroke({ width: 4, color: 0xffffff, cap: 'round' }));
    box.addChild(bg, heading, x);
    this.frame.addChild(box);
    root.addChild(dim, this.frame);
    this.addChild(root);
    this.current = root;
    this.onToggle?.();
    this.tweens.fromTo(root, { alpha: 0 }, { alpha: 1 }, { duration: 0.15 });
    this.tweens.fromTo(box.scale, { x: 0.9, y: 0.9 }, { x: 1, y: 1 }, { duration: 0.22, ease: (t) => ease.outBack(t, 2) });
    return box;
  }
}
