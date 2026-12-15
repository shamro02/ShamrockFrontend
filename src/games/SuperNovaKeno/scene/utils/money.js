const cents = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

/** $1,234.50 — always with cents (balance, bet, wins). */
export const money = (n) => `$${n.toLocaleString('en-US', cents)}`;

/** Compact amount for the pay table: whole dollars without cents ($36,890), otherwise $0.05. */
export const payMoney = (n) => (Number.isInteger(n) ? `$${n.toLocaleString('en-US')}` : money(n));
