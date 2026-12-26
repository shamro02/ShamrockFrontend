import { h, img, money, shortMoney, svg, type Pacer } from './dom';
import { sfx } from './audio';
import type { Effects } from './Effects';
import { JACKPOT_SEGMENTS } from '../math';

const COLORS = ['#d3121c', '#6d23c9', '#e39a0b', '#0f8f34'];
const STEP = 360 / JACKPOT_SEGMENTS.length;
const SPIN_MS = 5400;
/** A tap jumps to this point. */
const SKIP_TO_MS = 4200;

/** The Jackpot Wheel, over the Fire Reels. */
export class JackpotView {
  readonly el: HTMLDivElement;
  private readonly disc = svg('svg', { class: 'jw-disc', viewBox: '-260 -260 520 520' });
  private readonly result = h('div.jw-result', { role: 'status' });
  private anim: Animation | null = null;
  private ticker = 0;

  constructor(
    private readonly pacer: Pacer,
    private readonly effects: Effects
  ) {
    this.el = h(
      'div.jackpot',
      { hidden: '' },
      h('div.jw-title', { text: 'JACKPOT GAME' }),
      h('div.jw-wheel', {}, this.disc, img('jackpot_wheel_rim', '', 'jw-rim'), h('i.jw-pointer')),
      this.result
    );
  }

  private draw(bet: number): void {
    const pt = (deg: number, r: number) => `${r * Math.sin((deg * Math.PI) / 180)} ${-r * Math.cos((deg * Math.PI) / 180)}`;
    const best = Math.max(...JACKPOT_SEGMENTS);
    this.disc.replaceChildren(
      ...JACKPOT_SEGMENTS.flatMap((x, i) => {
        const a = i * STEP;
        const text = svg('text', { transform: `rotate(${a}) translate(0 -168) rotate(-90)`, class: x === best ? 'top' : '' });
        text.textContent = shortMoney(x * bet);
        return [
          svg('path', { d: `M0 0 L${pt(a - STEP / 2, 258)} A258 258 0 0 1 ${pt(a + STEP / 2, 258)} Z`, fill: x === best ? '#fff0a0' : COLORS[i % 4], stroke: '#ffe9a0', 'stroke-width': 3 }),
          text,
        ];
      }),
      svg('circle', { r: 46, fill: '#ffd23c', stroke: '#7a3c00', 'stroke-width': 6 })
    );
  }

  stopNow(): void {
    if (this.anim && Number(this.anim.currentTime) < SKIP_TO_MS) this.anim.currentTime = SKIP_TO_MS;
  }

  async play({ segment, amount }: { segment: number; amount: number }, bet: number): Promise<void> {
    this.draw(bet);
    this.result.textContent = 'Spinning for the jackpot…';
    this.el.hidden = false;
    const anim = this.disc.animate([{ transform: 'rotate(0deg)' }, { transform: `rotate(${360 * 6 - segment * STEP}deg)` }], {
      duration: SPIN_MS,
      easing: 'cubic-bezier(.15,.5,.15,1)',
      fill: 'forwards',
    });
    this.anim = anim;
    this.ticker = window.setInterval(() => sfx.tick(), 130);
    await new Promise<void>((resolve) => (anim.onfinish = () => resolve()));
    window.clearInterval(this.ticker);
    this.anim = null;
    this.result.textContent = `You won ${money(amount)}!`;
    sfx.win(true);
    this.effects.burst(90);
    await this.pacer.wait(2400);
    this.el.hidden = true;
    anim.cancel();
  }

  destroy(): void {
    window.clearInterval(this.ticker);
    if (this.anim) this.anim.onfinish = null; // whoever waits for the wheel stops here
    this.anim?.cancel();
  }
}
