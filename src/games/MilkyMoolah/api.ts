/**
 * Milky Moolah: the SERVER decides every result (backEnd src/games/MilkyMoolah/engine.ts,
 * services/gameRounds.ts), normal play and the Vendor's hold mode alike: the spin with its combos, the Free
 * Spins it starts and the lanes of Treasure Run. It also keeps the FREE % meters. The game in client/ shows
 * exactly that.
 *
 * The RTP settings below are what the admin pages use. The server applies the same rules (engine.ts →
 * playConfig): change both together.
 */
import { apiClient } from "../../api/client";
import { saveRtpConfigToServer, syncRtpConfigFromServer } from "../shared/serverRtpConfig";
import { DEFAULT_SLOT_TARGET_RTP_PERCENT, capTargetRtp, makeConfigLoader } from "../shared/rtpRules";
import { playOnServer, takeBonusOffer } from "../shared/serverPlay";
import {
  BASE_WEIGHTS,
  MORE_WINS_WEIGHTS,
  canReachTarget,
  isValidConfig,
  pickIndex,
  type Bonus,
  type Cascade,
  type Cell,
  type Grid,
  type MilkyMoolahRtpConfig,
} from "./math";
import { milkyMoolahMeta } from "./meta";

const GAME_ID = milkyMoolahMeta.slug;
export const MILKY_MOOLAH_RTP_STORAGE_KEY = "texas-slots-milkymoolah-rtp-config";

// --- RTP config ----------------------------------------------------------------------------------

export function getMilkyMoolahDefaultConfig(): MilkyMoolahRtpConfig {
  return { targetRtpPercent: DEFAULT_SLOT_TARGET_RTP_PERCENT, weights: { ...BASE_WEIGHTS } };
}

/** Table 2 ("more wins"): the same target with symbols that win more often, but smaller. */
export function getMilkyMoolahTable2(): MilkyMoolahRtpConfig {
  return { targetRtpPercent: getMilkyMoolahRtpConfig().targetRtpPercent, weights: { ...MORE_WINS_WEIGHTS } };
}

function parse(raw: string | null): MilkyMoolahRtpConfig {
  try {
    const v = JSON.parse(raw ?? "null") as unknown;
    return isValidConfig(v) ? v : getMilkyMoolahDefaultConfig();
  } catch {
    return getMilkyMoolahDefaultConfig();
  }
}

export const getMilkyMoolahRtpConfig: () => MilkyMoolahRtpConfig = makeConfigLoader(MILKY_MOOLAH_RTP_STORAGE_KEY, parse, (c) => ({
  targetRtpPercent: capTargetRtp(c.targetRtpPercent),
  weights: { ...c.weights },
}));

export function setMilkyMoolahRtpConfig(config: MilkyMoolahRtpConfig): void {
  try {
    localStorage.setItem(MILKY_MOOLAH_RTP_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* storage unavailable */
  }
}

/** For the General RTP page: the symbols stay, the losing share follows the target. */
export async function solveMilkyMoolahTarget(config: MilkyMoolahRtpConfig, targetRtpPercent: number) {
  const next = { ...config, targetRtpPercent };
  return { config: next, reachable: canReachTarget(next) };
}

export const syncMilkyMoolahRtpConfigFromServer = () => syncRtpConfigFromServer(GAME_ID, MILKY_MOOLAH_RTP_STORAGE_KEY);
export const saveMilkyMoolahRtpConfigToServer = (config: MilkyMoolahRtpConfig) => saveRtpConfigToServer(GAME_ID, config);

// --- Playing --------------------------------------------------------------------------------------

/** The bet in cents → how full its FREE % meter is (none: empty). */
export type Meters = Record<string, number>;
export const meterOf = (meters: Meters, bet: number) => meters[String(Math.round(bet * 100))] ?? 0;

export interface PlayedSpin {
  grid: Grid;
  cascades: Cascade[];
  win: number;
}
export interface SpinResponse extends PlayedSpin {
  /** The tractors that start Treasure Run (else empty). */
  bonusCells: Cell[];
  /** After this spin: this bet's meter as it fills, and what every bet is left with. */
  meter: number;
  meters: Meters;
  /** The Free Spins it started, already paid. */
  freeSpins: PlayedSpin[];
  /** Treasure Run's lanes and pile; paid once its lanes are picked (takeBonus). */
  bonus: Bonus | null;
  bonusId?: string;
  /** The spin and its Free Spins. */
  winAmount: number;
  /** After the bet and `winAmount`. */
  balance: number;
  /** An old Player Reward paid with this spin (already in `balance`). */
  rewardPaid: number;
}

/** Plays one spin. */
export const spinRequest = (betAmount: number): Promise<SpinResponse> => playOnServer<SpinResponse>(GAME_ID, betAmount);

/** Pays Treasure Run for the lanes picked. */
export const takeBonus = (bonusId: string, picks: number[]) => takeBonusOffer(GAME_ID, bonusId, pickIndex(picks));

/** The meters as the player left them. If they can't be read the game opens with empty ones; the server
 * still counts them right, and the next spin shows it. */
export async function getMeters(): Promise<Meters> {
  try {
    return (await apiClient.get<{ meters: Meters }>(`/api/games/${GAME_ID}/meters`, { timeout: 5000 })).data.meters ?? {};
  } catch {
    return {};
  }
}
