import { FormEvent, Fragment, useCallback, useEffect, useMemo, useState } from "react";
import Swal from "sweetalert2";
import { ArrowRightLeft, ChevronDown, Flame, KeyRound, Power, ShieldCheck, Trash2, UserPen, UserPlus, Wallet } from "lucide-react";
import { VendorBalanceModal } from "./vendorBalance";
import { useStaffBalanceLive } from "./liveEvents";
import { formatBalance } from "./format";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, Partner, PartnerKind, VendorStatusFilter } from "./adminApi";
import { useDashboard } from "./dashboardContext";
import { useAuth } from "../context/AuthContext";
import { SearchBox } from "./SearchBox";
import { MoveModal } from "./MoveModal";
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
 * and can only give the permissions it has itself. The server checks everything again
 * (backEnd partnersController.ts).
 */

const STATUS_TABS: { id: VendorStatusFilter; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "deleted", label: "Deleted" },
  { id: "all", label: "All" },
];

const TEXT: Record<PartnerKind, { one: string; many: string; Many: string }> = {
  distributors: { one: "distributor", many: "distributors", Many: "Distributors" },
  "sub-distributors": { one: "sub-distributor", many: "sub-distributors", Many: "Sub-distributors" },
};

export function AdminPartnersPage({ kind }: { kind: PartnerKind }) {
  const { isAdmin, role, can } = useDashboard();
  const { user } = useAuth();
  const t = TEXT[kind];
  const isSubKind = kind === "sub-distributors";
  // the Super Admin manages everything; a distributor its own sub-distributors, as its permissions allow
  const manage = (permission: string) => isAdmin || (role === "distributor" && isSubKind && can(permission));
  const canCreate = manage("accounts.create");
  const showPasswords = manage("accounts.view_password");
  const groups = useMemo(() => permissionGroupsFor("partner", isAdmin ? null : user?.permissions ?? []), [isAdmin, user?.permissions]);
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

  return (
    <div>
      <AdminPageHeader
        title={t.Many}
        description={
          kind === "distributors"
            ? "Distributors sit directly under you. Each one creates and watches its own sub-distributors."
            : isAdmin
              ? "Sub-distributors sit under a distributor. Each one creates and watches its own vendors."
              : "Your sub-distributors. Each one creates and watches its own vendors."
        }
        actions={
          canCreate && (
            <button
              type="button"
              onClick={() => {
                setShowForm(true);
                setError(null);
                setSuccess(null);
              }}
              className="flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-purple-500"
            >
              <UserPlus size={16} />
              Add {t.one}
            </button>
          )
        }
      />

      {success && !showForm && (
        <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {success}
        </p>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-800">
          {t.Many} <span className="font-normal text-slate-500">({query ? `${shown.length} of ${accounts.length}` : accounts.length})</span>
        </h2>
        <SearchBox value={search} onChange={setSearch} placeholder={`Search ${t.one}…`} label={`Search ${t.many} by username or name`} />
        {isAdmin && isSubKind && (
          <select
            aria-label="Filter by distributor"
            value={distFilter}
            onChange={(e) => setDistFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
          >
            <option value="">All distributors</option>
            {distributors.map((d) => (
              <option key={d._id} value={d._id}>
                {d.username}
              </option>
            ))}
          </select>
        )}
        <div role="tablist" aria-label="Status" className="flex w-fit gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={status === tab.id}
              onClick={() => setStatus(tab.id)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${status === tab.id ? "bg-indigo-500 text-white" : "text-slate-500 hover:text-slate-700"}`}
            >
              {tab.label}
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
              {isAdmin && isSubKind && <th className="px-3 py-2">Distributor</th>}
              {!isSubKind && <th className="px-3 py-2">Sub-dist.</th>}
              {showBalance && <th className="px-3 py-2">Balance</th>}
              <th className="px-3 py-2">Vendors</th>
              <th className="px-3 py-2">Players</th>
              <th className="px-3 py-2">Permissions</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2">Created</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white">
            {!loading &&
              shown.map((a) => {
                const open = expanded === a._id;
                const deleted = Boolean(a.deletedAt);
                return (
                  <Fragment key={a._id}>
                    <tr className={`border-t border-slate-200 even:bg-slate-50 hover:bg-sky-50 ${deleted ? "text-slate-400" : ""}`}>
                      <td className={`px-3 py-2 font-medium ${deleted ? "text-slate-500 line-through" : "text-slate-800"}`}>{a.username}</td>
                      {showPasswords && (
                        <td className="px-3 py-2">
                          <PasswordCell password={a.password} />
                        </td>
                      )}
                      <td className="px-3 py-2 text-slate-700">{a.fullName ?? "-"}</td>
                      {isAdmin && isSubKind && <td className="px-3 py-2 text-slate-600">{a.parentUsername ?? "-"}</td>}
                      {!isSubKind && <td className="px-3 py-2 font-medium text-slate-700">{a.subDistributorCount ?? 0}</td>}
                      {showBalance && (
                        <td className="whitespace-nowrap px-3 py-2 font-medium tabular-nums text-emerald-700">{formatBalance(a.balance ?? 0)}</td>
                      )}
                      <td className="px-3 py-2 font-medium text-slate-700">{a.vendorCount ?? 0}</td>
                      <td className="px-3 py-2 font-medium text-slate-700">{a.playerCount ?? 0}</td>
                      <td className="px-3 py-2">
                        {a.permissions.length === 0 ? (
                          <span className="text-xs text-slate-400">None</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setExpanded(open ? null : a._id)}
                            aria-expanded={open}
                            className="flex items-center gap-1 whitespace-nowrap rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                          >
                            {a.permissions.length} {a.permissions.length === 1 ? "permission" : "permissions"}
                            <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />
                          </button>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {deleted ? (
                          <span className="rounded bg-rose-500 px-2 py-0.5 text-xs font-medium text-white">deleted</span>
                        ) : a.disabled ? (
                          <span className="rounded bg-slate-400 px-2 py-0.5 text-xs font-medium text-white">off</span>
                        ) : (
                          <span className="rounded bg-sky-500 px-2 py-0.5 text-xs font-medium text-white">active</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-500">{new Date(a.createdAt).toLocaleString()}</td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1.5">
                          {deleted ? (
                            isAdmin && (
                              <button
                                type="button"
                                onClick={() => void purge(a)}
                                className="flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-500"
                              >
                                <Flame size={13} />
                                Purge
                              </button>
                            )
                          ) : (
                            <>
                              {manage("accounts.edit") && (
                                <IconAction label="Edit access" onClick={() => setEditAccess({ account: a, selected: new Set(a.permissions), saving: false, error: null })}>
                                  <ShieldCheck size={16} />
                                </IconAction>
                              )}
                              {showBalance && (
                                <IconAction label="Balance" onClick={() => setEditBalance(a)}>
                                  <Wallet size={16} />
                                </IconAction>
                              )}
                              {isAdmin && isSubKind && (
                                <IconAction label="Move to another distributor" onClick={() => setMoving(a)}>
                                  <ArrowRightLeft size={16} />
                                </IconAction>
                              )}
                              {manage("accounts.reset_password") && (
                                <IconAction label="Reset password" onClick={() => void resetPassword(a)}>
                                  <KeyRound size={16} />
                                </IconAction>
                              )}
                              {manage("accounts.edit") && (
                                <IconAction label="Edit profile" onClick={() => setEditProfile(a)}>
                                  <UserPen size={16} />
                                </IconAction>
                              )}
                              {manage("accounts.disable") && (
                                <IconAction label={a.disabled ? "Switch on" : "Switch off"} onClick={() => void toggleDisabled(a)}>
                                  <Power size={16} />
                                </IconAction>
                              )}
                              {manage("accounts.delete") && (
                                <IconAction label="Delete" tone="danger" onClick={() => void remove(a)}>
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
                        <td colSpan={columns} className="px-3 py-2">
                          <div className="flex flex-wrap gap-1.5">
                            {a.permissions.map((key) => (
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
            {!loading && shown.length === 0 && (
              <tr>
                <td colSpan={columns} className="px-3 py-6 text-center text-slate-500">
                  {loadError ??
                    (query && accounts.length > 0
                      ? `No ${t.many} match "${search.trim()}".`
                      : status === "deleted"
                        ? `No deleted ${t.many}.`
                        : canCreate
                          ? `No ${t.many} yet — add the first one with "Add ${t.one}".`
                          : `No ${t.many} yet.`)}
                </td>
              </tr>
            )}
            {loading && (
              <tr>
                <td colSpan={columns} className="px-3 py-6 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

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
