/**
 * Gem Temple: the SERVER decides every result (backEnd src/games/GemTemple/engine.ts,
 * services/gameRounds.ts) — normal play and the Vendor's hold mode alike. It takes the bet, draws a
 * result the hold can pay, pays it, and only then answers; the game shows exactly that.
 *
 * The RTP control below (odds, house rules, the RTP shown) is what the admin pages use. The server
 * applies the same rules (engine.ts → playConfig) — change both together.
 */

import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capLossPercent, capTargetRtp, fitFrequencies, makeConfigLoader } from "../shared/rtpRules";
import { playOnServer } from "../shared/serverPlay";
import {
  BASE_MULTIPLIER_WEIGHTS,
  BASE_NUDGE_WEIGHTS,
  BASE_TIERS,
  EXTRA_BET_X,
  cleanNudgeWeights,
  cleanTiers,
  cleanWeights,
  costX,
  isValidConfig,
  rescaleTiers,
  rtpOf,
  type LineWin,
  type Mode,
  type GemTempleRtpConfig,
  type Sym,
  type TierRow,
} from "./math";

export const GEM_TEMPLE_GAME_ID = "gem-temple";
const RTP_CONFIG_STORAGE_KEY = "texas-slots-gemtemple-rtp-config";

/** One spin's reels. */
export interface SpinPart {
  /** The 3x3 grid, row by row (cell = row * 3 + column). */
  board: Sym[];
  wins: LineWin[];
  /** What the multiplier reel landed on; an Ex Nudge is the negative of its count (-3 = Ex Nudge 3),
   * and pays the grid at 1x. */
  multiplier: number;
  /** The multiplier reel as it stops: above, landed, below (badges negative too). */
  strip: number[];
  /** What this spin's reels pay. */
  win: number;
}

export interface SpinResponse extends SpinPart {
  extraBet: boolean;
  /** The Nudge Spins an Ex Nudge gave, in order (empty otherwise). */
  nudgeSpins: SpinPart[];
  /** The spin and its Nudge Spins together. */
  winAmount: number;
  balance: number;
  /** An old Player Reward paid with this spin, apart from the reels (already in `balance`). */
  rewardPaid: number;
}

// --- RTP config ----------------------------------------------------------------------------------

export function getGemTempleDefaultConfig(): GemTempleRtpConfig {
  return applyHouseRules({
    targetRtpPercent: DEFAULT_SLOT_TARGET_RTP_PERCENT,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
    multiplierWeights: { normal: [...BASE_MULTIPLIER_WEIGHTS.normal], extra: [...BASE_MULTIPLIER_WEIGHTS.extra] },
    nudgeWeights: [...BASE_NUDGE_WEIGHTS],
  });
}

/** What a mode plays with this config: its table fitted to the target, the loss row capped (house
 * rules, shared/rtpRules.ts). The same steps as the server's playConfig. */
export function playTiers(config: GemTempleRtpConfig, mode: Mode): TierRow[] {
  const target = capTargetRtp(config.targetRtpPercent);
  const weights = cleanWeights(config.multiplierWeights)[mode];
  const nudge = cleanNudgeWeights(config.nudgeWeights);
  const rtp = (rows: TierRow[]) => rtpOf(rows, weights, nudge, mode);
  const fitted = fitFrequencies(cleanTiers(config.tiers), rtp, rescaleTiers, target, 0.001);
  return capLossPercent(fitted, rtp, target);
}

/** The RTP % a mode actually plays at with this config. */
export function computeGemTempleRtpPercent(config: GemTempleRtpConfig, mode: Mode = "normal"): number {
  return rtpOf(playTiers(config, mode), cleanWeights(config.multiplierWeights)[mode], cleanNudgeWeights(config.nudgeWeights), mode);
}

/** The RTP % of the table exactly as stored (normal mode), before any re-fit — what the admin edits. */
export function computeGemTempleTableRtpPercent(config: GemTempleRtpConfig): number {
  return rtpOf(cleanTiers(config.tiers), cleanWeights(config.multiplierWeights).normal, [], "normal");
}

/** House rules: target in the band; the stored table is the normal mode's fitted one. */
function applyHouseRules(config: GemTempleRtpConfig): GemTempleRtpConfig {
  const targetRtpPercent = capTargetRtp(config.targetRtpPercent);
  const next = { ...config, targetRtpPercent, multiplierWeights: cleanWeights(config.multiplierWeights), nudgeWeights: cleanNudgeWeights(config.nudgeWeights) };
  return { ...next, tiers: playTiers(next, "normal") };
}

function parse(raw: string | null): GemTempleRtpConfig {
  if (raw === null) return getGemTempleDefaultConfig();
  try {
    const v = JSON.parse(raw) as unknown;
    return isValidConfig(v) ? v : getGemTempleDefaultConfig();
  } catch {
    return getGemTempleDefaultConfig();
  }
}

export const getGemTempleRtpConfig: () => GemTempleRtpConfig = makeConfigLoader(RTP_CONFIG_STORAGE_KEY, parse, applyHouseRules);

export function setGemTempleRtpConfig(config: GemTempleRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable */
  }
}

export function syncGemTempleRtpConfigFromServer(): Promise<boolean> {
  return syncRtpConfigFromServer(GEM_TEMPLE_GAME_ID, RTP_CONFIG_STORAGE_KEY);
}

export function saveGemTempleRtpConfigToServer(config: GemTempleRtpConfig): Promise<void> {
  return saveRtpConfigToServer(GEM_TEMPLE_GAME_ID, config);
}

export { RTP_CONFIG_STORAGE_KEY as GEM_TEMPLE_RTP_STORAGE_KEY };

// --- Playing --------------------------------------------------------------------------------------

/** What a spin costs at a bet, with or without Extra Bet. */
export const spinCost = (bet: number, extraBet: boolean) => Math.round(bet * costX(extraBet ? "extra" : "normal") * 100) / 100;

/** Plays one spin. The answer's balance already has the cost taken and the win paid. */
export function spinRequest(betAmount: number, extraBet: boolean): Promise<SpinResponse> {
  return playOnServer<SpinResponse>(GEM_TEMPLE_GAME_ID, betAmount, { extraBet, cost: spinCost(betAmount, extraBet) });
}

export { EXTRA_BET_X };
