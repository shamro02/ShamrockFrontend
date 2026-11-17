import { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useBlockedGames } from "../api/lobbyApi";

/**
 * Wraps a game page: a game the admin switched off for the player's Vendor isn't opened (the lobby
 * already hides its card — this covers typing the address). The server refuses it too
 * (services/vendorAccess.ts), so this is only the friendly message.
 */
export function GameAccessGate({ slug, children }: { slug?: string; children: ReactNode }) {
  const params = useParams();
  const gameSlug = slug ?? params.slug;
  const blocked = useBlockedGames();

  if (blocked === null) return <div className="min-h-screen bg-black" />;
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
