import { useEffect, useState } from "react";

/** How long an end card's total takes to count up from 0. */
export const CARD_COUNT_UP_MS = 1500;

/**
 * An amount that counts up from 0 to `value` (ease-out) when it first shows — for a free
 * games round's end card, so the round's total counts up before it's collected.
 */
export function CountUpAmount({ value, durationMs = CARD_COUNT_UP_MS }: { value: number; durationMs?: number }) {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      // clamp at 0 too: a frame timestamp can be a little before `start`
      const t = Math.min(1, Math.max(0, (now - start) / durationMs));
      setShown(t < 1 ? value * (1 - Math.pow(1 - t, 3)) : value);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, durationMs]);

  return <>{shown.toFixed(2)}</>;
}
