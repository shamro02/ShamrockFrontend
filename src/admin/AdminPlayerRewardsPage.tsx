import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Swal from "sweetalert2";
import { Gift, Search } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { useDashboard } from "./dashboardContext";
import { adminApi, type AdminUser, type PlayerReward, type PlayerRewardStatus, type VendorHoldRow } from "./adminApi";
import { formatBalance } from "./format";
import { useLiveRefresh } from "./liveEvents";
import { gameName } from "./VendorGamesModal";

/**
 * Player Rewards (Super Admin only): give a player a one-time reward. On the player's very next
 * spin in any slot game (backEnd REWARD_GAMES — every slot; not Keno), free spins
 * land and their symbol wins add up to exactly the amount — the player just sees a lucky round.
 * No expiry; a reward can be cancelled until the player gets it. The server credits reward spins
 * only up to the amount (backEnd services/playerRewards.ts).
 *
 * Pick the vendor first (its house hold pool shows — the reward is paid from it), then one of its
 * players, the amount, and how much to get back: once the reward is paid, that much moves from the
 * vendor's benchmark pool back to its house hold pool (backEnd services/houseHold.ts rewardGetBack).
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
  const { base } = useDashboard();
  const [players, setPlayers] = useState<AdminUser[]>([]);
  /** Every vendor with its pools (the Game Hold data) — "none" = players without a vendor. */
  const [vendors, setVendors] = useState<VendorHoldRow[]>([]);
  const [vendorKey, setVendorKey] = useState("");
  const [search, setSearch] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [amount, setAmount] = useState("");
  const [getBack, setGetBack] = useState("");
  /** The RTP the player's slot games play at until they've gained the reward. */
  const [boostRtp, setBoostRtp] = useState("150");
  /** How often (%) the reward's wins come as free-spins rounds (several rounds, never all in one). */
  const [freeSpins, setFreeSpins] = useState("30");
  /** Display only — not sent anywhere and has no effect on play. */
  const [getBackRtp, setGetBackRtp] = useState("40");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [status, setStatus] = useState<PlayerRewardStatus | "all">("all");
  const [rewards, setRewards] = useState<PlayerReward[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    adminApi
      .listUsers("active")
      .then((list) => setPlayers(list.filter((u) => u.role === "user")))
      .catch(() => setPlayers([]));
  }, []);

  const loadVendors = () =>
    adminApi
      .getGameHold()
      .then((d) => setVendors(d.vendors))
      .catch(() => setVendors([]));
  useEffect(() => {
    void loadVendors();
  }, []);
  const vendor = vendors.find((v) => v.vendorKey === vendorKey) ?? null;

  const load = (which: PlayerRewardStatus | "all") =>
    adminApi
      .listPlayerRewards(which)
      .then((r) => {
        setRewards(r.rewards);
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
    // only the chosen vendor's players
    const ofVendor = vendorKey ? players.filter((p) => (vendorKey === "none" ? !p.vendorId : p.vendorId === vendorKey)) : [];
    const list = q
      ? ofVendor.filter((p) => p.username.toLowerCase().includes(q) || (p.fullName ?? "").toLowerCase().includes(q))
      : ofVendor;
    return list.slice(0, 50);
  }, [players, search, vendorKey]);
  const picked = players.find((p) => p._id === playerId) ?? null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    setSuccess(null);
    const value = Math.round(Number(amount) * 100) / 100;
    if (!vendor) {
      setFormError("Pick a vendor.");
      return;
    }
    if (!picked) {
      setFormError("Pick a player.");
      return;
    }
    if (!Number.isFinite(value) || value < 0.01) {
      setFormError("Enter an amount of at least 0.01.");
      return;
    }
    const back = getBack.trim() === "" ? 0 : Math.round(Number(getBack) * 100) / 100;
    if (!Number.isFinite(back) || back < 0 || back > value) {
      setFormError("Get back must be from 0 up to the reward amount (or empty).");
      return;
    }
    const boostValue = boostRtp.trim() === "" ? 150 : Number(boostRtp);
    if (!Number.isFinite(boostValue) || boostValue <= 100 || boostValue > 500) {
      setFormError("Boost RTP must be above 100% (up to 500%).");
      return;
    }
    const freeSpinsValue = freeSpins.trim() === "" ? 30 : Math.round(Number(freeSpins));
    if (!Number.isFinite(freeSpinsValue) || freeSpinsValue < 0 || freeSpinsValue > 100) {
      setFormError("Free spins % must be from 0 to 100.");
      return;
    }
    const short = value > vendor.housePool;
    const ok = await Swal.fire({
      title: `Give ${picked.username} ${formatBalance(value)}?`,
      text:
        `Paid from ${vendor.vendor}'s house hold pool (${formatBalance(vendor.housePool)} now${short ? " — it goes below $0" : ""}). ` +
        `From their next spin, their slot games play at ${boostValue}% RTP with about half the spins losing — a good run — until they've gained exactly this amount (no expiry, in any slot game).` +
        (back > 0
          ? ` Once it's paid, ${formatBalance(back)} goes back to the house hold pool from ${vendor.vendor}'s benchmark pool (from everyone's normal play) — the player plays normally.`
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
        getBack: back > 0 ? back : undefined,
        boostRtp: boostValue,
        freeSpinsPercent: freeSpinsValue,
        note: note.trim() || undefined,
      });
      setSuccess(`${formatBalance(reward.amount)} reward started for ${reward.username} — given through their next slot spins.`);
      setAmount("");
      setGetBack("");
      void loadVendors();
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
        description="Give a player a reward — their slot games run hot (more wins, fewer losses) until they've gained exactly that amount."
      />

      <form onSubmit={(e) => void submit(e)} className="mb-6 max-w-3xl rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-vendor">
              Vendor <span className="text-rose-500">*</span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <select
                id="reward-vendor"
                value={vendorKey}
                onChange={(e) => {
                  setVendorKey(e.target.value);
                  setPlayerId("");
                  setSearch("");
                }}
                className={`${INPUT} max-w-xs`}
              >
                <option value="">Choose a vendor…</option>
                {vendors.map((v) => (
                  <option key={v.vendorKey} value={v.vendorKey}>
                    {v.vendor}
                  </option>
                ))}
              </select>
              {vendor && (
                <span className="text-sm text-slate-600">
                  House hold pool:{" "}
                  <b className={vendor.housePool < 0 ? "text-rose-600" : "text-indigo-700"}>{formatBalance(vendor.housePool)}</b>
                  <span className="text-slate-400"> · benchmark pool {formatBalance(vendor.hold)}</span>
                </span>
              )}
            </div>
          </div>
          {vendor && (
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
                  {matches.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">No players of this vendor found.</p>}
                </div>
              </>
            )}
          </div>
          )}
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
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-getback">
              Get back to the house hold pool <span className="text-slate-400">(optional)</span>
            </label>
            <input
              id="reward-getback"
              type="number"
              min={0}
              step="0.01"
              value={getBack}
              onChange={(e) => setGetBack(e.target.value)}
              placeholder="e.g. 90 of a 100 reward"
              className={INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-getback-rtp">
              Get back RTP % <span className="text-slate-400">(default 40 — not connected, has no effect)</span>
            </label>
            <input
              id="reward-getback-rtp"
              type="number"
              min={0}
              max={100}
              step="1"
              value={getBackRtp}
              onChange={(e) => setGetBackRtp(e.target.value)}
              placeholder="40"
              className={INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-boost">
              Boost RTP % <span className="text-slate-400">(default 150)</span>
            </label>
            <input
              id="reward-boost"
              type="number"
              min={101}
              max={500}
              step="1"
              value={boostRtp}
              onChange={(e) => setBoostRtp(e.target.value)}
              placeholder="150"
              className={INPUT}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-freespins">
              Free spins chance % <span className="text-slate-400">(default 30)</span>
            </label>
            <input
              id="reward-freespins"
              type="number"
              min={0}
              max={100}
              step="1"
              value={freeSpins}
              onChange={(e) => setFreeSpins(e.target.value)}
              placeholder="30"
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
          <b>How it's given:</b> from the player's next spin, their <b>slot games</b> play at the boost RTP (default 150%) with only about half the
          spins losing — more wins, fewer losses — until their net gain (wins − bets) reaches exactly this amount; the spin that reaches it may
          go up to one bet over (paid like a normal win). <b>Free spins chance %:</b> how often the reward's wins come as free-spins
          rounds (e.g. 60% → free spins come often) — each round pays at most about a third of the reward, so it's given over several
          rounds, never all in one. No expiry: if they stop, it carries on
          whenever they play again, in any slot game. Paid from the chosen vendor's <b>house hold pool</b> (it can go below $0); its benchmark pool
          and other players aren't touched.
        </p>
        <p className="mt-2 text-xs text-slate-500">
          <b>Get back:</b> e.g. reward $100, get back $90 → once the $100 is paid, $90 moves from the vendor's benchmark pool back to its house
          hold pool. If the benchmark is <b>collecting</b>, it then collects $90 more from everyone's normal play before it releases; if it's{" "}
          <b>releasing</b>, the $90 counts as part of the release (that much less is paid back). The rewarded player plays completely normally.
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
              {["Player", "Amount", "Paid", "Keeps", "Get back", "Status", "Game", "Note", "Created", "Paid at", ""].map((h, i) => (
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
                    <Link to={`${base}/users/${r.userId}`} className="font-medium text-indigo-600 hover:underline">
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
                    // a reward given before get-back moved to the benchmark: still lost back the old way
                    <span className="font-medium text-amber-700" title="This player's total still to lose back (all their rewards)">
                      {formatBalance(r.recoveryLeft)} left
                    </span>
                  ) : (
                    <span className="text-emerald-700">{formatBalance(r.amount - r.keepAmount)} back in the house hold pool</span>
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
