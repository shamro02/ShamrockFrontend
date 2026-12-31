import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Gamepad2, ImagePlus, Plus, Power, RotateCcw, Sparkles, Trash2, X, type LucideIcon } from "lucide-react";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, LabelSelect, Skel, SuggestSearch } from "./tableUi";
import { CATEGORIES, gameRegistry } from "../games/registry";
import { GAME_THUMBNAILS } from "../games/thumbnails";
import {
  comingSoonImageUrl,
  createComingSoonRequest,
  deleteComingSoonRequest,
  fetchLobby,
  updateGameEnabledRequest,
  type ComingSoonCard,
} from "../api/lobbyApi";
import { makeComingSoonCard } from "./comingSoonCard";

interface Row {
  slug: string;
  name: string;
  category: string;
  comingSoon: boolean;
  gradient?: string;
  icon?: string;
  image?: string;
  /** A "Coming soon" card added on this page (can be deleted). */
  added: boolean;
}

/** The built-in games (the registry's lobby cards). */
const BUILT_IN: Row[] = gameRegistry.map((g) => ({
  slug: g.slug,
  name: g.name,
  category: g.category,
  comingSoon: g.status === "coming-soon",
  gradient: g.thumbnailGradient,
  icon: g.icon,
  image: GAME_THUMBNAILS[g.slug],
  added: false,
}));

const addedRow = (c: ComingSoonCard): Row => ({
  slug: c.slug,
  name: c.name,
  category: c.category,
  comingSoon: true,
  image: comingSoonImageUrl(c),
  added: true,
});

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

/**
 * Super Admin only: switches each game on or off for the whole site. A game switched off has no
 * lobby card for anyone, can't be opened by its address or played (the server refuses it), and isn't
 * listed in the Vendors' game lists. Switching it back on restores the Lobby Games setting and every
 * Vendor's own choice for it.
 *
 * Also adds "Coming soon" cards (a name and a picture, made into the tall card here) and deletes them:
 * a deleted card is gone from every page.
 */
export function AdminGamesOnOffPage() {
  const [off, setOff] = useState<Set<string> | null>(null);
  const [cards, setCards] = useState<ComingSoonCard[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [savingSlug, setSavingSlug] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<Row | null>(null);

  useEffect(() => {
    fetchLobby()
      .then(({ games, comingSoon }) => {
        setOff(new Set(games.filter((o) => o.enabled === false).map((o) => o.slug)));
        setCards(comingSoon);
      })
      .catch(() => setError("Couldn't load the games."));
  }, []);

  const all = useMemo(() => [...BUILT_IN, ...cards.map(addedRow)], [cards]);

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

  const [category, setCategory] = useState("all");
  const [state, setState] = useState<"all" | "on" | "off">("all");
  const categoryLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;
  const categoryOptions = useMemo(
    () => [{ id: "all", label: "All categories" }, ...[...new Set(all.map((g) => g.category))].map((id) => ({ id, label: categoryLabel(id) }))],
    [all]
  );

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter(
      (g) =>
        (!q || g.name.toLowerCase().includes(q) || g.slug.includes(q)) &&
        (category === "all" || g.category === category) &&
        (state === "all" || (state === "on") === !off?.has(g.slug))
    );
  }, [search, all, category, state, off]);
  const onCount = off ? all.filter((g) => !off.has(g.slug)).length : 0;
  const filtersOn = search !== "" || category !== "all" || state !== "all";

  return (
    <div className="space-y-3">
      {error && <div className="rounded-lg bg-rose-50 px-4 py-2 text-sm text-rose-700">{error}</div>}

      {/* the totals */}
      <section className={`grid grid-cols-3 items-center gap-x-3 gap-y-3 px-3 py-3 sm:flex sm:gap-x-6 sm:px-6 ${CARD}`}>
        {[
          { icon: Gamepad2, value: all.length, label: "Total games", cls: "text-slate-700" },
          { icon: Power, value: onCount, label: "Enabled", cls: "text-emerald-600" },
          { icon: Power, value: all.length - onCount, label: "Disabled", cls: all.length - onCount > 0 ? "text-rose-500" : "text-slate-500" },
        ].map((s, i) => (
          <div key={s.label} className={`flex min-w-0 flex-col items-center gap-1 text-center sm:min-w-[120px] sm:flex-row sm:gap-3 sm:text-left ${i > 0 ? "sm:border-l sm:border-slate-200 sm:pl-6" : ""}`}>
            <s.icon strokeWidth={1.8} className={`h-7 w-7 flex-shrink-0 sm:h-[34px] sm:w-[34px] ${s.cls}`} />
            <div className="leading-tight">
              {off ? <p className="text-2xl font-extrabold tabular-nums text-slate-900">{s.value}</p> : <Skel className="w-10 text-2xl" />}
              <p className="text-sm text-slate-600">{s.label}</p>
            </div>
          </div>
        ))}
        <span className="col-span-3 flex w-fit items-center justify-self-center gap-2 rounded-full bg-emerald-50 sm:ml-auto px-3 py-1 text-sm font-semibold text-emerald-700 ring-1 ring-emerald-200">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </span>
          Live changes
        </span>
      </section>

      {/* the filters */}
      <section className={`grid grid-cols-2 gap-2 p-3 md:grid-cols-4 xl:flex xl:items-center ${CARD}`}>
        <SuggestSearch
          value={search}
          onChange={setSearch}
          options={all.map((g) => ({ id: g.slug, label: g.name, sub: categoryLabel(g.category) }))}
          placeholder="Search games"
          ariaLabel="Search games"
          noun="games"
          className="col-span-2 xl:min-w-0 xl:flex-1"
        />
        <LabelSelect label="Category" labelShown="never" value={category} options={categoryOptions} onChange={setCategory} className="col-span-2 xl:w-[190px] xl:flex-none" />
        <div role="tablist" aria-label="Show" className="col-span-2 flex h-10 items-center gap-1 rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm xl:w-[210px] xl:flex-none">
          {(["all", "on", "off"] as const).map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={state === s}
              onClick={() => setState(s)}
              className={`h-full flex-1 rounded-md text-sm font-semibold transition ${
                state === s ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {s === "all" ? "All" : s === "on" ? "On" : "Off"}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            setSearch("");
            setCategory("all");
            setState("all");
          }}
          disabled={!filtersOn}
          className="col-span-2 flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-semibold text-sky-700 hover:bg-sky-50 disabled:text-slate-400 disabled:hover:bg-transparent xl:flex-none xl:rounded-none xl:border-l xl:border-slate-200 xl:pl-4"
        >
          <RotateCcw size={17} />
          Reset filters
        </button>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="col-span-2 flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-4 text-sm font-semibold text-white shadow-sm hover:brightness-110 xl:flex-none"
        >
          <Plus size={18} />
          <span className="truncate">Add coming soon card</span>
        </button>
      </section>

      {/* the games */}
      {!off && !error && (
        <div aria-hidden className="grid grid-cols-1 gap-3 md:grid-cols-2 min-[1340px]:grid-cols-3">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className={`flex items-center gap-3 border-l-4 border-l-slate-200 p-3 ${CARD}`}>
              <span className="h-14 w-14 flex-shrink-0 animate-pulse rounded-lg bg-slate-200" />
              <span className="min-w-0 flex-1">
                <Skel className={`block text-base ${i % 2 ? "w-28" : "w-36"}`} />
                <Skel className="block w-14 text-sm" />
              </span>
              <span className="h-7 w-[52px] animate-pulse rounded-full bg-slate-200" />
              <Skel className="w-16 text-sm" />
            </div>
          ))}
        </div>
      )}
      {off && shown.length === 0 && (
        <div className={`flex flex-col items-center gap-1.5 px-3 py-10 text-center ${CARD}`}>
          <Gamepad2 className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
          <p className="text-lg font-bold text-slate-900">No games match</p>
          <p className="text-sm text-slate-500">Change the search or filters to see more.</p>
        </div>
      )}
      {off && shown.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 min-[1340px]:grid-cols-3">
          {shown.map((game) => {
            const on = !off.has(game.slug);
            const busy = savingSlug === game.slug;
            return (
              <div
                key={game.slug}
                className={`flex items-center gap-3 border-l-4 p-3 transition-colors ${CARD} ${on ? "border-l-emerald-500" : "border-l-rose-400 bg-rose-50/40"}`}
              >
                {game.image ? (
                  <img
                    src={game.image}
                    alt=""
                    className={`h-14 w-14 flex-shrink-0 rounded-lg bg-slate-800 object-cover shadow-sm ${on ? "" : "opacity-50 grayscale"}`}
                  />
                ) : (
                  <span
                    className={`flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-2xl shadow-sm ${
                      game.gradient ?? "from-slate-600 to-slate-800"
                    } ${on ? "" : "opacity-50 grayscale"}`}
                  >
                    {game.icon ?? "🎮"}
                  </span>
                )}

                <div className="min-w-0 flex-1">
                  <div className="truncate text-base font-bold text-slate-900">{game.name}</div>
                  <div className="truncate text-sm text-slate-500">
                    {categoryLabel(game.category)}
                    {game.comingSoon && " · Coming soon"}
                  </div>
                  {game.added && (
                    <button
                      type="button"
                      onClick={() => setDeleting(game)}
                      className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-500"
                    >
                      <Trash2 size={12} />
                      Delete
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`${game.name} ${on ? "on" : "off"}`}
                  onClick={() => void toggle(game.slug)}
                  disabled={savingSlug !== null}
                  className={`relative h-7 w-[52px] flex-shrink-0 rounded-full shadow-inner transition-colors disabled:cursor-wait ${
                    on ? "bg-gradient-to-r from-emerald-500 to-teal-500" : "bg-slate-300"
                  } ${busy ? "opacity-60" : ""}`}
                >
                  <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? "left-[26px]" : "left-0.5"}`} />
                </button>
                <span className={`w-[62px] flex-shrink-0 text-sm font-semibold ${busy ? "text-slate-400" : on ? "text-emerald-600" : "text-rose-500"}`}>
                  {busy ? "Saving…" : on ? "Enabled" : "Disabled"}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {adding && (
        <AddComingSoonModal
          onClose={() => setAdding(false)}
          onAdded={(card) => {
            setCards((list) => [...list, card]);
            setAdding(false);
          }}
        />
      )}
      {deleting && (
        <DeleteComingSoonModal
          row={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setCards((list) => list.filter((c) => c.slug !== deleting.slug));
            setDeleting(null);
          }}
        />
      )}
    </div>
  );
}

const CATEGORY_CHOICES: { id: ComingSoonCard["category"]; label: string }[] = [
  { id: "slots", label: "Slots" },
  { id: "fishing", label: "Fishing" },
  { id: "keno", label: "Keno" },
];

function ModalFrame({
  title,
  icon: Icon,
  danger = false,
  onClose,
  busy,
  children,
}: {
  title: string;
  icon: LucideIcon;
  danger?: boolean;
  onClose: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[calc(100vh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className={`flex items-center gap-3 px-4 py-3 sm:px-5 ${GRAY_HEAD}`}>
          <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg ${danger ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-300/30" : GRAY_ICON}`}>
            <Icon size={18} />
          </span>
          <h2 className="min-w-0 flex-1 truncate text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Name + category + picture → the picture is made into the tall "Coming soon" card here and uploaded. */
function AddComingSoonModal({ onClose, onAdded }: { onClose: () => void; onAdded: (card: ComingSoonCard) => void }) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<ComingSoonCard["category"]>("slots");
  const [card, setCard] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("Pick a picture (PNG, JPG or WebP).");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError("That picture is too big (15 MB at most).");
      return;
    }
    setMaking(true);
    try {
      const made = await makeComingSoonCard(file);
      setCard(made);
      setPreview(URL.createObjectURL(made));
      // the picture's file name as the game name when none is typed yet
      if (!name.trim()) setName(file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim().slice(0, 40));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't make the card from that picture.");
    } finally {
      setMaking(false);
    }
  }

  async function save() {
    if (saving) return;
    if (!name.trim()) return setError("Give the game a name.");
    if (!card) return setError("Pick a picture.");
    setSaving(true);
    setError(null);
    try {
      onAdded(await createComingSoonRequest(name.trim(), category, card));
    } catch (err) {
      setError(apiError(err, "Couldn't add the card — please try again."));
      setSaving(false);
    }
  }

  return (
    <ModalFrame title="Add coming soon card" icon={Sparkles} onClose={onClose} busy={saving}>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <div className="flex gap-4">
          <label
            className={`flex h-[186px] w-[95px] flex-shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border-2 border-dashed transition ${
              preview ? "border-transparent shadow-md" : "border-sky-300 bg-sky-50/60 hover:border-sky-500 hover:bg-sky-50"
            }`}
            title="Pick a picture"
          >
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
            {preview ? (
              <img src={preview} alt="Card preview" className="h-full w-full object-cover" />
            ) : (
              <span className="flex flex-col items-center gap-1.5 px-2 text-center text-xs">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm">
                  <ImagePlus size={19} />
                </span>
                <span className="font-semibold text-sky-700">
                {making ? "Making…" : "Pick picture"}</span>
              </span>
            )}
          </label>
          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <label htmlFor="cs-name" className="mb-1 block text-sm font-semibold text-slate-800">
                Game name <span className="text-rose-500">*</span>
              </label>
              <input
                id="cs-name"
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Crab Avengers"
                className={`w-full px-3 ${CONTROL} placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20`}
              />
            </div>
            <div>
              <p className="mb-1 text-sm font-semibold text-slate-800">Category</p>
              <LabelSelect label="Category" labelShown="never" value={category} options={CATEGORY_CHOICES} onChange={setCategory} className="w-full" />
            </div>
            <p className="rounded-lg bg-sky-50 px-3 py-2 text-xs leading-relaxed text-slate-600 ring-1 ring-sky-100">
              Any picture works (a wide game banner looks best). It's placed across the middle of a tall card, with a blurred copy filling the
              top and bottom — like the other coming soon cards. {preview && "Click the card to pick another picture."}
            </p>
          </div>
        </div>
        {error && <div className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-3 sm:px-5">
        <button type="button" onClick={onClose} disabled={saving} className={`px-4 font-semibold text-slate-700 hover:bg-slate-50 ${CONTROL}`}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || making || !card || !name.trim()}
          className="flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus size={17} />
          {saving ? "Adding…" : "Add card"}
        </button>
      </div>
    </ModalFrame>
  );
}

function DeleteComingSoonModal({ row, onClose, onDeleted }: { row: Row; onClose: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteComingSoonRequest(row.slug);
      onDeleted();
    } catch (err) {
      setError(apiError(err, "Couldn't delete the card — please try again."));
      setBusy(false);
    }
  }

  return (
    <ModalFrame title="Delete coming soon card" icon={Trash2} danger onClose={onClose} busy={busy}>
      <div className="flex gap-4 px-5 py-4">
        {row.image && <img src={row.image} alt="" className="h-[124px] w-[63px] flex-shrink-0 rounded-lg object-cover" />}
        <div className="text-sm text-slate-600">
          <p>
            Delete <b className="text-slate-800">{row.name}</b>?
          </p>
          <p className="mt-2">It's removed from every lobby and from the dashboard straight away. This can't be undone — to bring it back, add it again.</p>
          {error && <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-rose-700">{error}</div>}
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-4 py-3 sm:px-5">
        <button type="button" onClick={onClose} disabled={busy} className={`px-4 font-semibold text-slate-700 hover:bg-slate-50 ${CONTROL}`}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          disabled={busy}
          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-gradient-to-r from-rose-500 to-red-600 px-5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
        >
          <Trash2 size={15} />
          {busy ? "Deleting…" : "Delete"}
        </button>
      </div>
    </ModalFrame>
  );
}
