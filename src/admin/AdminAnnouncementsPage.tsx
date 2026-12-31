import { FormEvent, useEffect, useMemo, useState } from "react";
import Swal from "sweetalert2";
import { CalendarDays, Eye, Megaphone, PenLine, Pencil, RotateCcw, Search, Send, Trash2, X } from "lucide-react";
import { adminApi, DashboardAnnouncement } from "./adminApi";
import { formatFullDateTime } from "./format";
import { useDashboard } from "./dashboardContext";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, KpiCard, LabelSelect, Skel, periodDays } from "./tableUi";

/**
 * Dashboard → Announcements.
 *   - A Vendor: post messages for ITS OWN players (they appear in the home page's megaphone popup,
 *     with a red badge until read), and edit or delete them. Editing makes it unread again
 *     ("Updated"); deleting removes it from the players' popups at once.
 *   - The Super Admin: every Vendor's announcements, read-only (players are their Vendor's to manage).
 * The server enforces both (controllers/announcementsController.ts).
 */

const TITLE_MAX = 100;
const MESSAGE_MAX = 2000;

const swalStyle = {
  background: "#ffffff",
  color: "#1e293b",
  confirmButtonColor: "#6366f1",
  cancelButtonColor: "#94a3b8",
};

const errorText = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

const inputClass =
  "w-full rounded-lg border border-slate-300/80 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20";
const GRADIENT_BTN = "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm hover:brightness-110";

type SortKey = "newest" | "oldest" | "reads" | "title";
const SORTS: { id: SortKey; label: string }[] = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "reads", label: "Most read" },
  { id: "title", label: "Title A–Z" },
];

/** A message longer than this many characters (or lines) gets "Show more". */
const LONG = 260;

export function AdminAnnouncementsPage() {
  const { isVendor } = useDashboard();
  const [items, setItems] = useState<DashboardAnnouncement[] | null>(null);
  const [readOnly, setReadOnly] = useState(!isVendor);
  const [error, setError] = useState<string | null>(null);
  // the form: new announcement, or editing `editingId`
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  // the list's filters
  const [query, setQuery] = useState("");
  const [vendor, setVendor] = useState("all");
  const [sort, setSort] = useState<SortKey>("newest");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const load = () => {
    adminApi
      .listAnnouncements()
      .then((r) => {
        setItems(r.announcements);
        setReadOnly(r.readOnly);
        setError(null);
      })
      .catch((err) => setError(errorText(err, "Couldn't load the announcements.")));
  };
  useEffect(load, []);

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setMessage("");
  };

  const startEdit = (a: DashboardAnnouncement) => {
    setEditingId(a.id);
    setTitle(a.title);
    setMessage(a.message);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim() || saving) return;
    setSaving(true);
    try {
      if (editingId) {
        const saved = await adminApi.updateAnnouncement(editingId, title.trim(), message.trim());
        setItems((list) => (list ?? []).map((a) => (a.id === saved.id ? saved : a)));
        void Swal.fire({ toast: true, position: "top-end", icon: "success", title: "Announcement updated — players see it as new again", showConfirmButton: false, timer: 2200 });
      } else {
        const saved = await adminApi.createAnnouncement(title.trim(), message.trim());
        setItems((list) => [saved, ...(list ?? [])]);
        void Swal.fire({ toast: true, position: "top-end", icon: "success", title: "Announcement posted to your players", showConfirmButton: false, timer: 2200 });
      }
      resetForm();
    } catch (err) {
      void Swal.fire({ title: "Not saved", text: errorText(err, "Please try again."), icon: "error", ...swalStyle });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (a: DashboardAnnouncement) => {
    const ok = await Swal.fire({
      title: "Delete this announcement?",
      text: `"${a.title}" will disappear from your players' announcements right away.`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete",
      ...swalStyle,
      confirmButtonColor: "#dc2626",
    });
    if (!ok.isConfirmed) return;
    try {
      await adminApi.deleteAnnouncement(a.id);
      setItems((list) => (list ?? []).filter((x) => x.id !== a.id));
      if (editingId === a.id) resetForm();
    } catch (err) {
      void Swal.fire({ title: "Not deleted", text: errorText(err, "Please try again."), icon: "error", ...swalStyle });
    }
  };

  const all = useMemo(() => items ?? [], [items]);
  const vendorOptions = useMemo(() => {
    const names = [...new Set(all.map((a) => a.vendorUsername).filter((n): n is string => Boolean(n)))].sort((a, b) => a.localeCompare(b));
    return [{ id: "all", label: "All vendors" }, ...names.map((n) => ({ id: n, label: n }))];
  }, [all]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = all.filter(
      (a) => (!q || a.title.toLowerCase().includes(q) || a.message.toLowerCase().includes(q) || (a.vendorUsername ?? "").toLowerCase().includes(q)) && (vendor === "all" || a.vendorUsername === vendor)
    );
    const time = (a: DashboardAnnouncement) => new Date(a.createdAt).getTime();
    return [...list].sort((a, b) =>
      sort === "oldest" ? time(a) - time(b) : sort === "reads" ? b.readCount - a.readCount : sort === "title" ? a.title.localeCompare(b.title) : time(b) - time(a)
    );
  }, [all, query, vendor, sort]);

  // totals
  const weekFrom = new Date(`${periodDays("thisWeek").from}T00:00:00`).getTime();
  const totals = {
    count: all.length,
    reads: all.reduce((s, a) => s + a.readCount, 0),
    edited: all.filter((a) => a.editedAt).length,
    week: all.filter((a) => new Date(a.createdAt).getTime() >= weekFrom).length,
  };
  const filtersOn = query !== "" || vendor !== "all" || sort !== "newest";
  const toggleMore = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  /* ---------- the parts ---------- */

  const form = !readOnly && (
    <form onSubmit={submit} className={`${CARD} lg:sticky lg:top-3 ${editingId ? "ring-2 ring-indigo-200" : ""}`}>
      <div className={`flex items-center justify-between gap-3 rounded-t-xl px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
            {editingId ? <PenLine className="h-4 w-4 sm:h-[18px] sm:w-[18px]" /> : <Megaphone className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />}
          </span>
          <h2 className="truncate text-base font-bold text-white sm:text-lg">{editingId ? "Edit announcement" : "New announcement"}</h2>
        </div>
        {editingId && (
          <button type="button" onClick={resetForm} className="flex flex-shrink-0 items-center gap-1 text-sm font-semibold text-sky-300 hover:text-white">
            <X size={15} /> Cancel
          </button>
        )}
      </div>
      <p className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px]">
        {editingId ? "Saving makes it unread again: players see it as \u201cUpdated\u201d." : "Shows in the megaphone on your players' home page, with a red badge until read."}
      </p>
      <div className="space-y-3 px-3 py-3 sm:px-4">
        <label className="block">
          <span className="mb-1 flex items-baseline justify-between text-xs font-semibold text-slate-700 sm:text-[13px]">
            Title
            <span className={`text-[11px] font-medium tabular-nums ${title.length >= TITLE_MAX ? "text-rose-600" : "text-slate-400"}`}>
              {title.length}/{TITLE_MAX}
            </span>
          </span>
          <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, TITLE_MAX))} placeholder="e.g. Weekend bonus!" className={`${inputClass} h-10`} required />
        </label>
        <label className="block">
          <span className="mb-1 flex items-baseline justify-between text-xs font-semibold text-slate-700 sm:text-[13px]">
            Message
            <span className={`text-[11px] font-medium tabular-nums ${message.length >= MESSAGE_MAX ? "text-rose-600" : "text-slate-400"}`}>
              {message.length}/{MESSAGE_MAX}
            </span>
          </span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
            placeholder="What do you want your players to know?"
            rows={6}
            className={`${inputClass} min-h-[120px] resize-y`}
            required
          />
        </label>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          {editingId && (
            <button type="button" onClick={resetForm} className={`px-4 font-medium ${CONTROL}`}>
              Cancel edit
            </button>
          )}
          <button
            type="submit"
            disabled={saving || !title.trim() || !message.trim()}
            className={`flex h-10 items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold disabled:opacity-50 ${GRADIENT_BTN}`}
          >
            <Send size={16} />
            {saving ? "Saving…" : editingId ? "Save changes" : "Post announcement"}
          </button>
        </div>
      </div>
    </form>
  );

  const list = (
    <section className={`min-w-0 overflow-hidden ${CARD}`}>
      <div className={`flex items-center justify-between gap-3 px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
            <Megaphone className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
          </span>
          <h2 className="truncate text-base font-bold text-white sm:text-lg">{readOnly ? "Vendor announcements" : "Your announcements"}</h2>
          <span className="flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10">
            {items ? (rows.length !== all.length ? `${rows.length} of ${all.length}` : all.length) : "…"}
          </span>
        </div>
      </div>
      <p className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px]">
        {readOnly
          ? "Every vendor's announcements to their players (view only — each vendor manages its own)."
          : "Messages for your players. They appear in the megaphone on the home page, with a red badge until read."}
      </p>

      {/* first load: grey rows the shape of the real ones */}
      {!items && !error && (
        <ul aria-hidden className="divide-y divide-slate-200/80">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className={`flex gap-3 px-3 py-3 sm:px-4 ${i % 2 ? "bg-slate-50/70" : "bg-white"}`}>
              <span className="h-9 w-9 flex-shrink-0 animate-pulse rounded-lg bg-slate-200/90" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Skel className={`text-base ${i % 2 ? "w-40" : "w-56"}`} />
                  <Skel className="w-16 text-xs" />
                </div>
                <Skel className="block w-48 text-xs" />
                <Skel className="block w-[90%] text-sm" />
                <Skel className="block w-[60%] text-sm" />
              </div>
            </li>
          ))}
        </ul>
      )}

      {items && all.length === 0 && (
        <div className="flex flex-col items-center gap-1.5 px-3 py-12 text-center">
          <Megaphone className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
          <p className="text-lg font-bold text-slate-900">No announcements yet</p>
          <p className="text-sm text-slate-500">{readOnly ? "No vendor has posted an announcement yet." : "Post your first one with the form."}</p>
        </div>
      )}
      {items && all.length > 0 && rows.length === 0 && <p className="px-3 py-10 text-center text-sm text-slate-500">No announcements match these filters.</p>}

      {rows.length > 0 && (
        <ul className="divide-y divide-slate-200/80">
          {rows.map((a, i) => {
            const long = a.message.length > LONG || a.message.split("\n").length > 4;
            const more = expanded.has(a.id);
            const editing = editingId === a.id;
            return (
              <li key={a.id} className={`flex gap-3 px-3 py-3 transition-colors hover:bg-sky-50/60 sm:px-4 ${editing ? "bg-indigo-50/70" : i % 2 ? "bg-slate-50/70" : "bg-white"}`}>
                <span className="hidden h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600 ring-1 ring-sky-100 sm:flex">
                  <Megaphone size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                    <h3 className="min-w-0 flex-1 break-words text-base font-bold leading-snug text-slate-900">
                      {a.title}
                      {editing && <span className="ml-2 rounded-md bg-indigo-100 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-indigo-700">editing</span>}
                    </h3>
                    <div className="flex flex-shrink-0 items-center gap-1.5">
                      <span
                        className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-100"
                        title="Players who have read it (since its last edit)"
                      >
                        <Eye size={13} /> {a.readCount} read
                      </span>
                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            onClick={() => startEdit(a)}
                            aria-label={`Edit ${a.title}`}
                            title="Edit"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300/80 bg-white text-slate-600 shadow-sm hover:border-indigo-300 hover:text-indigo-600"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => remove(a)}
                            aria-label={`Delete ${a.title}`}
                            title="Delete"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300/80 bg-white text-slate-600 shadow-sm hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    {a.vendorUsername && <span className="rounded-md bg-sky-100 px-1.5 py-0.5 font-semibold text-sky-700">{a.vendorUsername}</span>}
                    <span className="flex items-center gap-1">
                      <CalendarDays size={12} /> Posted {formatFullDateTime(a.createdAt)}
                    </span>
                    {a.editedAt && <span className="rounded-md bg-amber-50 px-1.5 py-0.5 font-medium text-amber-700">edited {formatFullDateTime(a.editedAt)}</span>}
                  </p>
                  <p className={`mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700 ${long && !more ? "line-clamp-3" : ""}`}>{a.message}</p>
                  {long && (
                    <button type="button" onClick={() => toggleMore(a.id)} className="mt-1 text-xs font-semibold text-sky-700 hover:underline">
                      {more ? "Show less" : "Show more"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  return (
    <div>
      {/* Filters */}
      <div className="mb-3 grid grid-cols-2 gap-2 md:flex md:items-stretch">
        <label className={`col-span-2 flex items-center gap-2.5 px-3 md:min-w-0 md:flex-1 md:basis-[260px] lg:max-w-[380px] ${CONTROL}`}>
          <Search size={17} className="flex-shrink-0 text-slate-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={readOnly ? "Search title, message or vendor..." : "Search title or message..."}
            aria-label="Search announcements"
            autoComplete="off"
            className="h-full min-w-0 flex-1 bg-transparent placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="text-slate-400 hover:text-slate-600">
              <X size={16} />
            </button>
          )}
        </label>
        {readOnly && <LabelSelect label="Vendor" labelShown="never" value={vendor} options={vendorOptions} onChange={setVendor} className="col-span-1 md:w-[180px] md:flex-none" />}
        <LabelSelect label="Sort" labelShown="never" value={sort} options={SORTS} onChange={setSort} className={`${readOnly ? "col-span-1" : "col-span-2"} md:w-[170px] md:flex-none`} />
        <button
          type="button"
          onClick={() => {
            setQuery("");
            setVendor("all");
            setSort("newest");
          }}
          disabled={!filtersOn}
          className={`col-span-2 flex items-center justify-center gap-2 px-4 font-medium disabled:opacity-60 md:flex-none ${CONTROL}`}
        >
          <RotateCcw size={16} className="text-slate-600" />
          Reset
        </button>
      </div>

      {/* Totals */}
      <div className="mb-3 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <KpiCard icon={Megaphone} label="Announcements" value={items ? String(totals.count) : "…"} accent="indigo" />
        <KpiCard icon={Eye} label="Total reads" value={items ? String(totals.reads) : "…"} accent="emerald" />
        <KpiCard icon={PenLine} label="Edited" value={items ? String(totals.edited) : "…"} accent="amber" />
        <KpiCard icon={CalendarDays} label="Posted this week" value={items ? String(totals.week) : "…"} accent="sky" />
      </div>

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {readOnly ? (
        list
      ) : (
        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
          {form}
          {list}
        </div>
      )}
    </div>
  );
}
