import { useEffect, useMemo, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { CATEGORIES, gameRegistry } from "../games/registry";
import { GAME_THUMBNAILS } from "../games/thumbnails";
import { fetchLobbyOverrides, updateGameEnabledRequest } from "../api/lobbyApi";

/** Every game the switch covers: the registry's games (the lobby's cards). */
const GAMES: { slug: string; name: string; category: string; comingSoon: boolean; gradient?: string; icon?: string }[] =
  gameRegistry.map((g) => ({
    slug: g.slug,
    name: g.name,
    category: g.category,
    comingSoon: g.status === "coming-soon",
    gradient: g.thumbnailGradient,
    icon: g.icon,
  }));

/**
 * Super Admin only: switches each game on or off for the whole site. A game switched off has no
 * lobby card for anyone, can't be opened by its address or played (the server refuses it), and isn't
 * listed in the Vendors' game lists. Switching it back on restores the Lobby Games setting and every
 * Vendor's own choice for it.
 */
export function AdminGamesOnOffPage() {
  const [off, setOff] = useState<Set<string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingSlug, setSavingSlug] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    fetchLobbyOverrides()
      .then((overrides) => setOff(new Set(overrides.filter((o) => o.enabled === false).map((o) => o.slug))))
      .catch(() => setError("Couldn't load the games."));
  }, []);

  async function toggle(slug: string) {
    if (!off || savingSlug) return;
    const enable = off.has(slug);
    const previous = off;
    const next = new Set(off);
    if (enable) next.delete(slug);
    else next.add(slug);
    setOff(next);
    setSavingSlug(slug);
    setError(null);
    try {
      await updateGameEnabledRequest(slug, enable);
    } catch {
      setOff(previous);
      setError("Couldn't save that change — please try again.");
    } finally {
      setSavingSlug(null);
    }
  }

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? GAMES.filter((g) => g.name.toLowerCase().includes(q) || g.slug.includes(q)) : GAMES;
  }, [search]);
  const onCount = off ? GAMES.filter((g) => !off.has(g.slug)).length : 0;

  return (
    <div>
      <AdminPageHeader
        title="Games On/Off"
        description="Switch a game off for the whole site: it disappears from every lobby, can't be opened or played, and is removed from the Vendors' game lists. Changes go live instantly."
      />

      {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}

      {!off ? (
        !error && <div className="p-8 text-center text-slate-500">Loading games...</div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-slate-500">
              <b className="text-slate-700">{onCount}</b> of {GAMES.length} games on
            </div>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search games"
              aria-label="Search games"
              className="w-56 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((game) => {
              const on = !off.has(game.slug);
              const busy = savingSlug === game.slug;
              return (
                <div
                  key={game.slug}
                  className={`flex items-center gap-3 rounded-xl border bg-white p-3 transition-opacity ${
                    on ? "border-slate-200" : "border-red-200 bg-red-50/40"
                  }`}
                >
                  {GAME_THUMBNAILS[game.slug] ? (
                    <img
                      src={GAME_THUMBNAILS[game.slug]}
                      alt=""
                      className={`h-14 w-14 flex-shrink-0 rounded-lg bg-slate-800 object-cover ${on ? "" : "opacity-50 grayscale"}`}
                    />
                  ) : (
                    <span
                      className={`flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-2xl ${
                        game.gradient ?? "from-slate-600 to-slate-800"
                      } ${on ? "" : "opacity-50 grayscale"}`}
                    >
                      {game.icon ?? "🎮"}
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-800">{game.name}</div>
                    <div className="text-xs text-slate-500">
                      {CATEGORIES.find((c) => c.id === game.category)?.label ?? game.category}
                      {game.comingSoon && " · Coming soon"}
                    </div>
                  </div>

                  <div className="flex flex-col items-center gap-1">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={`${game.name} ${on ? "on" : "off"}`}
                      onClick={() => void toggle(game.slug)}
                      disabled={savingSlug !== null}
                      className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors disabled:opacity-50 ${
                        on ? "bg-emerald-500" : "bg-red-400"
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                          on ? "left-[22px]" : "left-0.5"
                        }`}
                      />
                    </button>
                    <span className={`text-[10px] font-medium uppercase ${on ? "text-emerald-600" : "text-red-500"}`}>
                      {busy ? "Saving" : on ? "On" : "Off"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
