/**
 * Hot 7: the SERVER decides every result (backEnd src/games/Hot7/engine.ts, services/gameRounds.ts),
 * normal play and the Vendor's hold mode alike. It takes the price, draws a result the hold can pay, pays
 * it, and only then answers; the game in client/ shows exactly that.
 *
 * The RTP settings below are what the admin pages use.
 * The server applies the same rules (engine.ts → playConfig): change both together.
 */
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, makeConfigLoader } from "../shared/rtpRules";
import { playOnServer } from "../shared/serverPlay";
import {
  BASE_REEL_COUNTS,
  MORE_WINS_REEL_COUNTS,
  canReachTarget,
  cloneCounts,
  isValidConfig,
  type Cell,
  type FeatureRound,
  type FeatureType,
  type Grid,
  type Hot7RtpConfig,
  type LineWin,
} from "./math";
import { hot7Meta } from "./meta";

const GAME_ID = hot7Meta.slug;
export const HOT7_RTP_STORAGE_KEY = "texas-slots-hot7-rtp-config";

// --- RTP config ----------------------------------------------------------------------------------

export function getHot7DefaultConfig(): Hot7RtpConfig {
  return { targetRtpPercent: DEFAULT_SLOT_TARGET_RTP_PERCENT, reelCounts: cloneCounts(BASE_REEL_COUNTS) };
}

/** Table 2 ("more wins"): the same target, with more line wins and rarer Fire Reels. */
export function getHot7Table2(): Hot7RtpConfig {
  return { targetRtpPercent: getHot7RtpConfig().targetRtpPercent, reelCounts: cloneCounts(MORE_WINS_REEL_COUNTS) };
}

function parse(raw: string | null): Hot7RtpConfig {
  try {
    const v = JSON.parse(raw ?? "null") as unknown;
    return isValidConfig(v) ? v : getHot7DefaultConfig();
  } catch {
    return getHot7DefaultConfig();
  }
}

export const getHot7RtpConfig: () => Hot7RtpConfig = makeConfigLoader(HOT7_RTP_STORAGE_KEY, parse, (c) => ({
  targetRtpPercent: capTargetRtp(c.targetRtpPercent),
  reelCounts: cloneCounts(c.reelCounts),
}));

export function setHot7RtpConfig(config: Hot7RtpConfig): void {
  try {
    localStorage.setItem(HOT7_RTP_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable */
  }
}

/** For the General RTP page: the reels stay, the losing share follows the target (nothing to search for). */
export async function solveHot7Target(config: Hot7RtpConfig, targetRtpPercent: number) {
  const next = { ...config, targetRtpPercent };
  return { config: next, reachable: canReachTarget(next) };
}

export const syncHot7RtpConfigFromServer = () => syncRtpConfigFromServer(GAME_ID, HOT7_RTP_STORAGE_KEY);
export const saveHot7RtpConfigToServer = (config: Hot7RtpConfig) => saveRtpConfigToServer(GAME_ID, config);

// --- Playing --------------------------------------------------------------------------------------

export interface SpinResponse {
  /** null: a bought feature. */
  grid: Grid | null;
  wins: LineWin[];
  lineWin: number;
  /** The feature symbols that started the feature. */
  trigger: Cell[] | null;
  feature: FeatureRound | null;
  /** Lines and feature together. */
  winAmount: number;
  /** After the price and the win. */
  balance: number;
  /** An old Player Reward paid with this spin, apart from the reels (already in `balance`). */
  rewardPaid: number;
}

/** Plays one spin, or a bought feature. `cost`: the price on the player's screen; the server refuses
 * the round if it is another one by now. */
export const spinRequest = (betAmount: number, buy: FeatureType | null, cost: number): Promise<SpinResponse> =>
  playOnServer<SpinResponse>(GAME_ID, betAmount, buy ? { buy, cost } : {});
