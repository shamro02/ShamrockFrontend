import { ReactNode, useEffect } from "react";
import { GameLoadingFallback } from "../games/shared/LoadingScreen";
import { Link, useParams } from "react-router-dom";
import { gameIdFromUrlSlug } from "../games/registry";
import { useBlockedGames } from "../api/lobbyApi";
import { apiClient, getToken, resolveApiBaseUrl } from "../api/client";
import { useAuth } from "../context/AuthContext";

const IN_GAME_HEARTBEAT_MS = 15_000;

/** Tells the server the player is in this game while it's open (heartbeat), and when they leave —
 * while they're in a game the dashboard can't change their balance (backEnd realtime/inGame.ts). */
function useInGamePresence(gameId: string | undefined, active: boolean) {
  const { user } = useAuth();
  const userId = user?.role === "user" ? user.id : null;
  useEffect(() => {
    if (!active || !gameId || !userId) return;
    const beat = () => void apiClient.post("/api/users/in-game", { gameId }).catch(() => {});
    const leave = () => {
      const token = getToken();
      if (!token) return;
      // keepalive: still delivered while the tab is closing
      void fetch(`${resolveApiBaseUrl()}/api/users/in-game/leave`, {
        method: "POST",
        keepalive: true,
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    };
    // first beat a moment later, so a quick remount's "leave" can't arrive after it
    const first = window.setTimeout(beat, 500);
    const id = window.setInterval(beat, IN_GAME_HEARTBEAT_MS);
    window.addEventListener("pagehide", leave);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [gameId, active, userId]);
}

/**
 * Wraps a game page: a game the admin switched off for the player's Vendor isn't opened (the lobby
 * already hides its card — this covers typing the address). The server refuses it too
 * (services/vendorAccess.ts), so this is only the friendly message.
 */
export function GameAccessGate({ slug, children }: { slug?: string; children: ReactNode }) {
  const params = useParams();
  const gameSlug = slug ?? (params.slug ? gameIdFromUrlSlug(params.slug) : undefined);
  const blocked = useBlockedGames();
  useInGamePresence(gameSlug, blocked !== null && !!gameSlug && !blocked.includes(gameSlug));

  if (blocked === null) return <GameLoadingFallback />;
  if (!gameSlug || !blocked.includes(gameSlug)) return <>{children}</>;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-center text-white">
      <div className="max-w-md rounded-2xl border border-white/10 bg-white/5 p-8">
        <div className="text-2xl font-bold">Game not available</div>
        <p className="mt-3 text-sm text-white/70">This game isn't available for your account.</p>
        <Link to="/" className="mt-6 inline-block rounded-lg bg-amber-400 px-5 py-2 font-semibold text-slate-900 hover:bg-amber-300">
          Back to the lobby
        </Link>
      </div>
    </div>
  );
}
