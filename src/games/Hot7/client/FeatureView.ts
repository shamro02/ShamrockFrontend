import { FEATURE_LOOK, SYMBOL_ASSETS, type Pictures } from './assets';
import { Counter, cents, h, img, money, svg, type Pacer } from './dom';
import { sfx } from './audio';
import type { Effects } from './Effects';
import { JackpotView } from './JackpotView';
import { ReelSet } from './ReelSet';
import { FEATURES, windowAt, type Cell, type FeatureDef, type FeatureLineWin, type FeatureRound, type FeatureRule, type FeatureType } from '../math';

export const FEATURE_STAGE = { width: 1280, height: 690 };
const CW = 206;
const CH = 156;
/** A spin paying this many bets is a big one. */
const BIG_X = 10;
/** One paying this many stays on screen longer. */
const SHOW_X = 5;

const rowIcons = (rule: FeatureRule): HTMLImageElement[] =>
  (rule.count ? Array.from({ length: rule.count[1] }, () => rule.icons[0]) : rule.icons).map((id) => img(SYMBOL_ASSETS[id]));

/** The Fire Reels: three reels, their pay list and the running total, over the whole game. */
export class FeatureView {
  readonly el: HTMLElement;
  readonly stage: HTMLDivElement;
  readonly reels: ReelSet;
  private readonly marks = svg('svg', { class: 'lines', viewBox: `0 0 ${CW * 3} ${CH * 3}`, 'aria-hidden': 'true' });
  private readonly title = h('div.fv-title');
  private readonly count = h('div.fv-count');
  private readonly status = h('div.fv-status', { role: 'status' });
  private readonly table = h('div.fv-table');
  private readonly splashEl = h('div.fv-splash');
  private readonly jackpot: JackpotView;
  private readonly total: Counter;
  private rows = new Map<string, HTMLDivElement>();
  private def: FeatureDef = FEATURES.ruby;

  constructor(
    pictures: Pictures,
    private readonly pacer: Pacer,
    private readonly effects: Effects
  ) {
    this.reels = new ReelSet(pictures, CW, CH, [8, 14], FEATURES.ruby.strips.map((s) => windowAt(s, 0)));
    this.jackpot = new JackpotView(pacer, effects);
    const total = h('span.num');
    this.total = new Counter((v) => (total.textContent = money(v)));
    this.stage = h(
      'div.fv-stage',
      {},
      this.title,
      h('div.fv-machine', {}, h('div.fv-window', {}, this.reels.el, h('div.glass'), this.marks)),
      this.table,
      h('div.fv-foot', {}, this.count, this.status, h('div.fv-total', {}, h('span.label', { text: 'FEATURE WIN' }), total)),
      this.splashEl,
      this.jackpot.el
    );
    this.el = h('section.feature', { hidden: '', 'aria-label': 'Fire Reels feature' }, this.stage);
  }

  private open(type: FeatureType, bet: number): void {
    const def = FEATURES[type];
    const look = FEATURE_LOOK[type];
    this.def = def;
    this.el.style.setProperty('--accent', look.accent);
    this.el.style.setProperty('--accent-dark', look.dark);
    this.title.replaceChildren(img(look.badge, def.name));
    this.reels.setFiller(def.strips);
    this.reels.show(def.strips.map((s) => windowAt(s, 0)));
    this.rows = new Map(
      def.table.map((r) => [
        r.id,
        h('div.fv-row', {}, h('span.fv-icons', {}, rowIcons(r)), h('span.fv-label', { text: r.label }), h(r.jackpot ? 'b.wide' : 'b', { text: r.jackpot ? 'JACKPOT GAME' : money(r.pay * bet) })),
      ])
    );
    const note = def.factors ? `1 ${def.name} on the line pays ×${def.factors[1]}, 2 pay ×${def.factors[2]}` : 'Center line and ruby square both pay';
    this.table.replaceChildren(...this.rows.values(), h('p', { text: note }));
    this.drawLines([]);
    this.status.textContent = 'Good luck!';
    this.count.textContent = '';
    this.total.set(0);
    this.el.hidden = false;
  }

  private drawLines(wins: FeatureLineWin[]): void {
    const p = (c: number, r: number) => `${c * CW + CW / 2} ${r * CH + CH / 2}`;
    const on = (kind: string) => (wins.some((l) => l.kind === kind || l.kind === 'combo') ? 'on' : '');
    const paths = [svg('path', { d: `M0 ${CH * 1.5} H${CW * 3}`, class: `fv-line ${on('center')}` })];
    if (this.def.square) paths.push(svg('path', { d: `M${p(0, 1)} L${p(1, 0)} L${p(2, 1)} L${p(1, 2)} Z`, class: `fv-line ruby ${on('square')}` }));
    this.marks.replaceChildren(...paths);
  }

  private async splash(...children: HTMLElement[]): Promise<void> {
    this.splashEl.replaceChildren(...children);
    this.splashEl.classList.add('show');
    await this.pacer.wait(2300);
    this.splashEl.classList.remove('show');
  }

  stopNow(): void {
    this.reels.stopNow();
    this.jackpot.stopNow();
  }

  /** Plays the whole feature. `onOpen` once it covers the game. */
  async play(result: FeatureRound, bet: number, turbo: () => boolean): Promise<void> {
    this.open(result.type, bet);
    sfx.feature();
    await this.splash(img(FEATURE_LOOK[result.type].badge, this.def.name), h('b', { text: `${result.spins.length} FREE SPINS` }));
    let total = 0;
    for (const [i, spin] of result.spins.entries()) {
      this.count.textContent = `SPIN ${i + 1} OF ${result.spins.length}`;
      this.status.textContent = 'Spinning…';
      for (const row of this.rows.values()) row.classList.remove('hit');
      this.drawLines([]);
      sfx.spinStart();
      this.reels.start();
      const fast = turbo();
      await this.reels.land(spin.window, spin.window.map((_, r) => ({ at: fast ? 280 + r * 90 : 600 + r * 250 })), () => sfx.reelStop());
      sfx.spinStop();
      const lines = cents(spin.lines.reduce((s, l) => s + l.amount, 0));
      total = cents(total + lines);
      if (spin.lines.length) {
        this.reels.mark(spin.lines.flatMap((l) => l.cells));
        this.drawLines(spin.lines);
        for (const l of spin.lines) this.rows.get(l.rule)?.classList.add('hit');
        this.status.textContent = spin.lines.map((l) => this.describe(l, bet)).join('  +  ');
        this.total.set(total, 500);
        const big = lines >= bet * BIG_X;
        sfx.win(big);
        if (big) this.effects.burst(50);
      } else {
        this.status.textContent = 'No win on this spin';
      }
      // up to 20 spins: a spin that pays little doesn't hold up the next one
      const rest = spin.jackpot || lines >= bet * SHOW_X ? 1500 : lines > 0 ? 800 : 450;
      await this.pacer.wait(turbo() ? rest / 2 : rest);
      if (spin.jackpot) {
        this.rows.get('jackpot')?.classList.add('hit');
        this.status.textContent = 'JACKPOT GAME!';
        this.reels.mark(spin.window.flatMap((reel, c) => reel.flatMap((s, r): Cell[] => (s === this.def.jackpotSymbol ? [[c, r]] : []))));
        sfx.feature();
        await this.pacer.wait(1200);
        await this.jackpot.play(spin.jackpot, bet);
        total = cents(total + spin.jackpot.amount);
        this.total.set(total, 600);
        this.status.textContent = `Jackpot game paid ${money(spin.jackpot.amount)}`;
        await this.pacer.wait(1200);
      }
    }
    this.total.set(total);
    if (total > 0) {
      sfx.win(true);
      this.effects.burst(60);
    }
    await this.splash(h('span', { text: 'FEATURE WIN' }), h('b.big', { text: money(total) }));
    this.el.hidden = true;
  }

  private describe(line: FeatureLineWin, bet: number): string {
    const label = this.def.table.find((r) => r.id === line.rule)?.label ?? '';
    const where = line.kind === 'combo' || !this.def.square ? '' : line.kind === 'center' ? 'Center line: ' : 'Ruby square: ';
    return line.factor > 1 ? `${where}${label} ${money(line.pay * bet)} × ${line.factor} = ${money(line.amount)}` : `${where}${label} ${money(line.amount)}`;
  }

  destroy(): void {
    this.reels.destroy();
    this.jackpot.destroy();
    this.total.stop();
  }
}
