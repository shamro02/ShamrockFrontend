import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { useDashboard } from "./dashboardContext";
import { LobbyVendorPicker } from "./LobbyVendorPicker";
import { GAME_TAGS, CATEGORIES, type GameTag } from "../games/registry";
import { GAME_THUMBNAILS } from "../games/thumbnails";
import {
  fetchLobby,
  fetchVendorVisibility,
  mergeLobbyOverrides,
  updateLobbyGameRequest,
  type LobbyGameState,
  type LobbyVendor,
} from "../api/lobbyApi";

/** Shows/hides each game on the player home page and sets its badge. Changes are saved straight
 * away and pushed live to every open home page. The Super Admin can also hide a game for chosen
 * Vendors ("Choose vendors" — each Vendor's own game list, the same one Vendors → Games edits). */
export function AdminLobbyGamesPage() {
  const [games, setGames] = useState<LobbyGameState[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingSlug, setSavingSlug] = useState<string | null>(null);
  // Super Admin only: the Vendors, and per game the Vendors it's hidden for
  const { isAdmin } = useDashboard();
  const [visibility, setVisibility] = useState<{ vendors: LobbyVendor[]; hiddenFor: Record<string, string[]> } | null>(null);
  const [visibilityError, setVisibilityError] = useState(false);
  const [picking, setPicking] = useState<{ slug: string; name: string; image?: string } | null>(null);

  useEffect(() => {
    fetchLobby()
      .then(({ games: overrides, comingSoon }) => setGames(mergeLobbyOverrides(overrides, [], comingSoon)))
      .catch(() => setError("Couldn't load lobby games."));
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    fetchVendorVisibility()
      .then(setVisibility)
      .catch(() => setVisibilityError(true));
  }, [isAdmin]);

  async function save(slug: string, visible: boolean, tag: GameTag | null) {
    const previous = games;
    setGames((list) => list?.map((g) => (g.game.slug === slug ? { ...g, visible, tag } : g)) ?? null);
    setSavingSlug(slug);
    setError(null);
    try {
      await updateLobbyGameRequest(slug, visible, tag);
    } catch {
      setGames(previous);
      setError("Couldn't save that change — please try again.");
    } finally {
      setSavingSlug(null);
    }
  }

  const shownCount = games?.filter((g) => g.visible).length ?? 0;
  const vendorById = new Map(visibility?.vendors.map((v) => [v.id, v]) ?? []);
  /** the Vendors (still there) a game is hidden for */
  const hiddenFor = (slug: string) => (visibility?.hiddenFor[slug] ?? []).filter((id) => vendorById.has(id));
  const partlyHiddenCount = games?.filter((g) => hiddenFor(g.game.slug).length > 0).length ?? 0;

  return (
    <div>
      <AdminPageHeader
        title="Lobby Games"
        description={
          isAdmin
            ? "Turn games on or off on the player home page, give them a badge, and hide them for chosen vendors. Changes go live instantly."
            : "Turn games on or off on the player home page and give them a badge. Changes go live instantly."
        }
      />

      {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}

      {!games ? (
        !error && <div className="p-8 text-center text-slate-500">Loading games...</div>
      ) : (
        <>
          <div className="mb-3 text-sm text-slate-500">
            {shownCount} of {games.length} games shown on the home page
            {isAdmin && partlyHiddenCount > 0 && (
              <span className="font-medium text-amber-700">
                {" "}
                · {partlyHiddenCount} game{partlyHiddenCount === 1 ? "" : "s"} hidden for some vendors
              </span>
            )}
          </div>
          {isAdmin && visibilityError && (
            <div className="mb-3 rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">Couldn't load the vendors — reload the page to choose vendors.</div>
          )}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {games.map(({ game, visible, tag, enabled }) => {
              const busy = savingSlug === game.slug;
              const image = GAME_THUMBNAILS[game.slug] ?? game.thumbnailUrl;
              const hidden = hiddenFor(game.slug);
              const hiddenNames = hidden.map((id) => {
                const v = vendorById.get(id)!;
                return v.fullName || v.username;
              });
              return (
                <div key={game.slug} className={`rounded-xl border border-slate-200 bg-white p-3 transition-opacity ${visible ? "" : "opacity-60"}`}>
                <div className="flex items-center gap-3">
                  {GAME_THUMBNAILS[game.slug] ?? game.thumbnailUrl ? (
                    <img
                      src={GAME_THUMBNAILS[game.slug] ?? game.thumbnailUrl}
                      alt=""
                      className="h-14 w-14 flex-shrink-0 rounded-lg bg-slate-800 object-cover"
                    />
                  ) : (
                    <span
                      className={`flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-2xl ${
                        game.thumbnailGradient ?? "from-slate-600 to-slate-800"
                      }`}
                    >
                      {game.icon}
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-slate-800">{game.name}</div>
                    <div className="text-xs text-slate-500">
                      {CATEGORIES.find((c) => c.id === game.category)?.label ?? game.category}
                      {game.status === "coming-soon" && " · Coming soon"}
                      {!enabled && <span className="font-medium text-red-500"> · Off site-wide (Games On/Off)</span>}
                    </div>
                    <select
                      value={tag ?? ""}
                      disabled={busy}
                      onChange={(e) => void save(game.slug, visible, (e.target.value || null) as GameTag | null)}
                      aria-label={`Badge for ${game.name}`}
                      className="mt-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800 disabled:opacity-50"
                    >
                      <option value="">No badge</option>
                      {GAME_TAGS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col items-center gap-1">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={visible}
                      aria-label={`Show ${game.name} on home page`}
                      onClick={() => void save(game.slug, !visible, tag)}
                      disabled={busy}
                      className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors disabled:opacity-50 ${
                        visible ? "bg-emerald-500" : "bg-slate-300"
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                          visible ? "left-[22px]" : "left-0.5"
                        }`}
                      />
                    </button>
                    <span className="text-[10px] font-medium uppercase text-slate-400">{visible ? "Shown" : "Hidden"}</span>
                  </div>
                </div>

                {/* Super Admin: the Vendors this game is hidden for, and "Choose vendors" */}
                {isAdmin && (
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                    {hidden.length > 0 ? (
                      <div className="min-w-0" title={hiddenNames.join(", ")}>
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                          <span className="inline-block h-2 w-2 flex-shrink-0 rounded-full bg-amber-500" />
                          Hidden for {hidden.length} vendor{hidden.length === 1 ? "" : "s"}
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {hiddenNames.slice(0, 3).join(", ")}
                          {hiddenNames.length > 3 && ` +${hiddenNames.length - 3} more`}
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                        <span className="inline-block h-2 w-2 flex-shrink-0 rounded-full bg-emerald-500" />
                        All vendors can see it
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setPicking({ slug: game.slug, name: game.name, image })}
                      disabled={!visibility}
                      className="flex flex-shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Users className="h-3.5 w-3.5" />
                      Choose vendors
                    </button>
                  </div>
                )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {picking && visibility && (
        <LobbyVendorPicker
          game={picking}
          vendors={visibility.vendors}
          hiddenFor={hiddenFor(picking.slug)}
          onClose={() => setPicking(null)}
          onSaved={(vendorIds) =>
            setVisibility((v) => (v ? { ...v, hiddenFor: { ...v.hiddenFor, [picking.slug]: vendorIds } } : v))
          }
        />
      )}
    </div>
  );
}
