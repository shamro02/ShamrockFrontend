import { apiClient } from "../../api/client";

/**
 * Server copy of each game's admin RTP config.
 *
 * The admin RTP page saves a game's config to the database as well as to the admin's browser, and
 * the game fetches it every time it loads (before its loading screen finishes) and writes it into
 * localStorage under the game's usual key — so every player, on any device, plays on what the
 * admin saved. From there on the game reads localStorage exactly as before; its own loader still
 * validates the config and applies the house rules (falling back to its default if it doesn't fit).
 *
 * Each game has two tables on the server: table 1 (standard) and table 2 (alternate). The admin's
 * toggle picks which one players get — the game's fetch below always receives just that one.
 *
 * `gameId` is the game's backend id (the same as in its /api/games/<id>/spin-log route), or "keno"
 * for the one config HexaKeno and Super Keno Balls share.
 */

export type RtpTable = 1 | 2;

/** Set by the admin's table tabs (admin/RtpTableSwitcher.tsx) while an RTP page is open: which
 * table the page is editing. Null in the game itself — it then loads the table players get. */
let adminTable: RtpTable | null = null;

export function setAdminRtpTable(table: RtpTable | null): void {
  adminTable = table;
}

export function getAdminRtpTable(): RtpTable | null {
  return adminTable;
}

/** Builds a game's table 2 from its table 1 when none has been saved yet (see admin/rtpTable2.ts). */
type Table2Builder = (storageKey: string) => unknown;
const table2Builders = new Map<string, Table2Builder>();

export function registerTable2Builder(gameId: string, build: Table2Builder): void {
  table2Builders.set(gameId, build);
}

/** The admin's "Rebuild table 2" button: the next table-2 load ignores the saved table 2 and builds
 * a fresh one from table 1 (saved only when the admin presses Save). */
let rebuildTable2Next = false;
export function requestTable2Rebuild(): void {
  rebuildTable2Next = true;
}

/** Fired after an admin save, so the table switcher can update its "saved" note. */
export const RTP_TABLE_SAVED_EVENT = "rtp-table-saved";

export interface AdminRtpTables {
  config: Record<string, unknown> | null;
  altConfig: Record<string, unknown> | null;
  useAlt: boolean;
}

export async function getAdminRtpTables(gameId: string): Promise<AdminRtpTables> {
  const { data } = await apiClient.get<AdminRtpTables>(`/api/admin/rtp-config/${gameId}`, { timeout: 8000 });
  return { config: data?.config ?? null, altConfig: data?.altConfig ?? null, useAlt: Boolean(data?.useAlt) };
}

export async function setAdminUseTable2(gameId: string, useAlt: boolean): Promise<void> {
  await apiClient.put(`/api/admin/rtp-config/${gameId}/use-alt`, { useAlt });
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function writeLocal(storageKey: string, config: unknown | null): void {
  try {
    if (config === null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, JSON.stringify(config));
  } catch {
    /* storage unavailable */
  }
}

/** Fetches the admin-saved config and stores it under `storageKey`. Resolves either way: when the
 * server has none yet or can't be reached, the game keeps its current local config (or default).
 * Returns whether a server config was stored.
 *
 * On an admin RTP page (adminTable set) it loads the table being edited instead: table 1 as saved
 * (or the game's default if none), table 2 as saved — or, if it hasn't been saved yet, built from
 * table 1 by the game's table-2 builder. */
export async function syncRtpConfigFromServer(gameId: string, storageKey: string): Promise<boolean> {
  if (adminTable !== null) {
    try {
      const tables = await getAdminRtpTables(gameId);
      writeLocal(storageKey, isObject(tables.config) ? tables.config : null);
      if (adminTable === 2) {
        const rebuild = rebuildTable2Next;
        rebuildTable2Next = false;
        if (isObject(tables.altConfig) && !rebuild) {
          writeLocal(storageKey, tables.altConfig);
        } else {
          const build = table2Builders.get(gameId);
          // The builder reads table 1 from storageKey (just written above) and returns table 2.
          if (build) writeLocal(storageKey, build(storageKey));
        }
      }
      return true;
    } catch {
      return false;
    }
  }
  try {
    // Short timeout: this holds the loading screen, and on failure the local config is fine.
    const { data } = await apiClient.get<{ config: unknown }>(`/api/games/${gameId}/rtp-config`, { timeout: 5000 });
    const config = data?.config;
    if (!isObject(config)) return false;
    localStorage.setItem(storageKey, JSON.stringify(config));
    return true;
  } catch {
    return false;
  }
}

/** Admin page: saves a game's config to the server (every player's game loads it from there) —
 * into the table the page is editing. Throws if the server rejects it, so the page can say so
 * instead of claiming it saved. */
export async function saveRtpConfigToServer(gameId: string, config: unknown): Promise<void> {
  const query = adminTable === 2 ? "?table=2" : "";
  await apiClient.put(`/api/admin/rtp-config/${gameId}${query}`, { config });
  try {
    window.dispatchEvent(new Event(RTP_TABLE_SAVED_EVENT));
  } catch {
    /* not in a browser */
  }
}
