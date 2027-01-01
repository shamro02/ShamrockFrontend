/**
 * Lucky 777: the SERVER decides every result (backEnd src/games/Lucky777/engine.ts,
 * services/gameRounds.ts), normal play and the Vendor's hold mode alike. The game in client/ shows exactly
 * that.
 *
 * The RTP settings below are what the admin pages use. The server applies the same rules (engine.ts →
 * playConfig): change both together.
 */
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, makeConfigLoader } from "../shared/rtpRules";
import { playOnServer } from "../shared/serverPlay";
import { BASE_REEL_COUNTS, MORE_WINS_REEL_COUNTS, canReachTarget, cloneCounts, isValidConfig, type Lucky777RtpConfig, type PlayedSpin } from "./math";
import { lucky777Meta } from "./meta";

const GAME_ID = lucky777Meta.slug;
export const LUCKY_777_RTP_STORAGE_KEY = "texas-slots-lucky777-rtp-config";

// --- RTP config ----------------------------------------------------------------------------------

export function getLucky777DefaultConfig(): Lucky777RtpConfig {
  return { targetRtpPercent: DEFAULT_SLOT_TARGET_RTP_PERCENT, reelCounts: cloneCounts(BASE_REEL_COUNTS) };
}

/** Table 2 ("more wins"): the same target on reels that win more often, but smaller. */
export function getLucky777Table2(): Lucky777RtpConfig {
  return { targetRtpPercent: getLucky777RtpConfig().targetRtpPercent, reelCounts: cloneCounts(MORE_WINS_REEL_COUNTS) };
}

function parse(raw: string | null): Lucky777RtpConfig {
  try {
    const v = JSON.parse(raw ?? "null") as unknown;
    return isValidConfig(v) ? v : getLucky777DefaultConfig();
  } catch {
    return getLucky777DefaultConfig();
  }
}

export const getLucky777RtpConfig: () => Lucky777RtpConfig = makeConfigLoader(LUCKY_777_RTP_STORAGE_KEY, parse, (c) => ({
  targetRtpPercent: capTargetRtp(c.targetRtpPercent),
  reelCounts: cloneCounts(c.reelCounts),
}));

export function setLucky777RtpConfig(config: Lucky777RtpConfig): void {
  try {
    localStorage.setItem(LUCKY_777_RTP_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable */
  }
}

/** For the General RTP page: the reels stay, the losing share follows the target. */
export async function solveLucky777Target(config: Lucky777RtpConfig, targetRtpPercent: number) {
  const next = { ...config, targetRtpPercent };
  return { config: next, reachable: canReachTarget(next) };
}

export const syncLucky777RtpConfigFromServer = () => syncRtpConfigFromServer(GAME_ID, LUCKY_777_RTP_STORAGE_KEY);
export const saveLucky777RtpConfigToServer = (config: Lucky777RtpConfig) => saveRtpConfigToServer(GAME_ID, config);

// --- Playing --------------------------------------------------------------------------------------

export interface SpinResponse extends PlayedSpin {
  winAmount: number;
  /** After the bet and `winAmount`. */
  balance: number;
  /** An old Player Reward paid with this spin (already in `balance`). */
  rewardPaid: number;
}

/** Plays one spin. */
export const spinRequest = (betAmount: number): Promise<SpinResponse> => playOnServer<SpinResponse>(GAME_ID, betAmount);
