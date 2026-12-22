import { ReactNode, useEffect } from "react";
import { GameLoadingFallback } from "../games/shared/LoadingScreen";
import { Link, useParams } from "react-router-dom";
import { gameIdFromUrlSlug } from "../games/registry";
import { useBlockedGames, useDisabledGames } from "../api/lobbyApi";
import { liveRegister } from "../api/liveSocket";
import { useAuth } from "../context/AuthContext";

/** Tells the server the player is in this game while it's open, over the page's live connection
 * (api/liveSocket.ts — sent again after a reconnect; a closed tab or lost connection counts as
 * leaving). While they're in a game the dashboard can't change their balance (backEnd realtime/inGame.ts). */
function useInGamePresence(gameId: string | undefined, active: boolean) {
  const { user } = useAuth();
  const userId = user?.role === "user" ? user.id : null;
  useEffect(() => {
    if (!active || !gameId || !userId) return;
    return liveRegister(
      "in-game",
      (s) => s.emit("game:enter", gameId),
      (s) => s.emit("game:leave")
    );
  }, [gameId, active, userId]);
}

/**
 * Wraps a game page: a game the admin switched off for the player's Vendor, or the Super Admin switched
 * off site-wide (Games On/Off), isn't opened (the lobby already hides its card — this covers typing
 * the address). The server refuses it too
 * (services/vendorAccess.ts), so this is only the friendly message.
 */
export function GameAccessGate({ slug, children }: { slug?: string; children: ReactNode }) {
  const params = useParams();
  const gameSlug = slug ?? (params.slug ? gameIdFromUrlSlug(params.slug) : undefined);
  const vendorBlocked = useBlockedGames();
  const disabled = useDisabledGames();
  const isOff = !!gameSlug && ((vendorBlocked?.includes(gameSlug) ?? false) || disabled.includes(gameSlug));
  useInGamePresence(gameSlug, vendorBlocked !== null && !!gameSlug && !isOff);

  if (vendorBlocked === null) return <GameLoadingFallback />;
  if (!isOff) return <>{children}</>;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 text-center text-white">
      <div className="max-w-md rounded-2xl border border-white/10 bg-white/5 p-8">
        <div className="text-2xl font-bold">Game not available</div>
        <p className="mt-3 text-sm text-white/70">
          {disabled.includes(gameSlug ?? "") ? "This game isn't available right now." : "This game isn't available for your account."}
        </p>
        <Link to="/" className="mt-6 inline-block rounded-lg bg-amber-400 px-5 py-2 font-semibold text-slate-900 hover:bg-amber-300">
          Back to the lobby
        </Link>
      </div>
    </div>
  );
}
