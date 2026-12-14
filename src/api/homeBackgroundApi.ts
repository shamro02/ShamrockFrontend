import { useEffect, useState } from "react";
import { apiClient } from "./client";

/**
 * The home page's background picture, uploaded by the Super Admin (dashboard → Overview → "Home page
 * background"; backend homeBackgroundController). None uploaded, or the server can't be reached =
 * the built-in picture, so the page never goes without a background.
 */

/** remembers the last version seen, so a returning visitor gets the uploaded picture straight away
 * (no flash of the built-in one while the version is asked for) */
const VERSION_KEY = "texas-slots-home-bg-version";

/** The uploaded picture's address for a version (each upload has its own, so browsers cache it). */
export function homeBackgroundUrl(version: number): string {
  return `${apiClient.defaults.baseURL}/api/home-background/image?v=${version}`;
}

function savedVersion(): number | null {
  try {
    const v = Number(localStorage.getItem(VERSION_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/** The background to show: the uploaded picture's URL, or `fallback` (the built-in one). */
export function useHomeBackground(fallback: string): string {
  const [version, setVersion] = useState<number | null>(savedVersion);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get<{ version: number | null }>("/api/home-background", { timeout: 8000 })
      .then(({ data }) => {
        if (cancelled) return;
        const v = typeof data?.version === "number" && data.version > 0 ? data.version : null;
        setVersion(v);
        try {
          if (v) localStorage.setItem(VERSION_KEY, String(v));
          else localStorage.removeItem(VERSION_KEY);
        } catch {
          /* private mode — just not remembered */
        }
      })
      .catch(() => {
        /* server unreachable: keep what we have (the remembered picture or the built-in one) */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return version ? homeBackgroundUrl(version) : fallback;
}
