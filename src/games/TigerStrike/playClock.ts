/** How long a player has been shooting since their last bonus round. Kept on the device, so leaving the game
 * or reloading the page doesn't start the wait over. Only decides when a bonus round comes: every hit in it
 * costs and pays the same as always. */
export interface PlayClock {
  load(): number;
  save(playedMs: number): void;
}

export function playClockFor(userId: string | undefined): PlayClock {
  const key = `tigerStrike:playedMs:${userId ?? "guest"}`;
  return {
    load() {
      try {
        const ms = Number(localStorage.getItem(key));
        return Number.isFinite(ms) && ms > 0 ? ms : 0;
      } catch {
        return 0; // storage is blocked: the wait starts over
      }
    },
    save(playedMs) {
      try {
        localStorage.setItem(key, String(Math.round(playedMs)));
      } catch {
        /* see load */
      }
    },
  };
}
