import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Swal from "sweetalert2";
import { UserPlus, Copy, Check, ChevronDown, Store, X } from "lucide-react";
import { SearchBox } from "./SearchBox";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, AdminUser, Vendor } from "./adminApi";
import { formatBalance } from "./format";
import { useDashboard } from "./dashboardContext";
import { patchPlayers, useLiveEvent, useOfflinePoll } from "./liveEvents";
import { gameName } from "./VendorGamesModal";

/** Same rules as the server (backEnd utils/usernames.ts, usersController PLAYER_PASSWORD_MIN). */
const USERNAME_RE = /^[A-Za-z0-9_.-]{3,32}$/;
const PLAYER_PASSWORD_MIN = 6;
import { notifyVendorBalanceChanged } from "./vendorBalance";
import { PlayerBalanceModal, type BalanceMode } from "./PlayerBalanceModal";
import { FormRow } from "./accountUi";
import { Pager } from "./Pager";

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
      title="Copy password"
      className="text-slate-500 hover:text-slate-800"
    >
      {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
    </button>
  );
}

const swalStyle = {
  background: "#ffffff",
  color: "#1e293b",
  confirmButtonColor: "#6366f1",
  cancelButtonColor: "#e2e8f0",
};


/** Shows a copyable username/password pair. Passwords are bcrypt-hashed server-side and can
 * never be retrieved again after this — this dialog (creation or reset) is the only moment
 * the plaintext value exists, so it's built to be copied and shared immediately. */
async function fireCredentialsDialog(title: string, username: string, password: string): Promise<void> {
  await Swal.fire({
    title,
    html: `
      <div class="space-y-2 text-left">
        <div class="flex items-center justify-between gap-3 rounded-lg bg-slate-100 px-3 py-2">
          <div><div class="text-xs text-slate-500">Username</div><div class="font-mono text-base text-slate-800" id="cred-username">${username}</div></div>
          <button id="copy-username" class="rounded-md bg-indigo-500 px-2 py-1 text-xs font-medium text-white hover:bg-indigo-400">Copy</button>
        </div>
        <div class="flex items-center justify-between gap-3 rounded-lg bg-slate-100 px-3 py-2">
          <div><div class="text-xs text-slate-500">Password</div><div class="font-mono text-base text-slate-800" id="cred-password">${password}</div></div>
          <button id="copy-password" class="rounded-md bg-indigo-500 px-2 py-1 text-xs font-medium text-white hover:bg-indigo-400">Copy</button>
        </div>
        <button id="copy-both" class="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100">Copy both</button>
        <p class="mt-2 text-xs text-slate-500">This password won't be shown again — copy or share it now.</p>
      </div>
    `,
    icon: "success",
    ...swalStyle,
    didOpen: () => {
      const copy = (text: string, btn: HTMLElement) => {
        navigator.clipboard.writeText(text).then(() => {
          const original = btn.textContent;
          btn.textContent = "Copied!";
          setTimeout(() => {
            btn.textContent = original;
          }, 1200);
        });
      };
      document.getElementById("copy-username")?.addEventListener("click", (e) => copy(username, e.currentTarget as HTMLElement));
      document.getElementById("copy-password")?.addEventListener("click", (e) => copy(password, e.currentTarget as HTMLElement));
      document
        .getElementById("copy-both")
        ?.addEventListener("click", (e) => copy(`Account: ${username}\nPassword: ${password}`, e.currentTarget as HTMLElement));
    },
  });
}

export function AdminUsersPage() {
  // the "Active players only" toggle: on (the default) = active players; off = active and disabled
  // players. Deleted players are never listed.
  const [onlyActive, setOnlyActive] = useState(true);
  const [users, setUsers] = useState<AdminUser[]>([]);
  // pagination (the server sends one page at a time — PLAYERS_PAGE_SIZE in usersController.ts)
  const [page, setPage] = useState(1);
  const [paging, setPaging] = useState({ total: 0, pages: 1, pageSize: 10 });
  const [loading, setLoading] = useState(true);
  const { base, isVendor, isAdmin, can } = useDashboard();
  // a Vendor: passwords only with "View passwords"; the starting balance (default 0) only with "Add money"
  const showPasswords = can("players.view_password");
  const defaultBalance = "0";
  // Managing players (reset password, disable, delete, purge) is their Vendor's job only — the
  // Super Admin views them (the server refuses it too).
  const manage = (permission: string) => isVendor && can(permission);
  const [showCreate, setShowCreate] = useState(false);
  // the Add balance / Redeem popup: which player (by id, so the row's live balance shows in it)
  const [balanceModal, setBalanceModal] = useState<{ id: string; mode: BalanceMode } | null>(null);
  const balancePlayer = balanceModal ? users.find((u) => u._id === balanceModal.id) ?? null : null;
  const [form, setForm] = useState({ fullName: "", startingBalance: defaultBalance, vendorId: "", username: "", password: "", confirmPassword: "" });
  const [creating, setCreating] = useState(false);
  // Super Admin: the Vendors (for the filter, and to choose who a new player belongs to)
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [vendorFilter, setVendorFilter] = useState("");
  // search by player username — on the server, a moment after typing stops
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const id = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(id);
  }, [search]);
  // a new search / filter starts again from page 1 (set during render, so only one request is sent)
  const [filterKey, setFilterKey] = useState(`${query}|${onlyActive}|${vendorFilter}`);
  if (filterKey !== `${query}|${onlyActive}|${vendorFilter}`) {
    setFilterKey(`${query}|${onlyActive}|${vendorFilter}`);
    setPage(1);
  }
  const matches = users;

  useEffect(() => {
    if (isVendor) return;
    adminApi
      .listVendors("active")
      .then(setVendors)
      .catch(() => setVendors([]));
  }, [isVendor]);

  // the tallest the list has been with a full page of players (see the list's wrapper below)
  const listRef = useRef<HTMLDivElement>(null);
  const [listMinHeight, setListMinHeight] = useState(0);
  useLayoutEffect(() => {
    if (loading || users.length < paging.pageSize || !listRef.current) return;
    const h = listRef.current.offsetHeight;
    setListMinHeight((cur) => (h > cur ? h : cur));
  }, [users, loading, paging.pageSize]);
  // a different filter / search can have differently sized rows (the admin's vendor tree) — measure again
  useEffect(() => setListMinHeight(0), [query, onlyActive, vendorFilter]);

  // only the newest request's answer is shown (typing / paging quickly can answer out of order)
  const requestRef = useRef(0);
  const fetchPage = () => {
    const id = ++requestRef.current;
    return adminApi.listUsersPage({ onlyActive, page, q: query || undefined, vendorId: vendorFilter || undefined }).then((res) => {
      if (id !== requestRef.current) return;
      setUsers(res.users);
      setPaging({ total: res.total, pages: res.pages, pageSize: res.pageSize });
      // the page asked for no longer exists (players were removed) → the server sent the last one
      if (res.page !== page) setPage(res.page);
    });
  };
  const load = () => {
    setLoading(true);
    fetchPage()
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(load, [onlyActive, page, query, vendorFilter]);
  // the Generate player popup closes with Escape (not while it's creating)
  useEffect(() => {
    if (!showCreate) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !creating && setShowCreate(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showCreate, creating]);
  // live: each player's balance and online dot update in place as they play (no reload)
  useLiveEvent((e) => setUsers((list) => patchPlayers(list, e)));
  // no live stream right now → quietly re-load the list every few seconds instead
  useOfflinePoll(() => {
    fetchPage().catch(() => {});
  });

  const submitCreate = async () => {
    if (!isVendor && !form.vendorId) {
      await Swal.fire({ title: "Choose a vendor", text: "Every player belongs to a vendor — select one first.", icon: "info", ...swalStyle });
      return;
    }
    // username / password are optional (empty = generated); the server checks them again
    const username = form.username.trim();
    const problem =
      username && !USERNAME_RE.test(username)
        ? "Username must be 3–32 characters: letters, numbers, dot, dash or underscore."
        : form.password && form.password.length < PLAYER_PASSWORD_MIN
          ? `Password must be at least ${PLAYER_PASSWORD_MIN} characters.`
          : form.password && form.password !== form.confirmPassword
            ? "The passwords don't match."
            : null;
    if (problem) {
      await Swal.fire({ title: "Check the details", text: problem, icon: "info", ...swalStyle });
      return;
    }
    setCreating(true);
    try {
      const { credentials } = await adminApi.createUser({
        fullName: form.fullName || undefined,
        startingBalance: Number(form.startingBalance) || 0,
        ...(username ? { username } : {}),
        ...(form.password ? { password: form.password, confirmPassword: form.confirmPassword } : {}),
        ...(isVendor ? {} : { vendorId: form.vendorId }),
      });
      setShowCreate(false);
      notifyVendorBalanceChanged();
      setForm({ fullName: "", startingBalance: defaultBalance, vendorId: "", username: "", password: "", confirmPassword: "" });
      load();
      await fireCredentialsDialog("Player created", credentials.username, credentials.password);
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Could not create player.";
      await Swal.fire({ title: "Couldn't create player", text: message, icon: "error", ...swalStyle });
    } finally {
      setCreating(false);
    }
  };

  const resetPassword = async (user: AdminUser) => {
    const confirm = await Swal.fire({
      title: `Reset password for ${user.username}?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Reset",
      ...swalStyle,
    });
    if (!confirm.isConfirmed) return;
    const credentials = await adminApi.resetPassword(user._id);
    await fireCredentialsDialog("Password reset", credentials.username, credentials.password);
  };

  const toggleDisabled = async (user: AdminUser) => {
    await adminApi.disableUser(user._id, !user.disabled);
    load();
  };

  const softDelete = async (user: AdminUser) => {
    const confirm = await Swal.fire({
      title: `Delete ${user.username}?`,
      text: "This can be undone by an admin action, but the account will be logged out immediately.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Delete",
      ...swalStyle,
    });
    if (!confirm.isConfirmed) return;
    await adminApi.deleteUser(user._id);
    load();
  };

  const purge = async (user: AdminUser) => {
    const confirm = await Swal.fire({
      title: `Permanently purge ${user.username}?`,
      text: "This removes their account and spin history and cannot be undone. Their balance records stay in the Balance Report.",
      icon: "error",
      showCancelButton: true,
      confirmButtonText: "Purge",
      ...swalStyle,
    });
    if (!confirm.isConfirmed) return;
    await adminApi.purgeUser(user._id);
    load();
  };

  return (
    <div>
      {balancePlayer && balanceModal && (
        <PlayerBalanceModal
          player={balancePlayer}
          mode={balanceModal.mode}
          onClose={() => setBalanceModal(null)}
          onDone={(updated) => {
            setUsers((list) => list.map((u) => (u._id === updated._id ? { ...u, balance: updated.balance } : u)));
            setBalanceModal(null);
          }}
        />
      )}
      <AdminPageHeader
        title="Players"
        description={
          isVendor
            ? "Generate accounts, manage balances, and moderate your players."
            : isAdmin
              ? "Every player, by vendor. Players are managed by their vendor; you can add one for any vendor."
              : "Every player under you, by vendor. Players are managed by their vendor."
        }
        actions={
          (isAdmin || isVendor) &&
          can("players.create") && (
            <button
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-purple-500"
            >
              <UserPlus size={16} />
              Generate player
            </button>
          )
        }
      />

      {showCreate && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !creating) setShowCreate(false);
          }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="create-player-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <h2 id="create-player-title" className="flex items-center gap-2 text-lg font-bold text-slate-800">
                <UserPlus size={20} className="text-purple-600" />
                Generate player
              </h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                disabled={creating}
                aria-label="Close"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
              >
                <X size={20} />
              </button>
            </div>
            <form
              className="space-y-3 px-5 py-4"
              onSubmit={(e) => {
                e.preventDefault();
                void submitCreate();
              }}
            >
              {/* Super Admin: every player belongs to a vendor — choose which (required) */}
              {!isVendor && (
                <FormRow
                  label="Vendor"
                  htmlFor="player-vendor"
                  required
                  hint={vendors.length === 0 ? "No vendors yet — add one under Vendor → Add Vendor first." : undefined}
                >
                  <select
                    id="player-vendor"
                    required
                    value={form.vendorId}
                    onChange={(e) => setForm({ ...form, vendorId: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                  >
                    <option value="">Select…</option>
                    {vendors
                      .filter((v) => !v.disabled)
                      .map((v) => (
                        <option key={v._id} value={v._id}>
                          {v.username}
                          {v.fullName ? ` — ${v.fullName}` : ""}
                        </option>
                      ))}
                  </select>
                </FormRow>
              )}
              {/* login details: optional — whatever is left empty is generated (shown after creating) */}
              <FormRow label="Username" htmlFor="player-username" hint="Empty = generated. A username can never be changed or used again.">
                <input
                  id="player-username"
                  autoFocus
                  placeholder="Empty = generated"
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  maxLength={32}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400"
                />
              </FormRow>
              <FormRow label="Nick name" htmlFor="player-nickname">
                <input
                  id="player-nickname"
                  placeholder="Optional"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400"
                />
              </FormRow>
              <FormRow label="Password" htmlFor="player-password" hint={`Empty = generated. At least ${PLAYER_PASSWORD_MIN} characters.`}>
                <input
                  id="player-password"
                  type="password"
                  placeholder="Empty = generated"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value, ...(e.target.value ? {} : { confirmPassword: "" }) })}
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400"
                />
              </FormRow>
              <FormRow label="Confirm password" htmlFor="player-confirm">
                <input
                  id="player-confirm"
                  type="password"
                  placeholder="Type the password again"
                  value={form.confirmPassword}
                  onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                  disabled={!form.password}
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 disabled:bg-slate-50"
                />
              </FormRow>
              {/* a starting balance is money added — only with "Add money" */}
              <FormRow label="Starting balance ($)" htmlFor="player-balance">
                {can("balance.add") ? (
                  <input
                    id="player-balance"
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    placeholder="0"
                    value={form.startingBalance}
                    onChange={(e) => setForm({ ...form, startingBalance: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400"
                  />
                ) : (
                  <p className="pt-2 text-sm text-slate-500">0</p>
                )}
              </FormRow>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  disabled={creating}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || (!isVendor && !form.vendorId)}
                  className="flex-1 rounded-lg bg-indigo-500 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  {creating ? "Creating..." : "Create player"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox value={search} onChange={setSearch} placeholder="Search player username…" label="Search players by username" />
        {/* on (the default): active players only · off: active and disabled players (never deleted ones) */}
        <label className="flex cursor-pointer select-none items-center gap-2 text-sm text-slate-700">
          <button
            type="button"
            role="switch"
            aria-checked={onlyActive}
            onClick={() => setOnlyActive((v) => !v)}
            className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${onlyActive ? "bg-emerald-500" : "bg-slate-300"}`}
          >
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${onlyActive ? "translate-x-5" : "translate-x-0.5"}`} />
          </button>
          <span onClick={() => setOnlyActive((v) => !v)}>{onlyActive ? "Active players only" : "Active and disabled players"}</span>
        </label>
        {/* Super Admin: one vendor's players */}
        {!isVendor && (
          <select
            aria-label="Filter by vendor"
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
          >
            <option value="">All vendors</option>
            {vendors.map((v) => (
              <option key={v._id} value={v._id}>
                {v.username}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* the list keeps the height of a full page, so the page buttons under it don't jump up on a
          short last page */}
      <div ref={listRef} style={paging.pages > 1 && listMinHeight ? { minHeight: listMinHeight } : undefined}>
      {/* Super Admin: every vendor with the players under it (a tree) */}
      {/* searching: a flat results table with each player's vendor; otherwise the vendor tree */}
      {!isVendor && query && (
        <PlayerSearchResults players={matches} total={paging.total} vendors={vendors} query={query} loading={loading} base={base} />
      )}
      {!isVendor && !query && (
        <PlayerTree users={users} total={paging.total} paged={paging.pages > 1} vendors={vendors} loading={loading} base={base} showPasswords={showPasswords} vendorFilter={vendorFilter} />
      )}

      {/* a Vendor: its own players */}
      {isVendor && (
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
            <tr>
              <th className="px-3 py-2">Username</th>
              {showPasswords && <th className="px-3 py-2">Password</th>}
              <th className="px-3 py-2">Nick name</th>
              {!isVendor && <th className="px-3 py-2">Vendor</th>}
              <th className="px-3 py-2">Balance</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="bg-white">
            {matches.map((u) => (
              <tr key={u._id} className="border-t border-slate-200 even:bg-slate-50 hover:bg-sky-50">
                <td className="px-3 py-2">
                  <Link to={`${base}/users/${u._id}`} className="text-indigo-600 hover:underline">
                    {u.username}
                  </Link>
                  {u.online && <span className="ml-2 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                  {u.inGame && (
                    <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800" title={`Playing ${gameName(u.inGame)}`}>
                      in game
                    </span>
                  )}
                </td>
                {showPasswords && (
                  <td className="px-3 py-2">
                    {u.password ? (
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-slate-700">{u.password}</span>
                        <CopyButton text={u.password} />
                      </span>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                )}
                <td className="px-3 py-2 text-slate-700">{u.fullName ?? "-"}</td>
                {!isVendor && (
                  <td className="px-3 py-2">
                    {u.vendorUsername ? (
                      <span className="rounded-full bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700">{u.vendorUsername}</span>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                )}
                <td className="px-3 py-2 text-amber-600">{formatBalance(u.balance)}</td>
                <td className="px-3 py-2">
                  {u.deletedAt ? (
                    <span className="rounded bg-rose-500 px-2 py-0.5 text-xs font-medium text-white">deleted</span>
                  ) : u.disabled ? (
                    <span className="rounded bg-slate-400 px-2 py-0.5 text-xs font-medium text-white">disabled</span>
                  ) : (
                    <span className="rounded bg-sky-500 px-2 py-0.5 text-xs font-medium text-white">active</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right">
                  <div className="flex justify-end gap-1.5">
                    {!u.deletedAt && (
                      <>
                        {manage("balance.add") && (
                          <button
                            onClick={() => setBalanceModal({ id: u._id, mode: "add" })}
                            className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500"
                          >
                            Add Balance
                          </button>
                        )}
                        {manage("balance.remove") && (
                          <button
                            onClick={() => setBalanceModal({ id: u._id, mode: "redeem" })}
                            className="rounded-md bg-amber-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-amber-400"
                          >
                            Redeem
                          </button>
                        )}
                        {manage("players.reset_password") && (
                          <button
                            onClick={() => resetPassword(u)}
                            className="rounded-md bg-sky-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-400"
                          >
                            Reset Password
                          </button>
                        )}
                        {manage("players.disable") && (
                          <button
                            onClick={() => toggleDisabled(u)}
                            className="rounded-md bg-sky-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-400"
                          >
                            {u.disabled ? "Enable" : "Disable"}
                          </button>
                        )}
                        {manage("players.delete") && (
                          <button
                            onClick={() => softDelete(u)}
                            className="rounded-md bg-rose-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-400"
                          >
                            Delete
                          </button>
                        )}
                      </>
                    )}
                    {u.deletedAt && manage("players.delete") && (
                      <button
                        onClick={() => purge(u)}
                        className="rounded-md bg-rose-500 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-400"
                      >
                        Purge
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {!loading && matches.length === 0 && (
              <tr>
                <td colSpan={5 + (showPasswords ? 1 : 0) + (isVendor ? 0 : 1)} className="px-3 py-6 text-center text-slate-500">
                  {query ? `No players match "${query}".` : "No players found."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      )}
      </div>

      <Pager page={page} pages={paging.pages} total={paging.total} pageSize={paging.pageSize} loading={loading} onPage={setPage} />
    </div>
  );
}

/** Super Admin search results: one row per matching player, with the vendor it belongs to. */
function PlayerSearchResults({
  players,
  total,
  vendors,
  query,
  loading,
  base,
}: {
  players: AdminUser[];
  /** Every match, across all pages. */
  total: number;
  vendors: Vendor[];
  query: string;
  loading: boolean;
  base: string;
}) {
  const vendorName = new Map(vendors.map((v) => [v._id, v.username]));
  return (
    <div>
      <p className="mb-2 text-xs text-slate-500">
        {loading ? "Searching…" : `${total} player${total === 1 ? "" : "s"} found for "${query}"`}
      </p>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
            <tr>
              {["Player", "Nick name", "Vendor", "Balance", "Status", "Joined"].map((h) => (
                <th key={h} className="whitespace-nowrap px-3 py-2">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white">
            {players.map((u) => {
              const vendor = u.vendorUsername ?? (u.vendorId ? vendorName.get(u.vendorId) : null);
              return (
                <tr key={u._id} className="border-t border-slate-200 even:bg-slate-50 hover:bg-sky-50">
                  <td className="whitespace-nowrap px-3 py-2">
                    <Link to={`${base}/users/${u._id}`} className="font-medium text-indigo-600 hover:underline">
                      {u.username}
                    </Link>
                    {u.online && <span className="ml-2 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" title="Online" />}
                  </td>
                  <td className="px-3 py-2 text-slate-700">{u.fullName ?? "-"}</td>
                  <td className="px-3 py-2">
                    {vendor ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700">
                        <Store size={12} />
                        {vendor}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">No vendor</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-amber-600">{formatBalance(u.balance)}</td>
                  <td className="px-3 py-2">
                    {u.deletedAt ? (
                      <span className="rounded bg-rose-500 px-2 py-0.5 text-xs font-medium text-white">deleted</span>
                    ) : u.disabled ? (
                      <span className="rounded bg-slate-400 px-2 py-0.5 text-xs font-medium text-white">disabled</span>
                    ) : (
                      <span className="rounded bg-sky-500 px-2 py-0.5 text-xs font-medium text-white">active</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">{new Date(u.createdAt).toLocaleDateString()}</td>
                </tr>
              );
            })}
            {!loading && players.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                  No players match "{query}".
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const TREE_HEAD = ["Player", "Password", "Nick name", "Balance", "Status", "Online", "Joined"];

/**
 * The Super Admin's Players view: every vendor as an open / close row with its totals, and under it
 * the full details of each of its players. Players without an active vendor are grouped last.
 * View only — players are managed by their vendor.
 */
function PlayerTree({
  users,
  total,
  paged,
  vendors,
  loading,
  base,
  showPasswords,
  vendorFilter,
}: {
  users: AdminUser[];
  /** Every player for this filter, across all pages. */
  total: number;
  /** More than one page: only the vendors with players on this page are listed. */
  paged: boolean;
  vendors: Vendor[];
  loading: boolean;
  base: string;
  showPasswords: boolean;
  vendorFilter: string;
}) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // the players under each vendor ("" = no active vendor)
  const known = new Set(vendors.map((v) => v._id));
  const byVendor = new Map<string, AdminUser[]>();
  for (const u of users) {
    const key = u.vendorId && known.has(u.vendorId) ? u.vendorId : "";
    byVendor.set(key, [...(byVendor.get(key) ?? []), u]);
  }
  const groups = [
    ...vendors
      .filter((v) => (!vendorFilter || v._id === vendorFilter) && (!paged || vendorFilter || byVendor.has(v._id)))
      .map((v) => ({ id: v._id, title: v.username, subtitle: v.fullName, disabled: v.disabled, players: byVendor.get(v._id) ?? [] })),
    ...(byVendor.get("")?.length && !vendorFilter
      ? [{ id: "", title: "No vendor", subtitle: "players without an active vendor", disabled: false, players: byVendor.get("") ?? [] }]
      : []),
  ];
  const head = TREE_HEAD.filter((h) => h !== "Password" || showPasswords);
  const allOpen = closed.size === 0;

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs text-slate-500">
          {groups.length} vendor{groups.length === 1 ? "" : "s"}{paged ? " on this page" : ""} · {total} player{total === 1 ? "" : "s"} — view only, players are managed by their vendor.
        </p>
        <button
          type="button"
          onClick={() => setClosed(allOpen ? new Set(groups.map((g) => g.id)) : new Set())}
          className="text-xs font-medium text-indigo-600 hover:text-indigo-500"
        >
          {allOpen ? "Collapse all" : "Expand all"}
        </button>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
            <tr>
              {head.map((h) => (
                <th key={h} className="whitespace-nowrap px-3 py-2">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white">
            {groups.map((g) => {
              const open = !closed.has(g.id);
              const balance = g.players.reduce((sum, p) => sum + p.balance, 0);
              const online = g.players.filter((p) => p.online).length;
              return (
                <Fragment key={g.id || "none"}>
                  {/* the vendor */}
                  <tr className={`border-t border-slate-300 ${g.id ? "bg-sky-50" : "bg-amber-50"}`}>
                    <td colSpan={head.length} className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => toggle(g.id)}
                        aria-expanded={open}
                        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left"
                      >
                        <ChevronDown size={15} className={`text-slate-500 transition-transform ${open ? "" : "-rotate-90"}`} />
                        <Store size={15} className={g.id ? "text-sky-700" : "text-amber-700"} />
                        <span className="font-semibold text-slate-800">{g.title}</span>
                        {g.subtitle && <span className="text-xs text-slate-500">{g.subtitle}</span>}
                        {g.disabled && <span className="rounded bg-slate-400 px-1.5 text-[10px] font-medium text-white">disabled</span>}
                        <span className="ml-auto flex flex-wrap gap-3 text-xs text-slate-600">
                          <span>
                            <b>{g.players.length}</b> player{g.players.length === 1 ? "" : "s"}
                            {paged ? " on this page" : ""}
                          </span>
                          <span>
                            <b>{online}</b> online
                          </span>
                          <span>
                            balance <b className="text-amber-600">{formatBalance(balance)}</b>
                          </span>
                        </span>
                      </button>
                    </td>
                  </tr>
                  {/* its players */}
                  {open &&
                    g.players.map((u) => (
                      <tr key={u._id} className="border-t border-slate-100 hover:bg-slate-50">
                        <td className="whitespace-nowrap py-2 pl-10 pr-3">
                          <span className="mr-1.5 text-slate-300">└</span>
                          <Link to={`${base}/users/${u._id}`} className="text-indigo-600 hover:underline">
                            {u.username}
                          </Link>
                        </td>
                        {showPasswords && (
                          <td className="px-3 py-2">
                            {u.password ? (
                              <span className="flex items-center gap-2">
                                <span className="font-mono text-slate-700">{u.password}</span>
                                <CopyButton text={u.password} />
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>
                        )}
                        <td className="px-3 py-2 text-slate-700">{u.fullName ?? "-"}</td>
                        <td className="px-3 py-2 text-amber-600">{formatBalance(u.balance)}</td>
                        <td className="px-3 py-2">
                          {u.deletedAt ? (
                            <span className="rounded bg-rose-500 px-2 py-0.5 text-xs font-medium text-white">deleted</span>
                          ) : u.disabled ? (
                            <span className="rounded bg-slate-400 px-2 py-0.5 text-xs font-medium text-white">disabled</span>
                          ) : (
                            <span className="rounded bg-sky-500 px-2 py-0.5 text-xs font-medium text-white">active</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          {u.inGame ? (
                            <span className="flex items-center gap-1 text-xs font-medium text-amber-700" title={gameName(u.inGame)}>
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" /> in game
                            </span>
                          ) : u.online ? (
                            <span className="flex items-center gap-1 text-xs text-emerald-600">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> online
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">offline</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">{new Date(u.createdAt).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  {open && g.players.length === 0 && (
                    <tr className="border-t border-slate-100">
                      <td colSpan={head.length} className="py-2 pl-10 pr-3 text-xs text-slate-400">
                        No players under this vendor{loading ? "" : " for this filter"}.
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!loading && groups.length === 0 && (
              <tr>
                <td colSpan={head.length} className="px-3 py-6 text-center text-slate-500">
                  No vendors yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
