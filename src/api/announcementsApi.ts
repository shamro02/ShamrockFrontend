import { useCallback, useEffect, useRef, useState } from "react";
import { apiClient } from "./client";

/**
 * Announcements for the signed-in player — only from THEIR OWN Vendor (the server decides; a player
 * never receives another Vendor's). Read status is saved on the server per player, so the red badge
 * on the home page megaphone follows them across devices and reloads.
 */

export interface PlayerAnnouncement {
  id: string;
  title: string;
  message: string;
  createdAt: string;
  /** set when the Vendor edited it — shown as "Updated" */
  editedAt: string | null;
  /** not read yet, or edited since it was read */
  unread: boolean;
}

export async function getMyAnnouncements(): Promise<{ announcements: PlayerAnnouncement[]; unreadCount: number }> {
  const { data } = await apiClient.get("/api/users/announcements", { timeout: 10000 });
  return data;
}

/** "Clear": hide these announcements from this player for good (server-side, all devices). */
export async function clearAnnouncements(ids: string[]): Promise<void> {
  await apiClient.post("/api/users/announcements/clear", { ids });
}

export async function markAnnouncementsRead(ids: string[]): Promise<void> {
  await apiClient.post("/api/users/announcements/read", { ids });
}

/** How often the home page checks for new announcements (also on returning to the tab). */
const CHECK_MS = 60_000;

/**
 * The player's announcements + unread count, kept fresh: loaded on sign-in, re-checked every minute
 * and whenever the tab comes back into view, so a newly posted one shows its badge without a reload.
 * `markAllRead` marks what's currently listed as read (on the server) and clears the badge at once.
 */
export function useAnnouncements(userId: string | undefined) {
  const [announcements, setAnnouncements] = useState<PlayerAnnouncement[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (!userId || busy.current) return;
    busy.current = true;
    try {
      const r = await getMyAnnouncements();
      setAnnouncements(r.announcements);
      setUnreadCount(r.unreadCount);
      setLoaded(true);
    } catch {
      /* offline / signed out — keep what's shown */
    } finally {
      busy.current = false;
    }
  }, [userId]);

  useEffect(() => {
    setAnnouncements([]);
    setUnreadCount(0);
    setLoaded(false);
    if (!userId) return;
    void refresh();
    const id = window.setInterval(() => void refresh(), CHECK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, refresh]);

  const markAllRead = useCallback(async () => {
    const ids = announcements.filter((a) => a.unread).map((a) => a.id);
    if (!ids.length) return;
    // clear the badge right away; the "NEW" marks stay on the open popup until it's reopened
    setUnreadCount(0);
    try {
      await markAnnouncementsRead(ids);
    } catch {
      // not saved — the next check brings the badge back
      void refresh();
    }
  }, [announcements, refresh]);

  /** "Clear": hide every announcement shown now (only those — one posted meanwhile still appears).
   * Throws if it couldn't be saved, so the popup can say so. */
  const clearAll = useCallback(async () => {
    const ids = announcements.map((a) => a.id);
    if (!ids.length) return;
    await clearAnnouncements(ids);
    setAnnouncements((list) => list.filter((a) => !ids.includes(a.id)));
    setUnreadCount(0);
    void refresh();
  }, [announcements, refresh]);

  return { announcements, unreadCount, loaded, refresh, markAllRead, clearAll };
}
