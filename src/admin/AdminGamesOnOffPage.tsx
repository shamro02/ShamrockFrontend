import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ImagePlus, Plus, Trash2, X } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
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

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? all.filter((g) => g.name.toLowerCase().includes(q) || g.slug.includes(q)) : all;
  }, [search, all]);
  const onCount = off ? all.filter((g) => !off.has(g.slug)).length : 0;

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
              <b className="text-slate-700">{onCount}</b> of {all.length} games on
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search games"
                aria-label="Search games"
                className="w-56 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
              />
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-500"
              >
                <Plus size={16} />
                Add coming soon card
              </button>
            </div>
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
                  {game.image ? (
                    <img
                      src={game.image}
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
                    {game.added && (
                      <button
                        type="button"
                        onClick={() => setDeleting(game)}
                        className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-500"
                      >
                        <Trash2 size={12} />
                        Delete
                      </button>
                    )}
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

function ModalFrame({ title, onClose, busy, children }: { title: string; onClose: () => void; busy: boolean; children: ReactNode }) {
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
      <div role="dialog" aria-modal="true" className="flex max-h-[calc(100vh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-lg font-bold text-slate-800">{title}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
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
    <ModalFrame title="Add coming soon card" onClose={onClose} busy={saving}>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <div className="flex gap-4">
          <label
            className={`flex h-[186px] w-[95px] flex-shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border-2 border-dashed ${
              preview ? "border-transparent" : "border-slate-300 hover:border-indigo-400"
            } bg-slate-50`}
            title="Pick a picture"
          >
            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
            {preview ? (
              <img src={preview} alt="Card preview" className="h-full w-full object-cover" />
            ) : (
              <span className="flex flex-col items-center gap-1 px-2 text-center text-[11px] text-slate-500">
                <ImagePlus size={22} className="text-slate-400" />
                {making ? "Making…" : "Pick picture"}
              </span>
            )}
          </label>
          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <label htmlFor="cs-name" className="mb-1 block text-xs font-medium text-slate-600">
                Game name <span className="text-rose-500">*</span>
              </label>
              <input
                id="cs-name"
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Crab Avengers"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
              />
            </div>
            <div>
              <label htmlFor="cs-category" className="mb-1 block text-xs font-medium text-slate-600">
                Category
              </label>
              <select
                id="cs-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ComingSoonCard["category"])}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
              >
                {CATEGORY_CHOICES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">
              Any picture works (a wide game banner looks best). It's placed across the middle of a tall card, with a blurred copy filling the
              top and bottom — like the other coming soon cards. {preview && "Click the card to pick another picture."}
            </p>
          </div>
        </div>
        {error && <div className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
        <button type="button" onClick={onClose} disabled={saving} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || making || !card || !name.trim()}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
        >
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
    <ModalFrame title="Delete coming soon card" onClose={onClose} busy={busy}>
      <div className="flex gap-4 px-5 py-4">
        {row.image && <img src={row.image} alt="" className="h-[124px] w-[63px] flex-shrink-0 rounded-lg object-cover" />}
        <div className="text-sm text-slate-600">
          <p>
            Delete <b className="text-slate-800">{row.name}</b>?
          </p>
          <p className="mt-2">It's removed from every lobby and from the dashboard straight away. This can't be undone — to bring it back, add it again.</p>
          {error && <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-red-700">{error}</div>}
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
        <button type="button" onClick={onClose} disabled={busy} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void remove()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
        >
          <Trash2 size={15} />
          {busy ? "Deleting…" : "Delete"}
        </button>
      </div>
    </ModalFrame>
  );
}
