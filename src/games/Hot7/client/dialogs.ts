import { FEATURE_LOOK } from './assets';
import { cents, h, img, money, shortMoney } from './dom';
import { BUY_PRICE_X, FEATURES, FEATURE_PAYS, FEATURE_SPINS, FEATURE_TYPES, featureMaxX, featureMinX, type FeatureType } from '../math';

export interface Dialog {
  el: HTMLElement;
  close(): void;
}

function dialog(title: string, onClose: () => void, ...body: HTMLElement[]): Dialog {
  const closeButton = h('button.close', { type: 'button', 'aria-label': 'Close', text: '×' });
  const box = h('div.dlg.buy', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('header', {}, h('h2', { text: title }), closeButton), ...body);
  const el = h('div.dlg-back', {}, box);
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    el.remove();
    onClose();
  };
  closeButton.addEventListener('click', close);
  el.addEventListener('click', (e) => {
    if (e.target === el) close();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  return { el, close };
}

export function buyDialog(bet: number, balance: number, onClose: () => void, onBuy: (type: FeatureType) => void): Dialog {
  let chosen: FeatureType | null = null;
  const confirm = h('button.confirm', { type: 'button', disabled: '', text: 'Choose a feature' });
  const cards = FEATURE_TYPES.map((type) => {
    const f = FEATURES[type];
    const look = FEATURE_LOOK[type];
    const price = cents(BUY_PRICE_X[type] * bet);
    const card = h(
      'button.card',
      { type: 'button', 'aria-pressed': 'false', style: `--accent:${look.accent};--accent-dark:${look.dark}` },
      img(look.badge, f.name),
      h('strong', { text: `${FEATURE_SPINS[type]} FREE SPINS` }),
      h('span', { text: `Wins ${shortMoney(featureMinX(type) * bet)} to ${shortMoney(featureMaxX(type) * bet)}` }),
      h('b', { text: money(price) })
    );
    if (price > balance + 1e-6) {
      card.disabled = true;
      card.append(h('small', { text: 'Not enough balance' }));
    }
    card.addEventListener('click', () => {
      chosen = type;
      cards.forEach((c) => c.setAttribute('aria-pressed', String(c === card)));
      confirm.disabled = false;
      confirm.textContent = `Buy ${f.name} for ${money(price)}`;
    });
    return card;
  });
  const box = dialog('Buy bonus', onClose, h('div.content', {}, h('p', { text: `Go straight to the free spins, played at your bet of ${money(bet)}. You always get at least ${FEATURE_PAYS[0][0] * 100}% of the price back, and up to ${FEATURE_PAYS[FEATURE_PAYS.length - 1][0]}x the price.` }), h('div.cards', {}, cards), confirm));
  confirm.addEventListener('click', () => {
    box.close();
    if (chosen) onBuy(chosen);
  });
  return box;
}
