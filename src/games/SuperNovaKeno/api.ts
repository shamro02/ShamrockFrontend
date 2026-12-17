/**
 * SuperNova Keno: draws are decided and paid on the server (backEnd src/games/shared/kenoEngine.ts) with
 * the admin's saved settings (admin/AdminKenoRtpPage.tsx), within the Vendor's house hold.
 */
import { getKenoRtpConfig, playKenoOnServer, type KenoDrawResult, type KenoGameSettings } from "../shared/keno";
import { superNovaKenoMeta } from "./meta";

const GAME_ID = superNovaKenoMeta.slug;

export function getSuperNovaKenoSettings(): KenoGameSettings {
  return getKenoRtpConfig()[GAME_ID];
}

/** Plays one draw and reports it to the server. Throws a user-facing Error (bad bet, no balance). */
/** One draw, decided and paid on the server. Throws a user-facing Error (bad bet, no balance). */
export async function playSuperNovaKeno(betAmount: number, picks: number[], _balance: number): Promise<KenoDrawResult> {
  return playKenoOnServer(GAME_ID, betAmount, picks);
}
