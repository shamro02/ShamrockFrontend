/**
 * SuperNova Keno runs client-side like the other Keno games: draws are resolved in the browser by
 * games/shared/keno.ts with the admin's saved settings (admin/AdminKenoRtpPage.tsx), within the
 * Vendor's house hold, and each one is reported to the backend's /spin-log, which moves the
 * player's stored balance.
 */
import { getKenoRtpConfig, logKenoDraw, playKenoDraw, type KenoDrawResult, type KenoGameSettings } from "../shared/keno";
import { drawWithinHold, ensureHold } from "../shared/houseHold";
import { superNovaKenoMeta } from "./meta";

const GAME_ID = superNovaKenoMeta.slug;

export function getSuperNovaKenoSettings(): KenoGameSettings {
  return getKenoRtpConfig()[GAME_ID];
}

/** Plays one draw and reports it to the server. Throws a user-facing Error (bad bet, no balance). */
export async function playSuperNovaKeno(betAmount: number, picks: number[], balance: number): Promise<KenoDrawResult> {
  await ensureHold(GAME_ID);
  const result = drawWithinHold(
    GAME_ID,
    betAmount,
    () => playKenoDraw(GAME_ID, betAmount, picks, balance),
    (d) => d.winAmount
  );
  logKenoDraw(GAME_ID, {
    betAmount,
    winAmount: result.winAmount,
    picks: result.picks,
    drawn: result.drawn,
    matched: result.matched,
    balanceAfter: result.balance,
  }).catch(() => {});
  return result;
}
