import { useEffect, useMemo, useState } from "react";
import { apiClient } from "./client";
import { useLiveState } from "./liveSocket";
import { gameRegistry, type GameRegistryEntry, type GameTag } from "../games/registry";
import { useAuth } from "../context/AuthContext";

/** Admin override for one lobby card. Games without one keep their registry defaults. */
export interface LobbyGameOverride {
  slug: string;
  visible: boolean;
  /** null = no badge. */
  tag: GameTag | null;
  /** false = switched off site-wide by the Super Admin (Games On/Off). Missing on an older server = on. */
  enabled?: boolean;
}

export interface LobbyGameState {
  game: GameRegistryEntry;
  visible: boolean;
  tag: GameTag | null;
  /** false = switched off site-wide (Games On/Off). */
  enabled: boolean;
}

export async function fetchLobbyOverrides(): Promise<LobbyGameOverride[]> {
  const { data } = await apiClient.get<{ games: LobbyGameOverride[] }>("/api/lobby/games");
  return data.games;
}

export async function updateLobbyGameRequest(slug: string, visible: boolean, tag: GameTag | null): Promise<void> {
  await apiClient.put(`/api/admin/lobby/${slug}`, { visible, tag });
}

/** Super Admin: switches a game on or off for the whole site. */
export async function updateGameEnabledRequest(slug: string, enabled: boolean): Promise<void> {
  await apiClient.put(`/api/admin/lobby/${slug}/enabled`, { enabled });
}

/** The slugs switched off site-wide in this override list. */
export function disabledSlugs(overrides: readonly LobbyGameOverride[]): string[] {
  return overrides.filter((o) => o.enabled === false).map((o) => o.slug);
}

/**
 * Games the Super Admin switched off site-wide — read once, then kept live over the page's live
 * connection. [] until it arrives.
 */
export function useDisabledGames(): string[] {
  const live = useLiveState<{ games?: LobbyGameOverride[] }>("lobby")?.games;
  const [fetched, setFetched] = useState<LobbyGameOverride[] | null>(null);
  useEffect(() => {
    if (live) return;
    let cancelled = false;
    fetchLobbyOverrides()
      .then((games) => !cancelled && setFetched(games))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [live]);
  const overrides = live ?? fetched ?? NO_OVERRIDES;
  return useMemo(() => disabledSlugs(overrides), [overrides]);
}

/** Every registry game with its admin overrides applied; `blocked` games (switched off for the
 * player's Vendor, or site-wide) are hidden. `visible` here is the card setting only — a player list
 * passes the site-wide switched-off games in `blocked` too (useLobbyGames). */
export function mergeLobbyOverrides(overrides: LobbyGameOverride[], blocked: readonly string[] = []): LobbyGameState[] {
  const bySlug = new Map(overrides.map((o) => [o.slug, o]));
  return gameRegistry.map((game) => {
    const o = bySlug.get(game.slug);
    return {
      game,
      visible: (o?.visible ?? true) && !blocked.includes(game.slug),
      tag: o ? o.tag : game.tag ?? null,
      enabled: o?.enabled !== false,
    };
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

const NO_OVERRIDES: LobbyGameOverride[] = [];

/**
 * Lobby games as the admin has configured them, kept live over the page's live connection
 * (api/liveSocket.ts) — the server sends the full override list on every (re)connect and after
 * every admin change. Until it arrives (or if the backend is unreachable) the registry defaults
 * are shown, so the lobby never renders empty.
 */
export function useLobbyGames(): LobbyGameState[] {
  const overrides = useLiveState<{ games?: LobbyGameOverride[] }>("lobby")?.games ?? NO_OVERRIDES;
  const blocked = useBlockedGames();
  return useMemo(
    () => mergeLobbyOverrides(overrides, [...(blocked ?? []), ...disabledSlugs(overrides)]),
    [overrides, blocked]
  );
}

/** Only the games the admin has left switched on, in registry order — what every lobby page shows. */
export function useVisibleLobbyGames(): LobbyGameState[] {
  const games = useLobbyGames();
  return useMemo(() => games.filter((g) => g.visible), [games]);
}
