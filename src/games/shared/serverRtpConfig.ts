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
/** Who set adminTable / adminVendorId last. When a page is swapped for another (or remounted for a
 * different Vendor), React runs the old one's cleanup AFTER the new one has set its values — the
 * release functions below only clear them if the caller still owns them. */
let adminTableOwner: object | null = null;
let adminVendorOwner: object | null = null;

export function setAdminRtpTable(table: RtpTable | null, owner: object | null = null): void {
  adminTable = table;
  adminTableOwner = owner;
}

/** Clears the table being edited — only if `owner` set it last. */
export function releaseAdminRtpTable(owner: object): void {
  if (adminTableOwner === owner) {
    adminTable = null;
    adminTableOwner = null;
  }
}

export function getAdminRtpTable(): RtpTable | null {
  return adminTable;
}

/** Set by the admin's Vendor picker (admin/VendorRtpScope.tsx) while an RTP page is open: the Vendor
 * whose own settings the page is editing. Null = the shared settings every Vendor gets by default. */
let adminVendorId: string | null = null;

export function setAdminRtpVendor(vendorId: string | null, owner: object | null = null): void {
  adminVendorId = vendorId;
  adminVendorOwner = owner;
}

/** Clears the Vendor being edited — only if `owner` set it last. */
export function releaseAdminRtpVendor(owner: object): void {
  if (adminVendorOwner === owner) {
    adminVendorId = null;
    adminVendorOwner = null;
  }
}

export function getAdminRtpVendor(): string | null {
  return adminVendorId;
}

/** Query params for the admin routes: the Vendor being edited (if any) plus `extra`. */
function adminParams(extra: Record<string, string> = {}): Record<string, string> {
  return adminVendorId ? { ...extra, vendorId: adminVendorId } : extra;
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
  /** Editing a Vendor: true when it has its own settings, false when these are the shared ones. */
  custom: boolean;
}

export async function getAdminRtpTables(gameId: string): Promise<AdminRtpTables> {
  const { data } = await apiClient.get<AdminRtpTables>(`/api/admin/rtp-config/${gameId}`, { timeout: 8000, params: adminParams() });
  return {
    config: data?.config ?? null,
    altConfig: data?.altConfig ?? null,
    useAlt: Boolean(data?.useAlt),
    custom: Boolean(data?.custom),
  };
}

export async function setAdminUseTable2(gameId: string, useAlt: boolean): Promise<void> {
  await apiClient.put(`/api/admin/rtp-config/${gameId}/use-alt`, { useAlt }, { params: adminParams() });
  try {
    window.dispatchEvent(new Event(RTP_TABLE_SAVED_EVENT));
  } catch {
    /* not in a browser */
  }
}

/** "Back to default": deletes the Vendor's own settings for the game (it plays the shared ones). */
export async function resetVendorRtpConfig(gameId: string, vendorId: string): Promise<void> {
  await apiClient.delete(`/api/admin/rtp-config/${gameId}`, { params: { vendorId } });
}

/** The games a Vendor has its own settings for. */
export async function getVendorRtpOverview(
  vendorId: string
): Promise<{ gameId: string; useAlt: boolean; targetRtpPercent: number | null }[]> {
  const { data } = await apiClient.get(`/api/admin/rtp-config/vendor/${vendorId}/overview`);
  return data?.games ?? [];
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
 * table 1 by the game's table-2 builder. With a Vendor picked (adminVendorId) it's that Vendor's
 * tables — or, when it has none yet, the shared ones to start from. A page without table tabs
 * (adminTable null) edits table 1 when a Vendor is picked. */
export async function syncRtpConfigFromServer(gameId: string, storageKey: string): Promise<boolean> {
  if (adminTable !== null || adminVendorId !== null) {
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

/** Admin page for ONE game of a config several games share (Keno): reads the config as it's saved
 * now, lets `change` return it with that game's part replaced, and saves it — so the other games keep
 * what was saved for them. Throws (saving nothing) if it can't be read. The Vendor is taken once, up
 * front: leaving the page mid-save can't send it to another one. */
export async function updateRtpConfigOnServer<T>(gameId: string, change: (saved: unknown) => T): Promise<T> {
  const params = adminParams();
  const { data } = await apiClient.get<AdminRtpTables>(`/api/admin/rtp-config/${gameId}`, { timeout: 8000, params });
  const next = change(data?.config ?? null);
  await apiClient.put(`/api/admin/rtp-config/${gameId}`, { config: next }, { params });
  try {
    window.dispatchEvent(new Event(RTP_TABLE_SAVED_EVENT));
  } catch {
    /* not in a browser */
  }
  return next;
}

/** Admin page: saves a game's config to the server (every player's game loads it from there) —
 * into the table the page is editing. Throws if the server rejects it, so the page can say so
 * instead of claiming it saved. */
export async function saveRtpConfigToServer(gameId: string, config: unknown): Promise<void> {
  await apiClient.put(`/api/admin/rtp-config/${gameId}`, { config }, { params: adminParams(adminTable === 2 ? { table: "2" } : {}) });
  try {
    window.dispatchEvent(new Event(RTP_TABLE_SAVED_EVENT));
  } catch {
    /* not in a browser */
  }
}
