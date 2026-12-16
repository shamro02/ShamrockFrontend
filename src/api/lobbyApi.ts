import { useEffect, useMemo, useState } from "react";
import { apiClient, resolveApiBaseUrl } from "./client";
import { gameRegistry, type GameRegistryEntry, type GameTag } from "../games/registry";
import { useAuth } from "../context/AuthContext";

/** Admin override for one lobby card. Games without one keep their registry defaults. */
export interface LobbyGameOverride {
  slug: string;
  visible: boolean;
  /** null = no badge. */
  tag: GameTag | null;
}

export interface LobbyGameState {
  game: GameRegistryEntry;
  visible: boolean;
  tag: GameTag | null;
}

export async function fetchLobbyOverrides(): Promise<LobbyGameOverride[]> {
  const { data } = await apiClient.get<{ games: LobbyGameOverride[] }>("/api/lobby/games");
  return data.games;
}

export async function updateLobbyGameRequest(slug: string, visible: boolean, tag: GameTag | null): Promise<void> {
  await apiClient.put(`/api/admin/lobby/${slug}`, { visible, tag });
}

/** Every registry game with its admin overrides applied; `blocked` games (switched off for the
 * player's Vendor) are hidden. */
export function mergeLobbyOverrides(overrides: LobbyGameOverride[], blocked: readonly string[] = []): LobbyGameState[] {
  const bySlug = new Map(overrides.map((o) => [o.slug, o]));
  return gameRegistry.map((game) => {
    const o = bySlug.get(game.slug);
    return { game, visible: (o?.visible ?? true) && !blocked.includes(game.slug), tag: o ? o.tag : game.tag ?? null };
  });
}

/** Games the admin switched off for this player's Vendor (empty when signed out / none). null while
 * loading. */
export async function fetchBlockedGames(): Promise<string[]> {
  const { data } = await apiClient.get<{ blockedGames: string[] }>("/api/users/blocked-games", { timeout: 8000 });
  return data?.blockedGames ?? [];
}

/** always the same empty list — a new one each time would make the lobby rebuild its cards on every render */
const NO_GAMES: string[] = [];

export function useBlockedGames(): string[] | null {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [blocked, setBlocked] = useState<{ userId: string | null; games: string[] } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchBlockedGames()
      .then((games) => !cancelled && setBlocked({ userId, games }))
      .catch(() => !cancelled && setBlocked({ userId, games: [] }));
    return () => {
      cancelled = true;
    };
  }, [userId]);
  if (!userId) return NO_GAMES;
  return blocked && blocked.userId === userId ? blocked.games : null;
}

/**
 * Lobby games as the admin has configured them, kept live over SSE — the server sends the full
 * override list on connect and after every admin change. Until it arrives (or if the backend is
 * unreachable) the registry defaults are shown, so the lobby never renders empty.
 */
export function useLobbyGames(): LobbyGameState[] {
  const [overrides, setOverrides] = useState<LobbyGameOverride[]>([]);

  useEffect(() => {
    // No ticket in the URL, so the browser's built-in EventSource retry can reconnect on its own;
    // each reconnect gets a fresh snapshot.
    const source = new EventSource(`${resolveApiBaseUrl()}/api/lobby/stream`);
    source.addEventListener("lobby", (e) => {
      try {
        setOverrides((JSON.parse((e as MessageEvent).data) as { games: LobbyGameOverride[] }).games);
      } catch {
        /* malformed frame — keep the last good state */
      }
    });
    return () => source.close();
  }, []);

  const blocked = useBlockedGames();
  return useMemo(() => mergeLobbyOverrides(overrides, blocked ?? []), [overrides, blocked]);
}

/** Only the games the admin has left switched on, in registry order — what every lobby page shows. */
export function useVisibleLobbyGames(): LobbyGameState[] {
  const games = useLobbyGames();
  return useMemo(() => games.filter((g) => g.visible), [games]);
}
