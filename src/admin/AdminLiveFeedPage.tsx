import { Fragment, useDeferredValue, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { balanceBefore, MAX_ENTRIES, useLiveSpinFeed, type LiveSpinEvent } from "./useLiveSpinFeed";
import { buildFeedRows, useFeedVisits, type FeedRow, type FeedStatus } from "./liveFeedSessions";
import { formatBalance, formatDateTime, formatRelativeTime } from "./format";
import { playableGames } from "../games/registry";
import { LiveFeedChart } from "./LiveFeedChart";
import { LoadingCover } from "./LoadingCover";
import { adminApi, Vendor } from "./adminApi";
import { useDashboard } from "./dashboardContext";

/** Every game for the filter: the lobby's games (one entry per id — two Vegas Hits versions share
 * one) plus Tiger Strike, which has its own route. */
const GAME_OPTIONS: { slug: string; name: string }[] = (() => {
  const seen = new Set<string>();
  const list: { slug: string; name: string }[] = [];
  for (const g of [...playableGames, { slug: "tiger-strike", name: "Tiger Strike" }]) {
    if (seen.has(g.slug)) continue;
    seen.add(g.slug);
    list.push({ slug: g.slug, name: g.name });
  }
  return list;
})();
const gameName = (slug: string) => GAME_OPTIONS.find((g) => g.slug === slug)?.name ?? slug;

const TAG = "ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide";

/** The small labels next to a player: free spin, reward, Tiger Strike visit, jackpot. */
function Tags({ s }: { s: LiveSpinEvent }) {
  return (
    <>
      {s.kind === "jackpot" && <span className={`${TAG} bg-amber-100 text-amber-800`}>jackpot{s.jackpotLabel ? ` · ${s.jackpotLabel}` : ""}</span>}
      {s.kind === "tiger-strike" && (
        <span className={`${TAG} bg-cyan-100 text-cyan-800`}>
          Tiger Strike · {s.shots ?? 0} shot{s.shots === 1 ? "" : "s"}
          {s.active ? " · playing" : ""}
        </span>
      )}
      {s.kind === "spin" && s.rewardId && <span className={`${TAG} bg-purple-100 text-purple-800`}>reward</span>}
      {s.kind === "spin" && s.bet === 0 && <span className={`${TAG} bg-sky-100 text-sky-800`}>free spin</span>}
    </>
  );
}

/** The table's tabs: every spin, or the spins grouped per time window of each player's visit. */
const FRAMES: { label: string; sec: number | null }[] = [
  { label: "All", sec: null },
  { label: "10 sec", sec: 10 },
  { label: "20 sec", sec: 20 },
  { label: "30 sec", sec: 30 },
  { label: "60 sec", sec: 60 },
];

const STATUS: Record<FeedStatus, { label: string; cls: string }> = {
  started: { label: "Started game", cls: "bg-emerald-100 text-emerald-800" },
  playing: { label: "Playing game", cls: "bg-sky-100 text-sky-800" },
  exited: { label: "Exited game", cls: "bg-slate-200 text-slate-700" },
  "started-exited": {
    label: "Started & exited",
    cls: "bg-amber-100 text-amber-800",
  },
};

function StatusCell({ r }: { r: FeedRow }) {
  if (!r.status) return <span className="text-slate-400">-</span>;
  const st = STATUS[r.status];
  const detail = [
    r.span,
    r.type === "window" || (r.type === "exit" && r.spins > 0) ? `${r.spins} spin${r.spins === 1 ? "" : "s"}` : null,
    r.type === "free" ? `${r.spins} free spin${r.spins === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  return (
    <div className="whitespace-nowrap">
      <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${st.cls}`}>{st.label}</span>
      {detail.length > 0 && <div className="mt-0.5 text-[11px] text-slate-400">{detail.join(" · ")}</div>}
    </div>
  );
}

/**
 * What the row really did to the balance, big: the win minus the bet (+ green, − red). Under it,
 * small, what the game paid when the bet was more than that ("won $0.05") or nothing ("no win").
 * A row with no bet (free spin, jackpot payout) is just its win.
 */
function WinCell({ bet, win, reward, small }: { bet: number | null; win: number | null; reward: boolean; small?: boolean }) {
  if (win === null) return <span className="text-slate-400">-</span>;
  const paid = bet ?? 0;
  const net = Math.round((win - paid) * 100) / 100;
  if (paid === 0 && win === 0) return <span className="text-slate-400">-</span>;
  const cls = net > 0 ? (reward ? "text-purple-700" : "text-emerald-600") : net < 0 ? "text-rose-600" : "text-slate-500";
  const sign = net > 0 ? "+" : net < 0 ? "−" : "";
  const note = paid > 0 ? (win > 0 ? `won ${formatBalance(win)}` : "no win") : null;
  return (
    <div className="whitespace-nowrap">
      <div className={`${cls} ${small ? "" : "font-medium"}`}>
        {sign}
        {formatBalance(Math.abs(net))}
      </div>
      {note && <div className="text-[11px] text-slate-400">{note}</div>}
    </div>
  );
}

/** The spins inside a grouped row, one row each (under it, when it's opened). */
function SpinRows({ list }: { list: LiveSpinEvent[] }) {
  return (
    <>
      {list.map((s, i) => (
        <tr key={s.id} className="border-t border-dashed border-slate-200 bg-sky-50/60 text-xs">
          <td className="whitespace-nowrap py-1.5 pl-9 pr-3 text-slate-500">
            Spin {i + 1} of {list.length}
            <Tags s={s} />
          </td>
          <td className="px-3 py-1.5 text-slate-400">{gameName(s.gameId)}</td>
          <td className="px-3 py-1.5 text-slate-500">{balanceBefore(s) === null ? "-" : formatBalance(balanceBefore(s)!)}</td>
          <td className="px-3 py-1.5 text-slate-500">{formatBalance(s.bet)}</td>
          <td className="px-3 py-1.5">
            <WinCell bet={s.bet} win={s.winAmount} reward={!!s.rewardId && s.winAmount > 0} small />
          </td>
          <td className={`px-3 py-1.5 ${s.tier ? (TIER_CLASS[s.tier] ?? "text-amber-600") : "text-slate-400"}`}>{s.tier ?? "-"}</td>
          <td className="px-3 py-1.5 text-slate-500">{s.balanceAfter === null ? "-" : formatBalance(s.balanceAfter)}</td>
          <td className="whitespace-nowrap px-3 py-1.5 text-slate-500">{formatDateTime(s.createdAt)}</td>
          <td className="px-3 py-1.5" />
          <td className="px-3 py-1.5" />
        </tr>
      ))}
    </>
  );
}

const PAGE_SIZES = [10, 50, 100];

/** « ‹ 1 … 4 5 6 … 20 › » — `more`: older rows exist past the last page (loaded when it's reached). */
function Pager({ page, pages, more, onPage }: { page: number; pages: number; more: boolean; onPage: (p: number) => void }) {
  const list: (number | "gap")[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) list.push(p);
    else if (list[list.length - 1] !== "gap") list.push("gap");
  }
  const btn = "min-w-[2rem] rounded-md border px-2 py-1 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40";
  const idle = "border-slate-300 bg-white text-slate-600 hover:bg-slate-100";
  return (
    <nav className="flex flex-wrap items-center gap-1" aria-label="Pages">
      <button type="button" className={`${btn} ${idle}`} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
        ‹
      </button>
      {list.map((p, i) =>
        p === "gap" ? (
          <span key={`gap-${i}`} className="px-1 text-slate-400">
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            onClick={() => onPage(p)}
            aria-current={p === page ? "page" : undefined}
            className={`${btn} ${p === page ? "border-sky-700 bg-sky-700 text-white" : idle}`}
          >
            {p}
          </button>
        ),
      )}
      {more && <span className="px-1 text-slate-400">…</span>}
      <button type="button" className={`${btn} ${idle}`} disabled={page >= pages && !more} onClick={() => onPage(page + 1)} aria-label="Next page">
        ›
      </button>
    </nav>
  );
}

/** How often the statuses are re-worked (a player with no spin for 2 minutes becomes "Exited"). */
const STATUS_TICK_MS = 5000;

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
        <ul
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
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
          {items.length === 0 && <li className="px-3 py-2 text-sm text-slate-400">{loading ? "Searching…" : "No matching players"}</li>}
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
    if (!isVendor)
      adminApi
        .listVendors("active")
        .then(setVendors)
        .catch(() => {});
  }, [isVendor]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const feedFilter = {
    username: search,
    vendorId: vendorFilter,
    gameId: gameFilter,
    from,
    to,
  };
  const { spins, connected, loading, loadingMore, hasMore, loadMore } = useLiveSpinFeed(feedFilter);
  const filtered = Boolean(search || vendorFilter !== "all" || gameFilter !== "all" || from || to);
  // the 60 sec tab first
  const [frame, setFrame] = useState<number | null>(60);
  // grouped rows opened to show their spins
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const toggleOpened = (key: string) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const oldestSpinAt = spins.length ? spins[spins.length - 1].createdAt : null;
  const { visits, loading: visitsLoading } = useFeedVisits(feedFilter, oldestSpinAt);
  // a new tab is worked out in the background: the old one stays (faded, "Loading...") meanwhile
  const shownFrame = useDeferredValue(frame);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), STATUS_TICK_MS);
    return () => window.clearInterval(id);
  }, []);
  const rows = useMemo(
    () => buildFeedRows(spins, visits, shownFrame, now, hasMore && oldestSpinAt ? new Date(oldestSpinAt).getTime() : null),
    [spins, visits, shownFrame, now, hasMore, oldestSpinAt],
  );

  // pages of rows (10 by default); older spins are fetched when the last loaded page is reached
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const canLoadMore = hasMore && spins.length < MAX_ENTRIES;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  useEffect(() => setPage(1), [search, vendorFilter, gameFilter, from, to, frame, pageSize]);
  useEffect(() => {
    if (page >= pages && canLoadMore && !loading && !loadingMore) loadMore();
  }, [page, pages, canLoadMore, loading, loadingMore, loadMore]);
  // nothing older left to load: never past the last page
  useEffect(() => {
    if (!canLoadMore && page > pages) setPage(pages);
  }, [canLoadMore, page, pages]);
  const shownPage = Math.min(page, pages);
  const pageRows = rows.slice((shownPage - 1) * pageSize, shownPage * pageSize);
  // the table waits for: the spins (new search / filter), the visits, a tab change, or older spins
  // for a page past the ones loaded
  const tableBusy = loading || visitsLoading || shownFrame !== frame || (page > pages && loadingMore);

  return (
    <div>
      <AdminPageHeader
        title="Live Feed"
        description={
          isVendor
            ? "Every spin by your players, streamed in real time — plus Tiger Strike visits and jackpot payouts."
            : "Every spin across every player, streamed in real time — plus Tiger Strike visits and jackpot payouts."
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

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5" role="tablist" aria-label="Time frame">
          {FRAMES.map((f) => (
            <button
              key={f.label}
              type="button"
              role="tab"
              aria-selected={frame === f.sec}
              onClick={() => setFrame(f.sec)}
              className={`rounded-md px-3 py-1 text-xs font-semibold ${frame === f.sec ? "bg-sky-700 text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-500">
          {frame === null
            ? "Every spin, with the player's status in the game."
            : `Each player's visit in ${frame}-second windows · free spins in a row are one row.`}
        </span>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-600">
          Rows per page
          <select
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800"
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="relative">
        <LoadingCover show={tableBusy} />
        <div className="overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0] sm:text-[13px]">
              <tr>
                <th className="px-3 py-2">Player</th>
                <th className="px-3 py-2">Game</th>
                <th className="whitespace-nowrap px-3 py-2">Starting balance</th>
                <th className="px-3 py-2">Bet</th>
                <th className="whitespace-nowrap px-3 py-2">Win / loss</th>
                <th className="px-3 py-2">Tier</th>
                <th className="px-3 py-2">Balance after</th>
                <th className="px-3 py-2">Time</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Vendor</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {pageRows.map((r) => {
                const canOpen = !!r.items && r.items.length > 0;
                const isOpen = canOpen && opened.has(r.key);
                return (
                  <Fragment key={r.key}>
                    <tr className="border-t border-slate-200 hover:bg-sky-50">
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                        {r.username || r.userId}
                        {r.fullName && <span className="ml-1.5 text-xs text-slate-400">({r.fullName})</span>}
                        {r.spin && <Tags s={r.spin} />}
                        {r.type === "free" && <span className={`${TAG} bg-sky-100 text-sky-800`}>free spins</span>}
                      </td>
                      <td className="px-3 py-2 text-slate-500">{gameName(r.gameId)}</td>
                      <td className="px-3 py-2 text-slate-500">{r.startBalance === null ? "-" : formatBalance(r.startBalance)}</td>
                      <td className="px-3 py-2 text-slate-500">{r.bet === null ? "-" : formatBalance(r.bet)}</td>
                      <td className="px-3 py-2">
                        <WinCell bet={r.bet} win={r.win} reward={r.rewardWin} />
                      </td>
                      <td className={`px-3 py-2 ${r.tier ? (TIER_CLASS[r.tier] ?? "text-amber-600") : "text-slate-400"}`}>{r.tier ?? "-"}</td>
                      <td className="px-3 py-2 text-slate-500">{r.balanceAfter === null ? "-" : formatBalance(r.balanceAfter)}</td>
                      <td className="px-3 py-2 text-xs text-slate-500">
                        <div>{formatDateTime(r.at)}</div>
                        <div className="text-slate-400">{formatRelativeTime(r.at)}</div>
                      </td>
                      <td className="px-3 py-2">
                        <StatusCell r={r} />
                        {canOpen && (
                          <button
                            type="button"
                            onClick={() => toggleOpened(r.key)}
                            aria-expanded={isOpen}
                            className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold text-sky-700 hover:text-sky-600"
                          >
                            {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            {isOpen ? "Hide spins" : `View ${r.items!.length === 1 ? "spin" : `${r.items!.length} spins`}`}
                          </button>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-500">{r.vendor ?? "-"}</td>
                    </tr>
                    {isOpen && <SpinRows list={r.items!} />}
                  </Fragment>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-slate-500">
                    {tableBusy ? <span className="inline-block h-24" /> : filtered ? "No spins match your search." : "Waiting for spins..."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <span>
          {rows.length === 0
            ? "No rows"
            : `Rows ${(shownPage - 1) * pageSize + 1}–${Math.min(shownPage * pageSize, rows.length)} of ${rows.length}${canLoadMore ? "+" : ""}`}
          {loadingMore && " · loading older spins..."}
        </span>
        <Pager page={shownPage} pages={pages} more={canLoadMore} onPage={setPage} />
      </div>
      <p className="mt-2 text-xs text-slate-400">
        Tier: BIG WIN from 15x the bet, MEGA WIN from 35x · a Tiger Strike row is one visit (all its shots) · Exited: left the game, moved to another one, or
        no spin for 2 minutes
      </p>
    </div>
  );
}
