import { h, img, shortMoney } from './dom';
import type { Pictures } from './assets';
import { Lever } from './Lever';
import { ReelSet } from './ReelSet';
import { SuspenseFrame } from './SuspenseFrame';
import { FEATURES, JACKPOT_SEGMENTS, PAYS, type FeatureType, type Grid } from '../math';

/** The cabinet, its lever and signs, in design pixels. The site's jackpot bar and control bar go round it. */
export const STAGE = { width: 1280, height: 562 };

export type MeterId = 'fire' | FeatureType;
const topPay = (type: FeatureType) => Math.max(...FEATURES[type].table.map((r) => r.pay));
/** The meters above the reels, x the bet: FIRE is four Flaming Purple 7s on a line, the others the best line
 * award of each feature. */
const METERS: Array<{ id: MeterId; label: string; badge: string; pay: number }> = [
  { id: 'fire', label: 'FIRE', badge: 'sym_fire_badge', pay: PAYS.purple7[1] },
  { id: 'ruby', label: 'RUBY SQUARE', badge: 'sym_ruby_square_badge', pay: topPay('ruby') },
  { id: 'double', label: 'DOUBLE', badge: 'sym_double_badge', pay: topPay('double') },
  { id: 'triple', label: 'TRIPLE', badge: 'sym_triple_badge', pay: topPay('triple') },
  { id: 'wildfire', label: 'WILD FIRE', badge: 'sym_wild_fire', pay: topPay('wildfire') },
];

/** Builds the main screen once and gives the parts that change. */
export class Stage {
  readonly el: HTMLDivElement;
  readonly reels: ReelSet;
  readonly lever = new Lever();
  readonly suspense = new SuspenseFrame();
  readonly message = h('div.message', { role: 'status', 'aria-live': 'polite', text: 'Press SPIN to start' });
  readonly buy = h('button.img-btn.btn-buy', { type: 'button', 'aria-label': 'Buy bonus' }, img('btn_buy_bonus'));
  private readonly cabinet: HTMLDivElement;
  private readonly wheel = h('b');
  private readonly meters = METERS.map((m, reel) => {
    const value = h('span.meter-value');
    return { ...m, value, el: h('div.meter', { style: `--reel:${reel}` }, img(m.badge, m.label, 'meter-badge'), value) };
  });

  constructor(pictures: Pictures, grid: Grid) {
    this.reels = new ReelSet(pictures, 174, 140, [8, 13], grid);
    this.cabinet = h(
      'div.cabinet',
      {},
      h('div.window', {}, this.reels.el, h('div.glass')),
      img('frame_cabinet', '', 'frame'),
      this.suspense.el,
      this.meters.map((m) => m.el),
      img('banner_50_lines', '50 lines', 'banner-left'),
      img('banner_50_lines', '', 'banner-right')
    );
    this.el = h(
      'div.stage',
      { style: `width:${STAGE.width}px;height:${STAGE.height}px` },
      this.cabinet,
      this.lever.el,
      img('logo_hot7', 'HOT 7', 'logo'),
      h('div.jp', {}, h('span', { text: 'WHEEL TOP' }), this.wheel),
      this.buy,
      this.message
    );
  }

  setBet(bet: number): void {
    this.wheel.textContent = shortMoney(Math.max(...JACKPOT_SEGMENTS) * bet);
    for (const m of this.meters) m.value.textContent = shortMoney(m.pay * bet);
  }

  /** The cabinet jolts as a suspense reel lands. */
  thud(): void {
    this.cabinet.animate([{ transform: 'none' }, { transform: 'translateY(5px)', offset: 0.25 }, { transform: 'translateY(-2px)', offset: 0.6 }, { transform: 'none' }], 200);
  }

  lightMeter(id: MeterId | null): void {
    for (const m of this.meters) m.el.classList.toggle('lit', m.id === id);
  }
}
