/**
 * Zeus vs Hades runs fully client-side, like Buffalo777: every round is resolved locally by
 * engine.ts (the same code the RTP simulator in scripts/zeusVsHades-sim.ts measures) and the
 * balance is updated through AuthContext. There's no backend route for this game.
 *
 * Amounts: the engine works in coins, with one bet = 10 coins. This module converts to money
 * with coinValue = bet / 10.
 */
import {
  BUY_COST_X,
  COINS_PER_BET,
  playBuyRound,
  playRound,
  SPECIAL_BET_COINS,
  type BuyOption,
  type SpecialBet,
  type Profile,
  type RoundResult,
} from "./engine";

export const BET_LEVELS = [0.2, 0.4, 0.6, 0.8, 1, 1.5, 2, 3, 4, 5, 10, 15, 20, 25, 50, 100];
export const DEFAULT_BET_INDEX = 6;

export interface PlayedRound {
  result: RoundResult;
  bet: number;
  coinValue: number;
  cost: number;
  win: number;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export function coinValueFor(bet: number): number {
  return bet / COINS_PER_BET;
}

/** What one spin costs at this bet with a special bet active. */
export function spinCost(bet: number, special: SpecialBet): number {
  return round2(coinValueFor(bet) * SPECIAL_BET_COINS[special]);
}

export function buyCost(bet: number, profile: Profile, option: BuyOption): number {
  return round2(bet * BUY_COST_X[profile][option]);
}

export function playSpin(bet: number, profile: Profile, special: SpecialBet): PlayedRound {
  const result = playRound(profile, special);
  const coinValue = coinValueFor(bet);
  return { result, bet, coinValue, cost: spinCost(bet, special), win: round2(result.coins * coinValue) };
}

export function playBuy(bet: number, profile: Profile, option: BuyOption): PlayedRound {
  const result = playBuyRound(profile, option);
  const coinValue = coinValueFor(bet);
  return { result, bet, coinValue, cost: buyCost(bet, profile, option), win: round2(result.coins * coinValue) };
}
