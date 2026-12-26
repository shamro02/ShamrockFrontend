/**
 * Golden Dragon: the SERVER decides every result (backEnd src/games/GoldenDragon/engine.ts,
 * services/gameRounds.ts), normal play and the Vendor's hold mode alike. It takes the bet, draws a result
 * the hold can pay, pays it, and only then answers; the game in client/ shows exactly that.
 *
 * The RTP settings below are what the admin pages use. The server applies the same rules (engine.ts →
 * playConfig): change both together.
 */
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, makeConfigLoader } from "../shared/rtpRules";
import { playOnServer } from "../shared/serverPlay";
import { BASE_REEL_COUNTS, MORE_WINS_REEL_COUNTS, canReachTarget, cloneCounts, isValidConfig, type GoldenDragonRtpConfig, type Grid, type LineWin } from "./math";
import { goldenDragonMeta } from "./meta";

const GAME_ID = goldenDragonMeta.slug;
const RTP_CONFIG_STORAGE_KEY = "texas-slots-goldendragon-rtp-config";

// --- RTP config ----------------------------------------------------------------------------------

export function getGoldenDragonDefaultConfig(): GoldenDragonRtpConfig {
  return { targetRtpPercent: DEFAULT_SLOT_TARGET_RTP_PERCENT, reelCounts: cloneCounts(BASE_REEL_COUNTS) };
}

/** Table 2 ("more wins"): the same target on reels that win more often, but smaller. */
export function getGoldenDragonTable2(): GoldenDragonRtpConfig {
  return { targetRtpPercent: getGoldenDragonRtpConfig().targetRtpPercent, reelCounts: cloneCounts(MORE_WINS_REEL_COUNTS) };
}

function parse(raw: string | null): GoldenDragonRtpConfig {
  try {
    const v = JSON.parse(raw ?? "null") as unknown;
    return isValidConfig(v) ? v : getGoldenDragonDefaultConfig();
  } catch {
    return getGoldenDragonDefaultConfig();
  }
}

export const getGoldenDragonRtpConfig: () => GoldenDragonRtpConfig = makeConfigLoader(RTP_CONFIG_STORAGE_KEY, parse, (c) => ({
  targetRtpPercent: capTargetRtp(c.targetRtpPercent),
  reelCounts: cloneCounts(c.reelCounts),
}));

export function setGoldenDragonRtpConfig(config: GoldenDragonRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable */
  }
}

/** For the General RTP page: the reels stay, the losing share follows the target (nothing to search for). */
export async function solveGoldenDragonTarget(config: GoldenDragonRtpConfig, targetRtpPercent: number) {
  const next = { ...config, targetRtpPercent };
  return { config: next, reachable: canReachTarget(next) };
}

export const syncGoldenDragonRtpConfigFromServer = () => syncRtpConfigFromServer(GAME_ID, RTP_CONFIG_STORAGE_KEY);
export const saveGoldenDragonRtpConfigToServer = (config: GoldenDragonRtpConfig) => saveRtpConfigToServer(GAME_ID, config);

// --- Playing --------------------------------------------------------------------------------------

export interface SpinResponse {
  grid: Grid;
  wins: LineWin[];
  winAmount: number;
  /** After the bet and the win. */
  balance: number;
  /** An old Player Reward paid with this spin, apart from the reels (already in `balance`). */
  rewardPaid: number;
}

/** Plays one spin. */
export const spinRequest = (betAmount: number): Promise<SpinResponse> => playOnServer<SpinResponse>(GAME_ID, betAmount);
