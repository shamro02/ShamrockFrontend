import { useEffect } from "react";
import { setFreeGamesMusic } from "./soundEngine";

/** While `active` (the game's free games / free spins round), FREE_GAMES_MUSIC_URL plays instead
 * of the game's own track; it comes back when the round ends or the game closes. */
export function useFreeGamesMusic(active: boolean): void {
  useEffect(() => {
    setFreeGamesMusic(active);
  }, [active]);
  useEffect(() => () => setFreeGamesMusic(false), []);
}
