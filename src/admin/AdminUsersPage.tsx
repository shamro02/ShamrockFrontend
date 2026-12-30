import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import Swal from "sweetalert2";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Maximize2,
  RotateCcw,
  Search,
  Store,
  UserPlus,
  UserRound,
  Users,
  X,
} from "lucide-react";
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
import { CARD, CONTROL, DateRangePicker, GRAY_HEAD, GRAY_ICON, LabelSelect, SkeletonRows, SortIcon, useFitHeight } from "./tableUi";

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
      title="Copy password"
      className="text-slate-500 hover:text-slate-800"
    >
      {copied ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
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

type SortKey = "username" | "nickname" | "balance" | "status" | "online" | "joined";
type Sort = { key: SortKey; dir: "asc" | "desc" } | null;
type OnlineFilter = "all" | "online" | "offline";

const ONLINE_OPTIONS: { id: OnlineFilter; label: string }[] = [
  { id: "all", label: "All statuses" },
  { id: "online", label: "Online" },
  { id: "offline", label: "Offline" },
];
const PAGE_SIZES = ["10", "25", "50", "100"] as const;
const PAGE_SIZE_OPTIONS = PAGE_SIZES.map((n) => ({ id: n, label: n }));

/** A column of the players tables; `sort` = it can be ordered by. */
type Column = { id: string; label: string; sort?: SortKey; className?: string };

const ROW_TD = "whitespace-nowrap px-3 py-1 sm:py-1.5";

/** Player status as a small solid pill (active / disabled / deleted). */
function StatusPill({ u }: { u: AdminUser }) {
  const [label, cls] = u.deletedAt ? ["deleted", "bg-rose-500"] : u.disabled ? ["disabled", "bg-slate-400"] : ["active", "bg-sky-500"];
  return <span className={`rounded-md px-2 py-0.5 text-xs font-semibold text-white ${cls}`}>{label}</span>;
}

/** In game / online / offline, with its dot. */
function OnlineCell({ u }: { u: AdminUser }) {
  if (u.inGame)
    return (
      <span className="flex items-center gap-1.5 text-sm font-medium text-amber-700" title={`Playing ${gameName(u.inGame)}`}>
        <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" /> in game
      </span>
    );
  if (u.online)
    return (
      <span className="flex items-center gap-1.5 text-sm text-emerald-600">
        <span className="h-2 w-2 rounded-full bg-emerald-500" /> online
      </span>
    );
  return (
    <span className="flex items-center gap-1.5 text-sm text-slate-500">
      <span className="h-2 w-2 rounded-full bg-slate-300" /> offline
    </span>
  );
}

/** The password, hidden as dots until the eye is pressed; copy button beside it. */
function PasswordCell({ password }: { password?: string | null }) {
  const [shown, setShown] = useState(false);
  if (!password) return <span className="text-slate-400">-</span>;
  return (
    <span className="flex items-center gap-2.5">
      <span className={`min-w-[4.5rem] font-mono ${shown ? "text-sm text-slate-800" : "text-base leading-none tracking-[0.12em] text-slate-700"}`}>
        {shown ? password : "••••••"}
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setShown((v) => !v);
        }}
        title={shown ? "Hide password" : "Show password"}
        aria-label={shown ? "Hide password" : "Show password"}
        className="text-slate-500 hover:text-slate-800"
      >
        {shown ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
      <CopyButton text={password} />
    </span>
  );
}

/** The players tables' header row: sticky, sortable columns. */
function HeadRow({ columns, sort, onSort, lead }: { columns: Column[]; sort: Sort; onSort: (k: SortKey) => void; lead?: boolean }) {
  return (
    <thead className="text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]">
      <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-100 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
        {lead && <th className="w-10 py-2 pl-3 sm:pl-4" aria-label="Expand" />}
        {columns.map((c) => {
          const dir = c.sort && sort?.key === c.sort ? sort.dir : null;
          return (
            <th
              key={c.id}
              aria-sort={c.sort ? (dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none") : undefined}
              className={`whitespace-nowrap px-3 py-2 last:pr-4 sm:last:pr-6 ${c.className ?? ""}`}
            >
              {c.sort ? (
                <button
                  type="button"
                  onClick={() => onSort(c.sort!)}
                  className={`flex items-center gap-1.5 uppercase tracking-wide hover:text-slate-900 ${dir ? "text-sky-700" : ""}`}
                >
                  {c.label}
                  <SortIcon dir={dir} />
                </button>
              ) : (
                c.label
              )}
            </th>
          );
        })}
      </tr>
    </thead>
  );
}

export function AdminUsersPage() {
  // the "Active players only" toggle: on (the default) = active players; off = active and disabled
  // players. Deleted players are never listed.
  const [onlyActive, setOnlyActive] = useState(true);
  const [users, setUsers] = useState<AdminUser[]>([]);
  // pagination (the server sends one page at a time)
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>("25");
  const [paging, setPaging] = useState({ total: 0, pages: 1, pageSize: 25 });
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
  const [online, setOnline] = useState<OnlineFilter>("all");
  const [joined, setJoined] = useState<{ from: string; to: string } | null>(null);
  const [sort, setSort] = useState<Sort>(null);
  // search by player username — on the server, a moment after typing stops
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const id = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(id);
  }, [search]);
  // the server sorts by every column but Online (who is online changes by the second) — that one
  // orders the players on this page
  const serverSort = sort && sort.key !== "online" ? sort : null;
  // a new search / filter starts again from page 1 (set during render, so only one request is sent)
  const key = `${query}|${onlyActive}|${vendorFilter}|${online}|${joined?.from}-${joined?.to}|${pageSize}|${serverSort?.key}-${serverSort?.dir}`;
  const [filterKey, setFilterKey] = useState(key);
  if (filterKey !== key) {
    setFilterKey(key);
    setPage(1);
  }
  const matches =
    sort?.key === "online"
      ? [...users].sort((a, b) => {
          const rank = (u: AdminUser) => (u.inGame ? 2 : u.online ? 1 : 0);
          return (rank(a) - rank(b)) * (sort.dir === "asc" ? 1 : -1);
        })
      : users;

  useEffect(() => {
    if (isVendor) return;
    adminApi
      .listVendors("active")
      .then(setVendors)
      .catch(() => setVendors([]));
  }, [isVendor]);

  // only the newest request's answer is shown (typing / paging quickly can answer out of order)
  const requestRef = useRef(0);
  const fetchPage = () => {
    const id = ++requestRef.current;
    return adminApi
      .listUsersPage({
        onlyActive,
        page,
        q: query || undefined,
        vendorId: vendorFilter || undefined,
        limit: Number(pageSize),
        online: online === "all" ? undefined : online,
        from: joined?.from,
        to: joined?.to,
        sort: serverSort?.key as "username" | "nickname" | "balance" | "status" | "joined" | undefined,
        dir: serverSort?.dir,
      })
      .then((res) => {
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

  useEffect(load, [onlyActive, page, query, vendorFilter, online, joined, pageSize, serverSort?.key, serverSort?.dir]);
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

  // the table fills the rest of the screen (under it: the pager); only the table scrolls
  const tableBox = useRef<HTMLDivElement>(null);
  const footBox = useRef<HTMLDivElement>(null);
  const tableMax = useFitHeight(tableBox, footBox);
  // back to the top of the list on a new page / filter
  useEffect(() => {
    tableBox.current?.scrollTo({ top: 0 });
  }, [page, key]);

  const toggleSort = (k: SortKey) =>
    setSort((s) => (s?.key !== k ? { key: k, dir: k === "username" || k === "nickname" ? "asc" : "desc" } : { key: k, dir: s.dir === "asc" ? "desc" : "asc" }));

  const resetFilters = () => {
    setSearch("");
    setQuery("");
    setOnlyActive(true);
    setVendorFilter("");
    setOnline("all");
    setJoined(null);
    setSort(null);
    setPage(1);
  };

  // the tree's open / closed vendors (kept here so Expand all / Collapse all sit in the title bar)
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const known = new Set(vendors.map((v) => v._id));
  const byVendor = new Map<string, AdminUser[]>();
  for (const u of matches) {
    const k = u.vendorId && known.has(u.vendorId) ? u.vendorId : "";
    byVendor.set(k, [...(byVendor.get(k) ?? []), u]);
  }
  const paged = paging.pages > 1;
  // with a player filter on (online / joined / not the first page), only vendors that have matching players
  const narrowed = paged || online !== "all" || joined !== null;
  const groups = [
    ...vendors
      .filter((v) => (!vendorFilter || v._id === vendorFilter) && (!narrowed || vendorFilter || byVendor.has(v._id)))
      .map((v) => ({ id: v._id, title: v.username, subtitle: "(Vendor)", disabled: v.disabled, players: byVendor.get(v._id) ?? [] })),
    ...(byVendor.get("")?.length && !vendorFilter
      ? [{ id: "", title: "No vendor", subtitle: "players without an active vendor", disabled: false, players: byVendor.get("") ?? [] }]
      : []),
  ];
  const treeMode = !isVendor && !query;
  const allOpen = groups.every((g) => !closed.has(g.id));
  const allClosed = groups.length > 0 && groups.every((g) => closed.has(g.id));
  const toggleGroup = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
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

  const description = isVendor
    ? "Generate accounts, manage balances, and moderate your players."
    : isAdmin
      ? "Every player, by vendor. Players are managed by their vendor; you can add one for any vendor."
      : "Every player under you, by vendor. Players are managed by their vendor.";

  // the columns of each view
  const pw: Column[] = showPasswords ? [{ id: "password", label: "Password" }] : [];
  const treeColumns: Column[] = [
    { id: "player", label: "Player", sort: "username" },
    ...pw,
    { id: "nick", label: "Nick name", sort: "nickname" },
    { id: "balance", label: "Balance", sort: "balance" },
    { id: "status", label: "Status", sort: "status" },
    { id: "online", label: "Online", sort: "online" },
    { id: "joined", label: "Joined", sort: "joined" },
  ];
  const flatColumns: Column[] = [
    { id: "player", label: "Player", sort: "username" },
    ...pw,
    { id: "nick", label: "Nick name", sort: "nickname" },
    ...(isVendor ? [] : [{ id: "vendor", label: "Vendor" }]),
    { id: "balance", label: "Balance", sort: "balance" },
    { id: "status", label: "Status", sort: "status" },
    { id: "online", label: "Online", sort: "online" },
    { id: "joined", label: "Joined", sort: "joined" },
    ...(isVendor ? [{ id: "actions", label: "Actions", className: "text-right" }] : []),
  ];
  const vendorName = new Map(vendors.map((v) => [v._id, v.username]));
  const playerLink = (u: AdminUser) => (
    <Link to={`${base}/users/${u._id}`} className="font-medium text-indigo-600 hover:text-indigo-500 hover:underline">
      {u.username}
    </Link>
  );
  const commonCells = (u: AdminUser) => (
    <>
      {showPasswords && (
        <td className={ROW_TD}>
          <PasswordCell password={u.password} />
        </td>
      )}
      <td className={`${ROW_TD} text-slate-800`}>{u.fullName || "-"}</td>
    </>
  );
  const tailCells = (u: AdminUser) => (
    <>
      <td className={`${ROW_TD} font-semibold tabular-nums text-amber-600`}>{formatBalance(u.balance)}</td>
      <td className={ROW_TD}>
        <StatusPill u={u} />
      </td>
      <td className={ROW_TD}>
        <OnlineCell u={u} />
      </td>
      <td className={`${ROW_TD} tabular-nums text-slate-700`}>{new Date(u.createdAt).toLocaleDateString()}</td>
    </>
  );
  const actionButtons = (u: AdminUser) => {
    const btn = "rounded-md px-2.5 py-1 text-xs font-semibold text-white shadow-sm";
    return (
      <div className="flex justify-end gap-1.5">
        {!u.deletedAt && (
          <>
            {manage("balance.add") && (
              <button onClick={() => setBalanceModal({ id: u._id, mode: "add" })} className={`${btn} bg-emerald-600 hover:bg-emerald-500`}>
                Add Balance
              </button>
            )}
            {manage("balance.remove") && (
              <button onClick={() => setBalanceModal({ id: u._id, mode: "redeem" })} className={`${btn} bg-amber-500 hover:bg-amber-400`}>
                Redeem
              </button>
            )}
            {manage("players.reset_password") && (
              <button onClick={() => resetPassword(u)} className={`${btn} bg-sky-500 hover:bg-sky-400`}>
                Reset Password
              </button>
            )}
            {manage("players.disable") && (
              <button onClick={() => toggleDisabled(u)} className={`${btn} bg-sky-500 hover:bg-sky-400`}>
                {u.disabled ? "Enable" : "Disable"}
              </button>
            )}
            {manage("players.delete") && (
              <button onClick={() => softDelete(u)} className={`${btn} bg-rose-500 hover:bg-rose-400`}>
                Delete
              </button>
            )}
          </>
        )}
        {u.deletedAt && manage("players.delete") && (
          <button onClick={() => purge(u)} className={`${btn} bg-rose-500 hover:bg-rose-400`}>
            Purge
          </button>
        )}
      </div>
    );
  };

  // first load (or a new filter with nothing shown yet): grey placeholder rows
  const skeleton = loading && users.length === 0;
  const vendorCount = treeMode ? groups.length : new Set(matches.map((u) => u.vendorId ?? "")).size;
  const countPill = loading && users.length === 0 ? "…" : treeMode
    ? `${vendorCount} vendor${vendorCount === 1 ? "" : "s"} · ${paging.total} player${paging.total === 1 ? "" : "s"}`
    : query
      ? `${paging.total} found for "${query}"`
      : `${paging.total} player${paging.total === 1 ? "" : "s"}`;
  const from = paging.total === 0 ? 0 : (page - 1) * paging.pageSize + 1;
  const to = Math.min(paging.total, page * paging.pageSize);
  const pageNums = [...new Set([1, page - 1, page, page + 1, paging.pages])].filter((n) => n >= 1 && n <= paging.pages).sort((a, b) => a - b);
  const pageBtn =
    "flex h-9 min-w-[2.25rem] items-center justify-center rounded-lg border px-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className="space-y-2 sm:space-y-3">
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

      {/* Filters: one row on desktop (xl), a tidy grid below it */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6 xl:flex xl:items-stretch">
        <label className={`col-span-2 flex items-center gap-2.5 px-3 md:col-span-3 xl:min-w-0 xl:flex-[1.4] ${CONTROL}`}>
          <Search size={17} className="flex-shrink-0 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search player username..."
            aria-label="Search players by username"
            autoComplete="off"
            className="h-full min-w-0 flex-1 bg-transparent placeholder:text-slate-400 focus:outline-none"
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="text-slate-400 hover:text-slate-600">
              <X size={16} />
            </button>
          )}
        </label>

        {/* on (the default): active players only · off: active and disabled players (never deleted ones) */}
        <button
          type="button"
          role="switch"
          aria-checked={onlyActive}
          onClick={() => setOnlyActive((v) => !v)}
          className={`col-span-2 flex items-center gap-2.5 px-3 text-left sm:col-span-1 md:col-span-3 xl:flex-none ${CONTROL}`}
        >
          <span className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${onlyActive ? "bg-emerald-500" : "bg-slate-300"}`}>
            <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${onlyActive ? "translate-x-5" : "translate-x-0.5"}`} />
          </span>
          <span className="whitespace-nowrap font-medium text-slate-700">{onlyActive ? "Active players only" : "Active and disabled"}</span>
        </button>

        {!isVendor && (
          <LabelSelect
            label="Vendor"
            value={vendorFilter}
            options={[{ id: "", label: "All vendors" }, ...vendors.map((v) => ({ id: v._id, label: v.username }))]}
            onChange={setVendorFilter}
            className="sm:col-span-1 md:col-span-2 xl:min-w-0 xl:flex-1"
          />
        )}
        <LabelSelect
          label="Online status"
          value={online}
          options={ONLINE_OPTIONS}
          onChange={setOnline}
          className={`${isVendor ? "col-span-2 sm:col-span-1" : ""} md:col-span-2 xl:min-w-0 xl:flex-1`}
        />
        <DateRangePicker
          value={joined}
          onApply={setJoined}
          onClear={() => setJoined(null)}
          placeholder="Joined dates"
          title="Joined between"
          className={`${isVendor ? "col-span-1" : "col-span-1"} md:col-span-2 xl:min-w-0 xl:flex-1`}
        />
        <button
          type="button"
          onClick={resetFilters}
          title="Reset filters"
          className={`col-span-1 flex items-center justify-center gap-2 px-3 font-medium md:col-span-6 xl:flex-none 2xl:px-4 ${CONTROL}`}
        >
          <RotateCcw size={16} className="text-slate-600" />
          <span className="xl:sr-only 2xl:not-sr-only">Reset filters</span>
        </button>
      </div>

      {/* The directory */}
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:h-[60px] sm:flex-nowrap sm:px-4 sm:py-0 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 ${GRAY_ICON}`}>
              <Users className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">{isVendor ? "My players" : "Player directory"}</h2>
            <span className="hidden flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10 sm:inline">
              {countPill}
            </span>
          </div>
          <div className="ml-auto flex flex-shrink-0 items-center gap-2 sm:gap-3">
            {treeMode && groups.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setClosed(new Set())}
                  disabled={allOpen}
                  className="flex items-center gap-1.5 text-sm font-semibold text-sky-300 hover:text-white disabled:cursor-default disabled:text-slate-400"
                >
                  <Maximize2 size={15} />
                  <span className="hidden sm:inline">Expand all</span>
                </button>
                <span className="h-5 w-px bg-white/15" aria-hidden />
                <button
                  type="button"
                  onClick={() => setClosed(new Set(groups.map((g) => g.id)))}
                  disabled={allClosed}
                  className="flex items-center gap-1.5 text-sm font-semibold text-sky-300 hover:text-white disabled:cursor-default disabled:text-slate-400"
                >
                  <ChevronUp size={16} />
                  <span className="hidden sm:inline">Collapse all</span>
                </button>
              </>
            )}
            {(isAdmin || isVendor) && can("players.create") && (
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                className="flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-3 text-sm font-semibold text-white shadow-sm hover:brightness-110 sm:h-9 sm:px-4"
              >
                <UserPlus size={16} />
                Generate player
              </button>
            )}
          </div>
        </div>

        <p
          title={description}
          className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:truncate xl:whitespace-nowrap"
        >
          <span className="mr-1 font-medium text-slate-800 sm:hidden">{countPill} —</span>
          {description}
        </p>

        <div ref={tableBox} className="overflow-auto overscroll-contain" style={tableMax ? { maxHeight: tableMax } : undefined}>
          {treeMode ? (
            <table className="w-full min-w-[860px] border-separate border-spacing-0 text-left text-sm sm:text-base">
              <HeadRow columns={treeColumns} sort={sort} onSort={toggleSort} lead />
              <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
                {skeleton && <SkeletonRows cols={treeColumns.length + 1} cell={ROW_TD} firstCell="w-10 p-0" />}
                {!skeleton && groups.map((g) => {
                  const open = !closed.has(g.id);
                  const balance = g.players.reduce((sum, p) => sum + p.balance, 0);
                  const onlineCount = g.players.filter((p) => p.online).length;
                  return (
                    <Fragment key={g.id || "none"}>
                      {/* the vendor */}
                      <tr className={g.id ? "bg-sky-50" : "bg-amber-50"}>
                        <td colSpan={treeColumns.length + 1} className="px-3 py-1.5 sm:px-4">
                          <button
                            type="button"
                            onClick={() => toggleGroup(g.id)}
                            aria-expanded={open}
                            className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-left"
                          >
                            <ChevronDown size={18} className={`text-slate-600 transition-transform ${open ? "" : "-rotate-90"}`} />
                            <Store size={18} className={g.id ? "text-sky-700" : "text-amber-700"} />
                            <span className="font-bold text-slate-900">{g.title}</span>
                            {g.subtitle && <span className="text-sm text-slate-500">{g.subtitle}</span>}
                            {g.disabled && <span className="rounded bg-slate-400 px-1.5 text-[10px] font-medium text-white">disabled</span>}
                            <span className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-600">
                              <span>
                                <b className="text-slate-900">{g.players.length}</b> player{g.players.length === 1 ? "" : "s"}
                                {paged ? " on this page" : ""}
                              </span>
                              <span>
                                <b className="text-slate-900">{onlineCount}</b> online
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
                        g.players.map((u, i) => (
                          <tr key={u._id} className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                            <td className="relative w-10 p-0" aria-hidden>
                              {/* the tree line from the vendor to each player */}
                              <span className={`absolute left-[26px] top-0 w-px bg-slate-300 ${i === g.players.length - 1 ? "h-1/2" : "h-full"}`} />
                              <span className="absolute left-[26px] top-1/2 h-px w-3 bg-slate-300" />
                            </td>
                            <td className={ROW_TD}>
                              <span className="flex items-center gap-2">
                                <UserRound size={16} className="flex-shrink-0 text-slate-400" />
                                {playerLink(u)}
                              </span>
                            </td>
                            {commonCells(u)}
                            {tailCells(u)}
                          </tr>
                        ))}
                      {open && g.players.length === 0 && (
                        <tr className="bg-white">
                          <td colSpan={treeColumns.length + 1} className="py-1.5 pl-14 pr-3 text-sm italic text-slate-500">
                            No players under this vendor{loading ? "" : " for this filter"}.
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {!loading && groups.length === 0 && (
                  <tr>
                    <td colSpan={treeColumns.length + 1} className="px-3 py-8 text-center text-sm text-slate-500">
                      {vendors.length === 0 ? "No vendors yet." : "No players match these filters."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className={`w-full border-separate border-spacing-0 text-left text-sm sm:text-base ${isVendor ? "min-w-[1080px]" : "min-w-[860px]"}`}>
              <HeadRow columns={flatColumns} sort={sort} onSort={toggleSort} />
              <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
                {skeleton && <SkeletonRows cols={flatColumns.length} cell={ROW_TD} firstCell={`${ROW_TD} pl-3 sm:pl-4`} />}
                {!skeleton && matches.map((u, i) => {
                  const vendor = u.vendorUsername ?? (u.vendorId ? vendorName.get(u.vendorId) : null);
                  return (
                    <tr key={u._id} className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                      <td className={`${ROW_TD} pl-3 sm:pl-4`}>
                        <span className="flex items-center gap-2">
                          <UserRound size={16} className="flex-shrink-0 text-slate-400" />
                          {playerLink(u)}
                        </span>
                      </td>
                      {commonCells(u)}
                      {!isVendor && (
                        <td className={ROW_TD}>
                          {vendor ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700">
                              <Store size={12} />
                              {vendor}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">No vendor</span>
                          )}
                        </td>
                      )}
                      {tailCells(u)}
                      {isVendor && <td className={`${ROW_TD} pr-4 sm:pr-6`}>{actionButtons(u)}</td>}
                    </tr>
                  );
                })}
                {!loading && matches.length === 0 && (
                  <tr>
                    <td colSpan={flatColumns.length} className="px-3 py-8 text-center text-sm text-slate-500">
                      {query ? `No players match "${query}".` : "No players found."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* pager */}
        <div ref={footBox} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-200 bg-white px-3 py-2 sm:px-4">
          <p className="text-sm text-slate-600">
            {paging.total === 0 ? "0 players" : `${from}–${to} of ${paging.total} player${paging.total === 1 ? "" : "s"}`}
            {loading && <span className="ml-2 text-slate-400">loading…</span>}
          </p>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="text-sm text-slate-600">Rows per page</span>
            <LabelSelect
              label="Rows per page"
              labelShown="never"
              value={pageSize}
              options={PAGE_SIZE_OPTIONS}
              onChange={setPageSize}
              up
              className="w-[84px] [&_ul]:min-w-0"
            />
            <span className="hidden h-6 w-px bg-slate-200 sm:block" aria-hidden />
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPage(page - 1)}
                disabled={page <= 1 || loading}
                aria-label="Previous page"
                className={`${pageBtn} border-slate-300 bg-white text-slate-600 hover:bg-slate-50`}
              >
                <ChevronLeft size={17} />
              </button>
              {pageNums.map((n, i) => (
                <Fragment key={n}>
                  {i > 0 && n - pageNums[i - 1] > 1 && <span className="px-0.5 text-slate-400">…</span>}
                  <button
                    type="button"
                    onClick={() => setPage(n)}
                    disabled={loading}
                    aria-current={n === page ? "page" : undefined}
                    className={`${pageBtn} ${
                      n === page ? "border-transparent bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {n}
                  </button>
                </Fragment>
              ))}
              <button
                type="button"
                onClick={() => setPage(page + 1)}
                disabled={page >= paging.pages || loading}
                aria-label="Next page"
                className={`${pageBtn} border-slate-300 bg-white text-slate-600 hover:bg-slate-50`}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
