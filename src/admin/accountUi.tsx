import { FormEvent, ReactNode, useEffect, useState } from "react";
import Swal from "sweetalert2";
import { AlertTriangle, Check, Eye, EyeOff, Save, X } from "lucide-react";
import type { VendorPermissionGroup } from "./vendorPermissions";

/**
 * Shared parts of the account pages — Vendors (AdminAddVendorPage.tsx) and Distributors /
 * Sub-distributors (AdminPartnersPage.tsx): form inputs, the permission picker, popups, the password
 * cell and the row's icon buttons.
 */

export const EMPTY = { fullName: "", username: "", email: "", phone: "", password: "", confirmPassword: "" };
export const MIN_PASSWORD = 8;

export const INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";
export const LABEL = "mb-1 block text-xs font-medium text-slate-600";
export const LINK_BUTTON = "text-xs font-medium text-indigo-600 hover:text-indigo-500 disabled:text-slate-400";

export const swalStyle = {
  background: "#ffffff",
  color: "#1e293b",
  confirmButtonColor: "#6366f1",
  cancelButtonColor: "#94a3b8",
};

export const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function PasswordInput({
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

/** Grouped checkboxes for the dashboard features an account may use (`groups`: what may be given —
 * vendorPermissions.ts permissionGroupsFor). */
export function PermissionPicker({
  selected,
  onChange,
  groups,
}: {
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  groups: VendorPermissionGroup[];
}) {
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
  const allKeys = groups.flatMap((g) => g.permissions.map((p) => p.key));

  return (
    <fieldset>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <legend className="text-sm font-semibold text-slate-800">
          Features{" "}
          <span className="font-normal text-slate-500">
            ({allKeys.filter((k) => selected.has(k)).length} of {allKeys.length} selected)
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
      <p className="mb-4 text-xs text-slate-500">Tick the features this account can use on its own dashboard.</p>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((group) => {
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
                  These change the game for every player on the site, not just this account's.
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
export function Modal({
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

export const CANCEL_BUTTON =
  "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50";
export const SAVE_BUTTON =
  "flex items-center gap-1.5 rounded-lg bg-purple-600 px-5 py-2 text-sm font-medium text-white hover:bg-purple-500 disabled:opacity-50";

/**
 * "Dashboard access" popup — for a new Vendor (Add Vendor) and for "Edit access" on an existing one.
 * The Save button appears at the bottom as soon as at least one feature is ticked.
 */
export function AccessModal({
  vendorName,
  groups,
  selected,
  onChange,
  saving,
  error,
  errorHint,
  onSave,
  onClose,
}: {
  vendorName: string;
  /** What may be given (vendorPermissions.ts permissionGroupsFor). */
  groups: VendorPermissionGroup[];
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
          Choose what <span className="font-medium text-slate-700">{vendorName || "this account"}</span> can use on their dashboard.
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
      <PermissionPicker selected={selected} onChange={onChange} groups={groups} />
    </Modal>
  );
}

/** "Edit profile" popup: full name, email, phone (the username can't change). `save` sends it. */
export function ProfileModal<T>({
  vendor,
  kindLabel = "Vendor",
  save: send,
  onSaved,
  onClose,
}: {
  vendor: { username: string; fullName: string | null; email: string | null; phone: string | null };
  kindLabel?: string;
  save: (payload: { fullName: string; email: string; phone: string }) => Promise<T>;
  onSaved: (v: T) => void;
  onClose: () => void;
}) {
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
      onSaved(await send({ fullName: fullName.trim(), email: email.trim(), phone: phone.trim() }));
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
          {kindLabel} <span className="font-medium text-slate-700">{vendor.username}</span>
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
export function IconAction({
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
export function PasswordCell({ password }: { password: string | null }) {
  const [shown, setShown] = useState(false);
  if (!password) return <span className="text-xs text-slate-400" title="Not shown — not stored, or no permission to view it">-</span>;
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
export async function showCredentials(title: string, username: string, password: string) {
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

