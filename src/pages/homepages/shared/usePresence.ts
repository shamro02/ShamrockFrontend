import { useEffect, useState } from "react";

/**
 * Keeps something on the page a little longer after it's switched off, so it can fade out:
 * `mounted` = render it, `on` = its real state (mounted but not on = fading out).
 */
export function usePresence(on: boolean, fadeOutMs: number): { on: boolean; mounted: boolean } {
  const [held, setHeld] = useState(on);
  useEffect(() => {
    if (on) {
      setHeld(true);
      return;
    }
    const id = window.setTimeout(() => setHeld(false), fadeOutMs);
    return () => window.clearTimeout(id);
  }, [on, fadeOutMs]);
  return { on, mounted: on || held };
}
