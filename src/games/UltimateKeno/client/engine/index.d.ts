import type { CardBonus, MathProfile, ProfileId, RoundRequest, RoundResult } from '../index';

export type { CardBonus, MathProfile, ProfileId, RoundRequest, RoundResult };
export type Rng = () => number;

export const BASE_RULES: Omit<MathProfile, 'id' | 'targetRtp' | 'payTable' | 'payTables'>;
export function bonusLevel(config: MathProfile, index: number, allPlaying: boolean): number;
export function payTableFor(config: MathProfile, level?: number): Record<number, Record<number, number>>;
export const RTP_PROFILES: Record<ProfileId, MathProfile>;
export const DEFAULT_PROFILE: ProfileId;
export function getProfile(id?: ProfileId): MathProfile;

export function seededRng(seed: number): Rng;
export function cryptoRng(): Rng;
export function randomInt(rng: Rng, n: number): number;

export function drawBalls(rng: Rng, count?: number, poolSize?: number): number[];
export function pickNumbers(rng: Rng, count: number, poolSize?: number): number[];

export function scoreRound(
  cards: Array<{ numbers: number[] } | null | undefined>,
  drawnBalls: number[],
  betPerCard: number,
  previousMultipliers: Array<CardBonus | null> | undefined,
  config: MathProfile,
): RoundResult;
export function checkRoundResult(result: unknown, request: RoundRequest | undefined, config: MathProfile): string | null;
export function validateNumbers(numbers: number[], config: MathProfile, label?: string): void;

export interface CardStats {
  picks: number;
  /** The bonus multiplier B the figures are for. */
  level: number;
  rtp: number;
  baseRtp: number;
  bonusRtp: number;
  hitRate: number;
  maxWin: number;
}
export function hitProbabilities(picks: number, pool?: number, draw?: number): number[];
/** Figures for one card at bonus level `level` (default: config.bonusMultiplier). */
export function cardStats(config: MathProfile, picks: number, level?: number): CardStats;
/** out[level][picks], for the no-bonus level (1) and every ALL CARDS level. */
export function profileStats(config: MathProfile): Record<number, Record<number, CardStats>>;
