import { useEffect } from "react";
import { resumeAudio, startStreamingMusic, stopBackgroundMusic } from "./soundEngine";

/**
 * A game's own background music (streamed, looped) — starts once `start` is true (its loading
 * screen is done), stops when the player leaves. Browsers only allow sound after the player's first
 * tap, so the first tap anywhere starts it if it was blocked. Free games switch it for the shared
 * free games music (useFreeGamesMusic).
 */
export function useGameMusic(url: string, start: boolean): void {
  useEffect(() => {
    if (!start) return;
    startStreamingMusic(url);
    const onFirstTap = () => resumeAudio();
    window.addEventListener("pointerdown", onFirstTap, { once: true });
    return () => window.removeEventListener("pointerdown", onFirstTap);
  }, [url, start]);

  useEffect(() => () => stopBackgroundMusic(), []);
}
