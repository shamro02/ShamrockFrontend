import { useEffect, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { useLiveSpinFeed, type LiveSpinEvent } from "./useLiveSpinFeed";
import { formatBalance, formatDateTime, formatRelativeTime } from "./format";
import { playableGames } from "../games/registry";
import { LiveFeedChart } from "./LiveFeedChart";
import { adminApi, Vendor } from "./adminApi";
import { useDashboard } from "./dashboardContext";

/** Every game for the filter: the lobby's games (one entry per id — two Vegas Hits versions share
 * one) plus the Fish Game, which has its own route. */
const GAME_OPTIONS: { slug: string; name: string }[] = (() => {
  const seen = new Set<string>();
  const list: { slug: string; name: string }[] = [];
  for (const g of [...playableGames, { slug: "fish-game", name: "Fish Game" }]) {
    if (seen.has(g.slug)) continue;
    seen.add(g.slug);
    list.push({ slug: g.slug, name: g.name });
  }
  return list;
})();
const gameName = (slug: string) => GAME_OPTIONS.find((g) => g.slug === slug)?.name ?? slug;

const TAG = "ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide";

/** The small labels next to a player: free spin, reward, fish visit, jackpot. */
function Tags({ s }: { s: LiveSpinEvent }) {
  return (
    <>
      {s.kind === "jackpot" && <span className={`${TAG} bg-amber-100 text-amber-800`}>jackpot{s.jackpotLabel ? ` · ${s.jackpotLabel}` : ""}</span>}
      {s.kind === "fish" && (
        <span className={`${TAG} bg-cyan-100 text-cyan-800`}>
          fish · {s.shots ?? 0} shot{s.shots === 1 ? "" : "s"}
          {s.active ? " · playing" : ""}
        </span>
      )}
      {s.kind === "spin" && s.rewardId && <span className={`${TAG} bg-purple-100 text-purple-800`}>reward</span>}
      {s.kind === "spin" && s.bet === 0 && <span className={`${TAG} bg-sky-100 text-sky-800`}>free spin</span>}
    </>
  );
}

type Suggestion = { id: string; username: string; fullName: string | null };

/** The search box, with player suggestions (username or full name) as you type. Picking one
 * searches that player's username; ↑ / ↓ / Enter / Esc work too. */
function PlayerSearch({ value, onChange, vendorId }: { value: string; onChange: (v: string) => void; vendorId: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const q = value.trim();
    if (!q || !open) {
      setItems([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = window.setTimeout(() => {
      adminApi
        .feedPlayerSuggestions(q, vendorId !== "all" ? vendorId : undefined)
        .then((list) => {
          if (cancelled) return;
          setItems(list);
          setActive(-1);
        })
        .catch(() => !cancelled && setItems([]))
        .finally(() => !cancelled && setLoading(false));
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [value, vendorId, open]);

  const pick = (s: Suggestion) => {
    onChange(s.username);
    setOpen(false);
  };

  /** "ali" in "Ali Khan" → Ali bold. */
  const mark = (text: string) => {
    const q = value.trim();
    const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (i < 0) return text;
    return (
      <>
        {text.slice(0, i)}
        <b className="font-semibold text-slate-900">{text.slice(i, i + q.length)}</b>
        {text.slice(i + q.length)}
      </>
    );
  };

  const showList = open && value.trim() !== "";
  return (
    <div className="relative w-full max-w-xs">
      <input
        type="text"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        // a short delay so a click on a suggestion lands before the list closes
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!showList || items.length === 0) {
            if (e.key === "Escape") setOpen(false);
            return;
          }
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => (a + 1) % items.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (a <= 0 ? items.length - 1 : a - 1));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(items[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        placeholder="Search by username or full name..."
        role="combobox"
        aria-expanded={showList}
        aria-autocomplete="list"
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 placeholder:text-slate-400"
      />
      {showList && (
        <ul role="listbox" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {items.map((s, i) => (
            <li
              key={s.id}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(s)}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm ${i === active ? "bg-sky-50" : ""}`}
            >
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-slate-700 text-[10px] font-bold uppercase text-white">
                {s.username.slice(0, 2)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-slate-700">{mark(s.username)}</span>
                {s.fullName && <span className="block truncate text-xs text-slate-400">{mark(s.fullName)}</span>}
              </span>
            </li>
          ))}
          {items.length === 0 && (
            <li className="px-3 py-2 text-sm text-slate-400">{loading ? "Searching…" : "No matching players"}</li>
          )}
        </ul>
      )}
    </div>
  );
}

const TIER_CLASS: Record<string, string> = {
  "BIG WIN": "text-amber-600",
  "MEGA WIN": "text-orange-600 font-semibold",
  JACKPOT: "text-rose-600 font-semibold",
};

export function AdminLiveFeedPage() {
  const { isVendor, isAdmin } = useDashboard();
  const [search, setSearch] = useState("");
  const [gameFilter, setGameFilter] = useState("all");
  // Super Admin only: one Vendor's players ("none" = players without a Vendor)
  const [vendorFilter, setVendorFilter] = useState("all");
  const [vendors, setVendors] = useState<Vendor[]>([]);
  useEffect(() => {
    if (!isVendor) adminApi.listVendors("active").then(setVendors).catch(() => {});
  }, [isVendor]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { spins, connected, loading, loadingMore, hasMore, loadMore } = useLiveSpinFeed({ username: search, vendorId: vendorFilter, gameId: gameFilter, from, to });
  const filtered = Boolean(search || vendorFilter !== "all" || gameFilter !== "all" || from || to);

  return (
    <div>
      <AdminPageHeader
        title="Live Feed"
        description={
          isVendor
            ? "Every spin by your players, streamed in real time — plus Fish Game visits and jackpot payouts."
            : "Every spin across every player, streamed in real time — plus Fish Game visits and jackpot payouts."
        }
        actions={
          <span className={`flex items-center gap-1.5 text-xs ${connected ? "text-emerald-600" : "text-slate-500"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-emerald-500" : "bg-slate-400"}`} />
            {connected ? "live" : "connecting..."}
          </span>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <PlayerSearch value={search} onChange={setSearch} vendorId={vendorFilter} />
        {!isVendor && (
          <select
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
            aria-label="Vendor"
          >
            <option value="all">All vendors</option>
            {isAdmin && <option value="none">No vendor (direct players)</option>}
            {vendors.map((v) => (
              <option key={v._id} value={v._id}>
                {v.fullName ? `${v.fullName} (${v.username})` : v.username}
              </option>
            ))}
          </select>
        )}
        <select
          value={gameFilter}
          onChange={(e) => setGameFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
        >
          <option value="all">All games</option>
          {GAME_OPTIONS.map((g) => (
            <option key={g.slug} value={g.slug}>
              {g.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          From
          <input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800"
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          To
          <input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800"
          />
        </label>
        {filtered && (
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setGameFilter("all");
              setVendorFilter("all");
              setFrom("");
              setTo("");
            }}
            className="text-xs font-medium text-indigo-600 hover:text-indigo-500"
          >
            Clear filters
          </button>
        )}
        {loading && <span className="text-xs text-slate-500">Searching...</span>}
      </div>

      <LiveFeedChart gameId={gameFilter} username={search} vendorId={vendorFilter} from={from} to={to} />

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
            <tr>
              <th className="px-3 py-2">Player</th>
              <th className="px-3 py-2">Game</th>
              <th className="px-3 py-2">Bet</th>
              <th className="px-3 py-2">Win</th>
              <th className="px-3 py-2">Tier</th>
              <th className="px-3 py-2">Balance after</th>
              <th className="px-3 py-2">Time</th>
            </tr>
          </thead>
          <tbody className="bg-white">
            {spins.map((s) => (
              <tr key={s.id} className="border-t border-slate-200 even:bg-slate-50 hover:bg-sky-50">
                <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                  {s.username || s.userId}
                  {s.fullName && <span className="ml-1.5 text-xs text-slate-400">({s.fullName})</span>}
                  <Tags s={s} />
                </td>
                <td className="px-3 py-2 text-slate-500">{gameName(s.gameId)}</td>
                <td className="px-3 py-2 text-slate-500">{s.kind === "jackpot" ? "-" : formatBalance(s.bet)}</td>
                <td className={`px-3 py-2 ${s.winAmount > 0 ? (s.rewardId ? "text-purple-700" : "text-emerald-600") : "text-slate-500"}`}>
                  {s.winAmount > 0 ? `+${formatBalance(s.winAmount)}` : "-"}
                </td>
                <td className={`px-3 py-2 ${s.tier ? TIER_CLASS[s.tier] ?? "text-amber-600" : "text-slate-400"}`}>{s.tier ?? "-"}</td>
                <td className="px-3 py-2 text-slate-500">{s.balanceAfter === null ? "-" : formatBalance(s.balanceAfter)}</td>
                <td className="px-3 py-2 text-xs text-slate-500">
                  <div>{formatDateTime(s.createdAt)}</div>
                  <div className="text-slate-400">{formatRelativeTime(s.createdAt)}</div>
                </td>
              </tr>
            ))}
            {!loading && spins.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-slate-500">
                  {filtered ? "No spins match your search." : "Waiting for spins..."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-slate-500">
        <span>
          {spins.length} row{spins.length === 1 ? "" : "s"} shown · Tier: BIG WIN from 15x the bet, MEGA WIN from 35x · a Fish row is one visit
          (all its shots)
        </span>
        {hasMore && (
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            {loadingMore ? "Loading..." : "Load more"}
          </button>
        )}
      </div>
    </div>
  );
}
