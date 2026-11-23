import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Swal from "sweetalert2";
import { Gift, Search } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, type AdminUser, type PlayerReward, type PlayerRewardStatus } from "./adminApi";
import { formatBalance } from "./format";
import { useLiveRefresh } from "./liveEvents";
import { gameName } from "./VendorGamesModal";

/**
 * Player Rewards (Super Admin only): give a player a one-time reward. On the player's very next
 * spin in any slot game (backEnd REWARD_GAMES — every slot; not Keno), free spins
 * land and their symbol wins add up to exactly the amount — the player just sees a lucky round.
 * No expiry; a reward can be cancelled until the player gets it. The server credits reward spins
 * only up to the amount (backEnd services/playerRewards.ts).
 */

const STATUS_TABS: { id: PlayerRewardStatus | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pending", label: "Waiting" },
  { id: "active", label: "Paying" },
  { id: "paid", label: "Paid" },
  { id: "cancelled", label: "Cancelled" },
];

const STATUS_BADGE: Record<PlayerRewardStatus, { label: string; className: string }> = {
  pending: { label: "waiting for next spin", className: "bg-amber-100 text-amber-800" },
  active: { label: "paying now", className: "bg-sky-100 text-sky-800" },
  paid: { label: "paid", className: "bg-emerald-100 text-emerald-800" },
  cancelled: { label: "cancelled", className: "bg-slate-200 text-slate-600" },
};

const INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

export function AdminPlayerRewardsPage() {
  const [players, setPlayers] = useState<AdminUser[]>([]);
  const [search, setSearch] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [amount, setAmount] = useState("");
  const [keep, setKeep] = useState("");
  const [note, setNote] = useState("");
  const [recoveryInfo, setRecoveryInfo] = useState({ rtp: 50, idleDays: 7 });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [status, setStatus] = useState<PlayerRewardStatus | "all">("all");
  const [rewards, setRewards] = useState<PlayerReward[] | null>(null);
  const [games, setGames] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    adminApi
      .listUsers("active")
      .then((list) => setPlayers(list.filter((u) => u.role === "user")))
      .catch(() => setPlayers([]));
  }, []);

  const load = (which: PlayerRewardStatus | "all") =>
    adminApi
      .listPlayerRewards(which)
      .then((r) => {
        setRewards(r.rewards);
        setGames(r.games);
        if (r.recoveryRtpPercent) setRecoveryInfo({ rtp: r.recoveryRtpPercent, idleDays: r.recoveryIdleDays });
        setLoadError(null);
      })
      .catch(() => setLoadError("Couldn't load the rewards."));

  useEffect(() => {
    void load(status);
  }, [status]);
  // live: a reward moves from waiting → paying → paid as the player spins
  useLiveRefresh(() => void load(status), { delayMs: 1500 });

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? players.filter((p) => p.username.toLowerCase().includes(q) || (p.fullName ?? "").toLowerCase().includes(q))
      : players;
    return list.slice(0, 50);
  }, [players, search]);
  const picked = players.find((p) => p._id === playerId) ?? null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    setSuccess(null);
    const value = Math.round(Number(amount) * 100) / 100;
    if (!picked) {
      setFormError("Pick a player.");
      return;
    }
    if (!Number.isFinite(value) || value < 0.01) {
      setFormError("Enter an amount of at least 0.01.");
      return;
    }
    const keepValue = keep.trim() === "" ? null : Math.round(Number(keep) * 100) / 100;
    if (keepValue !== null && (!Number.isFinite(keepValue) || keepValue < 0 || keepValue > value)) {
      setFormError("Minimum must be from 0 up to the reward amount (or empty).");
      return;
    }
    const lossBack = keepValue !== null ? Math.round((value - keepValue) * 100) / 100 : 0;
    const ok = await Swal.fire({
      title: `Give ${picked.username} ${formatBalance(value)}?`,
      text:
        "On their very next spin (in a game that supports rewards) free spins land and pay exactly this amount." +
        (lossBack > 0
          ? ` Then they lose ${formatBalance(lossBack)} back gradually (keeping ${formatBalance(keepValue!)}) before play goes normal.`
          : ""),
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Give reward",
      confirmButtonColor: "#7c3aed",
      cancelButtonColor: "#94a3b8",
    });
    if (!ok.isConfirmed) return;
    setSaving(true);
    try {
      const reward = await adminApi.createPlayerReward({
        userId: picked._id,
        amount: value,
        keepAmount: keepValue ?? undefined,
        note: note.trim() || undefined,
      });
      setSuccess(`${formatBalance(reward.amount)} reward waiting for ${reward.username}'s next spin.`);
      setAmount("");
      setKeep("");
      setNote("");
      setPlayerId("");
      setSearch("");
      void load(status);
    } catch (err) {
      setFormError(apiError(err, "Couldn't create the reward."));
    } finally {
      setSaving(false);
    }
  };

  const cancel = async (r: PlayerReward) => {
    const ok = await Swal.fire({
      title: `Cancel ${r.username}'s ${formatBalance(r.amount)} reward?`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Cancel reward",
      confirmButtonColor: "#e11d48",
      cancelButtonText: "Keep it",
      cancelButtonColor: "#94a3b8",
    });
    if (!ok.isConfirmed) return;
    try {
      await adminApi.cancelPlayerReward(r.id);
      void load(status);
    } catch (err) {
      await Swal.fire({ title: "Couldn't cancel", text: apiError(err, "Please try again."), icon: "error" });
    }
  };

  return (
    <div>
      <AdminPageHeader
        title="Player Rewards"
        description="Give a player a one-time reward — on their next spin free spins land and pay exactly that amount through symbol wins."
      />

      <form onSubmit={(e) => void submit(e)} className="mb-6 max-w-3xl rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-player-search">
              Player <span className="text-rose-500">*</span>
            </label>
            {picked ? (
              <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm">
                <span>
                  <b className="text-slate-800">{picked.username}</b>
                  {picked.fullName && <span className="text-slate-500"> · {picked.fullName}</span>}
                  <span className="text-slate-500"> · balance {formatBalance(picked.balance)}</span>
                </span>
                <button type="button" onClick={() => setPlayerId("")} className="text-xs font-medium text-indigo-600 hover:text-indigo-500">
                  Change
                </button>
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    id="reward-player-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by username or name"
                    className={`${INPUT} pl-9`}
                    autoComplete="off"
                  />
                </div>
                <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200">
                  {matches.map((p) => (
                    <button
                      key={p._id}
                      type="button"
                      onClick={() => setPlayerId(p._id)}
                      className="flex w-full items-center justify-between border-b border-slate-100 px-3 py-1.5 text-left text-sm last:border-0 hover:bg-indigo-50"
                    >
                      <span>
                        <b className="text-slate-800">{p.username}</b>
                        {p.fullName && <span className="text-slate-500"> · {p.fullName}</span>}
                      </span>
                      <span className="text-xs text-slate-500">{formatBalance(p.balance)}</span>
                    </button>
                  ))}
                  {matches.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">No players found.</p>}
                </div>
              </>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-amount">
              Amount (money) <span className="text-rose-500">*</span>
            </label>
            <input
              id="reward-amount"
              type="number"
              min={0.01}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 25.00"
              className={INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-keep">
              Minimum — player keeps <span className="text-slate-400">(optional)</span>
            </label>
            <input
              id="reward-keep"
              type="number"
              min={0}
              step="0.01"
              value={keep}
              onChange={(e) => setKeep(e.target.value)}
              placeholder="empty = keeps it all"
              className={INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-note">
              Note <span className="text-slate-400">(optional, only admins see it)</span>
            </label>
            <input id="reward-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. birthday bonus" className={INPUT} />
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Paid on the player's very next spin in{" "}
          <b>{games.length ? games.map(gameName).join(", ") : "Crazy 7, President 45, Buffalo 777, Life of Luxury"}</b> — free spins land and their wins add
          up to exactly this amount at whatever bet they play. In other games the reward waits. It never expires. A reward far bigger than the
          player's bet (hundreds of times) still pays exactly, but the round then looks unusually lucky. The reward is taken out of the player's
          vendor's house hold for that game (it can go below $0).
        </p>
        <p className="mt-2 text-xs text-slate-500">
          <b>Minimum:</b> e.g. reward $200, minimum $50 → once the $200 is paid, every game plays at about {recoveryInfo.rtp}% RTP for this
          player (still random, they still win sometimes) until they've lost $150 back, then play goes normal. Counts bets − wins in all games.
          Dropped if the player doesn't play for {recoveryInfo.idleDays} days.
        </p>
        {formError && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
        {success && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{success}</p>}
        <button
          type="submit"
          disabled={saving}
          className="mt-4 flex items-center gap-1.5 rounded-lg bg-purple-600 px-5 py-2 text-sm font-medium text-white hover:bg-purple-500 disabled:opacity-50"
        >
          <Gift size={16} />
          {saving ? "Saving…" : "Give reward"}
        </button>
      </form>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-800">Rewards</h2>
        <div role="tablist" className="flex w-fit gap-1 rounded-lg border border-slate-200 bg-white p-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={status === t.id}
              onClick={() => setStatus(t.id)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${status === t.id ? "bg-indigo-500 text-white" : "text-slate-500 hover:text-slate-700"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {loadError && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{loadError}</p>}

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
            <tr>
              {["Player", "Amount", "Paid", "Keeps", "Losing back", "Status", "Game", "Note", "Created", "Paid at", ""].map((h, i) => (
                <th key={i} className="whitespace-nowrap px-3 py-2">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white">
            {rewards?.map((r) => (
              <tr key={r.id} className="border-t border-slate-200 even:bg-slate-50">
                <td className="px-3 py-2">
                  {r.userId ? (
                    <Link to={`/admin/users/${r.userId}`} className="font-medium text-indigo-600 hover:underline">
                      {r.username}
                    </Link>
                  ) : (
                    <span className="text-slate-500">{r.username}</span>
                  )}
                </td>
                <td className="px-3 py-2 font-medium text-purple-700">{formatBalance(r.amount)}</td>
                <td className="px-3 py-2 text-slate-700">{formatBalance(r.paid)}</td>
                <td className="px-3 py-2 text-slate-700">{r.keepAmount !== null ? formatBalance(r.keepAmount) : "all"}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  {r.keepAmount === null ? (
                    "—"
                  ) : r.status !== "paid" ? (
                    <span className="text-slate-500">{formatBalance(r.amount - r.keepAmount)} after it's paid</span>
                  ) : r.recoveryLeft > 0 ? (
                    <span className="font-medium text-amber-700" title="This player's total still to lose back (all their rewards)">
                      {formatBalance(r.recoveryLeft)} left
                    </span>
                  ) : (
                    <span className="text-emerald-700">done</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[r.status].className}`}>
                    {STATUS_BADGE[r.status].label}
                  </span>
                </td>
                <td className="px-3 py-2 text-slate-600">{r.gameId ? gameName(r.gameId) : "—"}</td>
                <td className="max-w-[220px] truncate px-3 py-2 text-slate-500" title={r.note ?? ""}>
                  {r.note ?? "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-500">{new Date(r.createdAt).toLocaleString()}</td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-500">{r.paidAt ? new Date(r.paidAt).toLocaleString() : "—"}</td>
                <td className="px-3 py-2 text-right">
                  {r.status === "pending" && (
                    <button type="button" onClick={() => void cancel(r)} className="text-xs font-medium text-rose-600 hover:text-rose-500">
                      Cancel
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {rewards && rewards.length === 0 && (
              <tr>
                <td colSpan={11} className="px-3 py-6 text-center text-slate-500">
                  No rewards here yet.
                </td>
              </tr>
            )}
            {!rewards && !loadError && (
              <tr>
                <td colSpan={11} className="px-3 py-6 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
