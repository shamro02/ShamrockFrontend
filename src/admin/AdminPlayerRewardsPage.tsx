import { FormEvent, ReactNode, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Swal from "sweetalert2";
import { Gift, Search } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { useDashboard } from "./dashboardContext";
import { adminApi, type AdminUser, type PlayerReward, type PlayerRewardStatus, type RewardPoolRow } from "./adminApi";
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
  { id: "pending", label: "Not started" },
  { id: "active", label: "In progress" },
  { id: "paid", label: "Done" },
  { id: "cancelled", label: "Cancelled" },
];

const STATUS_BADGE: Record<PlayerRewardStatus, { label: string; className: string }> = {
  pending: { label: "Not started", className: "bg-amber-100 text-amber-800" },
  active: { label: "In progress", className: "bg-sky-100 text-sky-800" },
  paid: { label: "Done", className: "bg-emerald-100 text-emerald-800" },
  cancelled: { label: "Cancelled", className: "bg-slate-200 text-slate-600" },
};

/** A plain-words tag for a number the admin typed (null: nothing valid typed yet). */
interface PlainTag {
  word: string;
  hint: string;
  className: string;
}
const TAG_SLOW = "bg-sky-100 text-sky-800";
const TAG_NORMAL = "bg-emerald-100 text-emerald-800";
const TAG_FAST = "bg-amber-100 text-amber-800";
const TAG_BAD = "bg-rose-100 text-rose-700";

/** Speed (reward RTP %): 101–120 Slow · 121–150 Normal · 151+ Fast. */
function speedTag(raw: string): PlainTag | null {
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n)) return null;
  if (n <= 100) return { word: "Too low", hint: "Must be above 100%", className: TAG_BAD };
  if (n > 500) return { word: "Too high", hint: "500% at most", className: TAG_BAD };
  if (n <= 120) return { word: "🐢 Slow", hint: "Spread over many spins, feels most natural", className: TAG_SLOW };
  if (n <= 150) return { word: "⚖️ Normal", hint: "A good balance", className: TAG_NORMAL };
  return { word: "⚡ Fast", hint: "Given in a short session", className: TAG_FAST };
}

/** Free spins %: 0 Never · 1–25 Rare · 26–70 Mostly · 71–100 Too much. */
function freeSpinsTag(raw: string): PlainTag | null {
  const n = Math.round(Number(raw));
  if (raw.trim() === "" || !Number.isFinite(n)) return null;
  if (n < 0 || n > 100) return { word: "Not valid", hint: "From 0 to 100", className: TAG_BAD };
  if (n === 0) return { word: "Never", hint: "No free-spin rounds", className: "bg-slate-200 text-slate-700" };
  if (n <= 25) return { word: "Rare", hint: "Free-spin rounds now and then", className: TAG_SLOW };
  if (n <= 70) return { word: "Mostly", hint: "Most of the wins come as free-spin rounds", className: TAG_NORMAL };
  return { word: "Too much", hint: "Almost every win is a free-spin round", className: TAG_FAST };
}

/** Recovery speed (RTP %) — reversed: a lower RTP recovers faster. Below 50 Fast · 50–80 Normal · 81–100 Slow. */
function recoveryTag(raw: string): PlainTag | null {
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n)) return null;
  if (n < 0 || n > 100) return { word: "Not valid", hint: "From 0 to 100", className: TAG_BAD };
  if (n < 50) return { word: "⚡ Fast", hint: "Lower % = taken back sooner", className: TAG_FAST };
  if (n <= 80) return { word: "⚖️ Normal", hint: "A good balance", className: TAG_NORMAL };
  return { word: "🐢 Slow", hint: "Higher % = taken back gently", className: TAG_SLOW };
}

/** The free-spins words in the preview sentence. */
const FREE_SPINS_PHRASE: Record<string, string> = {
  Never: "with no free spins",
  Rare: "rarely as free spins",
  Mostly: "mostly as free spins",
  "Too much": "almost always as free spins",
};

function TagBadge({ tag }: { tag: PlainTag | null }) {
  if (!tag) return null;
  return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${tag.className}`}>{tag.word}</span>;
}

/** A field's label, with an optional plain-words hint under the box. */
function FieldHint({ children }: { children: ReactNode }) {
  return <p className="mt-1 text-[11px] leading-snug text-slate-500">{children}</p>;
}

const INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;

export function AdminPlayerRewardsPage() {
  const { base } = useDashboard();
  const [players, setPlayers] = useState<AdminUser[]>([]);
  /** Every vendor with its pools (the Game Hold data) — "none" = players without a vendor. */
  const [vendors, setVendors] = useState<RewardPoolRow[]>([]);
  const [vendorKey, setVendorKey] = useState("");
  const [search, setSearch] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [amount, setAmount] = useState("");
  const [getBack, setGetBack] = useState("");
  /** The RTP the player's slot games play at until they've gained the reward. */
  const [boostRtp, setBoostRtp] = useState("150");
  /** How often (%) the reward's wins come as free-spins rounds (several rounds, never all in one). */
  const [freeSpins, setFreeSpins] = useState("30");
  /** Recovery speed — display only for now: not sent anywhere and has no effect on play. */
  const [getBackRtp, setGetBackRtp] = useState("40");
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
      .getRewardPools()
      .then((rows) => {
        setVendors(rows);
        // a vendor sees only itself: picked for it
        if (rows.length === 1) setVendorKey((cur) => cur || rows[0].vendorKey);
      })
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
  const speed = speedTag(boostRtp);
  const spinsTag = freeSpinsTag(freeSpins);
  const recovery = recoveryTag(getBackRtp);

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
      setFormError("Amount to recover must be from 0 up to the reward (or empty).");
      return;
    }
    const boostValue = boostRtp.trim() === "" ? 150 : Number(boostRtp);
    if (!Number.isFinite(boostValue) || boostValue <= 100 || boostValue > 500) {
      setFormError("Speed must be above 100% (up to 500%).");
      return;
    }
    const freeSpinsValue = freeSpins.trim() === "" ? 30 : Math.round(Number(freeSpins));
    if (!Number.isFinite(freeSpinsValue) || freeSpinsValue < 0 || freeSpinsValue > 100) {
      setFormError("Free spins must be from 0 to 100%.");
      return;
    }
    const short = value > vendor.housePool;
    const ok = await Swal.fire({
      title: `Give ${picked.username} ${formatBalance(value)}?`,
      text:
        `They'll win ${formatBalance(value)} over their next slot spins at ${speedTag(String(boostValue))?.word.replace(/^\S+ /, "") ?? ""} speed (${boostValue}%). ` +
        `Paid from ${vendor.vendor}'s reward money (${formatBalance(vendor.housePool)} now${short ? " — it will go below $0" : ""}).` +
        (back > 0 ? ` ${formatBalance(back)} will be recovered later.` : ""),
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
      });
      setSuccess(`${formatBalance(reward.amount)} reward started for ${reward.username} — given through their next slot spins.`);
      setAmount("");
      setGetBack("");
      void loadVendors();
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
        description="Give a player a reward — they win that amount through their normal slot spins."
      />

      <form onSubmit={(e) => void submit(e)} className="mb-6 max-w-3xl rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-vendor">
              Which vendor's player? <span className="text-rose-500">*</span>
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
                  Reward money available:{" "}
                  <b className={vendor.housePool < 0 ? "text-rose-600" : "text-indigo-700"}>{formatBalance(vendor.housePool)}</b>
                  <span className="text-slate-400"> — the reward is paid from this</span>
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
              How much should the selected player win? <span className="text-rose-500">*</span>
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
            <FieldHint>They'll win this much in total through their normal spins.</FieldHint>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="reward-getback">
              Amount to recover <span className="text-slate-400">(optional)</span>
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
            <FieldHint>After the reward is paid, this much is slowly recovered from normal play. Leave empty to recover nothing.</FieldHint>
          </div>
          <div>
            <label className="mb-1 flex items-center gap-2 text-xs font-medium text-slate-600" htmlFor="reward-boost">
              Speed (RTP %) <TagBadge tag={speed} />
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
            <FieldHint>{speed?.hint ?? "101–120 Slow · 121–150 Normal · 151+ Fast"}</FieldHint>
          </div>
          <div>
            <label className="mb-1 flex items-center gap-2 text-xs font-medium text-slate-600" htmlFor="reward-freespins">
              Free spins (%) <TagBadge tag={spinsTag} />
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
            <FieldHint>{spinsTag ? `${spinsTag.hint}.` : "0 Never · 1–25 Rare · 26–70 Mostly · 71–100 Too much"}</FieldHint>
          </div>
          <div>
            <label className="mb-1 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600" htmlFor="reward-getback-rtp">
              Recovery speed (RTP %) <TagBadge tag={recovery} /> <span className="text-slate-400">(not active yet)</span>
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
            <FieldHint>{recovery?.hint ?? "Below 50 Fast · 50–80 Normal · 81–100 Slow"}</FieldHint>
          </div>
          {vendor && (
            <p className="text-xs text-slate-500 self-center">
              {vendor.vendor}'s benchmark pool: <b className="text-slate-700">{formatBalance(vendor.hold)}</b> — recovered money comes from here.
            </p>
          )}
        </div>


        {picked && vendor && Number(amount) >= 0.01 && speed && spinsTag && (
          <p className="mt-4 rounded-lg border border-purple-200 bg-purple-50 px-3 py-2 text-sm text-slate-700">
            <b>{picked.username}</b> will win <b>{formatBalance(Math.round(Number(amount) * 100) / 100)}</b> over their next spins, at{" "}
            <b>{speed.word.replace(/^\S+ /, "")}</b> speed ({boostRtp}%), {FREE_SPINS_PHRASE[spinsTag.word] ?? ""} ({Math.round(Number(freeSpins))}%). Paid from{" "}
            <b>{vendor.vendor}</b>'s reward money.
            {Number(getBack) > 0 && (
              <>
                {" "}
                <b>{formatBalance(Math.round(Number(getBack) * 100) / 100)}</b> will be recovered later.
              </>
            )}
          </p>
        )}

        <details className="mt-3 text-xs text-slate-500">
          <summary className="cursor-pointer font-medium text-indigo-600">How does this work?</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>From the player's next spin, their slot games pay out more until they've won the reward amount — not every spin wins.</li>
            <li>It has no expiry: if they stop, it carries on next time they play, in any slot game.</li>
            <li>It's paid from the vendor's reward money (that can go below $0). Other players aren't affected.</li>
            <li>Amount to recover: once the reward is paid, that much is collected back from everyone's normal play — the rewarded player plays normally.</li>
          </ul>
        </details>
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
              {["Player", "Reward", "Won so far", "Player keeps", "Recovered", "Status", "Played in", "Given on", "Finished on", ""].map((h, i) => (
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
                <td className="px-3 py-2 text-slate-700">
                  <div className="whitespace-nowrap text-xs">
                    {formatBalance(r.paid)} of {formatBalance(r.amount)}
                  </div>
                  <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full rounded-full bg-purple-500" style={{ width: `${Math.min(100, Math.max(0, r.amount > 0 ? (r.paid / r.amount) * 100 : 0))}%` }} />
                  </div>
                </td>
                <td className="px-3 py-2 text-slate-700">{r.keepAmount !== null ? formatBalance(r.keepAmount) : "all"}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  {r.keepAmount === null ? (
                    "—"
                  ) : r.status !== "paid" ? (
                    <span className="text-slate-500">{formatBalance(r.amount - r.keepAmount)} after it's paid</span>
                  ) : r.recoveryLeft > 0 ? (
                    // a reward given before get-back moved to the benchmark: still lost back the old way
                    <span className="font-medium text-amber-700" title="This player's total still to lose back (all their rewards)">
                      {formatBalance(r.recoveryLeft)} left to recover
                    </span>
                  ) : (
                    <span className="text-emerald-700">{formatBalance(r.amount - r.keepAmount)} recovered ✓</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[r.status].className}`}>
                    {STATUS_BADGE[r.status].label}
                  </span>
                </td>
                <td className="px-3 py-2 text-slate-600">{r.gameId ? gameName(r.gameId) : "—"}</td>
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
                <td colSpan={10} className="px-3 py-6 text-center text-slate-500">
                  No rewards here yet.
                </td>
              </tr>
            )}
            {!rewards && !loadError && (
              <tr>
                <td colSpan={10} className="px-3 py-6 text-center text-slate-500">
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
