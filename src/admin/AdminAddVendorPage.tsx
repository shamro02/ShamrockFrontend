import { FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Swal from "sweetalert2";
import { ArrowRightLeft, ChevronDown, Flame, Gamepad2, KeyRound, LogIn, Power, RotateCcw, ShieldCheck, Store, Trash2, UserPen, UserPlus, Wallet } from "lucide-react";
import { useDashboard } from "./dashboardContext";
import { MoveModal } from "./MoveModal";
import { LoginDetailsModal, type LoginDetails } from "./LoginDetailsModal";
import { VendorGamesModal } from "./VendorGamesModal";
import { VendorBalanceModal } from "./vendorBalance";
import { formatBalance } from "./format";
import { CARD, CONTROL, DateRangePicker, GRAY_HEAD, GRAY_ICON, LabelSelect, Skel, SkeletonRows, useFitHeight, SuggestSearch } from "./tableUi";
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

type VendorSort = "newest" | "oldest" | "az" | "za" | "balance" | "players";
const byDate = (a: Vendor, b: Vendor) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
const VENDOR_SORTS: { id: VendorSort; label: string; compare: (a: Vendor, b: Vendor) => number }[] = [
  { id: "newest", label: "Newest first", compare: (a, b) => byDate(b, a) },
  { id: "oldest", label: "Oldest first", compare: byDate },
  { id: "az", label: "Username A–Z", compare: (a, b) => a.username.localeCompare(b.username) },
  { id: "za", label: "Username Z–A", compare: (a, b) => b.username.localeCompare(a.username) },
  { id: "balance", label: "Highest balance", compare: (a, b) => (b.vendorBalance ?? 0) - (a.vendorBalance ?? 0) || byDate(b, a) },
  { id: "players", label: "Most players", compare: (a, b) => (b.playerCount ?? 0) - (a.playerCount ?? 0) || byDate(b, a) },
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
  // the login link, username and password popup (a row's icon, or just after adding one)
  const [loginDetails, setLoginDetails] = useState<LoginDetails | null>(null);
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

  // live: a vendor's password changed or was saved at its login (the Super Admin / its sub-distributor
  // hears it) → re-fetch quietly, so the Password column and Login details show it
  useLiveEvent((e) => {
    if (e.type !== "staffAccount" || e.data.role !== "vendor") return;
    adminApi
      .listVendors(status, subFilter ? { subDistributorId: subFilter } : {})
      .then(setVendors)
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
      // its login details straight away — the password just typed
      setLoginDetails({ role: "vendor", username: vendor.username, password: form.password, fresh: true });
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

  // ---- filters (all on the loaded list; the sub-distributor filter asks the server) ----
  const [created, setCreated] = useState<{ from: string; to: string } | null>(null);
  const [sort, setSort] = useState<VendorSort>("newest");
  const rows = useMemo(() => {
    const from = created ? new Date(`${created.from}T00:00:00`).getTime() : null;
    const to = created ? new Date(`${created.to}T00:00:00`).getTime() + 864e5 : null;
    const list = shownVendors.filter((v) => {
      const at = new Date(v.createdAt).getTime();
      return (from === null || at >= from) && (to === null || at < to);
    });
    return [...list].sort(VENDOR_SORTS.find((x) => x.id === sort)!.compare);
  }, [shownVendors, created, sort]);
  const filterKey = `${vendorQuery}|${status}|${subFilter}|${created?.from}-${created?.to}|${sort}`;
  const filtersOn = vendorQuery !== "" || status !== "active" || subFilter !== "" || created !== null || sort !== "newest";
  const resetFilters = () => {
    setVendorSearch("");
    setStatus("active");
    setSubFilter("");
    setCreated(null);
    setSort("newest");
  };
  // the table fills the rest of the screen (under it: the count); only the table scrolls
  const tableBox = useRef<HTMLDivElement>(null);
  const footBox = useRef<HTMLDivElement>(null);
  const tableMax = useFitHeight(tableBox, footBox);
  useEffect(() => {
    tableBox.current?.scrollTo({ top: 0 });
  }, [filterKey]);

  const openAdd = () => {
    setShowForm(true);
    setError(null);
    setSuccess(null);
  };
  const description = isAdmin
    ? "Add vendors under a sub-distributor, choose their dashboard access, and manage them."
    : isSub
      ? "Your vendors: add them, choose their dashboard access, and manage them."
      : "The vendors of your sub-distributors.";
  const count = `${rows.length}${rows.length !== vendors.length ? ` of ${vendors.length}` : ""} ${vendors.length === 1 ? "vendor" : "vendors"}`;
  const td = "whitespace-nowrap px-1.5 py-1 sm:py-1.5 2xl:px-3";
  const head: { label: string; right?: boolean }[] = [
    { label: "Username" },
    ...(showPasswords ? [{ label: "Password" }] : []),
    { label: "Nick name" },
    ...(showTreeColumns ? [{ label: "Sub-distributor" }] : []),
    { label: "Players" },
    ...(showBalance ? [{ label: "Balance" }] : []),
    { label: "Permissions" },
    { label: "Status" },
    { label: "Created" },
    { label: "Actions", right: true },
  ];

  return (
    <div className="space-y-2 sm:space-y-3">
      {success && !showForm && (
        <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {success}
        </p>
      )}

      {/* Filters: one row on desktop (xl), a tidy grid below it */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6 xl:flex xl:items-stretch">
        <SuggestSearch value={vendorSearch} onChange={setVendorSearch} options={vendors.map((v) => ({ id: v.username, label: v.username, sub: v.fullName }))} placeholder="Search vendor..." ariaLabel="Search vendors by username or name" noun="vendors" className="col-span-2 md:col-span-3 xl:min-w-0 xl:flex-[1.3]" />

        {/* Super Admin / distributor: one sub-distributor's vendors */}
        {showTreeColumns && (
          <LabelSelect
            label="Sub-distributor"
            value={subFilter}
            options={[
              { id: "", label: "All sub-distributors" },
              ...(isAdmin ? [{ id: "none", label: "Unassigned" }] : []),
              ...subDistributors.map((d) => ({ id: d._id, label: d.username })),
            ]}
            onChange={setSubFilter}
            className="col-span-2 md:col-span-3 xl:min-w-0 xl:flex-1"
          />
        )}

        <div
          role="tablist"
          aria-label="Vendor status"
          className={`col-span-2 flex h-10 items-center gap-1 rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm ${showTreeColumns ? "md:col-span-2" : "md:col-span-3"} xl:flex-none`}
        >
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={status === tab.id}
              onClick={() => setStatus(tab.id)}
              className={`h-full flex-1 whitespace-nowrap rounded-md px-3 text-sm font-medium transition xl:flex-none 2xl:px-4 ${
                status === tab.id ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <DateRangePicker
          value={created}
          onApply={setCreated}
          onClear={() => setCreated(null)}
          placeholder="Created dates"
          title="Created between"
          className="col-span-1 md:col-span-2 xl:min-w-0 xl:flex-1"
        />
        <LabelSelect label="Sort" value={sort} options={VENDOR_SORTS} onChange={setSort} className="col-span-1 md:col-span-1 xl:min-w-0 xl:flex-1" />
        <button
          type="button"
          onClick={resetFilters}
          disabled={!filtersOn}
          title="Reset filters"
          className={`col-span-2 flex items-center justify-center gap-2 px-3 font-medium disabled:opacity-60 md:col-span-1 xl:flex-none 2xl:px-4 ${CONTROL}`}
        >
          <RotateCcw size={16} className="text-slate-600" />
          <span className="md:sr-only 2xl:not-sr-only">Reset filters</span>
        </button>
      </div>

      {/* The directory */}
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:h-[60px] sm:flex-nowrap sm:px-4 sm:py-0 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 ${GRAY_ICON}`}>
              <Store className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Vendor directory</h2>
            <span className="hidden flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10 sm:inline">
              {loading ? "…" : count}
            </span>
          </div>
          {canCreate && (
            <button
              type="button"
              onClick={openAdd}
              className="ml-auto flex h-8 flex-shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-3 text-sm font-semibold text-white shadow-sm hover:brightness-110 sm:h-9 sm:px-4"
            >
              <UserPlus size={16} />
              Add vendor
            </button>
          )}
        </div>

        <p title={description} className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:truncate xl:whitespace-nowrap">
          <span className="mr-1 font-medium text-slate-800 sm:hidden">{loading ? "" : `${count} —`}</span>
          {description}
        </p>

        <div ref={tableBox} className="flex flex-col overflow-auto overscroll-contain" style={tableMax ? { height: tableMax } : undefined}>
          <table className="w-full min-w-[1040px] border-separate border-spacing-0 text-left text-sm sm:text-base">
            <thead className="text-xs font-semibold uppercase tracking-normal text-slate-600 sm:text-[13px] 2xl:tracking-wide">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-100 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
                {head.map((h) => (
                  <th key={h.label} className={`whitespace-nowrap px-1.5 py-2 first:pl-4 last:pr-3 2xl:px-3 2xl:last:pr-6 ${h.right ? "text-right" : ""}`}>
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
              {loading && <SkeletonRows cols={head.length} cell={td} firstCell={`${td} pl-4`} />}
              {!loading &&
                rows.map((v, i) => {
                  const open = expanded === v._id;
                  const permCount = v.permissions.length;
                  const deleted = Boolean(v.deletedAt);
                  return (
                    <Fragment key={v._id}>
                      <tr className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"} ${deleted ? "text-slate-400" : ""}`}>
                        <td className={`${td} pl-4 font-semibold ${deleted ? "text-slate-500 line-through" : "text-slate-900"}`}>{v.username}</td>
                        {showPasswords && (
                          <td className={td}>
                            <PasswordCell password={v.password} />
                          </td>
                        )}
                        <td className={`${td} max-w-[9rem] truncate text-slate-700 2xl:max-w-none`} title={v.fullName || undefined}>
                          {v.fullName || "-"}
                        </td>
                        {showTreeColumns && (
                          <td className={`${td} text-slate-700`}>
                            {v.subDistributorUsername ?? <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">unassigned</span>}
                          </td>
                        )}
                        <td className={`${td} font-medium tabular-nums text-slate-800`}>{v.playerCount ?? 0}</td>
                        {showBalance && <td className={`${td} font-semibold tabular-nums text-emerald-700`}>{formatBalance(v.vendorBalance ?? 0)}</td>}
                        <td className={td}>
                          {permCount === 0 ? (
                            <span className="text-xs text-slate-400">None</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setExpanded(open ? null : v._id)}
                              aria-expanded={open}
                              className="flex items-center gap-1 whitespace-nowrap rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-sky-100 hover:bg-sky-100"
                            >
                              {permCount}
                              {/* short on smaller screens so every column fits */}
                              <span className="2xl:hidden">{permCount === 1 ? "perm" : "perms"}</span>
                              <span className="hidden 2xl:inline">{permCount === 1 ? "permission" : "permissions"}</span>
                              <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />
                            </button>
                          )}
                        </td>
                        <td className={td}>
                          {deleted ? (
                            <span className="rounded-md bg-rose-500 px-2 py-0.5 text-xs font-semibold text-white">deleted</span>
                          ) : v.disabled ? (
                            <span className="rounded-md bg-slate-400 px-2 py-0.5 text-xs font-semibold text-white">off</span>
                          ) : (
                            <span className="rounded-md bg-sky-500 px-2 py-0.5 text-xs font-semibold text-white">active</span>
                          )}
                        </td>
                        <td className={`${td} text-[13px] tabular-nums text-slate-600 2xl:text-sm`} title={new Date(v.createdAt).toLocaleString()}>
                          {new Date(v.createdAt).toLocaleDateString()}
                        </td>
                        <td className={`${td} pr-3 2xl:pr-6`}>
                          <div className="flex justify-end gap-0.5 2xl:gap-1.5 [&_button]:h-6 [&_button]:w-6 [&_button]:rounded-md 2xl:[&_button]:h-7 2xl:[&_button]:w-7">
                            {deleted ? (
                              isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => void purgeVendor(v)}
                                  className="flex !w-auto items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-500"
                                >
                                  <Flame size={12} />
                                  Purge
                                </button>
                              )
                            ) : (
                              <>
                                <IconAction label="Login details" onClick={() => setLoginDetails({ role: "vendor", username: v.username, password: v.password ?? null, canView: showPasswords })}>
                                  <LogIn size={14} />
                                </IconAction>
                                {manage("accounts.edit") && (
                                  <IconAction label="Edit access" onClick={() => setEditAccess({ vendor: v, selected: new Set(v.permissions), saving: false, error: null })}>
                                    <ShieldCheck size={14} />
                                  </IconAction>
                                )}
                                {isAdmin && (
                                  <>
                                    <IconAction label="Move to another sub-distributor" onClick={() => setMoving(v)}>
                                      <ArrowRightLeft size={14} />
                                    </IconAction>
                                    <IconAction label="Games & RTP" onClick={() => setEditGames(v)}>
                                      <Gamepad2 size={14} />
                                    </IconAction>
                                  </>
                                )}
                                {showBalance && (
                                  <IconAction label="Balance" onClick={() => setEditBalance(v)}>
                                    <Wallet size={14} />
                                  </IconAction>
                                )}
                                {manage("accounts.reset_password") && (
                                  <IconAction label="Reset password" onClick={() => void resetPassword(v)}>
                                    <KeyRound size={14} />
                                  </IconAction>
                                )}
                                {manage("accounts.edit") && (
                                  <IconAction label="Edit profile" onClick={() => setEditProfile(v)}>
                                    <UserPen size={14} />
                                  </IconAction>
                                )}
                                {manage("accounts.disable") && (
                                  <IconAction label={v.disabled ? "Switch on" : "Switch off"} onClick={() => void toggleDisabled(v)}>
                                    <Power size={14} />
                                  </IconAction>
                                )}
                                {manage("accounts.delete") && (
                                  <IconAction label="Delete" tone="danger" onClick={() => void deleteVendor(v)}>
                                    <Trash2 size={14} />
                                  </IconAction>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-sky-50/50">
                          <td colSpan={columnCount} className="px-4 py-2">
                            <div className="flex flex-wrap gap-1.5">
                              {v.permissions.map((key) => (
                                <span key={key} className="rounded-md border border-sky-200 bg-white px-2 py-0.5 text-xs text-sky-800">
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
            </tbody>
          </table>
          {!loading && rows.length === 0 && (
            <div className="flex flex-1 items-center justify-center bg-white px-3 py-8 text-center">
              {loading ? (
                <p className="text-sm text-slate-500">Loading…</p>
              ) : loadError ? (
                <p className="text-sm text-rose-600">{loadError}</p>
              ) : vendors.length === 0 && status !== "deleted" && !subFilter ? (
                // nothing at all yet: the empty state with its own Add button
                <div className="flex flex-col items-center gap-1.5">
                  <Store className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
                  <p className="text-lg font-bold text-slate-900">No vendors yet</p>
                  {canCreate && (
                    <>
                      <p className="text-sm text-slate-500">Add your first vendor to get started.</p>
                      <button
                        type="button"
                        onClick={openAdd}
                        className="mt-2 flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-5 text-sm font-semibold text-white shadow-sm hover:brightness-110"
                      >
                        <UserPlus size={17} />
                        Add vendor
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  {status === "deleted" && vendors.length === 0 ? "No deleted vendors." : "No vendors match these filters."}
                </p>
              )}
            </div>
          )}
        </div>

        {/* the count (no paging: every row is in the table, which scrolls) */}
        <div ref={footBox} className="border-t border-slate-200 bg-white px-3 py-2 sm:px-4">
          <p className="text-sm text-slate-600">{loading ? <Skel className="w-28" /> : count}</p>
        </div>
      </section>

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
      {loginDetails && <LoginDetailsModal details={loginDetails} onClose={() => setLoginDetails(null)} />}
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
