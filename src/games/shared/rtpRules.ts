/**
 * House rules every slot game's RTP config follows (agreed 2026-10-17):
 *
 * - Every pay is a WHOLE-NUMBER multiple of the player's total bet — what the info screen shows is
 *   exactly what's paid. Pays under 1x round up to 1x; 0 (switched off) stays 0.
 * - The target RTP sits in the MIN_TARGET_RTP_PERCENT..MAX_TARGET_RTP_PERCENT band (50-92% since
 *   2026-11-12, so the admin's General RTP page can set one game low and another high while the
 *   casino as a whole stays on its overall target; every slot game defaults to
 *   DEFAULT_SLOT_TARGET_RTP_PERCENT). A config saved above the band moves to the default; one below
 *   it is raised to the minimum.
 * - RTP is matched by changing frequencies/weights, never by scaling the pays.
 *
 * Each game's config loader runs its saved (or default) config through these, and its admin page
 * only accepts whole-number pays and targets inside the band.
 */

/** Lowest target the RTP pages accept (was 80 until 2026-11-23). Defaults stay as they are. */
export const MIN_TARGET_RTP_PERCENT = 50;
export const MAX_TARGET_RTP_PERCENT = 92;
export const DEFAULT_SLOT_TARGET_RTP_PERCENT = 75; // was 85 until 2026-11-24

/** True when a target is inside the allowed band. */
export function isTargetRtpInBand(target: number): boolean {
  return Number.isFinite(target) && target >= MIN_TARGET_RTP_PERCENT - 1e-9 && target <= MAX_TARGET_RTP_PERCENT + 1e-9;
}

/** A pay as a whole-number x of the bet: under 1 → 1, otherwise nearest; 0/null/invalid kept. */
export function wholeX(x: number): number;
export function wholeX(x: number | null): number | null;
export function wholeX(x: number | null): number | null {
  if (x === null || !Number.isFinite(x) || x <= 0) return x === null ? null : 0;
  return Math.max(1, Math.round(x));
}

/** Same as wholeX for a pay stored in "line units" (pay / unitsPerBet = x of the total bet):
 * rounds the x of the bet, then converts back. */
export function wholeXInUnits(units: number, unitsPerBet: number): number {
  if (!Number.isFinite(units) || units <= 0) return 0;
  return wholeX(units / unitsPerBet) * unitsPerBet;
}

/** Puts a target inside the band: above it (or invalid) → the default, below it → the minimum. */
export function capTargetRtp(target: number): number {
  if (!Number.isFinite(target) || target <= 0 || target > MAX_TARGET_RTP_PERCENT + 1e-9) return DEFAULT_SLOT_TARGET_RTP_PERCENT;
  return Math.max(target, MIN_TARGET_RTP_PERCENT);
}

/** Repeatedly applies a frequency-only `rescale` until `rtpOf` lands on `target` (within
 * `tolerance` points). Returns the input untouched if it's already there or can't be measured. */
export function fitFrequencies<T>(
  rows: T,
  rtpOf: (rows: T) => number,
  rescale: (rows: T, scale: number) => T,
  target: number,
  tolerance = 0.005
): T {
  let current = rows;
  for (let i = 0; i < 40; i++) {
    const rtp = rtpOf(current);
    if (!Number.isFinite(rtp) || rtp <= 0 || Math.abs(rtp - target) < tolerance) break;
    current = rescale(current, target / rtp);
  }
  return current;
}

/** Reads a game's config from localStorage under `key`, parsing with `parse` (which returns the
 * default for a missing/invalid value) and then applying `houseRules`. The result is cached per
 * raw stored string, so the (possibly costly) rules run once per saved config, not on every spin. */
export function makeConfigLoader<C>(key: string, parse: (raw: string | null) => C, houseRules: (config: C) => C): () => C {
  let cache: { raw: string | null; config: C } | null = null;
  return () => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      /* storage unavailable — use the default */
    }
    if (cache && cache.raw === raw) return cache.config;
    const config = houseRules(parse(raw));
    cache = { raw, config };
    return config;
  };
}

/** Input handler helper for admin pages: a typed pay → the whole number it will be saved as. */
export function parseWholeX(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? wholeX(n) : 0;
}
