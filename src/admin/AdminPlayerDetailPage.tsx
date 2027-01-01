import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AdminPageHeader } from "./AdminPageHeader";
import { StatTile } from "./StatTile";
import { adminApi, AdminUser, BalanceAdjustmentEntry, SpinEntry, ForcedOutcomeEntry } from "./adminApi";
import { formatBalance, formatFullDateTime, formatRelativeTime } from "./format";
import { ArrowLeft, Coins, Wifi, WifiOff } from "lucide-react";
import { useDashboard } from "./dashboardContext";
import { useLiveRefresh } from "./liveEvents";
import { gameName } from "./VendorGamesModal";
import { PlayerBalanceModal, type BalanceMode } from "./PlayerBalanceModal";

/** What a history row was, including rows saved before types were recorded. */
function historyLabel(b: BalanceAdjustmentEntry): string {
  switch (b.type) {
    case "admin_add":
      return `Added by ${b.createdByUsername ?? "admin"}`;
    case "admin_remove":
      return `Removed by ${b.createdByUsername ?? "admin"}`;
    case "starting_balance":
      return "Starting balance";
    case "demo_credits":
      return "Demo credits";
    case "daily_bonus":
      return "Daily bonus";
    case "withdrawal":
      return `Withdrawal approved by ${b.createdByUsername ?? "admin"}`;
    default:
      return b.createdBy === b.userId ? "Demo credits" : "Set by admin (old)";
  }
}

/**
 * Back to where the player was opened from (Players, Vendor Report, Balance Report, Live Feed…) —
 * or to the Players list when the page was opened directly (a link, a bookmark, a refresh).
 */
function BackButton({ base }: { base: string }) {
  const navigate = useNavigate();
  const goBack = () => {
    // React Router counts in-app pages in history.state.idx; 0 / missing = nothing to go back to
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(`${base}/users`);
  };
  return (
    <button
      type="button"
      onClick={goBack}
      className="mb-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 shadow-sm hover:bg-slate-50 hover:text-slate-800"
    >
      <ArrowLeft size={16} />
      Back
    </button>
  );
}

export function AdminPlayerDetailPage() {
  const { id } = useParams();
  const { base, isVendor, can } = useDashboard();
  // Money is managed by the player's Vendor only (the Super Admin views), within its permissions
  const actions = (["add", "remove"] as const).filter((a) => isVendor && can(a === "add" ? "balance.add" : "balance.remove"));
  const [user, setUser] = useState<AdminUser | null>(null);
  const [balanceHistory, setBalanceHistory] = useState<BalanceAdjustmentEntry[]>([]);
  const [spins, setSpins] = useState<SpinEntry[]>([]);
  const [pending, setPending] = useState<ForcedOutcomeEntry[]>([]);
  const [modal, setModal] = useState<BalanceMode | null>(null);

  const load = () => {
    if (!id) return;
    adminApi.getUser(id).then((data) => {
      setUser(data.user);
      setBalanceHistory(data.balanceHistory);
      setSpins(data.spins);
      setPending(data.pendingForcedOutcomes);
    });
  };

  useEffect(load, [id]);
  // live: this player's balance, spins and balance history refresh as they play
  useLiveRefresh(load, { filter: (e) => e.type !== "vendor" && e.type !== "staffAccount" && e.data.userId === id, delayMs: 600 });

  if (!user)
    return (
      <div>
        <BackButton base={base} />
        <div className="text-slate-500">Loading...</div>
      </div>
    );

  /** While the player is in a game their balance can't be changed (the server refuses it too). */
  const inGame = user.inGame ?? null;

  return (
    <div>
      <BackButton base={base} />
      <AdminPageHeader title={user.username} description={user.fullName ?? undefined} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatTile label="Balance" value={formatBalance(user.balance)} icon={Coins} accent="amber" />
        <StatTile
          label="Status"
          value={inGame ? `In game · ${gameName(inGame)}` : user.online ? "Online" : "Offline"}
          icon={user.online || inGame ? Wifi : WifiOff}
          accent={inGame ? "amber" : user.online ? "emerald" : "indigo"}
        />
        <StatTile label="Pending rewards" value={String(pending.length)} icon={Coins} accent="indigo" />
      </div>

      {actions.length > 0 && (
        <div className="mt-6 flex flex-wrap items-center gap-2">
          {actions.includes("add") && (
            <button
              type="button"
              onClick={() => setModal("add")}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500"
            >
              Add balance
            </button>
          )}
          {actions.includes("remove") && (
            <button
              type="button"
              onClick={() => setModal("redeem")}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-500"
            >
              Redeem
            </button>
          )}
          {inGame && (
            <span className="flex items-center gap-2 text-sm font-medium text-amber-800">
              <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />
              In a game ({gameName(inGame)}): the balance can't be changed until they leave it.
            </span>
          )}
        </div>
      )}
      {modal && (
        <PlayerBalanceModal
          player={user}
          mode={modal}
          onClose={() => setModal(null)}
          onDone={(updated) => {
            setUser(updated);
            setModal(null);
            load();
          }}
        />
      )}

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-800">Balance history</h2>
            {can("transactions.view") && (
              <Link
                to={`${base}/transactions?player=${encodeURIComponent(user.username)}`}
                className="text-xs font-medium text-indigo-600 hover:text-indigo-500"
              >
                Transactions
              </Link>
            )}
          </div>
          <div className="divide-y divide-slate-200">
            {balanceHistory.map((b) => (
              <div key={b._id} className="px-4 py-2.5 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className={b.delta >= 0 ? "text-emerald-600" : "text-rose-600"}>
                    {b.delta >= 0 ? "+" : ""}
                    {formatBalance(b.delta)}
                  </span>
                  <span className="text-slate-500">{formatBalance(b.newBalance)} after</span>
                  <span className="text-xs text-slate-500">{formatFullDateTime(b.createdAt)}</span>
                </div>
                <div className="mt-0.5 text-xs text-slate-500">{historyLabel(b)}</div>
              </div>
            ))}
            {balanceHistory.length === 0 && (
              <div className="px-4 py-6 text-center text-sm text-slate-500">No balance changes yet.</div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-800">Recent spins</h2>
          <div className="divide-y divide-slate-200">
            {spins.map((s) => (
              <div key={s._id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span className="text-slate-500">bet {formatBalance(s.betAmount)}</span>
                <span className={s.winAmount > 0 ? "text-emerald-600" : "text-slate-500"}>
                  {s.winAmount > 0 ? `+${formatBalance(s.winAmount)}` : "-"}
                </span>
                {s.tier && <span className="text-xs text-amber-600">{s.tier}</span>}
                {s.forced && <span className="text-xs text-indigo-600">forced</span>}
                <span className="text-xs text-slate-500">{formatRelativeTime(s.createdAt)}</span>
              </div>
            ))}
            {spins.length === 0 && (
              <div className="px-4 py-6 text-center text-sm text-slate-500">No spins yet.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
