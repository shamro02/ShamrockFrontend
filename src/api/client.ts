import axios from "axios";
import { IDLE_TIMEOUT_EVENT, SESSION_REPLACED_EVENT, MAINTENANCE_EVENT, markActivity, requestIsActivity } from "../auth/activity";
import { reportConnectionIssue } from "./connectionWatch";

const TOKEN_KEY = "texas-slots-token";

/**
 * VITE_API_URL is normally "http://localhost:4000" for local dev, which only resolves
 * correctly when the page itself is loaded from "localhost" — opened from a phone via
 * the dev machine's LAN IP instead, "localhost" would point at the phone. In that case,
 * fall back to talking to the same host the page was loaded from.
 *
 * That `hostname:4000` guess is a dev-only convenience, not a real deployment topology —
 * the backend (see backEnd/.env.example's CORS_ORIGIN comment) is a separate host reached
 * cross-origin via CORS, not something reverse-proxied under the frontend's own origin on
 * port 4000. In a production build, guessing it anyway is actively harmful: if VITE_API_URL
 * wasn't set as a real deployment-time env var (so Vite baked in the committed .env's
 * "localhost" value instead), every request would silently target
 * "https://<your-production-domain>:4000", which almost certainly isn't listening — and
 * browsers can take a long time to give up on a dead connection like that (iOS Safari
 * especially), which is exactly what produces an indefinite "Loading..." hang. So this
 * fallback only applies in dev; in a production build we log loudly instead of guessing
 * silently, and rely on the request timeout below + ProtectedRoute's error/retry state to
 * surface the failure instead of hanging forever.
 */
export function resolveApiBaseUrl(): string {
  const envUrl = import.meta.env.VITE_API_URL as string | undefined;
  const pageIsLocalhost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  if (envUrl && (pageIsLocalhost || !envUrl.includes("localhost"))) {
    return envUrl;
  }
  if (import.meta.env.DEV) {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  console.error(
    `[api] VITE_API_URL is not set to a usable backend URL in this production build (got: ${
      envUrl ?? "undefined"
    }). Set VITE_API_URL in your deployment platform's environment variables to the backend's real ` +
      "public URL — falling back to a guess that is very likely wrong."
  );
  return `${window.location.protocol}//${window.location.hostname}:4000`;
}

export const apiClient = axios.create({
  baseURL: resolveApiBaseUrl(),
  // Bounds every request so a dead/misconfigured backend URL surfaces as a visible error
  // within a few seconds instead of leaving the UI (e.g. ProtectedRoute's auth check) stuck
  // on an indefinite loading state.
  timeout: 15000,
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  // A request that names its own login keeps it (a re-sent spin report is credited to the player
  // who played it — api/spinLogQueue.ts).
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  // a player action (a spin — autoplay too —, a bet, collecting a bonus…) keeps them logged in
  // (auth/IdleLogout.tsx); the page's automatic background requests don't
  // (a spin report being re-sent later by api/spinLogQueue.ts is not the player doing something)
  if (requestIsActivity(config.method, config.url) && !(config as { _spinLogRetry?: boolean })._spinLogRetry) markActivity();
  return config;
});

// The server logged this player out for being idle too long (backEnd services/playerIdle.ts):
// tell IdleLogout, which logs out here too.
apiClient.interceptors.response.use(undefined, (error) => {
  if (axios.isAxiosError(error) && error.response?.status === 401) {
    const code = (error.response.data as { code?: string } | undefined)?.code;
    if (code === "IDLE_TIMEOUT") window.dispatchEvent(new Event(IDLE_TIMEOUT_EVENT));
    // this account logged in somewhere else: SessionGuard logs out here
    if (code === "SESSION_REPLACED") window.dispatchEvent(new Event(SESSION_REPLACED_EVENT));
  }
  // No answer at all (the network failed or the 15 s timeout ran out), or the server's gateway
  // couldn't reach it: the "Internet connection issue" card (api/connectionWatch.ts). A request
  // the page cancelled itself isn't one.
  if (axios.isAxiosError(error) && !axios.isCancel(error)) {
    const status = error.response?.status;
    if (!error.response || status === 502 || status === 504) {
      reportConnectionIssue(`request failed: ${error.config?.method?.toUpperCase() ?? ""} ${error.config?.url ?? ""} (${status ?? error.code ?? "no answer"})`);
    }
  }
  // the site went into maintenance (Super Admin → Overview): MaintenanceGate shows its page
  if (axios.isAxiosError(error) && error.response?.status === 503) {
    const code = (error.response.data as { code?: string } | undefined)?.code;
    if (code === "MAINTENANCE") window.dispatchEvent(new Event(MAINTENANCE_EVENT));
  }
  return Promise.reject(error);
});

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}
