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

/** A "Coming soon" card the Super Admin added on Games On/Off (shown after the built-in cards). */
export interface ComingSoonCard {
  slug: string;
  name: string;
  category: "slots" | "keno" | "fishing";
  version: number;
}

/** What the server sends on "lobby" (and GET /api/lobby/games). */
export interface LobbyPayload {
  games: LobbyGameOverride[];
  comingSoon?: ComingSoonCard[];
}

export function comingSoonImageUrl(card: ComingSoonCard): string {
  return `${apiClient.defaults.baseURL}/api/lobby/coming-soon/${card.slug}/image?v=${card.version}`;
}

/** The added cards as registry entries (locked "coming soon" cards with their uploaded picture). */
export function comingSoonEntries(cards: readonly ComingSoonCard[]): GameRegistryEntry[] {
  return cards.map((c) => ({
    slug: c.slug,
    name: c.name,
    description: "Coming soon.",
    category: c.category,
    status: "coming-soon",
    thumbnailUrl: comingSoonImageUrl(c),
  }));
}

export interface LobbyGameState {
  game: GameRegistryEntry;
  visible: boolean;
  tag: GameTag | null;
  /** false = switched off site-wide (Games On/Off). */
  enabled: boolean;
}

export async function fetchLobbyOverrides(): Promise<LobbyGameOverride[]> {
  return (await fetchLobby()).games;
}

export async function fetchLobby(): Promise<{ games: LobbyGameOverride[]; comingSoon: ComingSoonCard[] }> {
  const { data } = await apiClient.get<LobbyPayload>("/api/lobby/games");
  return { games: data.games ?? [], comingSoon: data.comingSoon ?? [] };
}

/** Super Admin: adds a "Coming soon" card — `picture` is the finished tall card (makeComingSoonCard). */
export async function createComingSoonRequest(name: string, category: ComingSoonCard["category"], picture: Blob): Promise<ComingSoonCard> {
  const { data } = await apiClient.post<{ card: ComingSoonCard }>("/api/admin/lobby/coming-soon", picture, {
    params: { name, category },
    headers: { "Content-Type": picture.type },
  });
  return data.card;
}

/** Super Admin: deletes an added "Coming soon" card (gone from every page). */
export async function deleteComingSoonRequest(slug: string): Promise<void> {
  await apiClient.delete(`/api/admin/lobby/coming-soon/${slug}`);
}

export async function updateLobbyGameRequest(slug: string, visible: boolean, tag: GameTag | null): Promise<void> {
  await apiClient.put(`/api/admin/lobby/${slug}`, { visible, tag });
}

/** A Vendor as Lobby Games → "Choose vendors" lists it. */
export interface LobbyVendor {
  id: string;
  username: string;
  fullName: string | null;
  /** its dashboard login is switched off (its players still play) */
  disabled: boolean;
}

/** Super Admin: every Vendor, and per game the Vendors it's hidden for (each Vendor's own game list —
 * the same list Vendors → Games edits). */
export async function fetchVendorVisibility(): Promise<{ vendors: LobbyVendor[]; hiddenFor: Record<string, string[]> }> {
  const { data } = await apiClient.get<{ vendors: LobbyVendor[]; hiddenFor: Record<string, string[]> }>("/api/admin/lobby/vendor-visibility");
  return { vendors: data.vendors ?? [], hiddenFor: data.hiddenFor ?? {} };
}

/** Super Admin: hides a game for exactly these Vendors (shown again for every other one). Returns the
 * Vendors it's now hidden for. */
export async function setGameHiddenForRequest(slug: string, vendorIds: string[]): Promise<string[]> {
  const { data } = await apiClient.put<{ vendorIds: string[] }>(`/api/admin/lobby/${slug}/hidden-for`, { vendorIds });
  return data.vendorIds ?? [];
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
export function mergeLobbyOverrides(
  overrides: LobbyGameOverride[],
  blocked: readonly string[] = [],
  comingSoon: readonly ComingSoonCard[] = []
): LobbyGameState[] {
  const bySlug = new Map(overrides.map((o) => [o.slug, o]));
  const all = comingSoon.length > 0 ? [...gameRegistry, ...comingSoonEntries(comingSoon)] : gameRegistry;
  return all.map((game) => {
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
const NO_CARDS: ComingSoonCard[] = [];

/**
 * Lobby games as the admin has configured them, kept live over the page's live connection
 * (api/liveSocket.ts) — the server sends the full override list on every (re)connect and after
 * every admin change. Until it arrives (or if the backend is unreachable) the registry defaults
 * are shown, so the lobby never renders empty.
 */
export function useLobbyGames(): LobbyGameState[] {
  const live = useLiveState<Partial<LobbyPayload>>("lobby");
  const overrides = live?.games ?? NO_OVERRIDES;
  const cards = live?.comingSoon ?? NO_CARDS;
  const blocked = useBlockedGames();
  return useMemo(
    () => mergeLobbyOverrides(overrides, [...(blocked ?? []), ...disabledSlugs(overrides)], cards),
    [overrides, blocked, cards]
  );
}

/** Only the games the admin has left switched on, in registry order — what every lobby page shows. */
export function useVisibleLobbyGames(): LobbyGameState[] {
  const games = useLobbyGames();
  return useMemo(() => games.filter((g) => g.visible), [games]);
}
