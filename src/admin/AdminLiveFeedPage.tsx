import { Fragment, useDeferredValue, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, RotateCw, X } from "lucide-react";
import { CARD, DateRangePicker, LabelSelect, SuggestSearch, type Suggestion } from "./tableUi";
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
  started: { label: "Started game", cls: "bg-emerald-100 text-emerald-900" },
  playing: { label: "Playing game", cls: "bg-sky-100 text-sky-900" },
  exited: { label: "Exited game", cls: "bg-slate-200 text-slate-800" },
  "started-exited": {
    label: "Started & exited",
    cls: "bg-amber-100 text-amber-900",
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
    <div className="flex items-center gap-2 whitespace-nowrap">
      <span className={`rounded-md px-2 py-1 text-[13px] font-semibold ${st.cls}`}>{st.label}</span>
      {detail.length > 0 && <span className="text-xs text-slate-500">{detail.join(" · ")}</span>}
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
    <div className="flex items-baseline gap-1.5 whitespace-nowrap">
      <span className={`${cls} ${small ? "" : "font-semibold"}`}>
        {sign}
        {formatBalance(Math.abs(net))}
      </span>
      {note && <span className="text-xs text-slate-400">{note}</span>}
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

/** "YYYY-MM-DD" of a local date. */
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The table's quick days (weeks start on Monday); All = no day limit. */
function dayPresets(): { id: string; label: string; from: string; to: string }[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const add = (d: Date, n: number) => {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  };
  const monday = add(today, -((today.getDay() + 6) % 7));
  return [
    { id: "all", label: "All", from: "", to: "" },
    { id: "today", label: "Today", from: ymd(today), to: ymd(today) },
    { id: "yesterday", label: "Yesterday", from: ymd(add(today, -1)), to: ymd(add(today, -1)) },
    { id: "week", label: "This week", from: ymd(monday), to: ymd(today) },
    { id: "last-week", label: "Last week", from: ymd(add(monday, -7)), to: ymd(add(monday, -1)) },
  ];
}

/** A joined group of tabs; the active one is the gradient pill. */
function PillTabs<T>({
  items,
  value,
  onPick,
  label,
  shape,
  className = "",
}: {
  items: { key: string; label: string; value: T }[];
  value: T | undefined;
  onPick: (v: T) => void;
  label: string;
  shape: "full" | "lg";
  className?: string;
}) {
  const round = shape === "full" ? "rounded-full" : "rounded-lg";
  return (
    <div role="tablist" aria-label={label} className={`flex h-10 items-center border border-slate-300 bg-white shadow-sm ${round} ${className}`}>
      {items.map((it, i) => {
        const active = value === it.value;
        const divider = i > 0 && !active && items[i - 1].value !== value;
        return (
          <button
            key={it.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onPick(it.value)}
            className={`relative flex h-10 flex-1 items-center justify-center whitespace-nowrap px-2.5 text-[13px] font-semibold transition sm:flex-none sm:px-4 sm:text-sm ${round} ${
              active
                ? "-my-px h-[42px] bg-gradient-to-r from-sky-400 via-sky-500 to-indigo-600 font-bold text-white shadow-md shadow-indigo-500/30"
                : "text-slate-800 hover:bg-sky-50"
            } ${divider ? "before:absolute before:inset-y-2 before:left-0 before:w-px before:bg-slate-300" : ""}`}
          >
            {it.label}
          </button>
        );
      })}
    </div>
  );
}

/** ‹ 1 … 4 5 6 … 20 › — `more`: older rows exist past the last page (loaded when it's reached). */
function Pager({ page, pages, more, onPage }: { page: number; pages: number; more: boolean; onPage: (p: number) => void }) {
  const list: (number | "gap")[] = [];
  for (let p = 1; p <= pages; p++) {
    if (p === 1 || p === pages || Math.abs(p - page) <= 1) list.push(p);
    else if (list[list.length - 1] !== "gap") list.push("gap");
  }
  const btn =
    "flex h-8 min-w-[2rem] items-center justify-center rounded-lg px-2 text-[13px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";
  const idle = "border border-slate-300/80 bg-white text-slate-700 hover:border-sky-400 hover:bg-sky-50";
  return (
    <nav className="flex flex-wrap items-center gap-1" aria-label="Pages">
      <button type="button" className={`${btn} ${idle}`} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
        <ChevronLeft size={16} />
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
            className={`${btn} ${p === page ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm" : idle}`}
          >
            {p}
          </button>
        ),
      )}
      {more && <span className="px-1 text-slate-400">…</span>}
      <button type="button" className={`${btn} ${idle}`} disabled={page >= pages && !more} onClick={() => onPage(page + 1)} aria-label="Next page">
        <ChevronRight size={16} />
      </button>
    </nav>
  );
}

/** How often the statuses are re-worked (a player with no spin for 2 minutes becomes "Exited"). */
const STATUS_TICK_MS = 5000;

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
  const presets = dayPresets();
  const activePreset = presets.find((p) => p.from === from && p.to === to)?.id;
  const isToday = activePreset === "today";
  // another day picked: back to every spin (the session tabs are hidden)
  useEffect(() => {
    if (!isToday) setFrame(null);
  }, [isToday]);
  const resetDates = () => {
    setFrom("");
    setTo("");
  };
  const feedFilter = {
    username: search,
    vendorId: vendorFilter,
    gameId: gameFilter,
    from,
    to,
  };
  const { spins, connected, loading, loadingMore, hasMore, loadMore } = useLiveSpinFeed(feedFilter);
  const filtered = Boolean(search || vendorFilter !== "all" || gameFilter !== "all" || from || to);
  // every spin first (the session windows are offered for Today only)
  const [frame, setFrame] = useState<number | null>(null);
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

  const vendorOptions = [
    ...(isAdmin ? [{ id: "none", label: "No vendor (direct players)", sub: "" }] : []),
    ...vendors.map((v) => ({ id: v._id, label: v.fullName ? `${v.fullName} (${v.username})` : v.username, sub: v.username })),
  ];
  const vendorLabel = vendorOptions.find((v) => v.id === vendorFilter)?.label ?? "Vendor";

  /** One search for everything: players (username or nickname), vendors and games. */
  const suggestAll = async (q: string): Promise<Suggestion[]> => {
    const t = q.trim().toLowerCase();
    const has = (...texts: (string | null | undefined)[]) => !t || texts.some((x) => (x ?? "").toLowerCase().includes(t));
    const players = adminApi
      .listUsersPage({
        onlyActive: false,
        page: 1,
        q: q.trim() || undefined,
        vendorId: vendorFilter !== "all" && vendorFilter !== "none" ? vendorFilter : undefined,
        limit: 20,
        sort: "username",
        dir: "asc",
      })
      .then((r) => r.users.map((u) => ({ id: `p:${u._id}`, label: u.username, sub: u.fullName ?? null, tag: "Player" })))
      .catch(() => [] as Suggestion[]);
    const vendorHits: Suggestion[] = isVendor
      ? []
      : vendorOptions
          .filter((v) => has(v.label, v.sub))
          .slice(0, 8)
          .map((v) => ({ id: `v:${v.id}`, label: v.label, tag: "Vendor" }));
    const gameHits: Suggestion[] = GAME_OPTIONS.filter((g) => has(g.name, g.slug))
      .slice(0, 8)
      .map((g) => ({ id: `g:${g.slug}`, label: g.name, tag: "Game" }));
    return [...(await players), ...vendorHits, ...gameHits];
  };
  /** A vendor or game picked in the search sets its filter (the box is emptied); a player is searched by name. */
  const pickSuggestion = (o: Suggestion) => {
    if (o.id.startsWith("v:")) setVendorFilter(o.id.slice(2));
    else if (o.id.startsWith("g:")) setGameFilter(o.id.slice(2));
    else return false;
    setSearch("");
    return true;
  };
  const resetAll = () => {
    setSearch("");
    setGameFilter("all");
    setVendorFilter("all");
    resetDates();
  };
  const CHIP = "flex h-10 max-w-[220px] items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 pl-3 pr-2 text-sm font-semibold text-sky-800 shadow-sm";

  return (
    <div className="space-y-3">
      <LiveFeedChart gameId={gameFilter} username={search} vendorId={vendorFilter} from={from} to={to} live={{ connected, searching: loading }} />

      {/* one search (players, vendors, games), days, dates and Today's session windows */}
      <section className={`p-3 ${CARD}`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <SuggestSearch
            value={search}
            onChange={setSearch}
            onPick={pickSuggestion}
            load={suggestAll}
            placeholder={isVendor ? "Search username, nickname or game..." : "Search username, nickname, vendor or game..."}
            ariaLabel="Search players, vendors and games"
            noun="matches"
            className="w-full sm:w-[320px] xl:w-[340px]"
          />
          {vendorFilter !== "all" && (
            <span className={CHIP} title={`Vendor: ${vendorLabel}`}>
              <span className="truncate">{vendorLabel}</span>
              <button
                type="button"
                aria-label="Remove the vendor filter"
                onClick={() => setVendorFilter("all")}
                className="rounded text-sky-500 hover:text-sky-800"
              >
                <X size={15} />
              </button>
            </span>
          )}
          {gameFilter !== "all" && (
            <span className={CHIP} title={`Game: ${gameName(gameFilter)}`}>
              <span className="truncate">{gameName(gameFilter)}</span>
              <button
                type="button"
                aria-label="Remove the game filter"
                onClick={() => setGameFilter("all")}
                className="rounded text-sky-500 hover:text-sky-800"
              >
                <X size={15} />
              </button>
            </span>
          )}
          <PillTabs
            label="Days"
            shape="lg"
            items={presets.map((p) => ({ key: p.id, label: p.label, value: p.id }))}
            value={activePreset}
            onPick={(id) => {
              // All: every day, whole days
              if (id === "all") return resetDates();
              const p = presets.find((x) => x.id === id)!;
              setFrom(p.from);
              setTo(p.to);
            }}
            className="w-full sm:w-auto"
          />
          <DateRangePicker
            value={from || to ? { from: from || to, to: to || from } : null}
            onApply={(v) => {
              setFrom(v.from);
              setTo(v.to);
            }}
            onClear={resetDates}
            placeholder="Date range"
            className="w-full sm:w-[215px]"
          />
          <button
            type="button"
            onClick={resetAll}
            disabled={!filtered}
            title="Clear the search, filters and dates"
            className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-300/80 bg-white px-5 text-sm font-semibold text-slate-800 shadow-sm transition hover:border-sky-400 hover:bg-sky-50 disabled:text-slate-400 disabled:hover:border-slate-300/80 disabled:hover:bg-white"
          >
            <RotateCw size={15} />
            Reset
          </button>
          {isToday && <span className="hidden h-8 w-px bg-slate-200 xl:block" aria-hidden />}
          {isToday && (
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap sm:gap-3">
              <span className="whitespace-nowrap text-[13px] font-semibold text-slate-700 sm:text-sm">Session duration:</span>
              <PillTabs
                label="Session duration"
                shape="full"
                items={FRAMES.map((f) => ({ key: f.label, label: f.label, value: f.sec }))}
                value={frame}
                onPick={setFrame}
                className="w-full sm:w-auto"
              />
            </div>
          )}
        </div>
      </section>

      <div className="relative">
        <LoadingCover show={tableBusy} />
        <div className={`admin-scroll overflow-x-auto ${CARD}`}>
          <table className="w-full text-sm">
            <thead className="bg-[#0f2548] text-left text-xs font-bold uppercase tracking-wide text-white sm:text-[13px]">
              <tr className="[&>th]:whitespace-nowrap [&>th]:px-4 [&>th]:py-3">
                <th>Player</th>
                <th>Game</th>
                <th>Starting balance</th>
                <th>Bet</th>
                <th>Win / loss</th>
                <th>Tier</th>
                <th>Balance after</th>
                <th>Time</th>
                <th>Status</th>
                <th>Vendor</th>
              </tr>
            </thead>
            <tbody className="bg-white text-sm text-slate-800 sm:text-[15px]">
              {pageRows.map((r, idx) => {
                const canOpen = !!r.items && r.items.length > 0;
                const isOpen = canOpen && opened.has(r.key);
                return (
                  <Fragment key={r.key}>
                    <tr className={`border-t border-slate-200 transition hover:bg-sky-50 [&>td]:px-4 [&>td]:py-2.5 ${idx % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                      <td className="whitespace-nowrap">
                        {r.username || r.userId}
                        {r.fullName && <span className="ml-1.5 text-[13px] text-slate-400">({r.fullName})</span>}
                        {r.spin && <Tags s={r.spin} />}
                        {r.type === "free" && <span className={`${TAG} bg-sky-100 text-sky-800`}>free spins</span>}
                      </td>
                      <td className="whitespace-nowrap">{gameName(r.gameId)}</td>
                      <td className="tabular-nums">{r.startBalance === null ? "-" : formatBalance(r.startBalance)}</td>
                      <td className="tabular-nums">{r.bet === null ? "-" : formatBalance(r.bet)}</td>
                      <td className="tabular-nums">
                        <WinCell bet={r.bet} win={r.win} reward={r.rewardWin} />
                      </td>
                      <td className={r.tier ? (TIER_CLASS[r.tier] ?? "text-amber-600") : ""}>{r.tier ?? "-"}</td>
                      <td className="tabular-nums">{r.balanceAfter === null ? "-" : formatBalance(r.balanceAfter)}</td>
                      <td className="whitespace-nowrap">
                        <span>{formatDateTime(r.at)}</span>
                        <span className="ml-2 text-[13px] text-slate-400">{formatRelativeTime(r.at)}</span>
                      </td>
                      <td>
                        <StatusCell r={r} />
                        {canOpen && (
                          <button
                            type="button"
                            onClick={() => toggleOpened(r.key)}
                            aria-expanded={isOpen}
                            className="mt-1 inline-flex items-center gap-0.5 text-xs font-semibold text-sky-700 hover:text-sky-600"
                          >
                            {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                            {isOpen ? "Hide spins" : `View ${r.items!.length === 1 ? "spin" : `${r.items!.length} spins`}`}
                          </button>
                        )}
                      </td>
                      <td className="whitespace-nowrap">{r.vendor ?? "-"}</td>
                    </tr>
                    {isOpen && <SpinRows list={r.items!} />}
                  </Fragment>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    {tableBusy ? <span className="inline-block h-24" /> : filtered ? "No spins match your search." : "Waiting for spins..."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[13px] text-slate-600">
        <LabelSelect
          label="Rows"
          labelShown="always"
          value={String(pageSize)}
          options={PAGE_SIZES.map((n) => ({ id: String(n), label: String(n) }))}
          onChange={(v) => setPageSize(Number(v))}
          className="w-[120px] [&>button]:h-9"
        />
        <span className="mr-auto">
          {rows.length === 0
            ? "No rows"
            : `Rows ${(shownPage - 1) * pageSize + 1}–${Math.min(shownPage * pageSize, rows.length)} of ${rows.length}${canLoadMore ? "+" : ""}`}
          {loadingMore && " · loading older spins..."}
        </span>
        <Pager page={shownPage} pages={pages} more={canLoadMore} onPage={setPage} />
      </div>
      <p className="text-xs text-slate-400">
        Tier: BIG WIN from 15x the bet, MEGA WIN from 35x · a Tiger Strike row is one visit (all its shots) · Exited: left the game, moved to another one, or no
        spin for 2 minutes
      </p>
    </div>
  );
}
