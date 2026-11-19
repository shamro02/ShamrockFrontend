import type { AxiosError, InternalAxiosRequestConfig } from "axios";
import { apiClient } from "./client";

/**
 * Every game reports each finished spin to /api/games/<id>/spin-log (the server records it and
 * moves the stored balance). This makes those reports reliable, for every game at once:
 *
 *  - Each report gets the browser's own id for the spin (clientSpinId). The server answers a repeat
 *    of a report it already recorded with "ok" and does nothing (backEnd routes/gameRoutes.ts), so
 *    re-sending can never count a spin twice.
 *  - Reports go one at a time, in the order the spins were played — so a free spins round's spins
 *    are recorded (and shown in the admin Live Feed) in play order.
 *  - A report that fails (no answer, timeout, server error) is kept in this browser and re-sent
 *    every 20 seconds, when the connection comes back and on the next page load — with the login it
 *    was made with, so it's always credited to the right player. Reports the server refused (a 4xx:
 *    invalid, blocked game…) are dropped, as before.
 */

const SPIN_LOG_URL = /\/api\/games\/[^/]+\/spin-log$/;
const STORAGE_KEY = "texas-slots-pending-spin-logs";
const TOKEN_KEY = "texas-slots-token";
const RETRY_MS = 20_000;
const MAX_QUEUED = 500;

interface QueuedReport {
  url: string;
  data: Record<string, unknown>;
  /** The login the spin was played under. */
  token: string | null;
  queuedAt: number;
}

type SpinLogConfig = InternalAxiosRequestConfig & { _spinLogRelease?: () => void; _spinLogRetry?: boolean };

const isSpinLog = (config: { url?: string; method?: string }) =>
  (config.method ?? "").toLowerCase() === "post" && SPIN_LOG_URL.test(config.url ?? "");

function newSpinId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  }
}

function readQueue(): QueuedReport[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as QueuedReport[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function writeQueue(list: QueuedReport[]): void {
  try {
    if (list.length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(-MAX_QUEUED)));
  } catch {
    /* storage unavailable — the report is lost, as before */
  }
}

/** No answer, a timeout or a server error — worth sending again. A 4xx is the server's real answer. */
function isRetryable(err: AxiosError): boolean {
  const status = err.response?.status;
  return status === undefined || status >= 500 || status === 408 || status === 429;
}

// Reports go one at a time: each waits for the previous one to finish.
let tail: Promise<void> = Promise.resolve();

let installed = false;

/** Hooks the spin reports of every game (call once, at startup). */
export function installSpinLogQueue(): void {
  if (installed) return;
  installed = true;

  apiClient.interceptors.request.use(async (config) => {
    if (!isSpinLog(config)) return config;
    const c = config as SpinLogConfig;
    if (c.data && typeof c.data === "object" && !("clientSpinId" in c.data)) {
      c.data = { ...(c.data as Record<string, unknown>), clientSpinId: newSpinId() };
    }
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>((resolve) => (release = resolve));
    c._spinLogRelease = release;
    await previous;
    return c;
  });

  apiClient.interceptors.response.use(
    (response) => {
      (response.config as SpinLogConfig)._spinLogRelease?.();
      return response;
    },
    (err: AxiosError) => {
      const config = err.config as SpinLogConfig | undefined;
      config?._spinLogRelease?.();
      if (config && isSpinLog(config) && !config._spinLogRetry && isRetryable(err)) {
        let data: Record<string, unknown> | null = null;
        try {
          data = typeof config.data === "string" ? JSON.parse(config.data) : (config.data as Record<string, unknown>);
        } catch {
          data = null;
        }
        if (data) {
          let token: string | null = null;
          try {
            token = localStorage.getItem(TOKEN_KEY);
          } catch {
            token = null;
          }
          writeQueue([...readQueue(), { url: config.url ?? "", data, token, queuedAt: Date.now() }]);
        }
      }
      return Promise.reject(err);
    }
  );

  void flushSpinLogQueue();
  window.setInterval(() => void flushSpinLogQueue(), RETRY_MS);
  window.addEventListener("online", () => void flushSpinLogQueue());
}

let flushing = false;

/** Re-sends the kept reports, oldest first; stops at the first one that still can't get through. */
export async function flushSpinLogQueue(): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    for (;;) {
      const queue = readQueue();
      const next = queue[0];
      if (!next) return;
      try {
        await apiClient.post(next.url, next.data, {
          // Marked so a failure isn't queued a second time (it stays first in the queue instead).
          ...({ _spinLogRetry: true } as object),
          headers: next.token ? { Authorization: `Bearer ${next.token}` } : undefined,
        });
      } catch (err) {
        if (isRetryable(err as AxiosError)) return; // still offline / server down — try again later
        // Refused for good (4xx) — drop it, like a normal report the server refuses.
      }
      writeQueue(readQueue().filter((r) => r.data.clientSpinId !== next.data.clientSpinId));
    }
  } finally {
    flushing = false;
  }
}
