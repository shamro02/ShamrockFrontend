import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { Camera, CalendarDays, Mail, Phone, Save, ShieldCheck, Store, Trash2, User } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, StaffProfile } from "./adminApi";
import { useAuth } from "../context/AuthContext";
import { useDashboard } from "./dashboardContext";
import { ChangePasswordCard } from "./ChangePasswordCard";
import { ROLE_LABELS } from "../auth/roles";

/**
 * Dashboard → Profile — the logged-in Super Admin's or Vendor's own account: profile picture,
 * username and role (read-only), and full name / email / phone, which can be filled in or changed
 * at any time (empty until then).
 */

const INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";
const AVATAR_SIZE = 256;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

/** Shrinks and centre-crops a picked image to a 256×256 JPEG (a small upload). */
function toAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = AVATAR_SIZE;
      canvas.height = AVATAR_SIZE;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("no canvas"));
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("unreadable image"));
    };
    img.src = url;
  });
}

export function AdminProfilePage() {
  const { updateUser } = useAuth();
  const { isVendor } = useDashboard();
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [form, setForm] = useState({ fullName: "", email: "", phone: "" });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const apply = (p: StaffProfile) => {
    setProfile(p);
    setForm({ fullName: p.fullName ?? "", email: p.email ?? "", phone: p.phone ?? "" });
    // the sidebar / top bar show the same account
    // (a Vendor's dashboard address follows its name — the page then moves to the new one)
    updateUser({ email: p.email, avatarUrl: p.avatarUrl, fullName: p.fullName });
  };

  useEffect(() => {
    adminApi
      .getProfile()
      .then(apply)
      .catch(() => setMessage({ tone: "error", text: "Couldn't load your profile." }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dirty =
    !!profile &&
    (form.fullName.trim() !== (profile.fullName ?? "") ||
      form.email.trim().toLowerCase() !== (profile.email ?? "") ||
      form.phone.trim() !== (profile.phone ?? ""));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || !dirty) return;
    setSaving(true);
    setMessage(null);
    try {
      apply(await adminApi.updateProfile({ fullName: form.fullName.trim(), email: form.email.trim(), phone: form.phone.trim() }));
      setMessage({ tone: "ok", text: "Profile saved." });
    } catch (err) {
      setMessage({ tone: "error", text: apiError(err, "Couldn't save your profile.") });
    } finally {
      setSaving(false);
    }
  };

  const pickImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return setMessage({ tone: "error", text: "Choose an image file." });
    if (file.size > MAX_FILE_BYTES) return setMessage({ tone: "error", text: "That image is larger than 10 MB." });
    setUploading(true);
    setMessage(null);
    try {
      apply(await adminApi.setAvatar(await toAvatarDataUrl(file)));
      setMessage({ tone: "ok", text: "Profile picture updated." });
    } catch (err) {
      setMessage({ tone: "error", text: apiError(err, "Couldn't use that image.") });
    } finally {
      setUploading(false);
    }
  };

  const removeImage = async () => {
    setUploading(true);
    setMessage(null);
    try {
      apply(await adminApi.removeAvatar());
      setMessage({ tone: "ok", text: "Profile picture removed." });
    } catch (err) {
      setMessage({ tone: "error", text: apiError(err, "Couldn't remove the picture.") });
    } finally {
      setUploading(false);
    }
  };

  if (!profile) {
    return (
      <div>
        <AdminPageHeader title="Profile" />
        {message ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{message.text}</p> : <p className="text-sm text-slate-500">Loading…</p>}
      </div>
    );
  }

  const roleLabel = ROLE_LABELS[profile.role] ?? "Super Admin";
  const initial = (profile.fullName || profile.username).charAt(0).toUpperCase();
  const accent = isVendor ? "bg-emerald-600" : "bg-sky-600";

  return (
    <div className="max-w-7xl">
      <AdminPageHeader title="Profile" description="Your account details. Fill in or change them any time." />

      {/* picture | account details | change password — one row on wide screens, stacked below that */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-[260px_1fr] xl:grid-cols-[260px_1fr_340px]">
        {/* ---------- picture + account ---------- */}
        <div className="h-full rounded-xl border border-slate-200 bg-white p-5 text-center shadow-sm">
          <div className="relative mx-auto h-32 w-32">
            {profile.avatarUrl ? (
              <img src={profile.avatarUrl} alt="Profile picture" className="h-32 w-32 rounded-full object-cover ring-4 ring-slate-100" />
            ) : (
              <span className={`flex h-32 w-32 items-center justify-center rounded-full text-5xl font-bold text-white ring-4 ring-slate-100 ${accent}`}>
                {initial}
              </span>
            )}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              aria-label="Change profile picture"
              title="Change profile picture"
              className="absolute bottom-1 right-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-indigo-500 text-white shadow hover:bg-indigo-400 disabled:opacity-60"
            >
              <Camera size={16} />
            </button>
          </div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pickImage} />

          <div className="mt-3 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {uploading ? "Saving…" : profile.avatarUrl ? "Change picture" : "Upload picture"}
            </button>
            {profile.avatarUrl && (
              <button
                type="button"
                onClick={() => void removeImage()}
                disabled={uploading}
                className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-100 disabled:opacity-60"
              >
                <Trash2 size={13} />
                Remove
              </button>
            )}
          </div>
          <p className="mt-1 text-[11px] text-slate-400">PNG, JPEG or WebP — shown as a 256×256 circle.</p>

          <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-left text-sm">
            <div className="flex items-center gap-2 text-slate-700">
              <User size={15} className="text-slate-400" />
              <span className="font-semibold">{profile.username}</span>
            </div>
            <div className="flex items-center gap-2">
              {isVendor ? <Store size={15} className="text-slate-400" /> : <ShieldCheck size={15} className="text-slate-400" />}
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium text-white ${accent}`}>{roleLabel}</span>
            </div>
            <div className="flex items-center gap-2 text-slate-500">
              <CalendarDays size={15} className="text-slate-400" />
              Member since {new Date(profile.createdAt).toLocaleDateString()}
            </div>
            {isVendor && (
              <div className="text-xs text-slate-500">
                Dashboard access: <b>{profile.permissions.length}</b> feature{profile.permissions.length === 1 ? "" : "s"}
              </div>
            )}
          </div>
        </div>

        {/* ---------- details ---------- */}
        <form onSubmit={save} className="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Account details</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Username</label>
              <input value={profile.username} disabled className={`${INPUT} cursor-not-allowed bg-slate-100 text-slate-500`} />
              <p className="mt-1 text-[11px] text-slate-400">Used to log in — can't be changed.</p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Role</label>
              <input value={roleLabel} disabled className={`${INPUT} cursor-not-allowed bg-slate-100 text-slate-500`} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="profile-fullname" className="mb-1 block text-xs font-medium text-slate-600">
                Full name
              </label>
              <div className="relative">
                <User size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="profile-fullname"
                  maxLength={80}
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="Not added yet"
                  className={`${INPUT} pl-9`}
                />
              </div>
            </div>
            <div>
              <label htmlFor="profile-email" className="mb-1 block text-xs font-medium text-slate-600">
                Email
              </label>
              <div className="relative">
                <Mail size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="profile-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="Not added yet"
                  className={`${INPUT} pl-9`}
                />
              </div>
            </div>
            <div>
              <label htmlFor="profile-phone" className="mb-1 block text-xs font-medium text-slate-600">
                Phone
              </label>
              <div className="relative">
                <Phone size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  id="profile-phone"
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="Not added yet"
                  className={`${INPUT} pl-9`}
                />
              </div>
            </div>
          </div>

          {message && (
            <p
              role={message.tone === "error" ? "alert" : "status"}
              className={`mt-4 rounded-lg px-3 py-2 text-sm ${message.tone === "error" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}
            >
              {message.text}
            </p>
          )}

          <div className="mt-auto flex justify-end gap-2 pt-5">
            {dirty && (
              <button
                type="button"
                onClick={() => setForm({ fullName: profile.fullName ?? "", email: profile.email ?? "", phone: profile.phone ?? "" })}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={saving || !dirty}
              className="flex items-center gap-1.5 rounded-lg bg-purple-600 px-5 py-2 text-sm font-medium text-white hover:bg-purple-500 disabled:opacity-50"
            >
              <Save size={16} />
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>

        {/* ---------- change password (own account only) ---------- */}
        <ChangePasswordCard />
      </div>
    </div>
  );
}
