import { useEffect, useMemo, useState } from "react";
import { Crown, Eye, EyeOff, Flame, Gamepad2, Gem, Layers, RotateCw, Sparkles, Tag, Trophy, Users, type LucideIcon } from "lucide-react";
import { CARD, LabelSelect, Skel, SuggestSearch } from "./tableUi";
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

/** The small badge chip on each card (the player lobby shows the same badges). */
const BADGE_CHIP: Record<GameTag, { icon: LucideIcon; cls: string }> = {
  HOT: { icon: Flame, cls: "bg-amber-100 text-orange-600 ring-amber-200" },
  NEW: { icon: Sparkles, cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  TOP: { icon: Trophy, cls: "bg-sky-50 text-sky-700 ring-sky-200" },
  JACKPOT: { icon: Crown, cls: "bg-yellow-50 text-yellow-700 ring-yellow-200" },
  EXCLUSIVE: { icon: Gem, cls: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200" },
};
/** A joined row of filter tabs (one pill with dividers); the picked one is filled. */
function FilterGroup({
  value,
  onChange,
  tabs,
}: {
  value: string;
  onChange: (id: string) => void;
  tabs: { id: string; label: string; count: number; icon?: LucideIcon }[];
}) {
  return (
    <div role="group" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:flex-none sm:flex-nowrap sm:gap-0 sm:rounded-full sm:border sm:border-slate-300 sm:bg-white sm:shadow-sm">
      {tabs.map((t, i) => {
        const active = t.id === value;
        // a divider before this tab unless it or the one before is the filled one
        const divider = i > 0 && !active && tabs[i - 1].id !== value;
        return (
          <button
            key={t.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(t.id)}
            className={`relative flex h-8 flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[13px] font-bold transition sm:h-9 min-[1500px]:gap-1.5 min-[1500px]:px-3 ${
              active ? "sm:-my-px sm:h-[38px] bg-gradient-to-r from-sky-400 via-sky-500 to-indigo-600 text-white shadow-md shadow-indigo-500/30" : "border border-slate-300 text-slate-800 hover:bg-sky-50 sm:border-0"
            } ${divider ? "sm:before:absolute sm:before:inset-y-2 sm:before:left-0 sm:before:w-px sm:before:bg-slate-300" : ""}`}
          >
            {t.icon && <t.icon size={14} strokeWidth={2.2} />}
            {t.label}
            <span
              className={`min-w-[20px] rounded-full px-1.5 text-center text-[11px] font-bold leading-[18px] tabular-nums ${
                active ? "bg-white/25 text-white" : "bg-slate-100 text-slate-500"
              }`}
            >
              {t.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const BADGE_OPTIONS = [{ id: "none", label: "No badge" }, ...GAME_TAGS.map((t) => ({ id: t.id as string, label: t.label }))];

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

  // ---- filters (this page only; nothing is saved) ----
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [badge, setBadge] = useState("all");
  const [state, setState] = useState<"all" | "shown" | "hidden">("all");
  // Super Admin: only the games hidden for some vendors (the "Hidden for some vendors" total)
  const [partlyOnly, setPartlyOnly] = useState(false);
  const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
  const categoryOptions = useMemo(
    () => [{ id: "all", label: "All categories" }, ...[...new Set((games ?? []).map((g) => g.game.category))].map((id) => ({ id, label: categoryLabel(id) }))],
    [games]
  );
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (games ?? []).filter(
      (g) =>
        (!q || g.game.name.toLowerCase().includes(q) || g.game.slug.includes(q)) &&
        (category === "all" || g.game.category === category) &&
        (badge === "all" || (badge === "none" ? !g.tag : g.tag === badge)) &&
        (state === "all" || (state === "shown") === g.visible) &&
        (!partlyOnly || hiddenFor(g.game.slug).length > 0)
    );
    // hiddenFor reads `visibility`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [games, search, category, badge, state, partlyOnly, visibility]);
  const filtersOn = search !== "" || category !== "all" || badge !== "all" || state !== "all" || partlyOnly;

  const total = games?.length ?? 0;
  // each total is also a quick filter (click an active one again = all games)
  const pickState = (next: "all" | "shown" | "hidden") => {
    setState(state === next && !partlyOnly ? "all" : next);
    setPartlyOnly(false);
  };
  const totals = [
    { icon: Gamepad2, value: total, label: "Total games", short: "Total", tile: "bg-sky-50 text-slate-700", active: state === "all" && !partlyOnly, pick: () => pickState("all") },
    { icon: Eye, value: shownCount, label: "Shown", short: "Shown", tile: "bg-cyan-50 text-cyan-600", active: state === "shown" && !partlyOnly, pick: () => pickState("shown") },
    { icon: EyeOff, value: total - shownCount, label: "Hidden", short: "Hidden", tile: "bg-slate-100 text-slate-600", active: state === "hidden" && !partlyOnly, pick: () => pickState("hidden") },
    // Super Admin: only when some game is hidden for chosen vendors
    ...(isAdmin && (partlyHiddenCount > 0 || partlyOnly)
      ? [
          {
            icon: Users,
            value: partlyHiddenCount,
            label: "Hidden for some vendors",
            short: "Some vendors",
            tile: "bg-amber-50 text-amber-600",
            active: partlyOnly,
            pick: () => {
              setPartlyOnly(!partlyOnly);
              setState("all");
            },
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      {error && <div className="rounded-lg bg-rose-50 px-4 py-2 text-sm text-rose-700">{error}</div>}
      {isAdmin && visibilityError && (
        <div className="rounded-lg bg-rose-50 px-4 py-2 text-sm text-rose-700">Couldn't load the vendors — reload the page to choose vendors.</div>
      )}

      {/* the search (left) and the totals (right) — each total is also a quick filter */}
      <section className={`flex flex-col gap-3 p-3 sm:p-4 lg:flex-row lg:items-center lg:gap-4 ${CARD}`}>
        <SuggestSearch
          value={search}
          onChange={setSearch}
          options={(games ?? []).map((g) => ({ id: g.game.slug, label: g.game.name, sub: categoryLabel(g.game.category) }))}
          placeholder="Search games..."
          ariaLabel="Search games"
          noun="games"
          className="w-full lg:max-w-[420px] lg:flex-1"
        />
        <div className={`grid gap-2 sm:flex sm:items-center lg:ml-auto ${totals.length === 4 ? "grid-cols-2" : "grid-cols-3"}`}>
          {totals.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={s.pick}
              disabled={!games}
              aria-pressed={s.active}
              title={`Show: ${s.label.toLowerCase()}`}
              className={`group flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 text-left sm:justify-start sm:gap-2 shadow-sm transition sm:flex-1 sm:px-2.5 lg:flex-none ${
                s.active ? "border-sky-400 bg-sky-50 ring-2 ring-sky-400/30" : "border-slate-300/80 bg-white hover:border-slate-400 hover:bg-slate-50"
              }`}
            >
              <span className={`hidden h-7 w-7 flex-shrink-0 items-center justify-center rounded-md transition sm:flex group-hover:scale-105 ${s.tile}`}>
                <s.icon size={16} strokeWidth={2} />
              </span>
              {games ? <span className="text-lg font-extrabold leading-none tabular-nums text-slate-900">{s.value}</span> : <Skel className="w-6 text-lg" />}
              <span className={`min-w-0 truncate whitespace-nowrap text-sm ${s.active ? "font-semibold text-sky-700" : "text-slate-600"}`}>
                <span className="sm:hidden">{s.short}</span>
                <span className="hidden sm:inline">{s.label}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* the filters as tabs: category · badge — one row; wraps onto more rows on narrow screens (never a scrollbar) */}
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-300/70 bg-white p-2 shadow-[0_6px_20px_rgba(15,23,42,0.08)] lg:flex-nowrap lg:rounded-full lg:px-2.5">
        <div role="toolbar" aria-label="Filters" className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <div className="flex w-full items-start gap-2 sm:w-auto sm:items-center">
          <span className="flex h-8 flex-shrink-0 items-center gap-1.5 pl-1.5 text-sm font-bold text-slate-800 sm:h-auto" title="Category">
            <Layers size={17} aria-hidden />
            <span className="hidden min-[1400px]:inline">Category</span>
          </span>
          <FilterGroup
            value={category}
            onChange={setCategory}
            tabs={categoryOptions.map((c) => ({
              id: c.id,
              label: c.label,
              count: c.id === "all" ? total : (games ?? []).filter((g) => g.game.category === c.id).length,
            }))}
          />
          </div>
          <span aria-hidden className="hidden h-7 w-px flex-shrink-0 bg-slate-300 lg:block" />
          <div className="flex w-full items-start gap-2 sm:w-auto sm:items-center">
          <span className="flex h-8 flex-shrink-0 items-center gap-1.5 pl-1.5 text-sm font-bold text-slate-800 sm:h-auto sm:pl-0" title="Badge">
            <Tag size={16} aria-hidden />
            <span className="hidden min-[1400px]:inline">Badge</span>
          </span>
          <FilterGroup
            value={badge}
            onChange={setBadge}
            tabs={[{ id: "all", label: "All badges" }, ...BADGE_OPTIONS]
              .map((t) => ({
                id: t.id,
                label: t.label,
                icon: t.id !== "all" && t.id !== "none" ? BADGE_CHIP[t.id as GameTag].icon : undefined,
                count: t.id === "all" ? total : (games ?? []).filter((g) => (t.id === "none" ? !g.tag : g.tag === t.id)).length,
              }))
              // badges no game has are left out (unless picked)
              .filter((t) => t.id === "all" || t.id === "none" || t.count > 0 || t.id === badge)}
          />
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setSearch("");
            setCategory("all");
            setBadge("all");
            setState("all");
            setPartlyOnly(false);
          }}
          disabled={!filtersOn}
          title="Reset filters"
          className="flex h-9 w-full flex-shrink-0 items-center sm:ml-auto sm:w-auto justify-center gap-1.5 whitespace-nowrap rounded-full border border-slate-300 bg-white px-3 text-[13px] font-bold text-slate-800 transition hover:border-sky-400 hover:bg-sky-50 disabled:text-slate-400 disabled:hover:border-slate-300 disabled:hover:bg-white"
        >
          <RotateCw size={15} strokeWidth={2.2} className={filtersOn ? "text-sky-500" : ""} />
          <span>Reset filters</span>
        </button>
      </section>

      {/* the games */}
      {!games && !error && (
        <div aria-hidden className="grid grid-cols-1 gap-3 md:grid-cols-2 min-[1340px]:grid-cols-3">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className={`border-l-4 border-l-slate-200 px-3 py-2.5 ${CARD}`}>
              <div className="flex items-center gap-3">
                <span className="h-16 w-16 flex-shrink-0 animate-pulse rounded-lg bg-slate-200" />
                <span className="min-w-0 flex-1 space-y-1">
                  <Skel className={`block text-lg ${i % 2 ? "w-28" : "w-36"}`} />
                  <Skel className="block w-14 text-sm" />
                  <span className="block h-7 w-40 animate-pulse rounded-lg bg-slate-100" />
                </span>
                <span className="h-6 w-11 self-start animate-pulse rounded-full bg-slate-200" />
              </div>
              <div className="mt-2.5 flex justify-between border-t border-slate-100 pt-2">
                <Skel className="w-32 text-sm" />
                <span className="h-8 w-36 animate-pulse rounded-lg bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      )}
      {games && list.length === 0 && (
        <div className={`flex flex-col items-center gap-1.5 px-3 py-10 text-center ${CARD}`}>
          <Gamepad2 className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
          <p className="text-lg font-bold text-slate-900">No games match</p>
          <p className="text-sm text-slate-500">Change the search or filters to see more.</p>
        </div>
      )}
      {games && list.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 min-[1340px]:grid-cols-3">
          {list.map(({ game, visible, tag, enabled }) => {
            const busy = savingSlug === game.slug;
            const image = GAME_THUMBNAILS[game.slug] ?? game.thumbnailUrl;
            const chip = tag ? BADGE_CHIP[tag] : null;
            const hidden = hiddenFor(game.slug);
            const hiddenNames = hidden.map((id) => {
              const v = vendorById.get(id)!;
              return v.fullName || v.username;
            });
            return (
              <div
                key={game.slug}
                className={`flex flex-col border-l-4 px-3 py-2.5 transition-colors ${CARD} ${visible ? "border-l-cyan-500" : "border-l-rose-400 bg-rose-50/40"}`}
              >
                <div className="flex items-center gap-3">
                  {image ? (
                    <img src={image} alt="" className={`h-16 w-16 flex-shrink-0 rounded-lg bg-slate-800 object-cover shadow-sm ring-1 ring-slate-200 ${visible ? "" : "opacity-50 grayscale"}`} />
                  ) : (
                    <span
                      className={`flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-2xl shadow-sm ${
                        game.thumbnailGradient ?? "from-slate-600 to-slate-800"
                      } ${visible ? "" : "opacity-50 grayscale"}`}
                    >
                      {game.icon}
                    </span>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="truncate text-base font-bold leading-tight text-slate-900">{game.name}</div>
                    <div className="truncate text-sm leading-tight text-slate-500">
                      {categoryLabel(game.category)}
                      {game.status === "coming-soon" && " · Coming soon"}
                      {!enabled && <span className="font-semibold text-rose-500"> · Off site-wide</span>}
                    </div>
                    <div className="mt-1 flex min-w-0 items-center gap-1.5">
                      <Tag size={15} className="flex-shrink-0 text-slate-500" aria-hidden />
                      <span className="text-sm text-slate-600">Badge:</span>
                      <LabelSelect
                        label={`Badge for ${game.name}`}
                        labelShown="never"
                        value={tag ?? "none"}
                        disabled={busy}
                        options={BADGE_OPTIONS}
                        onChange={(v) => void save(game.slug, visible, v === "none" ? null : (v as GameTag))}
                        className="w-[118px] flex-shrink-0 [&>button]:h-7 [&>button]:px-2 [&>button]:text-[13px]"
                      />
                      {chip && tag && (
                        <span className={`hidden flex-shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold ring-1 min-[440px]:inline-flex md:hidden lg:inline-flex min-[1340px]:hidden min-[1560px]:inline-flex ${chip.cls}`}>
                          <chip.icon size={12} />
                          {GAME_TAGS.find((t) => t.id === tag)?.label}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-shrink-0 flex-col items-center gap-1 self-start pt-0.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={visible}
                      aria-label={`Show ${game.name} on home page`}
                      onClick={() => void save(game.slug, !visible, tag)}
                      disabled={busy}
                      className={`relative h-6 w-11 rounded-full shadow-inner transition-colors disabled:cursor-wait ${visible ? "bg-emerald-500" : "bg-slate-300"} ${busy ? "opacity-60" : ""}`}
                    >
                      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${visible ? "left-[22px]" : "left-0.5"}`} />
                    </button>
                    <span className={`text-[13px] font-semibold ${busy ? "text-slate-400" : visible ? "text-emerald-600" : "text-rose-500"}`}>
                      {busy ? "Saving…" : visible ? "Shown" : "Hidden"}
                    </span>
                  </div>
                </div>

                {/* Super Admin: the Vendors this game is hidden for, and "Choose vendors" */}
                {isAdmin && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2">
                    {hidden.length > 0 ? (
                      <div className="min-w-0" title={hiddenNames.join(", ")}>
                        <div className="flex items-center gap-2 text-[13px] font-semibold text-amber-700">
                          <span className="inline-block h-2 w-2 flex-shrink-0 rounded-full bg-amber-500" />
                          Hidden for {hidden.length} vendor{hidden.length === 1 ? "" : "s"}
                        </div>
                        <div className="truncate pl-4 text-xs leading-tight text-slate-500">
                          {hiddenNames.slice(0, 3).join(", ")}
                          {hiddenNames.length > 3 && ` +${hiddenNames.length - 3} more`}
                        </div>
                      </div>
                    ) : (
                      <div className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-emerald-700">
                        <span className="inline-block h-2 w-2 flex-shrink-0 rounded-full bg-emerald-500" />
                        <span className="truncate">All vendors can see it</span>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setPicking({ slug: game.slug, name: game.name, image })}
                      disabled={!visibility}
                      className="flex h-8 flex-shrink-0 items-center gap-1.5 rounded-lg border border-cyan-700/70 bg-white px-2.5 text-[13px] font-semibold text-slate-800 transition hover:bg-cyan-50 disabled:opacity-50"
                    >
                      <Users size={15} />
                      Choose vendors
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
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
