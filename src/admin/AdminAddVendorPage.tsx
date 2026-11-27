import { FormEvent, Fragment, ReactNode, useCallback, useEffect, useState } from "react";
import Swal from "sweetalert2";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Save,
  ShieldCheck,
  Trash2,
  UserPen,
  UserPlus,
  X,
  Flame,
  Gamepad2,
  Wallet,
} from "lucide-react";
import { VendorGamesModal } from "./VendorGamesModal";
import { VendorBalanceModal } from "./vendorBalance";
import { formatBalance } from "./format";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, Vendor, VendorStatusFilter } from "./adminApi";
import { useLiveEvent } from "./liveEvents";
import { SearchBox } from "./SearchBox";
import {
  ALL_VENDOR_PERMISSIONS,
  DEFAULT_VENDOR_PERMISSIONS,
  VENDOR_PERMISSION_GROUPS,
  VENDOR_PERMISSION_LABELS,
} from "./vendorPermissions";

/**
 * Vendor → Add Vendor (admin only).
 *  - The form: the Vendor's details; "Add Vendor" opens the Dashboard access popup, whose Save
 *    creates the Vendor.
 *  - Below it, the Vendors table with Active / Deleted / All tabs. Each row: the password (hidden as
 *    ****** until clicked) and icon buttons — Edit access, Games & RTP (VendorGamesModal.tsx), Reset
 *    password, Edit profile, Delete.
 *    A deleted Vendor moves to the Deleted tab, where Purge removes it from the database for good.
 * The server checks everything again (backEnd vendorsController.ts).
 */

const EMPTY = { fullName: "", username: "", email: "", phone: "", password: "", confirmPassword: "" };
const MIN_PASSWORD = 8;

const INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";
const LABEL = "mb-1 block text-xs font-medium text-slate-600";
const LINK_BUTTON = "text-xs font-medium text-indigo-600 hover:text-indigo-500 disabled:text-slate-400";

const swalStyle = {
  background: "#ffffff",
  color: "#1e293b",
  confirmButtonColor: "#6366f1",
  cancelButtonColor: "#94a3b8",
};

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function PasswordInput({
  id,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={show ? "text" : "password"}
        autoComplete="new-password"
        required
        minLength={MIN_PASSWORD}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${INPUT} pr-10`}
      />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "Hide password" : "Show password"}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 hover:text-slate-700"
      >
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

/** Grouped checkboxes for the dashboard features a Vendor may use. */
function PermissionPicker({ selected, onChange }: { selected: Set<string>; onChange: (next: Set<string>) => void }) {
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  };
  const setMany = (keys: string[], on: boolean) => {
    const next = new Set(selected);
    for (const k of keys) {
      if (on) next.add(k);
      else next.delete(k);
    }
    onChange(next);
  };
  const allKeys = ALL_VENDOR_PERMISSIONS.map((p) => p.key);

  return (
    <fieldset>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <legend className="text-sm font-semibold text-slate-800">
          Features{" "}
          <span className="font-normal text-slate-500">
            ({selected.size} of {allKeys.length} selected)
          </span>
        </legend>
        <div className="flex gap-3">
          <button type="button" className={LINK_BUTTON} disabled={selected.size === allKeys.length} onClick={() => setMany(allKeys, true)}>
            Select all
          </button>
          <button type="button" className={LINK_BUTTON} disabled={selected.size === 0} onClick={() => setMany(allKeys, false)}>
            Clear all
          </button>
        </div>
      </div>
      <p className="mb-4 text-xs text-slate-500">Tick the features this vendor can use on their own dashboard.</p>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {VENDOR_PERMISSION_GROUPS.map((group) => {
          const keys = group.permissions.map((p) => p.key);
          const count = keys.filter((k) => selected.has(k)).length;
          const all = count === keys.length;
          const site = group.id === "site";
          return (
            <div key={group.id} className={`rounded-lg border p-3 ${site ? "border-amber-300 bg-amber-50/60" : "border-slate-200 bg-slate-50"}`}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className={`flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide ${site ? "text-amber-800" : "text-slate-600"}`}>
                  {site && <AlertTriangle size={13} />}
                  {group.title}
                </h3>
                <button type="button" className={LINK_BUTTON} onClick={() => setMany(keys, !all)}>
                  {all ? "None" : "All"}
                </button>
              </div>
              {site && (
                <p className="mb-2 text-[11px] leading-snug text-amber-800">
                  These change the game for every player on the site, not just this vendor's.
                </p>
              )}
              <div className="flex flex-col gap-1.5">
                {group.permissions.map((p) => (
                  <label key={p.key} className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-0.5 hover:bg-white">
                    {/* drawn checkbox: the site's dark colour scheme would paint the native one black */}
                    <span className="relative mt-0.5 flex h-4 w-4 flex-shrink-0">
                      <input
                        type="checkbox"
                        checked={selected.has(p.key)}
                        onChange={() => toggle(p.key)}
                        className="peer h-4 w-4 cursor-pointer appearance-none rounded border border-slate-400 bg-white transition-colors checked:border-indigo-500 checked:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
                      />
                      <Check
                        size={12}
                        strokeWidth={3.5}
                        className="pointer-events-none absolute left-0.5 top-0.5 hidden text-white peer-checked:block"
                      />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm text-slate-800">{p.label}</span>
                      <span className="block text-[11px] leading-snug text-slate-500">{p.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Shared popup frame: header with ✕, a scrolling body, a footer. Esc / ✕ / a click outside close it. */
function Modal({
  title,
  subtitle,
  wide,
  busy,
  onClose,
  footer,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  wide?: boolean;
  busy?: boolean;
  onClose: () => void;
  footer: ReactNode;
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
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vendor-modal-title"
        className={`flex max-h-[calc(100vh-2rem)] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${wide ? "max-w-5xl" : "max-w-lg"}`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="vendor-modal-title" className="text-lg font-bold text-slate-800">
              {title}
            </h2>
            {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X size={20} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        <div className="border-t border-slate-200 bg-slate-50 px-5 py-3">{footer}</div>
      </div>
    </div>
  );
}

const CANCEL_BUTTON =
  "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50";
const SAVE_BUTTON =
  "flex items-center gap-1.5 rounded-lg bg-purple-600 px-5 py-2 text-sm font-medium text-white hover:bg-purple-500 disabled:opacity-50";

/**
 * "Dashboard access" popup — for a new Vendor (Add Vendor) and for "Edit access" on an existing one.
 * The Save button appears at the bottom as soon as at least one feature is ticked.
 */
function AccessModal({
  vendorName,
  selected,
  onChange,
  saving,
  error,
  errorHint,
  onSave,
  onClose,
}: {
  vendorName: string;
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  saving: boolean;
  error: string | null;
  /** Shown after a server error about the form's details (new Vendor only). */
  errorHint?: string;
  onSave: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      title="Dashboard access"
      subtitle={
        <>
          Choose what <span className="font-medium text-slate-700">{vendorName || "this vendor"}</span> can use on their dashboard.
        </>
      }
      wide
      busy={saving}
      onClose={onClose}
      footer={
        <>
          {error && (
            <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
              {errorHint && /(username|email|phone|password|name)/i.test(error) && ` — ${errorHint}`}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-slate-500">
              {selected.size === 0 ? "Select at least one feature to save." : `${selected.size} selected`}
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} disabled={saving} className={CANCEL_BUTTON}>
                Cancel
              </button>
              {selected.size > 0 && (
                <button type="button" onClick={onSave} disabled={saving} className={SAVE_BUTTON}>
                  <Save size={16} />
                  {saving ? "Saving…" : "Save"}
                </button>
              )}
            </div>
          </div>
        </>
      }
    >
      <PermissionPicker selected={selected} onChange={onChange} />
    </Modal>
  );
}

/** "Edit profile" popup: full name, email, phone (the username can't change). */
function ProfileModal({ vendor, onSaved, onClose }: { vendor: Vendor; onSaved: (v: Vendor) => void; onClose: () => void }) {
  const [fullName, setFullName] = useState(vendor.fullName ?? "");
  const [email, setEmail] = useState(vendor.email ?? "");
  const [phone, setPhone] = useState(vendor.phone ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      onSaved(await adminApi.updateVendor(vendor._id, { fullName: fullName.trim(), email: email.trim(), phone: phone.trim() }));
    } catch (err) {
      setError(apiError(err, "Couldn't save the profile."));
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Edit profile"
      subtitle={
        <>
          Vendor <span className="font-medium text-slate-700">{vendor.username}</span>
        </>
      }
      busy={saving}
      onClose={onClose}
      footer={
        <>
          {error && (
            <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} disabled={saving} className={CANCEL_BUTTON}>
              Cancel
            </button>
            <button type="submit" form="vendor-profile-form" disabled={saving} className={SAVE_BUTTON}>
              <Save size={16} />
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </>
      }
    >
      <form id="vendor-profile-form" onSubmit={save} className="space-y-4">
        <div>
          <label className={LABEL}>Username</label>
          <input value={vendor.username} disabled className={`${INPUT} cursor-not-allowed bg-slate-100 text-slate-500`} />
        </div>
        <div>
          <label htmlFor="profile-fullname" className={LABEL}>
            Full name <span className="text-rose-500">*</span>
          </label>
          <input id="profile-fullname" required maxLength={80} value={fullName} onChange={(e) => setFullName(e.target.value)} className={INPUT} />
        </div>
        <div>
          <label htmlFor="profile-email" className={LABEL}>
            Email <span className="text-slate-400">(optional)</span>
          </label>
          <input id="profile-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={INPUT} />
        </div>
        <div>
          <label htmlFor="profile-phone" className={LABEL}>
            Phone <span className="text-slate-400">(optional)</span>
          </label>
          <input id="profile-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 123 4567" className={INPUT} />
        </div>
      </form>
    </Modal>
  );
}

/** A small icon button with a tooltip above it on hover / keyboard focus. */
function IconAction({
  label,
  onClick,
  tone = "default",
  children,
}: {
  label: string;
  onClick: () => void;
  tone?: "default" | "danger";
  children: ReactNode;
}) {
  return (
    <span className="group/tip relative inline-flex">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
          tone === "danger"
            ? "border-rose-200 bg-rose-50 text-rose-600 hover:border-rose-300 hover:bg-rose-100"
            : "border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-600"
        }`}
      >
        {children}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-800 px-2 py-1 text-xs font-medium text-white opacity-0 shadow transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-within/tip:opacity-100"
      >
        {label}
        <span className="absolute left-1/2 top-full -translate-x-1/2 border-4 border-transparent border-t-slate-800" />
      </span>
    </span>
  );
}

/** ****** until clicked; then the password (click again to hide). */
function PasswordCell({ password }: { password: string | null }) {
  const [shown, setShown] = useState(false);
  if (!password) return <span className="text-xs text-slate-400" title="Added before passwords were stored — use Reset password">-</span>;
  return (
    <button
      type="button"
      onClick={() => setShown((v) => !v)}
      title={shown ? "Click to hide" : "Click to show"}
      aria-label={shown ? "Hide password" : "Show password"}
      className="rounded px-1 font-mono text-slate-700 hover:bg-slate-100"
    >
      {shown ? password : "******"}
    </button>
  );
}

/** Shows a username / password pair to copy. */
async function showCredentials(title: string, username: string, password: string) {
  await Swal.fire({
    title,
    icon: "success",
    ...swalStyle,
    html: `
      <div style="text-align:left">
        <div style="margin-bottom:8px;padding:8px 12px;border-radius:8px;background:#f1f5f9">
          <div style="font-size:12px;color:#64748b">Username</div>
          <div style="font-family:monospace;font-size:16px">${escapeHtml(username)}</div>
        </div>
        <div style="padding:8px 12px;border-radius:8px;background:#f1f5f9">
          <div style="font-size:12px;color:#64748b">New password</div>
          <div style="font-family:monospace;font-size:16px">${escapeHtml(password)}</div>
        </div>
      </div>`,
    confirmButtonText: "Copy & close",
    preConfirm: () => navigator.clipboard?.writeText(`${username} / ${password}`).catch(() => {}),
  });
}

const STATUS_TABS: { id: VendorStatusFilter; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "deleted", label: "Deleted" },
  { id: "all", label: "All" },
];

export function AdminAddVendorPage() {
  const [form, setForm] = useState(EMPTY);
  // a new Vendor starts with the default access, pre-ticked (vendorPermissions.ts)
  const [permissions, setPermissions] = useState<Set<string>>(() => new Set(DEFAULT_VENDOR_PERMISSIONS));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [status, setStatus] = useState<VendorStatusFilter>("active");
  const [vendors, setVendors] = useState<Vendor[]>([]);
  // search the table by vendor username or full name
  const [vendorSearch, setVendorSearch] = useState("");
  const vendorQuery = vendorSearch.trim().toLowerCase();
  const shownVendors = vendorQuery
    ? vendors.filter((v) => v.username.toLowerCase().includes(vendorQuery) || (v.fullName ?? "").toLowerCase().includes(vendorQuery))
    : vendors;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** The table row whose permission list is open. */
  const [expanded, setExpanded] = useState<string | null>(null);
  /** The "Dashboard access" popup for a NEW vendor (opened by Add Vendor once the form is filled in). */
  const [accessOpen, setAccessOpen] = useState(false);
  /** The add-vendor form — hidden until "Add vendor" is pressed (like "Generate player"). */
  const [showForm, setShowForm] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  /** "Edit access" on an existing vendor. */
  const [editAccess, setEditAccess] = useState<{ vendor: Vendor; selected: Set<string>; saving: boolean; error: string | null } | null>(null);
  /** "Edit profile" on an existing vendor. */
  const [editProfile, setEditProfile] = useState<Vendor | null>(null);
  /** "Games & RTP" on an existing vendor. */
  const [editGames, setEditGames] = useState<Vendor | null>(null);
  /** "Balance" on an existing vendor: add / take back the money it can give its players. */
  const [editBalance, setEditBalance] = useState<Vendor | null>(null);

  const set = (key: keyof typeof EMPTY) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const load = useCallback((which: VendorStatusFilter) => {
    setLoading(true);
    setLoadError(null);
    adminApi
      .listVendors(which)
      .then(setVendors)
      .catch(() => setLoadError("Couldn't load the vendors."))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load(status);
  }, [status, load]);

  // live: a Vendor changed its own password (Profile → Change password) → re-fetch quietly so the
  // Password column shows the new one straight away (the event itself carries no password)
  useLiveEvent((e) => {
    if (e.type !== "vendor") return;
    adminApi
      .listVendors(status)
      .then((list) => {
        setVendors(list);
        const who = list.find((v) => v._id === e.data.vendorId);
        void Swal.fire({
          toast: true,
          position: "top-end",
          icon: "info",
          title: `${who?.username ?? "A vendor"} changed their password`,
          showConfirmButton: false,
          timer: 2600,
        });
      })
      .catch(() => {});
  });

  /** Replaces a vendor in the table (or drops it when it no longer belongs to the open tab). */
  const replaceVendor = (v: Vendor) => {
    setVendors((list) => {
      const belongs = status === "all" || (status === "deleted" ? Boolean(v.deletedAt) : !v.deletedAt);
      return belongs ? list.map((x) => (x._id === v._id ? v : x)) : list.filter((x) => x._id !== v._id);
    });
  };

  /** Add Vendor: checks the details, then opens the Dashboard access popup. */
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSuccess(null);
    if (form.password.length < MIN_PASSWORD) {
      setError(`Password must be at least ${MIN_PASSWORD} characters`);
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError("Passwords don't match");
      return;
    }
    setAccessError(null);
    setAccessOpen(true);
  };

  /** Save (in the popup): creates the Vendor with its details and the ticked access. */
  const saveVendor = async () => {
    if (saving || permissions.size === 0) return;
    setAccessError(null);
    setSaving(true);
    try {
      const vendor = await adminApi.createVendor({
        fullName: form.fullName.trim(),
        username: form.username.trim(),
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        password: form.password,
        confirmPassword: form.confirmPassword,
        // in the list's order
        permissions: ALL_VENDOR_PERMISSIONS.map((p) => p.key).filter((k) => permissions.has(k)),
      });
      // newest first, like the server's list (the Deleted tab doesn't show new vendors)
      if (status !== "deleted") setVendors((list) => [vendor, ...list]);
      setForm(EMPTY);
      setPermissions(new Set(DEFAULT_VENDOR_PERMISSIONS));
      setAccessOpen(false);
      setShowForm(false);
      setSuccess(`Vendor "${vendor.username}" added with ${vendor.permissions.length} permission${vendor.permissions.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setAccessError(apiError(err, "Couldn't add the vendor."));
    } finally {
      setSaving(false);
    }
  };

  const saveAccess = async () => {
    if (!editAccess || editAccess.saving || editAccess.selected.size === 0) return;
    setEditAccess({ ...editAccess, saving: true, error: null });
    try {
      const keys = ALL_VENDOR_PERMISSIONS.map((p) => p.key).filter((k) => editAccess.selected.has(k));
      replaceVendor(await adminApi.updateVendorPermissions(editAccess.vendor._id, keys));
      setEditAccess(null);
    } catch (err) {
      setEditAccess((cur) => (cur ? { ...cur, saving: false, error: apiError(err, "Couldn't save the access.") } : cur));
    }
  };

  const resetPassword = async (v: Vendor) => {
    const ok = await Swal.fire({
      title: `Reset the password of ${v.username}?`,
      text: "A new password is made; the old one stops working.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Reset password",
      ...swalStyle,
    });
    if (!ok.isConfirmed) return;
    try {
      const { credentials, vendor } = await adminApi.resetVendorPassword(v._id);
      replaceVendor(vendor);
      await showCredentials("Password reset", credentials.username, credentials.password);
    } catch (err) {
      await Swal.fire({ title: "Couldn't reset the password", text: apiError(err, "Please try again."), icon: "error", ...swalStyle });
    }
  };

  const deleteVendor = async (v: Vendor) => {
    const ok = await Swal.fire({
      title: `Delete ${v.username}?`,
      text: "The vendor can't log in any more and moves to the Deleted tab, where it can be purged for good.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete",
      confirmButtonColor: "#e11d48",
      background: swalStyle.background,
      color: swalStyle.color,
      cancelButtonColor: swalStyle.cancelButtonColor,
    });
    if (!ok.isConfirmed) return;
    try {
      replaceVendor(await adminApi.deleteVendor(v._id));
    } catch (err) {
      await Swal.fire({ title: "Couldn't delete the vendor", text: apiError(err, "Please try again."), icon: "error", ...swalStyle });
    }
  };

  const purgeVendor = async (v: Vendor) => {
    const ok = await Swal.fire({
      title: `Permanently purge ${v.username}?`,
      text: "This removes the vendor and its data from the database. It can't be undone.",
      icon: "error",
      showCancelButton: true,
      confirmButtonText: "Purge",
      confirmButtonColor: "#e11d48",
      background: swalStyle.background,
      color: swalStyle.color,
      cancelButtonColor: swalStyle.cancelButtonColor,
    });
    if (!ok.isConfirmed) return;
    try {
      await adminApi.purgeVendor(v._id);
      setVendors((list) => list.filter((x) => x._id !== v._id));
    } catch (err) {
      await Swal.fire({ title: "Couldn't purge the vendor", text: apiError(err, "Please try again."), icon: "error", ...swalStyle });
    }
  };

  return (
    <div>
      <AdminPageHeader
        title="Vendors"
        description="Add vendors, choose their dashboard access, and manage them."
        actions={
          // like "Generate player": the form opens below the header
          <button
            type="button"
            onClick={() => {
              setShowForm((v) => !v);
              setError(null);
            }}
            aria-expanded={showForm}
            className="flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-purple-500"
          >
            <UserPlus size={16} />
            Add vendor
          </button>
        }
      />

      {success && !showForm && (
        <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {success}
        </p>
      )}

      {/* ---------------- form (opened by "Add vendor") ---------------- */}
      {showForm && (
      <form onSubmit={submit} className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
        <p className="mb-3 text-xs text-slate-500">Fill in the vendor's details, then choose its dashboard access.</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="vendor-fullname" className={LABEL}>
              Full name <span className="text-rose-500">*</span>
            </label>
            <input
              id="vendor-fullname"
              required
              maxLength={80}
              value={form.fullName}
              onChange={(e) => set("fullName")(e.target.value)}
              placeholder="e.g. John Smith"
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="vendor-username" className={LABEL}>
              Username <span className="text-rose-500">*</span>
            </label>
            <input
              id="vendor-username"
              required
              minLength={3}
              maxLength={32}
              pattern="[A-Za-z0-9_.\-]{3,32}"
              title="3–32 characters: letters, numbers, dot, dash or underscore"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={form.username}
              onChange={(e) => set("username")(e.target.value)}
              placeholder="e.g. johnsmith"
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="vendor-email" className={LABEL}>
              Email <span className="text-slate-400">(optional)</span>
            </label>
            <input
              id="vendor-email"
              type="email"
              autoComplete="off"
              value={form.email}
              onChange={(e) => set("email")(e.target.value)}
              placeholder="name@example.com"
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="vendor-phone" className={LABEL}>
              Phone <span className="text-slate-400">(optional)</span>
            </label>
            <input
              id="vendor-phone"
              type="tel"
              autoComplete="off"
              value={form.phone}
              onChange={(e) => set("phone")(e.target.value)}
              placeholder="+1 555 123 4567"
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="vendor-password" className={LABEL}>
              Password <span className="text-rose-500">*</span>
            </label>
            <PasswordInput id="vendor-password" value={form.password} onChange={set("password")} placeholder={`At least ${MIN_PASSWORD} characters`} />
          </div>
          <div>
            <label htmlFor="vendor-confirm" className={LABEL}>
              Confirm password <span className="text-rose-500">*</span>
            </label>
            <PasswordInput id="vendor-confirm" value={form.confirmPassword} onChange={set("confirmPassword")} placeholder="Type the password again" />
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={saving}
          className="mt-4 w-full rounded-lg bg-indigo-500 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
        >
          Create vendor
        </button>
      </form>
      )}

      {/* ---------------- vendors table ---------------- */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-800">
          Vendors{" "}
          <span className="font-normal text-slate-500">
            ({vendorQuery ? `${shownVendors.length} of ${vendors.length}` : vendors.length})
          </span>
        </h2>
        {/* search: vendor username or full name (instant, within the open tab) */}
        <SearchBox value={vendorSearch} onChange={setVendorSearch} placeholder="Search vendor…" label="Search vendors by username or name" />
        <div role="tablist" aria-label="Vendor status" className="flex w-fit gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={status === t.id}
              onClick={() => setStatus(t.id)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                status === t.id ? "bg-indigo-500 text-white" : "text-slate-500 hover:text-slate-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
            <tr>
              <th className="px-3 py-2">Username</th>
              <th className="px-3 py-2">Password</th>
              <th className="px-3 py-2">Full name</th>
              <th className="px-3 py-2">Email</th>
              <th className="px-3 py-2">Phone</th>
              <th className="px-3 py-2">Players</th>
              <th className="px-3 py-2">Balance</th>
              <th className="px-3 py-2">Permissions</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Created</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white">
            {!loading &&
              shownVendors.map((v) => {
                const open = expanded === v._id;
                const count = v.permissions.length;
                const deleted = Boolean(v.deletedAt);
                return (
                  <Fragment key={v._id}>
                    <tr className={`border-t border-slate-200 even:bg-slate-50 hover:bg-sky-50 ${deleted ? "text-slate-400" : ""}`}>
                      <td className={`px-3 py-2 font-medium ${deleted ? "text-slate-500 line-through" : "text-slate-800"}`}>{v.username}</td>
                      <td className="px-3 py-2">
                        <PasswordCell password={v.password} />
                      </td>
                      <td className="px-3 py-2 text-slate-700">{v.fullName ?? "-"}</td>
                      <td className="px-3 py-2 text-slate-500">{v.email ?? "-"}</td>
                      <td className="px-3 py-2 text-slate-500">{v.phone ?? "-"}</td>
                      <td className="px-3 py-2 font-medium text-slate-700">{v.playerCount ?? 0}</td>
                      <td className="whitespace-nowrap px-3 py-2 font-medium tabular-nums text-emerald-700">{formatBalance(v.vendorBalance ?? 0)}</td>
                      <td className="px-3 py-2">
                        {count === 0 ? (
                          <span className="text-xs text-slate-400">None</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setExpanded(open ? null : v._id)}
                            aria-expanded={open}
                            className="flex items-center gap-1 whitespace-nowrap rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                          >
                            {count === ALL_VENDOR_PERMISSIONS.length ? "All" : count} {count === 1 ? "permission" : "permissions"}
                            <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {deleted ? (
                          <span className="rounded bg-rose-500 px-2 py-0.5 text-xs font-medium text-white">deleted</span>
                        ) : v.disabled ? (
                          <span className="rounded bg-slate-400 px-2 py-0.5 text-xs font-medium text-white">disabled</span>
                        ) : (
                          <span className="rounded bg-sky-500 px-2 py-0.5 text-xs font-medium text-white">active</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-500">{new Date(v.createdAt).toLocaleString()}</td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1.5">
                          {deleted ? (
                            <button
                              type="button"
                              onClick={() => void purgeVendor(v)}
                              className="flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-500"
                            >
                              <Flame size={13} />
                              Purge
                            </button>
                          ) : (
                            <>
                              <IconAction
                                label="Edit access"
                                onClick={() => setEditAccess({ vendor: v, selected: new Set(v.permissions), saving: false, error: null })}
                              >
                                <ShieldCheck size={16} />
                              </IconAction>
                              <IconAction label="Balance" onClick={() => setEditBalance(v)}>
                                <Wallet size={16} />
                              </IconAction>
                              <IconAction label="Games & RTP" onClick={() => setEditGames(v)}>
                                <Gamepad2 size={16} />
                              </IconAction>
                              <IconAction label="Reset password" onClick={() => void resetPassword(v)}>
                                <KeyRound size={16} />
                              </IconAction>
                              <IconAction label="Edit profile" onClick={() => setEditProfile(v)}>
                                <UserPen size={16} />
                              </IconAction>
                              <IconAction label="Delete" tone="danger" onClick={() => void deleteVendor(v)}>
                                <Trash2 size={16} />
                              </IconAction>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    {open && (
                      <tr className="border-t border-slate-100 bg-indigo-50/40">
                        <td colSpan={11} className="px-3 py-2">
                          <div className="flex flex-wrap gap-1.5">
                            {v.permissions.map((key) => (
                              <span key={key} className="rounded-md border border-indigo-200 bg-white px-2 py-0.5 text-xs text-indigo-700">
                                {VENDOR_PERMISSION_LABELS[key] ?? key}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            {!loading && shownVendors.length === 0 && (
              <tr>
                <td colSpan={11} className="px-3 py-6 text-center text-slate-500">
                  {loadError ??
                    (vendorQuery && vendors.length > 0
                      ? `No vendors match "${vendorSearch.trim()}".`
                      : status === "deleted"
                        ? "No deleted vendors."
                        : "No vendors yet — add the first one with the form above.")}
                </td>
              </tr>
            )}
            {loading && (
              <tr>
                <td colSpan={11} className="px-3 py-6 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* ---------------- popups ---------------- */}
      {accessOpen && (
        <AccessModal
          vendorName={form.username.trim()}
          selected={permissions}
          onChange={setPermissions}
          saving={saving}
          error={accessError}
          errorHint="close this window to correct the details."
          onSave={() => void saveVendor()}
          onClose={() => {
            if (!saving) setAccessOpen(false);
          }}
        />
      )}
      {editAccess && (
        <AccessModal
          vendorName={editAccess.vendor.username}
          selected={editAccess.selected}
          onChange={(selected) => setEditAccess((cur) => (cur ? { ...cur, selected } : cur))}
          saving={editAccess.saving}
          error={editAccess.error}
          onSave={() => void saveAccess()}
          onClose={() => {
            if (!editAccess.saving) setEditAccess(null);
          }}
        />
      )}
      {editGames && <VendorGamesModal vendor={editGames} onClose={() => setEditGames(null)} />}
      {editBalance && (
        <VendorBalanceModal
          vendor={editBalance}
          onChanged={(vendorBalance) => setVendors((list) => list.map((x) => (x._id === editBalance._id ? { ...x, vendorBalance } : x)))}
          onClose={() => setEditBalance(null)}
        />
      )}
      {editProfile && (
        <ProfileModal
          vendor={editProfile}
          onSaved={(v) => {
            replaceVendor(v);
            setEditProfile(null);
          }}
          onClose={() => setEditProfile(null)}
        />
      )}
    </div>
  );
}
