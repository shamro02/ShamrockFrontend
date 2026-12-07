import { useEffect, useRef } from "react";
import { playCardFanfare } from "./soundEngine";

/**
 * Plays a win / bonus card's fanfare once, as the card appears (on mount) — "start" for a card
 * that opens a bonus (FREE SPINS awarded), "total" for one that shows a total (Free Spins Complete,
 * Big Win). Put it in the card component itself, so the sound always comes with the card.
 */
/** `kind` null: no fanfare (for a card that sometimes has its sound played by the game itself). */
export function useCardFanfare(kind: "start" | "total" | null): void {
  // once per card, even when React's dev-mode StrictMode runs the effect twice
  const played = useRef(false);
  useEffect(() => {
    if (played.current || kind === null) return;
    played.current = true;
    playCardFanfare(kind);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
