import { useCallback, useEffect, useRef, useState } from "react";
import {
  JackpotClaimResult,
  JackpotInfo,
  JackpotPending,
  clearJackpotContribution,
  jackpotClaimRequest,
  setJackpotContribution,
} from "./jackpotApi";
import { liveRegister, onLive } from "../../../api/liveSocket";

/** Claim tries when the request never reaches the server (network drop). A rejection from the
 * server is never retried here — it lands in the admin's payout report for a manual Retry. */
const CLAIM_TRIES = 4;
const CLAIM_RETRY_MS = 2_000;

/**
 * Connects an open game to the shared jackpot pool over the page's live connection — no polling.
 * While it watches, the backend counts this player as playing this game; it pushes the four tiers'
 * collected amounts whenever they change (at most once a second), the contribution % the spin
 * logic reads via getJackpotRtpScale, and any hit that's ready for this player.
 *
 * A game that can deliver a jackpot passes `canDeliver: true` and, before each paid spin, calls
 * `takePending()` — if it returns a hit, it forces its free spins / bonus feature, and when that
 * feature ends, `claim(hit.hitId)` and credits the amount. Games that only show the bar use
 * GameJackpotBar, which calls this with canDeliver off.
 */
export function useJackpot(gameId: string, { canDeliver = false }: { canDeliver?: boolean } = {}) {
  const [info, setInfo] = useState<JackpotInfo | null>(null);
  /** The hit ready for this player right now (games that can deliver) — GameJackpotBar's card. */
  const [pending, setPending] = useState<JackpotPending | null>(null);
  const pendingRef = useRef<JackpotPending | null>(null);
  /** The hit currently being delivered — the server keeps offering it until it's claimed, so
   * repeats are ignored instead of forcing a second feature. */
  const takenHitIdRef = useRef<string | null>(null);

  // Over the page's live connection (api/liveSocket.ts): watching is sent again after every
  // reconnect, and the server answers it with the current state, so a break catches up by itself.
  useEffect(() => {
    type Frame = { gameId: string; data: string };
    const mine = (frame: Frame) => frame && frame.gameId === gameId;
    const offState = onLive<Frame>("jackpot:state", (frame) => {
      if (!mine(frame)) return;
      const next = JSON.parse(frame.data) as JackpotInfo;
      setInfo(next);
      setJackpotContribution(gameId, next.inPool ? next.contributionPercent : 0);
    });
    const offPending = onLive<Frame>("jackpot:pending", (frame) => {
      if (!mine(frame)) return;
      const hit = JSON.parse(frame.data) as JackpotPending;
      if (hit.hitId !== takenHitIdRef.current) {
        pendingRef.current = hit;
        setPending((p) => (p?.hitId === hit.hitId ? p : hit));
      }
    });
    const unregister = liveRegister(
      `jackpot:${gameId}`,
      (s) => s.emit("jackpot:watch", { gameId, canDeliver }),
      (s) => s.emit("jackpot:unwatch", { gameId })
    );

    return () => {
      unregister();
      offState();
      offPending();
      clearJackpotContribution(gameId);
      pendingRef.current = null;
    };
  }, [gameId, canDeliver]);

  /** Takes the ready hit (if any) so it's only used for one feature. If the player leaves before
   * claiming, the backend still has it locked to them and offers it again next time. */
  const takePending = useCallback((): JackpotPending | null => {
    const hit = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    if (hit) takenHitIdRef.current = hit.hitId;
    return hit;
  }, []);

  const claim = useCallback(
    async (hitId: string): Promise<JackpotClaimResult | null> => {
      try {
        for (let attempt = 1; ; attempt++) {
          try {
            return await jackpotClaimRequest(hitId, gameId);
          } catch (err) {
            const reachedServer = !!(err as { response?: unknown })?.response;
            if (reachedServer || attempt >= CLAIM_TRIES) return null;
            await new Promise((r) => window.setTimeout(r, CLAIM_RETRY_MS * attempt));
          }
        }
      } finally {
        if (takenHitIdRef.current === hitId) takenHitIdRef.current = null;
      }
    },
    [gameId]
  );

  return { info, pending, takePending, claim };
}
