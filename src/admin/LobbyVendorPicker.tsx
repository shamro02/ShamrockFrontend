import { useEffect, useMemo, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { setGameHiddenForRequest, type LobbyVendor } from "../api/lobbyApi";

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

const vendorName = (v: LobbyVendor) => v.fullName || v.username;

/**
 * Lobby Games → "Choose vendors" (Super Admin): tick the Vendors whose players should not see this game.
 * Saving hides it for exactly the ticked ones and shows it again for every other Vendor (each Vendor's
 * own game list — the same list Vendors → Games edits).
 */
export function LobbyVendorPicker({
  game,
  vendors,
  hiddenFor,
  onClose,
  onSaved,
}: {
  game: { slug: string; name: string; image?: string };
  vendors: LobbyVendor[];
  /** the Vendors it's hidden for now */
  hiddenFor: string[];
  onClose: () => void;
  /** after saving: the Vendors it's hidden for now */
  onSaved: (vendorIds: string[]) => void;
}) {
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(hiddenFor));
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Esc closes (unless saving)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saving, onClose]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter((v) => v.username.toLowerCase().includes(q) || (v.fullName ?? "").toLowerCase().includes(q));
  }, [vendors, search]);

  const toggle = (id: string) =>
    setTicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // "All vendors" / "Clear all" act on the vendors in view (all of them when not searching)
  const tickAll = () => setTicked((s) => new Set([...s, ...shown.map((v) => v.id)]));
  const clearAll = () =>
    setTicked((s) => {
      const next = new Set(s);
      for (const v of shown) next.delete(v.id);
      return next;
    });

  const changed = ticked.size !== hiddenFor.length || hiddenFor.some((id) => !ticked.has(id));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      onSaved(await setGameHiddenForRequest(game.slug, [...ticked]));
      onClose();
    } catch (err) {
      setError(apiError(err, "Couldn't save — please try again."));
      setSaving(false);
    }
  }

  const count = ticked.size;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" className="flex max-h-[calc(100vh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start gap-3 border-b border-slate-200 px-5 py-4">
          {game.image && <img src={game.image} alt="" className="h-12 w-12 flex-shrink-0 rounded-lg bg-slate-800 object-cover" />}
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-slate-800">Hide “{game.name}” for vendors</h2>
            <p className="text-sm text-slate-500">
              Tick the vendors whose players should <b className="text-slate-700">not</b> see this game. Players of every other vendor still see it.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 py-4">
          {vendors.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">There are no vendors yet.</p>
          ) : (
            <>
              <label className="relative block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search vendor by name or username"
                  className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className={`font-semibold ${count ? "text-amber-700" : "text-emerald-700"}`}>
                  {count === 0 ? "No vendors ticked — every vendor can see it" : `${count} vendor${count === 1 ? "" : "s"} ticked — game hidden for them`}
                </span>
                <span className="flex gap-2">
                  <button type="button" onClick={tickAll} disabled={saving || shown.length === 0} className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                    All vendors
                  </button>
                  <button type="button" onClick={clearAll} disabled={saving || shown.length === 0} className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                    Clear all
                  </button>
                </span>
              </div>

              <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
                {shown.length === 0 ? (
                  <p className="px-3 py-6 text-center text-sm text-slate-500">No vendor matches “{search.trim()}”.</p>
                ) : (
                  shown.map((v) => {
                    const on = ticked.has(v.id);
                    return (
                      <label key={v.id} className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors ${on ? "bg-amber-50 hover:bg-amber-100/70" : "hover:bg-slate-50"}`}>
                        <input type="checkbox" checked={on} onChange={() => toggle(v.id)} disabled={saving} className="peer sr-only" />
                        <span
                          aria-hidden
                          className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500/40 ${
                            on ? "border-amber-500 bg-amber-500 text-white" : "border-slate-300 bg-white"
                          }`}
                        >
                          {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                        </span>
                        <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-slate-200 text-sm font-bold uppercase text-slate-600">
                          {vendorName(v).charAt(0)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-800">
                            {vendorName(v)}
                            {v.disabled && <span className="ml-1.5 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">Login off</span>}
                          </span>
                          <span className="block truncate text-xs text-slate-500">@{v.username}</span>
                        </span>
                        <span className={`text-xs font-semibold ${on ? "text-amber-700" : "text-emerald-700"}`}>{on ? "Hidden" : "Can see"}</span>
                      </label>
                    );
                  })
                )}
              </div>
            </>
          )}
          {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || !changed}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
