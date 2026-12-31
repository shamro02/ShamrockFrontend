import { FormEvent, ReactNode, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Swal from "sweetalert2";
import { Check, Gift, Hourglass, Info, ListChecks, Plus, Search, Sparkles, Trash2, TrendingUp, Wallet } from "lucide-react";
import { useDashboard } from "./dashboardContext";
import { adminApi, type AdminUser, type PlayerReward, type PlayerRewardStatus, type RewardPoolRow, type RewardSegment } from "./adminApi";
import { formatBalance, formatFullDateTime } from "./format";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, KpiCard, SearchSelect, SkeletonRows, SuggestSearch } from "./tableUi";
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

/** One segment as typed (a reward in segments: paid one after the other; between two, the player loses
 * back the first one's "get back" at its get-back RTP before the next starts). */
interface SegmentDraft {
  amount: string;
  boostRtp: string;
  freeSpins: string;
  getBack: string;
  recoveryRtp: string;
}
const newSegment = (): SegmentDraft => ({ amount: "", boostRtp: "150", freeSpins: "30", getBack: "", recoveryRtp: "50" });
const MAX_SEGMENTS = 10;
const toCents = (raw: string) => Math.round(Number(raw) * 100) / 100;

const INPUT =
  "h-10 w-full rounded-lg border border-slate-300/80 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20";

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
  /** The reward's segments (one = a plain reward): each its amount, speed (the RTP the player's slot
   * games play at until they've gained it) and free spins %; all but the last a get back. */
  const [segments, setSegments] = useState<SegmentDraft[]>([newSegment()]);
  /** Recovered after the whole reward is paid, from everyone's normal play (as before). */
  const [getBack, setGetBack] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [status, setStatus] = useState<PlayerRewardStatus | "all">("all");
  const [rewards, setRewards] = useState<PlayerReward[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState("");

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
  const total = Math.round(segments.reduce((t, sg) => t + (Number(sg.amount) > 0 ? toCents(sg.amount) : 0), 0) * 100) / 100;
  const segmentGetBack = Math.round(segments.slice(0, -1).reduce((t, sg) => t + (Number(sg.getBack) > 0 ? toCents(sg.getBack) : 0), 0) * 100) / 100;
  const first = segments[0];
  const speed = speedTag(first.boostRtp);
  const spinsTag = freeSpinsTag(first.freeSpins);
  const setSegment = (i: number, patch: Partial<SegmentDraft>) =>
    setSegments((list) => list.map((sg, j) => (j === i ? { ...sg, ...patch } : sg)));
  const addSegment = () => setSegments((list) => (list.length >= MAX_SEGMENTS ? list : [...list, newSegment()]));
  const removeSegment = (i: number) => setSegments((list) => (i === 0 ? list : list.filter((_, j) => j !== i)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setFormError(null);
    setSuccess(null);
    if (!vendor) {
      setFormError("Pick a vendor.");
      return;
    }
    if (!picked) {
      setFormError("Pick a player.");
      return;
    }
    // each segment, checked and as numbers
    const parsed: RewardSegment[] = [];
    for (let i = 0; i < segments.length; i++) {
      const sg = segments[i];
      const name = segments.length > 1 ? `Segment ${i + 1}: ` : "";
      const last = i === segments.length - 1;
      const segAmount = toCents(sg.amount);
      if (!Number.isFinite(segAmount) || segAmount < 0.01) {
        setFormError(`${name}enter an amount of at least 0.01.`);
        return;
      }
      const boostValue = sg.boostRtp.trim() === "" ? 150 : Number(sg.boostRtp);
      if (!Number.isFinite(boostValue) || boostValue <= 100 || boostValue > 500) {
        setFormError(`${name}speed must be above 100% (up to 500%).`);
        return;
      }
      const freeSpinsValue = sg.freeSpins.trim() === "" ? 30 : Math.round(Number(sg.freeSpins));
      if (!Number.isFinite(freeSpinsValue) || freeSpinsValue < 0 || freeSpinsValue > 100) {
        setFormError(`${name}free spins must be from 0 to 100%.`);
        return;
      }
      const segBack = last || sg.getBack.trim() === "" ? 0 : toCents(sg.getBack);
      if (!Number.isFinite(segBack) || segBack < 0 || segBack > segAmount) {
        setFormError(`${name}get back must be from 0 up to its amount (or empty).`);
        return;
      }
      const recRtp = sg.recoveryRtp.trim() === "" ? 50 : Math.round(Number(sg.recoveryRtp));
      if (!last && segBack > 0 && (!Number.isFinite(recRtp) || recRtp < 1 || recRtp > 99)) {
        setFormError(`${name}get back speed must be from 1 to 99%.`);
        return;
      }
      parsed.push({ amount: segAmount, boostRtp: boostValue, freeSpinsPercent: freeSpinsValue, getBack: segBack, recoveryRtp: recRtp });
    }
    const value = Math.round(parsed.reduce((t, sg) => t + sg.amount, 0) * 100) / 100;
    const back = getBack.trim() === "" ? 0 : Math.round(Number(getBack) * 100) / 100;
    if (!Number.isFinite(back) || back < 0 || back > value) {
      setFormError("Amount to recover must be from 0 up to the reward (or empty).");
      return;
    }
    const between = Math.round(parsed.reduce((t, sg) => t + sg.getBack, 0) * 100) / 100;
    const short = value > vendor.housePool;
    const ok = await Swal.fire({
      title: `Give ${picked.username} ${formatBalance(value)}?`,
      text:
        (parsed.length > 1
          ? `They'll win ${formatBalance(value)} in ${parsed.length} segments over their next slot spins` +
            (between > 0 ? `, losing back ${formatBalance(between)} in between. ` : ". ")
          : `They'll win ${formatBalance(value)} over their next slot spins at ${speedTag(String(parsed[0].boostRtp))?.word.replace(/^\S+ /, "") ?? ""} speed (${parsed[0].boostRtp}%). `) +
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
        boostRtp: parsed[0].boostRtp,
        freeSpinsPercent: parsed[0].freeSpinsPercent,
        segments: parsed.length > 1 ? parsed : undefined,
      });
      setSuccess(`${formatBalance(reward.amount)} reward started for ${reward.username} — given through their next slot spins.`);
      setSegments([newSegment()]);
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

  const q = historySearch.trim().toLowerCase();
  const shownRewards = (rewards ?? []).filter((r) => !q || r.username.toLowerCase().includes(q));
  const totals = (rewards ?? []).reduce(
    (t, r) => ({ given: t.given + (r.status === "cancelled" ? 0 : r.amount), paid: t.paid + r.paid, running: t.running + (r.status === "active" || r.status === "pending" ? 1 : 0) }),
    { given: 0, paid: 0, running: 0 }
  );
  const head = ["Player", "Reward", "Won so far", "Player keeps", "Recovered", "Status", "Played in", "Given on", "Finished on", "Action"];
  const td = "whitespace-nowrap px-3 py-1.5";
  const stepNo = (n: number, done: boolean) => (
    <span
      className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold ${
        done ? "bg-emerald-500 text-white" : "bg-gradient-to-br from-sky-500 to-indigo-500 text-white"
      }`}
    >
      {done ? <Check size={14} /> : n}
    </span>
  );
  const stepTitle = (n: number, done: boolean, title: string, note?: ReactNode) => (
    <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
      {stepNo(n, done)}
      <h3 className="text-sm font-bold text-slate-900 sm:text-[15px]">{title}</h3>
      {note}
    </div>
  );

  return (
    <div>
      {/* Totals (the rewards in the chosen tab) */}
      <div className="mb-3 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <KpiCard icon={Gift} label={`Rewards · ${STATUS_TABS.find((t) => t.id === status)?.label ?? ""}`} value={rewards ? String(rewards.length) : "…"} accent="violet" />
        <KpiCard icon={Wallet} label="Rewards given" value={rewards ? formatBalance(totals.given) : "…"} accent="indigo" />
        <KpiCard icon={TrendingUp} label="Won so far" value={rewards ? formatBalance(totals.paid) : "…"} accent="emerald" />
        <KpiCard icon={Hourglass} label="Waiting / in progress" value={rewards ? String(totals.running) : "…"} accent="amber" />
      </div>

      {/* Give a reward */}
      <form onSubmit={(e) => void submit(e)} className={`mb-3 ${CARD}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-t-xl px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
              <Gift className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Give a reward</h2>
          </div>
          <span className="text-xs text-slate-300 sm:text-sm">They win it through their normal slot spins</span>
        </div>

        <div className="grid gap-4 px-3 py-4 sm:px-4 lg:grid-cols-2">
          {/* 1. the vendor */}
          <div className="min-w-0">
            {stepTitle(1, Boolean(vendor), "Choose the vendor")}
            <SearchSelect
              label="Vendor"
              value={vendorKey}
              options={vendors.map((v) => ({ id: v.vendorKey, label: v.vendor }))}
              onChange={(id) => {
                setVendorKey(id);
                setPlayerId("");
                setSearch("");
              }}
              placeholder="Search vendor…"
              emptyText="No vendor found"
            />
            {vendor ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-indigo-50 px-3 py-2 ring-1 ring-indigo-100">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">Reward money</p>
                  <p className={`text-base font-extrabold tabular-nums ${vendor.housePool < 0 ? "text-rose-600" : "text-indigo-700"}`}>{formatBalance(vendor.housePool)}</p>
                  <p className="text-[11px] text-slate-500">The reward is paid from this</p>
                </div>
                <div className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Benchmark pool</p>
                  <p className="text-base font-extrabold tabular-nums text-slate-800">{formatBalance(vendor.hold)}</p>
                  <p className="text-[11px] text-slate-500">Recovered money comes from here</p>
                </div>
              </div>
            ) : (
              <FieldHint>Its reward money shows here once you pick it.</FieldHint>
            )}
          </div>

          {/* 2. the player */}
          <div className="min-w-0">
            {stepTitle(2, Boolean(picked), "Choose the player")}
            {!vendor ? (
              <p className="flex h-10 items-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 text-sm text-slate-400">Choose a vendor first</p>
            ) : picked ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm">
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#24476f] to-[#0c1f3b] text-[11px] font-bold uppercase text-white">
                    {picked.username.slice(0, 2)}
                  </span>
                  <span className="min-w-0">
                    <b className="block truncate text-slate-900">
                      {picked.username}
                      {picked.fullName && <span className="font-normal text-slate-500"> · {picked.fullName}</span>}
                    </b>
                    <span className="text-xs text-slate-600">Balance {formatBalance(picked.balance)}</span>
                  </span>
                </span>
                <button type="button" onClick={() => setPlayerId("")} className={`flex-shrink-0 px-3 text-xs font-semibold ${CONTROL} !h-8`}>
                  Change
                </button>
              </div>
            ) : (
              <>
                <label className={`flex items-center gap-2.5 px-3 ${CONTROL}`}>
                  <Search size={17} className="flex-shrink-0 text-slate-500" />
                  <input
                    id="reward-player-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by username or name"
                    aria-label="Search player"
                    className="h-full min-w-0 flex-1 bg-transparent placeholder:text-slate-400 focus:outline-none"
                    autoComplete="off"
                  />
                </label>
                <div className="mt-1.5 max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                  {matches.map((p, i) => (
                    <button
                      key={p._id}
                      type="button"
                      onClick={() => setPlayerId(p._id)}
                      className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-sm hover:bg-sky-50 ${i % 2 ? "bg-slate-50/70" : "bg-white"}`}
                    >
                      <span className="min-w-0 truncate">
                        <b className="text-slate-900">{p.username}</b>
                        {p.fullName && <span className="text-slate-500"> · {p.fullName}</span>}
                      </span>
                      <span className="flex-shrink-0 text-xs tabular-nums text-slate-500">{formatBalance(p.balance)}</span>
                    </button>
                  ))}
                  {matches.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">No players of this vendor found.</p>}
                </div>
              </>
            )}
          </div>

          {/* 3. how much, how fast — in one or more segments */}
          <div className="min-w-0 lg:col-span-2">
            {stepTitle(
              3,
              total >= 0.01,
              "How much should they win?",
              segments.length > 1 ? (
                <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-semibold text-violet-700">
                  {segments.length} segments · total {formatBalance(total)}
                  {segmentGetBack > 0 && ` · gets back ${formatBalance(segmentGetBack)} between`}
                </span>
              ) : undefined
            )}
            <div className="space-y-2.5">
              {segments.map((sg, i) => {
                const last = i === segments.length - 1;
                const multi = segments.length > 1;
                const sgSpeed = speedTag(sg.boostRtp);
                const sgSpins = freeSpinsTag(sg.freeSpins);
                const sgRecovery = recoveryTag(sg.recoveryRtp);
                return (
                  <div key={i} className={`rounded-xl border border-slate-200 bg-slate-50/60 p-3 ${multi ? "border-l-4 border-l-violet-400" : ""}`}>
                    {multi && (
                      <div className="mb-2 flex items-center justify-between">
                        <span className="rounded-md bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-800">Segment {i + 1}</span>
                        {i > 0 && (
                          <button
                            type="button"
                            onClick={() => removeSegment(i)}
                            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        )}
                      </div>
                    )}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor={`reward-amount-${i}`}>
                          {multi ? "Player wins in this segment" : "Reward amount"} <span className="text-rose-500">*</span>
                        </label>
                        <div className={`flex items-center gap-1.5 px-3 ${CONTROL}`}>
                          <span className="font-semibold text-slate-400">$</span>
                          <input
                            id={`reward-amount-${i}`}
                            type="number"
                            min={0.01}
                            step="0.01"
                            value={sg.amount}
                            onChange={(e) => setSegment(i, { amount: e.target.value })}
                            placeholder="25.00"
                            className="h-full min-w-0 flex-1 bg-transparent font-semibold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none"
                          />
                        </div>
                        <FieldHint>{multi ? "Won through their normal spins." : "They'll win this much in total through their normal spins."}</FieldHint>
                      </div>
                      <div>
                        <label className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-700" htmlFor={`reward-boost-${i}`}>
                          Speed (RTP %) <TagBadge tag={sgSpeed} />
                        </label>
                        <input
                          id={`reward-boost-${i}`}
                          type="number"
                          min={101}
                          max={500}
                          step="1"
                          value={sg.boostRtp}
                          onChange={(e) => setSegment(i, { boostRtp: e.target.value })}
                          placeholder="150"
                          className={INPUT}
                        />
                        <FieldHint>{sgSpeed?.hint ?? "101–120 Slow · 121–150 Normal · 151+ Fast"}</FieldHint>
                      </div>
                      <div>
                        <label className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-700" htmlFor={`reward-freespins-${i}`}>
                          Free spins (%) <TagBadge tag={sgSpins} />
                        </label>
                        <input
                          id={`reward-freespins-${i}`}
                          type="number"
                          min={0}
                          max={100}
                          step="1"
                          value={sg.freeSpins}
                          onChange={(e) => setSegment(i, { freeSpins: e.target.value })}
                          placeholder="30"
                          className={INPUT}
                        />
                        <FieldHint>{sgSpins ? `${sgSpins.hint}.` : "0 Never · 1–25 Rare · 26–70 Mostly · 71–100 Too much"}</FieldHint>
                      </div>
                    </div>
                    {/* between two segments: what this player loses back before the next one starts */}
                    {!last && (
                      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-dashed border-violet-200 pt-3 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-slate-700" htmlFor={`reward-segback-${i}`}>
                            Get back before segment {i + 2} <span className="font-normal text-slate-400">(optional)</span>
                          </label>
                          <input
                            id={`reward-segback-${i}`}
                            type="number"
                            min={0}
                            step="0.01"
                            value={sg.getBack}
                            onChange={(e) => setSegment(i, { getBack: e.target.value })}
                            placeholder="e.g. 40"
                            className={INPUT}
                          />
                          <FieldHint>This player loses this much back first. Empty: segment {i + 2} starts right away.</FieldHint>
                        </div>
                        <div>
                          <label className="mb-1 flex items-center gap-2 text-xs font-semibold text-slate-700" htmlFor={`reward-segrtp-${i}`}>
                            Get back speed (RTP %) <TagBadge tag={sgRecovery} />
                          </label>
                          <input
                            id={`reward-segrtp-${i}`}
                            type="number"
                            min={1}
                            max={99}
                            step="1"
                            value={sg.recoveryRtp}
                            onChange={(e) => setSegment(i, { recoveryRtp: e.target.value })}
                            placeholder="50"
                            className={INPUT}
                          />
                          <FieldHint>{sgRecovery?.hint ?? "Below 50 Fast · 50–80 Normal · 81–99 Slow"}</FieldHint>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              <button
                type="button"
                onClick={addSegment}
                disabled={segments.length >= MAX_SEGMENTS}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-dashed border-violet-300 bg-white px-3 text-sm font-semibold text-violet-700 hover:bg-violet-50 disabled:opacity-50"
              >
                <Plus size={15} /> Add segment
              </button>
            </div>
          </div>

          {/* 4. recover later (optional) */}
          <div className="min-w-0 lg:col-span-2">
            {stepTitle(4, Number(getBack) > 0, `Amount to recover${segments.length > 1 ? " at the end" : ""}`, <span className="text-xs font-medium text-slate-400">(optional)</span>)}
            <div className="grid gap-3 sm:grid-cols-[minmax(0,260px)_1fr] sm:items-start">
              <div className={`flex items-center gap-1.5 px-3 ${CONTROL}`}>
                <span className="font-semibold text-slate-400">$</span>
                <input
                  id="reward-getback"
                  type="number"
                  min={0}
                  step="0.01"
                  value={getBack}
                  onChange={(e) => setGetBack(e.target.value)}
                  placeholder="e.g. 90 of a 100 reward"
                  aria-label="Amount to recover"
                  className="h-full min-w-0 flex-1 bg-transparent tabular-nums text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
              </div>
              <p className="text-xs leading-snug text-slate-500 sm:pt-1">
                After the whole reward is paid, this much is slowly recovered from everyone's normal play. Leave empty to recover nothing.
              </p>
            </div>
          </div>
        </div>

        {/* the summary, the help, and Give */}
        <div className="space-y-3 rounded-b-xl border-t border-slate-200 bg-slate-50/70 px-3 py-3 sm:px-4">
          {picked && vendor && total >= 0.01 && speed && spinsTag ? (
            <p className="flex items-start gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-slate-700">
              <Sparkles size={17} className="mt-0.5 flex-shrink-0 text-violet-600" />
              <span>
                {segments.length > 1 ? (
                  <>
                    <b>{picked.username}</b> will win <b>{formatBalance(total)}</b> in <b>{segments.length} segments</b>, one after the other
                    {segmentGetBack > 0 ? (
                      <>
                        , losing back <b>{formatBalance(segmentGetBack)}</b> in between (they keep <b>{formatBalance(Math.round((total - segmentGetBack) * 100) / 100)}</b>)
                      </>
                    ) : null}
                    . Paid from <b>{vendor.vendor}</b>'s reward money.
                  </>
                ) : (
                  <>
                    <b>{picked.username}</b> will win <b>{formatBalance(total)}</b> over their next spins, at <b>{speed.word.replace(/^\S+ /, "")}</b> speed ({first.boostRtp}%),{" "}
                    {FREE_SPINS_PHRASE[spinsTag.word] ?? ""} ({Math.round(Number(first.freeSpins))}%). Paid from <b>{vendor.vendor}</b>'s reward money.
                  </>
                )}
                {Number(getBack) > 0 && (
                  <>
                    {" "}
                    <b>{formatBalance(Math.round(Number(getBack) * 100) / 100)}</b> will be recovered later.
                  </>
                )}
              </span>
            </p>
          ) : (
            <p className="flex items-center gap-2 text-sm text-slate-500">
              <Info size={16} className="flex-shrink-0 text-sky-600" />
              Fill in the steps above — a summary of the reward shows here before you give it.
            </p>
          )}
          {formError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{formError}</p>}
          {success && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{success}</p>}
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <details className="text-xs text-slate-600">
              <summary className="cursor-pointer font-semibold text-sky-700">How does this work?</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>From the player's next spin, their slot games pay out more until they've won the reward amount — not every spin wins.</li>
                <li>It has no expiry: if they stop, it carries on next time they play, in any slot game.</li>
                <li>It's paid from the vendor's reward money (that can go below $0). Other players aren't affected.</li>
                <li>
                  Segments: the reward is paid in parts, one after the other, each at its own speed. Between two, the player loses back that segment's "get back" (their games play at its
                  get-back RTP until they've lost it), then the next segment starts. If they stop playing, it waits for them.
                </li>
                <li>Amount to recover: once the whole reward is paid, that much is collected back from everyone's normal play — the rewarded player plays normally.</li>
              </ul>
            </details>
            <button
              type="submit"
              disabled={saving}
              className="flex h-10 flex-shrink-0 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-500 to-indigo-500 px-6 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50 sm:self-start"
            >
              <Gift size={16} />
              {saving ? "Saving…" : "Give reward"}
            </button>
          </div>
        </div>
      </form>

      {/* The rewards */}
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex items-center justify-between gap-3 px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
              <ListChecks className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Rewards</h2>
            <span className="flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10">
              {rewards ? (shownRewards.length !== rewards.length ? `${shownRewards.length} of ${rewards.length}` : rewards.length) : "…"}
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-2 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-4 md:flex-row md:items-center">
          <div role="tablist" aria-label="Status" className="flex h-10 items-center gap-1 overflow-x-auto rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm">
            {STATUS_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={status === t.id}
                onClick={() => setStatus(t.id)}
                className={`h-full flex-1 whitespace-nowrap rounded-md px-3 text-sm font-semibold transition md:flex-none ${
                  status === t.id ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <SuggestSearch value={historySearch} onChange={setHistorySearch} options={(rewards ?? []).map((r) => ({ id: r.username, label: r.username }))} placeholder="Search player..." ariaLabel="Search rewards by player" noun="players" className="md:ml-auto md:w-[280px]" />
        </div>

        {loadError && <p className="border-b border-rose-100 bg-rose-50 px-3 py-2 text-sm text-rose-700 sm:px-4">{loadError}</p>}

        <div className="max-h-[70vh] overflow-auto overscroll-contain">
          <table className="w-full min-w-[1100px] border-separate border-spacing-0 text-left text-sm">
            <thead className="text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:whitespace-nowrap [&>th]:bg-slate-100 [&>th]:px-3 [&>th]:py-2 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
                {head.map((h, i) => (
                  <th key={h} className={`${i === 0 ? "!pl-4" : ""} ${i === head.length - 1 ? "!pr-4 text-right" : ""}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
              {!rewards && !loadError && <SkeletonRows cols={head.length} rows={6} cell={td} firstCell={`${td} pl-4`} />}
              {shownRewards.map((r, i) => {
                const pctPaid = Math.min(100, Math.max(0, r.amount > 0 ? (r.paid / r.amount) * 100 : 0));
                return (
                  <tr key={r.id} className={`align-top transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                    <td className={`${td} pl-4`}>
                      {r.userId ? (
                        <Link to={`${base}/users/${r.userId}`} className="font-semibold text-sky-700 hover:underline">
                          {r.username}
                        </Link>
                      ) : (
                        <span className="text-slate-500">{r.username}</span>
                      )}
                    </td>
                    <td className={`${td} font-bold tabular-nums text-violet-700`}>{formatBalance(r.amount)}</td>
                    <td className={`${td} text-slate-700`}>
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-200">
                          <div className={`h-full rounded-full ${pctPaid >= 100 ? "bg-emerald-500" : "bg-gradient-to-r from-violet-500 to-indigo-500"}`} style={{ width: `${pctPaid}%` }} />
                        </div>
                        <span className="text-xs font-semibold tabular-nums text-slate-600">{Math.round(pctPaid)}%</span>
                      </div>
                      <div className="mt-0.5 text-xs tabular-nums text-slate-500">
                        {formatBalance(r.paid)} of {formatBalance(r.amount)}
                      </div>
                      {/* a reward in segments: which one, and whether the player is losing back before the next */}
                      {r.segments.length > 1 && (
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {r.status === "paid" ? (
                            `${r.segments.length} segments`
                          ) : (
                            <>
                              Segment {Math.min(r.segment + 1, r.segments.length)} of {r.segments.length}
                              {r.segmentRecoverLeft > 0 && <span className="font-medium text-amber-700"> · getting back {formatBalance(r.segmentRecoverLeft)}</span>}
                            </>
                          )}
                        </div>
                      )}
                    </td>
                    <td className={`${td} tabular-nums text-slate-700`}>{r.keepAmount !== null ? formatBalance(r.keepAmount) : "All of it"}</td>
                    <td className={td}>
                      {r.keepAmount === null ? (
                        <span className="text-slate-400">—</span>
                      ) : r.status !== "paid" ? (
                        <span className="text-slate-500">{formatBalance(r.amount - r.keepAmount)} after it's paid</span>
                      ) : r.recoveryLeft > 0 ? (
                        // a reward given before get-back moved to the benchmark: still lost back the old way
                        <span className="font-medium text-amber-700" title="This player's total still to lose back (all their rewards)">
                          {formatBalance(r.recoveryLeft)} left to recover
                        </span>
                      ) : (
                        <span className="font-medium text-emerald-700">{formatBalance(r.amount - r.keepAmount)} recovered ✓</span>
                      )}
                    </td>
                    <td className={td}>
                      <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${STATUS_BADGE[r.status].className}`}>{STATUS_BADGE[r.status].label}</span>
                    </td>
                    <td className={`${td} text-slate-700`}>{r.gameId ? gameName(r.gameId) : "—"}</td>
                    <td className={`${td} text-[13px] tabular-nums text-slate-600`}>{formatFullDateTime(r.createdAt)}</td>
                    <td className={`${td} text-[13px] tabular-nums text-slate-600`}>{r.paidAt ? formatFullDateTime(r.paidAt) : "—"}</td>
                    <td className={`${td} pr-4 text-right`}>
                      {r.status === "pending" ? (
                        <button
                          type="button"
                          onClick={() => void cancel(r)}
                          className="h-8 rounded-lg border border-rose-300 bg-white px-3 text-xs font-semibold text-rose-600 shadow-sm hover:bg-rose-50"
                        >
                          Cancel
                        </button>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rewards && shownRewards.length === 0 && (
            <div className="flex flex-col items-center gap-1.5 bg-white px-3 py-10 text-center">
              <Gift className="h-10 w-10 text-violet-500" strokeWidth={1.8} />
              <p className="text-lg font-bold text-slate-900">{rewards.length === 0 ? "No rewards here yet" : "No rewards match this search"}</p>
              <p className="text-sm text-slate-500">{rewards.length === 0 ? "Rewards you give show up here, with how much is won so far." : "Try another player name."}</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
