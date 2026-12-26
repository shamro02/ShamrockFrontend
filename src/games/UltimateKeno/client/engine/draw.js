import { randomInt } from './rng.js';
import { BASE_RULES } from './rules.js';

/**
 * `count` unique numbers from 1..poolSize in draw order (partial Fisher-Yates), using the injected rng.
 * @param {() => number} rng float in [0, 1)
 * @param {number} count
 * @param {number} [poolSize=80]
 * @returns {number[]}
 */
export function pickNumbers(rng, count, poolSize = BASE_RULES.poolSize) {
  if (typeof rng !== 'function') throw new TypeError('rng must be a function () => number');
  if (!Number.isInteger(poolSize) || poolSize < 1 || poolSize > 255 || !Number.isInteger(count) || count < 0 || count > poolSize) throw new RangeError(`cannot pick ${count} of ${poolSize}`);
  const pool = new Uint8Array(poolSize);
  for (let i = 0; i < poolSize; i++) pool[i] = i + 1;
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    const j = i + randomInt(rng, poolSize - i);
    out[i] = pool[j];
    pool[j] = pool[i];
  }
  return out;
}

/**
 * The balls for one round: by default 20 unique numbers from 1 to 80, in draw order.
 * @param {() => number} rng float in [0, 1)
 * @param {number} [count=20]
 * @param {number} [poolSize=80]
 */
export function drawBalls(rng, count = BASE_RULES.drawCount, poolSize = BASE_RULES.poolSize) {
  return pickNumbers(rng, count, poolSize);
}
