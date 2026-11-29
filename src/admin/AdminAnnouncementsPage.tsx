import { FormEvent, useEffect, useState } from "react";
import Swal from "sweetalert2";
import { Megaphone, Pencil, Trash2, Eye, X } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, DashboardAnnouncement } from "./adminApi";
import { formatFullDateTime } from "./format";
import { useDashboard } from "./dashboardContext";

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

const inputClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";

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

  return (
    <div>
      <AdminPageHeader
        title="Announcements"
        description={
          readOnly
            ? "Every vendor's announcements to their players (view only — each vendor manages its own)."
            : "Messages for your players. They appear in the megaphone on the home page, with a red badge until read."
        }
      />

      {!readOnly && (
        <form onSubmit={submit} className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <Megaphone size={16} className="text-indigo-500" />
              {editingId ? "Edit announcement" : "New announcement"}
            </h2>
            {editingId && (
              <button type="button" onClick={resetForm} className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700">
                <X size={14} /> Cancel edit
              </button>
            )}
          </div>
          <label className="mb-3 block text-xs font-medium text-slate-600">
            Title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value.slice(0, TITLE_MAX))}
              placeholder="e.g. Weekend bonus!"
              className={`${inputClass} mt-1`}
              required
            />
            <span className="mt-1 block text-right text-[11px] text-slate-400">
              {title.length}/{TITLE_MAX}
            </span>
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Message
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value.slice(0, MESSAGE_MAX))}
              placeholder="What do you want your players to know?"
              rows={4}
              className={`${inputClass} mt-1 resize-y`}
              required
            />
            <span className="mt-1 block text-right text-[11px] text-slate-400">
              {message.length}/{MESSAGE_MAX}
            </span>
          </label>
          <div className="mt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving || !title.trim() || !message.trim()}
              className="rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
            >
              {saving ? "Saving…" : editingId ? "Save changes" : "Post announcement"}
            </button>
          </div>
        </form>
      )}

      {error && <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {items && items.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center text-sm text-slate-500">
          {readOnly ? "No vendor has posted an announcement yet." : "No announcements yet — post your first one above."}
        </div>
      )}
      {!items && !error && <p className="text-sm text-slate-500">Loading…</p>}

      <div className="space-y-3">
        {items?.map((a) => (
          <article
            key={a.id}
            className={`rounded-xl border bg-white p-4 shadow-sm ${editingId === a.id ? "border-indigo-300 ring-2 ring-indigo-100" : "border-slate-200"}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="break-words font-semibold text-slate-800">{a.title}</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {readOnly && a.vendorUsername && <span className="mr-2 rounded bg-sky-100 px-1.5 py-0.5 font-medium text-sky-700">{a.vendorUsername}</span>}
                  Posted {formatFullDateTime(a.createdAt)}
                  {a.editedAt && <> · edited {formatFullDateTime(a.editedAt)}</>}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600" title="Players who have read it (since its last edit)">
                  <Eye size={13} /> {a.readCount} read
                </span>
                {!readOnly && (
                  <>
                    <button
                      type="button"
                      onClick={() => startEdit(a)}
                      aria-label={`Edit ${a.title}`}
                      title="Edit"
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-indigo-600"
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(a)}
                      aria-label={`Delete ${a.title}`}
                      title="Delete"
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 size={15} />
                    </button>
                  </>
                )}
              </div>
            </div>
            <p className="mt-3 whitespace-pre-wrap break-words text-sm text-slate-700">{a.message}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
