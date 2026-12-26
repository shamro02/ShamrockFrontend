import { FormEvent, Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Swal from "sweetalert2";
import { ChevronDown, KeyRound, ShieldCheck, Trash2, UserPen, UserPlus, Flame, Gamepad2, Wallet, Power, ArrowRightLeft } from "lucide-react";
import { useDashboard } from "./dashboardContext";
import { MoveModal } from "./MoveModal";
import { VendorGamesModal } from "./VendorGamesModal";
import { VendorBalanceModal } from "./vendorBalance";
import { formatBalance } from "./format";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, Partner, Vendor, VendorStatusFilter } from "./adminApi";
import {
  EMPTY,
  MIN_PASSWORD,
  FormRow,
  Modal,
  CANCEL_BUTTON,
  SAVE_BUTTON,
  INPUT,
  swalStyle,
  apiError,
  PasswordInput,
  AccessModal,
  ProfileModal,
  IconAction,
  PasswordCell,
  showCredentials,
} from "./accountUi";
import { useLiveEvent, useStaffBalanceLive } from "./liveEvents";
import { SearchBox } from "./SearchBox";
import { DEFAULT_VENDOR_PERMISSIONS, VENDOR_PERMISSION_LABELS, permissionGroupsFor } from "./vendorPermissions";

/**
 * Vendors — the Super Admin's (Vendor → Add Vendor), a sub-distributor's own vendors, and a
 * distributor's (view only: the vendors of its sub-distributors).
 *  - Super Admin: every vendor; a new vendor must go under a sub-distributor (dropdown); Move puts a
 *    vendor under another sub-distributor; Balance and Games & RTP.
 *  - Sub-distributor: its own vendors — create, edit, reset password, switch on / off, delete, as far
 *    as its own permissions (accounts.*) allow; it can give anything a vendor may hold except the
 *    Super-Admin-only ones (view passwords, Earnings, site-wide settings).
 *  - Distributor: view only.
 * Original notes (Super Admin):
 *  - The form: the Vendor's details; "Add Vendor" opens the Dashboard access popup, whose Save
 *    creates the Vendor.
 *  - Below it, the Vendors table with Active / Deleted / All tabs. Each row: the password (hidden as
 *    ****** until clicked) and icon buttons — Edit access, Games & RTP (VendorGamesModal.tsx), Reset
 *    password, Edit profile, Delete.
 *    A deleted Vendor moves to the Deleted tab, where Purge removes it from the database for good.
 * The server checks everything again (backEnd vendorsController.ts).
 */

const STATUS_TABS: { id: VendorStatusFilter; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "deleted", label: "Deleted" },
  { id: "all", label: "All" },
];

export function AdminAddVendorPage() {
  const { isAdmin, role, can } = useDashboard();
  const isSub = role === "sub_distributor";
  // what may be given to a vendor: the Super Admin anything (no Reward, no "accounts" group); a
  // sub-distributor anything a vendor may hold except the Super-Admin-only ones
  const groups = useMemo(() => permissionGroupsFor("vendor", isAdmin), [isAdmin]);
  const givable = useMemo(() => groups.flatMap((g) => g.permissions.map((p) => p.key)), [groups]);
  const defaultPerms = () => new Set(DEFAULT_VENDOR_PERMISSIONS.filter((k) => givable.includes(k)));
  // who may do what on this page (the server checks it all again)
  const canCreate = isAdmin || (isSub && can("accounts.create"));
  const manage = (permission: string) => isAdmin || (isSub && can(permission));
  const showPasswords = isAdmin || (isSub && can("accounts.view_password"));
  const showTreeColumns = !isSub;
  const [form, setForm] = useState(EMPTY);
  // a new Vendor starts with the default access, pre-ticked (vendorPermissions.ts)
  const [permissions, setPermissions] = useState<Set<string>>(defaultPerms);
  // Super Admin: the sub-distributor a new vendor goes under (required), and the list to choose from
  const [subDistributorId, setSubDistributorId] = useState("");
  const [subDistributors, setSubDistributors] = useState<Partner[]>([]);
  // Super Admin / distributor: one sub-distributor's vendors ("none" = unassigned, Super Admin only)
  const [subFilter, setSubFilter] = useState("");
  /** Super Admin: "Move" a vendor under another sub-distributor. */
  const [moving, setMoving] = useState<Vendor | null>(null);
  useEffect(() => {
    if (isSub) return;
    adminApi.listPartners("sub-distributors").then(setSubDistributors).catch(() => setSubDistributors([]));
  }, [isSub]);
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
  /** The add-vendor popup — opened by "Add vendor" (like "Generate player"). */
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
      .listVendors(which, subFilter ? { subDistributorId: subFilter } : {})
      .then(setVendors)
      .catch(() => setLoadError("Couldn't load the vendors."))
      .finally(() => setLoading(false));
  }, [subFilter]);

  useEffect(() => {
    load(status);
  }, [status, load]);

  // live: a Vendor changed its own password (Profile → Change password) → re-fetch quietly so the
  // Password column shows the new one straight away (the event itself carries no password)
  useLiveEvent((e) => {
    if (e.type !== "vendor" || e.data.change !== "password" || !isAdmin) return;
    adminApi
      .listVendors(status, subFilter ? { subDistributorId: subFilter } : {})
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
    if (isAdmin && !subDistributorId) {
      setError("Choose the sub-distributor this vendor belongs to");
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
        password: form.password,
        confirmPassword: form.confirmPassword,
        // in the list's order
        permissions: givable.filter((k) => permissions.has(k)),
        ...(isAdmin ? { subDistributorId } : {}),
      });
      // newest first, like the server's list (the Deleted tab doesn't show new vendors)
      if (status !== "deleted") setVendors((list) => [vendor, ...list]);
      setForm(EMPTY);
      setPermissions(defaultPerms());
      setSubDistributorId("");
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
      const keys = givable.filter((k) => editAccess.selected.has(k));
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

  const toggleDisabled = async (v: Vendor) => {
    const off = !v.disabled;
    const ok = await Swal.fire({
      title: off ? `Switch off ${v.username}?` : `Switch on ${v.username}?`,
      text: off ? "The vendor can't log in to its dashboard until it's switched on again." : "The vendor can log in again.",
      icon: "question",
      showCancelButton: true,
      confirmButtonText: off ? "Switch off" : "Switch on",
      ...swalStyle,
    });
    if (!ok.isConfirmed) return;
    try {
      replaceVendor(await adminApi.setVendorDisabled(v._id, off));
    } catch (err) {
      await Swal.fire({ title: "Couldn't change it", text: apiError(err, "Please try again."), icon: "error", ...swalStyle });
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

  // Balance: a sub-distributor gives to / takes back from its own vendors; the admin can look
  const showBalance = isAdmin || isSub;
  // live: a vendor's balance changed (its sub-distributor gave / took back, or it gave its players)
  useStaffBalanceLive((p) =>
    setVendors((list) => (list.some((x) => x._id === p.accountId) ? list.map((x) => (x._id === p.accountId ? { ...x, vendorBalance: p.balance } : x)) : list))
  );
  const columnCount = 6 + (showPasswords ? 1 : 0) + (showTreeColumns ? 1 : 0) + (showBalance ? 1 : 0);

  return (
    <div>
      <AdminPageHeader
        title="Vendors"
        description={
          isAdmin
            ? "Add vendors under a sub-distributor, choose their dashboard access, and manage them."
            : isSub
              ? "Your vendors: add them, choose their dashboard access, and manage them."
              : "The vendors of your sub-distributors."
        }
        actions={
          // like "Generate player": the form opens in a popup
          canCreate && <button
            type="button"
            onClick={() => {
              setShowForm(true);
              setError(null);
              setSuccess(null);
            }}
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
        {/* Super Admin / distributor: one sub-distributor's vendors */}
        {showTreeColumns && (
          <select
            aria-label="Filter by sub-distributor"
            value={subFilter}
            onChange={(e) => setSubFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
          >
            <option value="">All sub-distributors</option>
            {isAdmin && <option value="none">Unassigned (not in the tree yet)</option>}
            {subDistributors.map((d) => (
              <option key={d._id} value={d._id}>
                {d.username}
              </option>
            ))}
          </select>
        )}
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
              {showPasswords && <th className="px-3 py-2">Password</th>}
              <th className="px-3 py-2">Nick name</th>
              {showTreeColumns && <th className="px-3 py-2">Sub-distributor</th>}
              <th className="px-3 py-2">Players</th>
              {showBalance && <th className="px-3 py-2">Balance</th>}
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
                      {showPasswords && (
                        <td className="px-3 py-2">
                          <PasswordCell password={v.password} />
                        </td>
                      )}
                      <td className="px-3 py-2 text-slate-700">{v.fullName ?? "-"}</td>
                      {showTreeColumns && (
                        <td className="px-3 py-2 text-slate-600">
                          {v.subDistributorUsername ?? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">unassigned</span>}
                        </td>
                      )}
                      <td className="px-3 py-2 font-medium text-slate-700">{v.playerCount ?? 0}</td>
                      {showBalance && (
                        <td className="whitespace-nowrap px-3 py-2 font-medium tabular-nums text-emerald-700">{formatBalance(v.vendorBalance ?? 0)}</td>
                      )}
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
                            {count} {count === 1 ? "permission" : "permissions"}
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
                            isAdmin && <button
                              type="button"
                              onClick={() => void purgeVendor(v)}
                              className="flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-500"
                            >
                              <Flame size={13} />
                              Purge
                            </button>
                          ) : (
                            <>
                              {manage("accounts.edit") && (
                                <IconAction
                                  label="Edit access"
                                  onClick={() => setEditAccess({ vendor: v, selected: new Set(v.permissions), saving: false, error: null })}
                                >
                                  <ShieldCheck size={16} />
                                </IconAction>
                              )}
                              {isAdmin && (
                                <>
                                  <IconAction label="Move to another sub-distributor" onClick={() => setMoving(v)}>
                                    <ArrowRightLeft size={16} />
                                  </IconAction>
                                  <IconAction label="Games & RTP" onClick={() => setEditGames(v)}>
                                    <Gamepad2 size={16} />
                                  </IconAction>
                                </>
                              )}
                              {showBalance && (
                                <IconAction label="Balance" onClick={() => setEditBalance(v)}>
                                  <Wallet size={16} />
                                </IconAction>
                              )}
                              {manage("accounts.reset_password") && (
                                <IconAction label="Reset password" onClick={() => void resetPassword(v)}>
                                  <KeyRound size={16} />
                                </IconAction>
                              )}
                              {manage("accounts.edit") && (
                                <IconAction label="Edit profile" onClick={() => setEditProfile(v)}>
                                  <UserPen size={16} />
                                </IconAction>
                              )}
                              {manage("accounts.disable") && (
                                <IconAction label={v.disabled ? "Switch on" : "Switch off"} onClick={() => void toggleDisabled(v)}>
                                  <Power size={16} />
                                </IconAction>
                              )}
                              {manage("accounts.delete") && (
                                <IconAction label="Delete" tone="danger" onClick={() => void deleteVendor(v)}>
                                  <Trash2 size={16} />
                                </IconAction>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    {open && (
                      <tr className="border-t border-slate-100 bg-indigo-50/40">
                        <td colSpan={columnCount} className="px-3 py-2">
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
                <td colSpan={columnCount} className="px-3 py-6 text-center text-slate-500">
                  {loadError ??
                    (vendorQuery && vendors.length > 0
                      ? `No vendors match "${vendorSearch.trim()}".`
                      : status === "deleted"
                        ? "No deleted vendors."
                        : canCreate
                          ? "No vendors yet — add the first one with \"Add vendor\"."
                          : "No vendors yet.")}
                </td>
              </tr>
            )}
            {loading && (
              <tr>
                <td colSpan={columnCount} className="px-3 py-6 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* ---------------- popups ---------------- */}
      {/* the add-vendor form (opened by "Add vendor"); its button opens Dashboard access next */}
      {showForm && !accessOpen && (
        <Modal
          title="Add vendor"
          subtitle="Fill in the vendor's details, then choose its dashboard access."
          onClose={() => setShowForm(false)}
          footer={
            <>
              {error && (
                <p role="alert" className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowForm(false)} className={CANCEL_BUTTON}>
                  Cancel
                </button>
                <button type="submit" form="add-vendor-form" disabled={saving} className={SAVE_BUTTON}>
                  <UserPlus size={16} />
                  Next: dashboard access
                </button>
              </div>
            </>
          }
        >
          <form id="add-vendor-form" onSubmit={submit} className="space-y-3">
            {/* Super Admin: every vendor sits under a sub-distributor — choose which (required) */}
            {isAdmin && (
              <FormRow
                label="Sub-distributor"
                htmlFor="vendor-sub"
                required
                hint={subDistributors.length === 0 ? "No sub-distributors yet — create one first (Network → Sub-distributors)." : undefined}
              >
                <select id="vendor-sub" required value={subDistributorId} onChange={(e) => setSubDistributorId(e.target.value)} className={INPUT}>
                  <option value="">Select…</option>
                  {subDistributors.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.fullName ? `${d.fullName} (${d.username})` : d.username}
                      {d.parentUsername ? ` — under ${d.parentUsername}` : ""}
                    </option>
                  ))}
                </select>
              </FormRow>
            )}
            <FormRow label="Nick name" htmlFor="vendor-fullname">
              <input id="vendor-fullname" autoFocus maxLength={80} value={form.fullName} onChange={(e) => set("fullName")(e.target.value)} placeholder="Optional" className={INPUT} />
            </FormRow>
            <FormRow label="Username" htmlFor="vendor-username" required>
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
            </FormRow>
            <FormRow label="Password" htmlFor="vendor-password" required>
              <PasswordInput id="vendor-password" value={form.password} onChange={set("password")} placeholder={`At least ${MIN_PASSWORD} characters`} />
            </FormRow>
            <FormRow label="Confirm password" htmlFor="vendor-confirm" required>
              <PasswordInput id="vendor-confirm" value={form.confirmPassword} onChange={set("confirmPassword")} placeholder="Type the password again" />
            </FormRow>
          </form>
        </Modal>
      )}
      {accessOpen && (
        <AccessModal
          vendorName={form.username.trim()}
          groups={groups}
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
          groups={groups}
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
      {moving && (
        <MoveModal
          account={{ id: moving._id, username: moving.username, currentParentId: moving.subDistributorId ?? null }}
          targetKind="sub-distributors"
          onMoved={() => {
            setMoving(null);
            load(status);
          }}
          onClose={() => setMoving(null)}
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
        <ProfileModal<Vendor>
          vendor={editProfile}
          save={(payload) => adminApi.updateVendor(editProfile._id, payload)}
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
