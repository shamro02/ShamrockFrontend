import { useCallback, useEffect, useRef, useState } from "react";
import { apiClient } from "./client";

/**
 * A player's favourite games (♥ on the home page cards). Saved on the player's account on the
 * server (User.favoriteGames) — never in the browser — so they're the same on every device and in
 * the Android app.
 */

export async function getFavoriteGames(): Promise<string[]> {
  const { data } = await apiClient.get<{ favoriteGames: string[] }>("/api/users/favorites", { timeout: 8000 });
  return data.favoriteGames ?? [];
}

export async function setFavoriteGame(gameId: string, favorite: boolean): Promise<string[]> {
  const { data } = await apiClient.put<{ favoriteGames: string[] }>(`/api/users/favorites/${encodeURIComponent(gameId)}`, { favorite });
  return data.favoriteGames ?? [];
}

/**
 * The signed-in player's favourites, loaded from the server (empty when signed out). `toggle`
 * flips one game at once on screen and saves it; if the save fails, it goes back.
 */
export function useFavoriteGames(userId: string | undefined) {
  const [favorites, setFavorites] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  // the latest request wins (two quick taps), so an older reply can't undo a newer tap
  const seq = useRef(0);

  useEffect(() => {
    setFavorites([]);
    setLoaded(false);
    if (!userId) return;
    let cancelled = false;
    getFavoriteGames()
      .then((list) => {
        if (!cancelled) setFavorites(list);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // the current list, read synchronously when a ♥ is tapped
  const current = useRef(favorites);
  current.current = favorites;

  const toggle = useCallback((gameId: string) => {
    const nowFavorite = !current.current.includes(gameId);
    const next = nowFavorite ? [...current.current, gameId] : current.current.filter((g) => g !== gameId);
    current.current = next;
    setFavorites(next);
    const mine = ++seq.current;
    setFavoriteGame(gameId, nowFavorite)
      .then((list) => {
        if (mine === seq.current) setFavorites(list);
      })
      .catch(() => {
        // not saved: put this card back the way it was
        if (mine === seq.current)
          setFavorites((list) => (nowFavorite ? list.filter((g) => g !== gameId) : [...list, gameId]));
      });
  }, []);

  return { favorites, loaded, toggle };
}
