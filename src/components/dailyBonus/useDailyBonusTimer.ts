import { useCallback, useEffect, useState } from "react";
import { getDailyBonusRequest } from "../../api/userApi";

const DEFAULT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/**
 * The player's daily bonus clock: whether today's bonus is waiting, and while it isn't, how long is
 * left and how far through the 24h wait they are (0 = just collected, 1 = ready). The wait counts
 * from the player's last collect (saved on the server). `refresh()` re-reads it from the server.
 */
export function useDailyBonusTimer(userId: string | undefined) {
  const [loaded, setLoaded] = useState(false);
  const [nextAt, setNextAt] = useState<number | null>(null);
  const [cooldownMs, setCooldownMs] = useState(DEFAULT_COOLDOWN_MS);
  const [now, setNow] = useState(() => Date.now());
  /** A finished round still waiting for COLLECT. */
  const [pending, setPending] = useState(false);

  const refresh = useCallback(() => {
    if (!userId) return;
    getDailyBonusRequest()
      .then((status) => {
        setNextAt(status.nextAvailableAt ? Date.parse(status.nextAvailableAt) : null);
        setPending(Boolean(status.pending));
        if (status.cooldownMs > 0) setCooldownMs(status.cooldownMs);
        setNow(Date.now());
        setLoaded(true);
      })
      .catch(() => {});
  }, [userId]);

  useEffect(() => {
    setLoaded(false);
    setNextAt(null);
    setPending(false);
    refresh();
  }, [refresh]);

  const locked = nextAt !== null && nextAt > now;

  // Tick once a second while waiting; unlocks by itself when the time is up.
  useEffect(() => {
    if (!locked) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [locked]);

  const remainingMs = locked && nextAt ? nextAt - now : 0;
  const progress = locked ? Math.min(Math.max(1 - remainingMs / cooldownMs, 0), 1) : 1;

  return { loaded, locked, pending, remainingMs, progress, refresh };
}

export function formatBonusCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}
