import { Container, Sprite } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { TEXT } from '../config/theme.js';
import { bakedSprite, makeText } from '../utils/display.js';
import { payMoney } from '../utils/money.js';

export class PayTable extends Container {
  constructor(textures) {
    super();
    const { x, y, headerH, hitX, payX } = LAYOUT.paytable;
    this.position.set(x, y);
    this.addChild(bakedSprite(textures.paytable));

    const hit = makeText('HIT', TEXT.payHeader);
    hit.position.set(hitX, 4 + headerH / 2);
    const pay = makeText('PAY', TEXT.payHeader);
    pay.position.set(payX, 4 + headerH / 2);
    this.addChild(hit, pay);

    const hl = textures.payHighlight;
    this.highlightTextures = { normal: hl.texture, hot: textures.payHighlightHot.texture };
    this.highlight = new Sprite(hl.texture);
    this.highlight.anchor.set(0, 0.5);
    this.highlight.hlPad = hl.pad;
    this.highlight.visible = false;
    this.rows = new Container();
    this.addChild(this.highlight, this.rows);
    this.key = '';
    this.pays = '';
    this.pulse = 0;
    this.payTexts = [];
  }

  update(rows, hitCount) {
    const { hitX, payX, firstRowY, rowPitch, highlight } = LAYOUT.paytable;
    const key = `${rows.map((r) => `${r.hits}:${r.pay}`).join('|')}#${hitCount}`;
    if (key === this.key) return;
    this.key = key;

    // pays changed (bet or spots): pulse the new amounts
    const pays = rows.map((r) => r.pay).join('|');
    if (this.pays && pays !== this.pays) this.pulse = 1;
    this.pays = pays;
    this.payTexts = [];

    this.rows.removeChildren().forEach((c) => c.destroy());
    this.highlight.visible = false;

    rows.forEach((row, i) => {
      const cy = firstRowY + i * rowPitch;
      const active = row.hits === hitCount;
      const style = active ? TEXT.payRowActive : TEXT.payRow;
      const hits = makeText(row.hits, style);
      hits.position.set(hitX, cy);
      const pay = makeText(payMoney(row.pay), style);
      pay.position.set(payX, cy);
      this.rows.addChild(hits, pay);
      this.payTexts.push(pay);
      if (active) {
        this.highlight.visible = true;
        this.highlight.position.set(highlight.x - this.highlight.hlPad, cy);
      }
    });
  }

  /** Centre of the winning row, in scene coordinates. */
  highlightY() {
    return this.y + this.highlight.y;
  }

  /** The winning row glows like fire while the x4 badge is shown. */
  setHot(hot) {
    this.highlight.texture = this.highlightTextures[hot ? 'hot' : 'normal'];
  }

  tick(deltaMS) {
    if (!this.pulse) return;
    this.pulse = Math.max(0, this.pulse - deltaMS / 420);
    const k = Math.sin(this.pulse * Math.PI);
    this.payTexts.forEach((t, i) => {
      // ripple down the table
      const local = Math.max(0, Math.min(1, k * 1.4 - i * 0.04));
      t.scale.set(1 + 0.18 * local);
      t.tint = local > 0.05 ? 0xfff2a0 : 0xffffff;
    });
  }
}
