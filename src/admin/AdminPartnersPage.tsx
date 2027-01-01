import { FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Swal from "sweetalert2";
import {
  ArrowRightLeft,
  ChevronDown,
  Flame,
  KeyRound,
  LogIn,
  Network,
  Power,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPen,
  UserPlus,
  Wallet,
} from "lucide-react";
import { VendorBalanceModal } from "./vendorBalance";
import { useLiveEvent, useStaffBalanceLive } from "./liveEvents";
import { formatBalance } from "./format";
import { adminApi, Partner, PartnerKind, VendorStatusFilter } from "./adminApi";
import { useDashboard } from "./dashboardContext";
import { CARD, CONTROL, DateRangePicker, GRAY_HEAD, GRAY_ICON, LabelSelect, Skel, SkeletonRows, useFitHeight, SuggestSearch } from "./tableUi";
import { MoveModal } from "./MoveModal";
import { LoginDetailsModal, type LoginDetails } from "./LoginDetailsModal";
import { DEFAULT_PARTNER_PERMISSIONS, VENDOR_PERMISSION_LABELS, permissionGroupsFor } from "./vendorPermissions";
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

/**
 * Network → Distributors / Sub-distributors (the staff tree above the vendors).
 *  - Distributors: Super Admin only. A distributor sits directly under the Super Admin.
 *  - Sub-distributors: the Super Admin (every one; a new one must go under a distributor, and Move
 *    puts one under another distributor) and a distributor (its own — always under itself).
 * A distributor manages its sub-distributors only as far as its own permissions allow (accounts.*),
 * and can give anything a sub-distributor may hold except the Super-Admin-only ones (view passwords,
 * Earnings). The server checks everything again
 * (backEnd partnersController.ts).
 */

const STATUS_TABS: { id: VendorStatusFilter; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "deleted", label: "Deleted" },
  { id: "all", label: "All" },
];

const TEXT: Record<PartnerKind, { one: string; One: string; many: string; Many: string }> = {
  distributors: { one: "distributor", One: "Distributor", many: "distributors", Many: "Distributors" },
  "sub-distributors": { one: "sub-distributor", One: "Sub-distributor", many: "sub-distributors", Many: "Sub-distributors" },
};

type PartnerSort = "newest" | "oldest" | "az" | "za" | "balance" | "vendors" | "players";
const byDate = (a: Partner, b: Partner) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
const SORTS: { id: PartnerSort; label: string; compare: (a: Partner, b: Partner) => number }[] = [
  { id: "newest", label: "Newest first", compare: (a, b) => byDate(b, a) },
  { id: "oldest", label: "Oldest first", compare: byDate },
  { id: "az", label: "Username A–Z", compare: (a, b) => a.username.localeCompare(b.username) },
  { id: "za", label: "Username Z–A", compare: (a, b) => b.username.localeCompare(a.username) },
  { id: "balance", label: "Highest balance", compare: (a, b) => (b.balance ?? 0) - (a.balance ?? 0) || byDate(b, a) },
  { id: "vendors", label: "Most vendors", compare: (a, b) => (b.vendorCount ?? 0) - (a.vendorCount ?? 0) || byDate(b, a) },
  { id: "players", label: "Most players", compare: (a, b) => (b.playerCount ?? 0) - (a.playerCount ?? 0) || byDate(b, a) },
];


export function AdminPartnersPage({ kind }: { kind: PartnerKind }) {
  const { isAdmin, role, can } = useDashboard();
  const t = TEXT[kind];
  const isSubKind = kind === "sub-distributors";
  // the Super Admin manages everything; a distributor its own sub-distributors, as its permissions allow
  const manage = (permission: string) => isAdmin || (role === "distributor" && isSubKind && can(permission));
  const canCreate = manage("accounts.create");
  const showPasswords = manage("accounts.view_password");
  const groups = useMemo(() => permissionGroupsFor("partner", isAdmin), [isAdmin]);
  const givable = useMemo(() => groups.flatMap((g) => g.permissions.map((p) => p.key)), [groups]);
  const defaultPerms = useCallback(() => new Set(DEFAULT_PARTNER_PERMISSIONS.filter((k) => givable.includes(k))), [givable]);

  const [status, setStatus] = useState<VendorStatusFilter>("active");
  const [accounts, setAccounts] = useState<Partner[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const shown = query
    ? accounts.filter((a) => a.username.toLowerCase().includes(query) || (a.fullName ?? "").toLowerCase().includes(query))
    : accounts;
  // Super Admin: the distributors (to choose a new sub-distributor's, and to filter)
  const [distributors, setDistributors] = useState<Partner[]>([]);
  const [distFilter, setDistFilter] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [parentId, setParentId] = useState("");
  const [permissions, setPermissions] = useState<Set<string>>(defaultPerms);
  const [accessOpen, setAccessOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editAccess, setEditAccess] = useState<{ account: Partner; selected: Set<string>; saving: boolean; error: string | null } | null>(null);
  const [editProfile, setEditProfile] = useState<Partner | null>(null);
  // the login link, username and password popup (a row's icon, or just after adding one)
  const [loginDetails, setLoginDetails] = useState<LoginDetails | null>(null);
  const [moving, setMoving] = useState<Partner | null>(null);
  /** "Balance": give to / take back from it — its own parent (the admin for a distributor); the
   * admin can also look at a sub-distributor's (the server decides who may change it). */
  const [editBalance, setEditBalance] = useState<Partner | null>(null);
  const showBalance = isAdmin || (role === "distributor" && isSubKind);
  // live: a balance in this table changed → show it at once
  useStaffBalanceLive((p) => setAccounts((list) => (list.some((x) => x._id === p.accountId) ? list.map((x) => (x._id === p.accountId ? { ...x, balance: p.balance } : x)) : list)));

  const set = (key: keyof typeof EMPTY) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    if (isAdmin && isSubKind) adminApi.listPartners("distributors").then(setDistributors).catch(() => setDistributors([]));
  }, [isAdmin, isSubKind]);

  const load = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    adminApi
      .listPartners(kind, status, distFilter || undefined)
      .then(setAccounts)
      .catch(() => setLoadError(`Couldn't load the ${t.many}.`))
      .finally(() => setLoading(false));
  }, [kind, status, distFilter, t.many]);
  useEffect(load, [load]);
  // live: one of these accounts' passwords changed or was saved at its login (the Super Admin / its
  // distributor hears it) → re-fetch quietly, so the Password column and Login details show it
  useLiveEvent((e) => {
    if (e.type !== "staffAccount" || e.data.role !== (isSubKind ? "sub_distributor" : "distributor")) return;
    adminApi
      .listPartners(kind, status, distFilter || undefined)
      .then(setAccounts)
      .catch(() => {});
  });

  // switching between the two pages: start clean
  useEffect(() => {
    setShowForm(false);
    setForm(EMPTY);
    setParentId("");
    setSuccess(null);
    setDistFilter("");
    setPermissions(defaultPerms());
  }, [kind, defaultPerms]);

  const replace = (a: Partner) =>
    setAccounts((list) => {
      const belongs = status === "all" || (status === "deleted" ? Boolean(a.deletedAt) : !a.deletedAt);
      return belongs ? list.map((x) => (x._id === a._id ? { ...x, ...a } : x)) : list.filter((x) => x._id !== a._id);
    });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (form.password.length < MIN_PASSWORD) return setError(`Password must be at least ${MIN_PASSWORD} characters`);
    if (form.password !== form.confirmPassword) return setError("Passwords don't match");
    if (isAdmin && isSubKind && !parentId) return setError("Choose the distributor this sub-distributor belongs to");
    setAccessError(null);
    setAccessOpen(true);
  };

  const create = async () => {
    if (saving || permissions.size === 0) return;
    setSaving(true);
    setAccessError(null);
    try {
      const account = await adminApi.createPartner(kind, {
        fullName: form.fullName.trim(),
        username: form.username.trim(),
        password: form.password,
        confirmPassword: form.confirmPassword,
        permissions: givable.filter((k) => permissions.has(k)),
        ...(isAdmin && isSubKind ? { parentId } : {}),
      });
      setAccessOpen(false);
      setShowForm(false);
      setForm(EMPTY);
      setParentId("");
      setPermissions(defaultPerms());
      setSuccess(`${t.one[0].toUpperCase()}${t.one.slice(1)} "${account.username}" added.`);
      // its login details straight away — the password just typed
      setLoginDetails({ role: isSubKind ? "sub_distributor" : "distributor", username: account.username, password: form.password, fresh: true });
      load();
    } catch (err) {
      setAccessError(apiError(err, `Couldn't add the ${t.one}.`));
    } finally {
      setSaving(false);
    }
  };

  const saveAccess = async () => {
    if (!editAccess || editAccess.saving || editAccess.selected.size === 0) return;
    setEditAccess({ ...editAccess, saving: true, error: null });
    try {
      replace(await adminApi.updatePartnerPermissions(kind, editAccess.account._id, givable.filter((k) => editAccess.selected.has(k))));
      setEditAccess(null);
    } catch (err) {
      setEditAccess((cur) => (cur ? { ...cur, saving: false, error: apiError(err, "Couldn't save the access.") } : cur));
    }
  };

  const confirm = (title: string, text: string, confirmButtonText: string, danger = false) =>
    Swal.fire({
      title,
      text,
      icon: danger ? "warning" : "question",
      showCancelButton: true,
      confirmButtonText,
      ...swalStyle,
      ...(danger ? { confirmButtonColor: "#e11d48" } : {}),
    }).then((r) => r.isConfirmed);

  const fail = (title: string, err: unknown) => Swal.fire({ title, text: apiError(err, "Please try again."), icon: "error", ...swalStyle });

  const resetPassword = async (a: Partner) => {
    if (!(await confirm(`Reset the password of ${a.username}?`, "A new password is made; the old one stops working.", "Reset password"))) return;
    try {
      const { credentials, account } = await adminApi.resetPartnerPassword(kind, a._id);
      replace(account);
      await showCredentials("Password reset", credentials.username, credentials.password);
    } catch (err) {
      await fail("Couldn't reset the password", err);
    }
  };

  const toggleDisabled = async (a: Partner) => {
    const off = !a.disabled;
    const text = off
      ? `${a.username} — and every account under it — can't log in until it's switched on again.`
      : `${a.username} can log in again.`;
    if (!(await confirm(off ? `Switch off ${a.username}?` : `Switch on ${a.username}?`, text, off ? "Switch off" : "Switch on"))) return;
    try {
      replace(await adminApi.setPartnerDisabled(kind, a._id, off));
    } catch (err) {
      await fail("Couldn't change it", err);
    }
  };

  const remove = async (a: Partner) => {
    if (!(await confirm(`Delete ${a.username}?`, "It can't log in any more and moves to the Deleted tab. Only possible when nothing is under it.", "Delete", true))) return;
    try {
      replace(await adminApi.deletePartner(kind, a._id));
    } catch (err) {
      await fail(`Couldn't delete the ${t.one}`, err);
    }
  };

  const purge = async (a: Partner) => {
    if (!(await confirm(`Permanently purge ${a.username}?`, "This removes the account from the database. It can't be undone.", "Purge", true))) return;
    try {
      await adminApi.purgePartner(kind, a._id);
      setAccounts((list) => list.filter((x) => x._id !== a._id));
    } catch (err) {
      await fail(`Couldn't purge the ${t.one}`, err);
    }
  };

  const columns = 8 + (showBalance ? 1 : 0) + (showPasswords ? 1 : 0) + (isAdmin && isSubKind ? 1 : 0) + (isSubKind ? 0 : 1);

  // filters on the loaded list: created between two days, the order, and one page at a time
  const [created, setCreated] = useState<{ from: string; to: string } | null>(null);
  const [sort, setSort] = useState<PartnerSort>("newest");
  const filtered = useMemo(() => {
    const from = created ? new Date(`${created.from}T00:00:00`).getTime() : null;
    const to = created ? new Date(`${created.to}T00:00:00`).getTime() + 864e5 : null;
    const list = shown.filter((a) => {
      const at = new Date(a.createdAt).getTime();
      return (from === null || at >= from) && (to === null || at < to);
    });
    const by = SORTS.find((s) => s.id === sort)!.compare;
    return [...list].sort(by);
  }, [shown, created, sort]);
  const filterKey = `${query}|${status}|${distFilter}|${created?.from}-${created?.to}|${sort}`;
  const rows = filtered;
  const filtersOn = query !== "" || status !== "active" || distFilter !== "" || created !== null || sort !== "newest";
  const resetFilters = () => {
    setSearch("");
    setStatus("active");
    setDistFilter("");
    setCreated(null);
    setSort("newest");
  };

  // the table fills the rest of the screen (under it: the pager); only the table scrolls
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
  const description =
    kind === "distributors"
      ? "Distributors sit directly under you. Each one creates and watches its own sub-distributors."
      : isAdmin
        ? "Sub-distributors sit under a distributor. Each one creates and watches its own vendors."
        : "Your sub-distributors. Each one creates and watches its own vendors.";
  const count = `${filtered.length}${filtered.length !== accounts.length ? ` of ${accounts.length}` : ""} ${accounts.length === 1 ? t.one : t.many}`;
  const td = "whitespace-nowrap px-2 py-1 sm:py-1.5 2xl:px-3";
  const head: { label: string; right?: boolean }[] = [
    { label: "Username" },
    ...(showPasswords ? [{ label: "Password" }] : []),
    { label: "Nick name" },
    ...(isAdmin && isSubKind ? [{ label: "Distributor" }] : []),
    ...(!isSubKind ? [{ label: "Sub-dist." }] : []),
    ...(showBalance ? [{ label: "Balance" }] : []),
    { label: "Vendors" },
    { label: "Players" },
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
        <SuggestSearch value={search} onChange={setSearch} options={accounts.map((a) => ({ id: a.username, label: a.username, sub: a.fullName }))} placeholder={`Search ${t.one}...`} ariaLabel={`Search ${t.many} by username or name`} noun={t.many} className="col-span-2 md:col-span-3 xl:min-w-0 xl:flex-[1.3]" />

        <div
          role="tablist"
          aria-label="Status"
          className="col-span-2 flex h-10 items-center gap-1 rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm md:col-span-3 xl:flex-none"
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

        {isAdmin && isSubKind && (
          <LabelSelect
            label="Distributor"
            value={distFilter}
            options={[{ id: "", label: "All distributors" }, ...distributors.map((d) => ({ id: d._id, label: d.username }))]}
            onChange={setDistFilter}
            className="col-span-2 md:col-span-2 xl:min-w-0 xl:flex-1"
          />
        )}
        <DateRangePicker
          value={created}
          onApply={setCreated}
          onClear={() => setCreated(null)}
          placeholder="Created dates"
          title="Created between"
          className={`col-span-1 ${isAdmin && isSubKind ? "md:col-span-2" : "md:col-span-3"} xl:min-w-0 xl:flex-1`}
        />
        <LabelSelect
          label="Sort"
          value={sort}
          options={SORTS}
          onChange={setSort}
          className={`col-span-1 ${isAdmin && isSubKind ? "md:col-span-1" : "md:col-span-2"} xl:min-w-0 xl:flex-1`}
        />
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
              <Network className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">{t.One} directory</h2>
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
              Add {t.one}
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
                  <th key={h.label} className={`whitespace-nowrap px-2 py-2 first:pl-4 last:pr-3 2xl:px-3 2xl:last:pr-6 ${h.right ? "text-right" : ""}`}>
                    {h.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
              {loading && <SkeletonRows cols={head.length} cell={td} firstCell={`${td} pl-4`} />}
              {!loading &&
                rows.map((a, i) => {
                  const open = expanded === a._id;
                  const deleted = Boolean(a.deletedAt);
                  return (
                    <Fragment key={a._id}>
                      <tr className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"} ${deleted ? "text-slate-400" : ""}`}>
                        <td className={`${td} pl-4 font-semibold ${deleted ? "text-slate-500 line-through" : "text-slate-900"}`}>{a.username}</td>
                        {showPasswords && (
                          <td className={td}>
                            <PasswordCell password={a.password} />
                          </td>
                        )}
                        <td className={`${td} max-w-[9rem] truncate text-slate-700 2xl:max-w-none`} title={a.fullName || undefined}>
                          {a.fullName || "-"}
                        </td>
                        {isAdmin && isSubKind && <td className={`${td} text-slate-700`}>{a.parentUsername ?? "-"}</td>}
                        {!isSubKind && <td className={`${td} font-medium tabular-nums text-slate-800`}>{a.subDistributorCount ?? 0}</td>}
                        {showBalance && <td className={`${td} font-semibold tabular-nums text-emerald-700`}>{formatBalance(a.balance ?? 0)}</td>}
                        <td className={`${td} font-medium tabular-nums text-slate-800`}>{a.vendorCount ?? 0}</td>
                        <td className={`${td} font-medium tabular-nums text-slate-800`}>{a.playerCount ?? 0}</td>
                        <td className={td}>
                          {a.permissions.length === 0 ? (
                            <span className="text-xs text-slate-400">None</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setExpanded(open ? null : a._id)}
                              aria-expanded={open}
                              className="flex items-center gap-1 whitespace-nowrap rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700 ring-1 ring-sky-100 hover:bg-sky-100"
                            >
                              {a.permissions.length}
                              {/* short on smaller screens so every column fits */}
                              <span className="2xl:hidden">{a.permissions.length === 1 ? "perm" : "perms"}</span>
                              <span className="hidden 2xl:inline">{a.permissions.length === 1 ? "permission" : "permissions"}</span>
                              <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />
                            </button>
                          )}
                        </td>
                        <td className={td}>
                          {deleted ? (
                            <span className="rounded-md bg-rose-500 px-2 py-0.5 text-xs font-semibold text-white">deleted</span>
                          ) : a.disabled ? (
                            <span className="rounded-md bg-slate-400 px-2 py-0.5 text-xs font-semibold text-white">off</span>
                          ) : (
                            <span className="rounded-md bg-sky-500 px-2 py-0.5 text-xs font-semibold text-white">active</span>
                          )}
                        </td>
                        <td className={`${td} text-[13px] tabular-nums text-slate-600 2xl:text-sm`} title={new Date(a.createdAt).toLocaleString()}>
                          {new Date(a.createdAt).toLocaleDateString()}
                        </td>
                        <td className={`${td} pr-3 2xl:pr-6`}>
                          <div className="flex justify-end gap-0.5 2xl:gap-1.5 [&_button]:h-6 [&_button]:w-6 [&_button]:rounded-md 2xl:[&_button]:h-7 2xl:[&_button]:w-7">
                            {deleted ? (
                              isAdmin && (
                                <button
                                  type="button"
                                  onClick={() => void purge(a)}
                                  className="flex !w-auto items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-500"
                                >
                                  <Flame size={12} />
                                  Purge
                                </button>
                              )
                            ) : (
                              <>
                                <IconAction
                                  label="Login details"
                                  onClick={() =>
                                    setLoginDetails({
                                      role: a.role === "sub_distributor" ? "sub_distributor" : "distributor",
                                      username: a.username,
                                      password: a.password ?? null,
                                      canView: showPasswords,
                                    })
                                  }
                                >
                                  <LogIn size={14} />
                                </IconAction>
                                {manage("accounts.edit") && (
                                  <IconAction label="Edit access" onClick={() => setEditAccess({ account: a, selected: new Set(a.permissions), saving: false, error: null })}>
                                    <ShieldCheck size={14} />
                                  </IconAction>
                                )}
                                {showBalance && (
                                  <IconAction label="Balance" onClick={() => setEditBalance(a)}>
                                    <Wallet size={14} />
                                  </IconAction>
                                )}
                                {isAdmin && isSubKind && (
                                  <IconAction label="Move to another distributor" onClick={() => setMoving(a)}>
                                    <ArrowRightLeft size={14} />
                                  </IconAction>
                                )}
                                {manage("accounts.reset_password") && (
                                  <IconAction label="Reset password" onClick={() => void resetPassword(a)}>
                                    <KeyRound size={14} />
                                  </IconAction>
                                )}
                                {manage("accounts.edit") && (
                                  <IconAction label="Edit profile" onClick={() => setEditProfile(a)}>
                                    <UserPen size={14} />
                                  </IconAction>
                                )}
                                {manage("accounts.disable") && (
                                  <IconAction label={a.disabled ? "Switch on" : "Switch off"} onClick={() => void toggleDisabled(a)}>
                                    <Power size={14} />
                                  </IconAction>
                                )}
                                {manage("accounts.delete") && (
                                  <IconAction label="Delete" tone="danger" onClick={() => void remove(a)}>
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
                          <td colSpan={columns} className="px-4 py-2">
                            <div className="flex flex-wrap gap-1.5">
                              {a.permissions.map((key) => (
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
              ) : accounts.length === 0 && status !== "deleted" ? (
                // nothing at all yet: the empty state with its own Add button
                <div className="flex flex-col items-center gap-1.5">
                  <Network className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
                  <p className="text-lg font-bold text-slate-900">No {t.many} yet</p>
                  {canCreate && (
                    <>
                      <p className="text-sm text-slate-500">Add your first {t.one} to get started.</p>
                      <button
                        type="button"
                        onClick={openAdd}
                        className="mt-2 flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-5 text-sm font-semibold text-white shadow-sm hover:brightness-110"
                      >
                        <UserPlus size={17} />
                        Add {t.one}
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  {status === "deleted" && accounts.length === 0 ? `No deleted ${t.many}.` : `No ${t.many} match these filters.`}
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

      {/* the add form (opened by "Add …"); its button opens Dashboard access next */}
      {showForm && !accessOpen && (
        <Modal
          title={`Add ${t.one}`}
          subtitle={`Fill in the ${t.one}'s details, then choose its dashboard access.`}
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
                <button type="submit" form="add-partner-form" disabled={saving} className={SAVE_BUTTON}>
                  <UserPlus size={16} />
                  Next: dashboard access
                </button>
              </div>
            </>
          }
        >
          <form id="add-partner-form" onSubmit={submit} className="space-y-3">
            {isAdmin && isSubKind && (
              <FormRow
                label="Distributor"
                htmlFor="partner-parent"
                required
                hint={distributors.length === 0 ? "No distributors yet — create one first (Network → Distributors)." : undefined}
              >
                <select id="partner-parent" required value={parentId} onChange={(e) => setParentId(e.target.value)} className={INPUT}>
                  <option value="">Select…</option>
                  {distributors.map((d) => (
                    <option key={d._id} value={d._id}>
                      {d.fullName ? `${d.fullName} (${d.username})` : d.username}
                    </option>
                  ))}
                </select>
              </FormRow>
            )}
            <FormRow label="Nick name" htmlFor="partner-fullname">
              <input id="partner-fullname" autoFocus maxLength={80} value={form.fullName} onChange={(e) => set("fullName")(e.target.value)} placeholder="Optional" className={INPUT} />
            </FormRow>
            <FormRow label="Username" htmlFor="partner-username" required>
              <input
                id="partner-username"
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
            <FormRow label="Password" htmlFor="partner-password" required>
              <PasswordInput id="partner-password" value={form.password} onChange={set("password")} placeholder={`At least ${MIN_PASSWORD} characters`} />
            </FormRow>
            <FormRow label="Confirm password" htmlFor="partner-confirm" required>
              <PasswordInput id="partner-confirm" value={form.confirmPassword} onChange={set("confirmPassword")} placeholder="Type the password again" />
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
          onSave={() => void create()}
          onClose={() => {
            if (!saving) setAccessOpen(false);
          }}
        />
      )}
      {editAccess && (
        <AccessModal
          vendorName={editAccess.account.username}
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
      {loginDetails && <LoginDetailsModal details={loginDetails} onClose={() => setLoginDetails(null)} />}
      {editProfile && (
        <ProfileModal<Partner>
          vendor={editProfile}
          kindLabel={t.one[0].toUpperCase() + t.one.slice(1)}
          save={(payload) => adminApi.updatePartner(kind, editProfile._id, payload)}
          onSaved={(a) => {
            replace(a);
            setEditProfile(null);
          }}
          onClose={() => setEditProfile(null)}
        />
      )}
      {editBalance && (
        <VendorBalanceModal
          vendor={editBalance}
          kind={t.one}
          onChanged={(balance) => setAccounts((list) => list.map((x) => (x._id === editBalance._id ? { ...x, balance } : x)))}
          onClose={() => setEditBalance(null)}
        />
      )}
      {moving && (
        <MoveModal
          account={{ id: moving._id, username: moving.username, currentParentId: moving.parentId }}
          targetKind="distributors"
          onMoved={() => {
            setMoving(null);
            load();
          }}
          onClose={() => setMoving(null)}
        />
      )}
    </div>
  );
}
