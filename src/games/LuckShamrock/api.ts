/**
 * Luck Shamrock: the SERVER decides every result (backEnd src/games/LuckShamrock/engine.ts,
 * services/gameRounds.ts), normal play and the Vendor's hold mode alike: the spin, the Free Games it starts
 * and the Pot of Gold. The game in client/ shows exactly that.
 *
 * The RTP settings below are what the admin pages use. The server applies the same rules (engine.ts →
 * playConfig): change both together.
 */
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, makeConfigLoader } from "../shared/rtpRules";
import { playOnServer } from "../shared/serverPlay";
import { BASE_REEL_COUNTS, MORE_WINS_REEL_COUNTS, canReachTarget, cloneCounts, isValidConfig, type LuckShamrockRtpConfig, type PlayedSpin, type RegularSymbol } from "./math";
import { luckShamrockMeta } from "./meta";

const GAME_ID = luckShamrockMeta.slug;
export const LUCK_SHAMROCK_RTP_STORAGE_KEY = "texas-slots-luckshamrock-rtp-config";

// --- RTP config ----------------------------------------------------------------------------------

export function getLuckShamrockDefaultConfig(): LuckShamrockRtpConfig {
  return { targetRtpPercent: DEFAULT_SLOT_TARGET_RTP_PERCENT, reelCounts: cloneCounts(BASE_REEL_COUNTS) };
}

/** Table 2 ("more wins"): the same target on reels that win more often, but smaller. */
export function getLuckShamrockTable2(): LuckShamrockRtpConfig {
  return { targetRtpPercent: getLuckShamrockRtpConfig().targetRtpPercent, reelCounts: cloneCounts(MORE_WINS_REEL_COUNTS) };
}

function parse(raw: string | null): LuckShamrockRtpConfig {
  try {
    const v = JSON.parse(raw ?? "null") as unknown;
    return isValidConfig(v) ? v : getLuckShamrockDefaultConfig();
  } catch {
    return getLuckShamrockDefaultConfig();
  }
}

export const getLuckShamrockRtpConfig: () => LuckShamrockRtpConfig = makeConfigLoader(LUCK_SHAMROCK_RTP_STORAGE_KEY, parse, (c) => ({
  targetRtpPercent: capTargetRtp(c.targetRtpPercent),
  reelCounts: cloneCounts(c.reelCounts),
}));

export function setLuckShamrockRtpConfig(config: LuckShamrockRtpConfig): void {
  try {
    localStorage.setItem(LUCK_SHAMROCK_RTP_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable */
  }
}

/** For the General RTP page: the reels stay, the losing share follows the target. */
export async function solveLuckShamrockTarget(config: LuckShamrockRtpConfig, targetRtpPercent: number) {
  const next = { ...config, targetRtpPercent };
  return { config: next, reachable: canReachTarget(next) };
}

export const syncLuckShamrockRtpConfigFromServer = () => syncRtpConfigFromServer(GAME_ID, LUCK_SHAMROCK_RTP_STORAGE_KEY);
export const saveLuckShamrockRtpConfigToServer = (config: LuckShamrockRtpConfig) => saveRtpConfigToServer(GAME_ID, config);

// --- Playing --------------------------------------------------------------------------------------

export interface SpinResponse extends PlayedSpin {
  /** The Free Games it started, already paid, and their five Special Symbols (empty: none). */
  specials: RegularSymbol[];
  free: PlayedSpin[];
  /** The spin and its Free Games. */
  winAmount: number;
  /** After the bet and `winAmount`. */
  balance: number;
  /** An old Player Reward paid with this spin (already in `balance`). */
  rewardPaid: number;
}

/** Plays one spin. */
export const spinRequest = (betAmount: number): Promise<SpinResponse> => playOnServer<SpinResponse>(GAME_ID, betAmount);
