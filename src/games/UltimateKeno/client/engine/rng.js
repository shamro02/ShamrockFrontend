// Random sources for the engine. The engine never picks a source itself: every function that needs randomness
// takes an `rng` argument, a function returning a float in [0, 1).

/**
 * Seeded PRNG (mulberry32). Deterministic and fast: for simulations, tests and replays. NOT for real-money draws.
 * @param {number} seed any 32-bit integer
 * @returns {() => number}
 */
export function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Cryptographically secure source built on Web Crypto (browsers, Node 19+). Returns 53-bit floats in [0, 1).
 * Production servers may inject their own certified RNG instead; anything with the same signature works.
 * @returns {() => number}
 */
export function cryptoRng() {
  const crypto = globalThis.crypto;
  if (!crypto?.getRandomValues) throw new Error('cryptoRng: Web Crypto is not available');
  const buf = new Uint32Array(2);
  return () => {
    crypto.getRandomValues(buf);
    return (buf[0] * 2 ** 21 + (buf[1] >>> 11)) / 2 ** 53;
  };
}

/** Integer in [0, n) from an injected rng. */
export function randomInt(rng, n) {
  const x = rng();
  if (!(x >= 0 && x < 1)) throw new RangeError(`rng must return a number in [0, 1), got ${x}`);
  return Math.floor(x * n);
}
