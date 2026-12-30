import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import {
  Check,
  ChevronRight,
  Coins,
  Download,
  Info,
  Layers,
  RotateCcw,
  Search,
  TrendingDown,
  TrendingUp,
  Trophy,
  X,
} from "lucide-react";
import { adminApi, type VendorEarningsResponse, type VendorEarningsRow } from "./adminApi";
import { formatBalance } from "./format";
import { CARD, CONTROL, DateRangePicker, GRAY_HEAD, GRAY_ICON, KpiCard, LabelSelect, SkeletonRows, SortIcon, dayStr, useFitHeight } from "./tableUi";
import { GAME_THUMBNAILS } from "../games/thumbnails";
import { gameName } from "./VendorGamesModal";

/**
 * Vendor Earnings (Super Admin only): what the house earned through each Vendor — its players'
 * bets, wins, the admin's Player Rewards and the net (green = the house earned, red = the Vendor's
 * players are up) — for a date range, next to the Vendor's balance and its house hold (what its
 * players can still win). Click a Vendor for the same per game.
 *
 * Filters: a preset range or a custom date range (server side); search, one vendor and activity
 * (client side, on the rows already loaded). Columns sort; Export downloads what is shown as CSV.
 */

type Preset = "today" | "yesterday" | "thisWeek" | "lastWeek";
const PRESETS: { id: Preset; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "thisWeek", label: "This Week" },
  { id: "lastWeek", label: "Last Week" },
];

/** The days a preset covers (both included); weeks run Monday → Sunday. */
function presetDays(p: Preset): { from: string; to: string } {
  const now = new Date();
  const day = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const sinceMonday = (now.getDay() + 6) % 7;
  switch (p) {
    case "today":
      return { from: dayStr(day(0)), to: dayStr(day(0)) };
    case "yesterday":
      return { from: dayStr(day(-1)), to: dayStr(day(-1)) };
    case "thisWeek":
      return { from: dayStr(day(-sinceMonday)), to: dayStr(day(0)) };
    case "lastWeek":
      return { from: dayStr(day(-sinceMonday - 7)), to: dayStr(day(-sinceMonday - 1)) };
  }
}

type Activity = "all" | "played" | "idle";
const ACTIVITIES: { id: Activity; label: string }[] = [
  { id: "all", label: "All activity" },
  { id: "played", label: "Played" },
  { id: "idle", label: "No activity" },
];

type SortKey = "vendor" | "players" | "bets" | "wins" | "rewards" | "net" | "rtp" | "spins" | "balance" | "hold";
const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "vendor", label: "Vendor" },
  { key: "players", label: "Players" },
  { key: "bets", label: "Bets" },
  { key: "wins", label: "Wins" },
  { key: "rewards", label: "Rewards" },
  { key: "net", label: "House earned" },
  { key: "rtp", label: "RTP" },
  { key: "spins", label: "Spins" },
  { key: "balance", label: "Vendor balance" },
  { key: "hold", label: "House hold" },
];
const COL_COUNT = COLUMNS.length + 1;

const DESCRIPTION =
  "What the house earned through each vendor: its players' bets minus wins and rewards. Green = the house earned, red = the vendor's players are up. Click a vendor to see each game.";

const sortValue = (v: VendorEarningsRow, k: SortKey): number | string | null => {
  switch (k) {
    case "vendor":
      return v.username.toLowerCase();
    case "players":
      return v.players;
    case "bets":
      return v.wagered;
    case "wins":
      return v.won;
    case "rewards":
      return v.rewards;
    case "net":
      return v.net;
    case "rtp":
      return v.rtpActual;
    case "spins":
      return v.spins;
    case "balance":
      return v.vendorBalance;
    case "hold":
      return v.holdTotal;
  }
};

const keyOf = (v: VendorEarningsRow) => v.vendorId ?? "none";
const netClass = (n: number) => (n > 0 ? "text-emerald-600" : n < 0 ? "text-rose-600" : "text-slate-700");
const holdClass = (n: number) => (n < 0 ? "text-rose-600" : "text-emerald-600");

/** House earned as a pill, like the Overview's win / "No win" pills. */
const netPill = (n: number) =>
  n > 0 ? "bg-emerald-50 text-emerald-700" : n < 0 ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-600";

/**
 * Search box with suggestions: typing lists the matching vendors (username or full name); picking
 * one — or typing a vendor's full username — selects that vendor (the Vendor filter follows).
 */
function VendorSearch({
  query,
  onQuery,
  vendors,
  selected,
  onSelect,
  className = "",
}: {
  query: string;
  onQuery: (q: string) => void;
  vendors: { id: string; label: string; sub: string | null }[];
  selected: string;
  onSelect: (id: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () => (q ? vendors.filter((v) => v.label.toLowerCase().includes(q) || (v.sub ?? "").toLowerCase().includes(q)).slice(0, 8) : []),
    [vendors, q]
  );
  const show = open && q !== "" && !(matches.length === 1 && matches[0].id === selected && matches[0].label.toLowerCase() === q);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const type = (text: string) => {
    onQuery(text);
    setActive(0);
    setOpen(true);
    const exact = vendors.find((v) => v.label.toLowerCase() === text.trim().toLowerCase());
    if (exact) onSelect(exact.id);
    else if (selected !== "all") onSelect("all");
  };
  const choose = (v: { id: string; label: string }) => {
    onQuery(v.label);
    onSelect(v.id);
    setOpen(false);
  };

  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === "Escape") return setOpen(false);
    if (!show || matches.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(matches[active] ?? matches[0]);
    }
  };

  // the typed text in bold inside each suggestion
  const mark = (text: string) => {
    const i = text.toLowerCase().indexOf(q);
    if (!q || i < 0) return text;
    return (
      <>
        {text.slice(0, i)}
        <b className="font-bold text-sky-700">{text.slice(i, i + q.length)}</b>
        {text.slice(i + q.length)}
      </>
    );
  };

  return (
    <div ref={box} className={`relative min-w-0 ${className}`}>
      <label className={`flex h-10 items-center gap-2.5 px-3 ${CONTROL} ${selected !== "all" ? "border-sky-500 bg-sky-50/60" : ""}`}>
        <Search size={17} className="flex-shrink-0 text-slate-500" />
        <input
          type="text"
          role="combobox"
          aria-expanded={show}
          aria-controls="ve-search-list"
          aria-autocomplete="list"
          autoComplete="off"
          value={query}
          onChange={(e) => type(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          placeholder="Search vendors..."
          className="h-full min-w-0 flex-1 bg-transparent placeholder:text-slate-400 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              onQuery("");
              if (selected !== "all") onSelect("all");
            }}
            aria-label="Clear search"
            className="text-slate-400 hover:text-slate-600"
          >
            <X size={16} />
          </button>
        )}
      </label>
      {show && (
        <ul
          id="ve-search-list"
          role="listbox"
          aria-label="Matching vendors"
          className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-72 min-w-[14rem] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10"
        >
          {matches.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No vendor matches "{query.trim()}"</li>}
          {matches.map((v, i) => (
            <li
              key={v.id}
              role="option"
              aria-selected={v.id === selected}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(v)}
              className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-1.5 ${i === active ? "bg-sky-50" : ""}`}
            >
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-sm text-slate-800">{mark(v.label)}</span>
                {v.sub && <span className="block truncate text-xs text-slate-500">{mark(v.sub)}</span>}
              </span>
              {v.id === selected && <Check size={16} className="flex-shrink-0 text-sky-600" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function AdminVendorEarningsPage() {
  const [preset, setPreset] = useState<Preset>("today");
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const [data, setData] = useState<VendorEarningsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [vendor, setVendor] = useState("all");
  const [activity, setActivity] = useState<Activity>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" } | null>(null);
  const tableBox = useRef<HTMLDivElement>(null);
  const noteBox = useRef<HTMLDivElement>(null);
  // the table fills the rest of the screen (under it: the house-hold note); only the table scrolls
  const tableMax = useFitHeight(tableBox, noteBox);

  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    // presets are exact days too, so every period goes to the server as from / to
    adminApi
      .getVendorEarnings("all", custom ?? presetDays(preset))
      .then((d) => live && setData(d))
      .catch(() => live && setError("Couldn't load vendor earnings."));
    return () => {
      live = false;
    };
  }, [preset, custom]);

  const vendorOptions = useMemo(
    () => [{ id: "all", label: "All vendors" }, ...(data?.vendors ?? []).map((v) => ({ id: keyOf(v), label: v.username }))],
    [data]
  );

  const searchOptions = useMemo(
    () => (data?.vendors ?? []).map((v) => ({ id: keyOf(v), label: v.username, sub: v.fullName })),
    [data]
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (data?.vendors ?? []).filter(
      (v) =>
        (vendor === "all" || keyOf(v) === vendor) &&
        (activity === "all" || (activity === "played" ? v.spins > 0 : v.spins === 0)) &&
        (vendor !== "all" || !q || v.username.toLowerCase().includes(q) || (v.fullName ?? "").toLowerCase().includes(q))
    );
    if (!sort) return list;
    const m = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      if (x === y) return 0;
      if (x === null) return 1; // empty values always last
      if (y === null) return -1;
      return (x < y ? -1 : 1) * m;
    });
  }, [data, query, vendor, activity, sort]);

  // The cards add up what the table shows (the same as the server's totals with no filter).
  const totals = useMemo(
    () =>
      rows.reduce(
        (t, r) => ({ wagered: t.wagered + r.wagered, won: t.won + r.won, rewards: t.rewards + r.rewards, net: t.net + r.net }),
        { wagered: 0, won: 0, rewards: 0, net: 0 }
      ),
    [rows]
  );

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s?.key !== key ? { key, dir: key === "vendor" ? "asc" : "desc" } : { key, dir: s.dir === "asc" ? "desc" : "asc" }));

  const reset = () => {
    setPreset("today");
    setCustom(null);
    setQuery("");
    setVendor("all");
    setActivity("all");
    setSort(null);
    setOpen(null);
  };

  const exportCsv = () => {
    const head = ["Vendor", "Full name", "Players", "Played", "Bets", "Wins", "Rewards", "House earned", "RTP %", "Spins", "Vendor balance", "House hold"];
    const lines = rows.map((v) =>
      [
        v.username,
        v.fullName ?? "",
        v.players,
        v.activePlayers,
        v.wagered.toFixed(2),
        v.won.toFixed(2),
        v.rewards.toFixed(2),
        v.net.toFixed(2),
        v.rtpActual === null ? "" : v.rtpActual.toFixed(1),
        v.spins,
        v.vendorBalance === null ? "" : v.vendorBalance.toFixed(2),
        v.holdTotal.toFixed(2),
      ]
        .map(csvCell)
        .join(",")
    );
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const d = custom ?? presetDays(preset);
    a.download = `vendor-earnings-${d.from}_to_${d.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filtered = query !== "" || vendor !== "all" || activity !== "all";
  const money = (n: number) => (data ? formatBalance(n) : "…");

  let body: ReactNode;
  if (!data && !error) body = <SkeletonRows cols={11} firstCell="w-10 py-1 pl-3 pr-0 sm:py-1.5 sm:pl-4" />;
  else if (data && rows.length === 0) body = <EmptyRow text={data.vendors.length === 0 ? "No vendors yet." : "No vendors match these filters."} />;
  else
    body = rows.map((v, i) => {
      const key = keyOf(v);
      const expanded = open === key;
      const canOpen = v.games.length > 0;
      const td = "whitespace-nowrap px-3 py-1 sm:py-1.5";
      return (
        <Fragment key={key}>
          <tr
            className={`transition-colors ${canOpen ? "cursor-pointer" : ""} ${
              expanded ? "bg-sky-50" : `hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`
            }`}
            onClick={() => canOpen && setOpen(expanded ? null : key)}
            aria-expanded={canOpen ? expanded : undefined}
          >
            <td className="w-10 py-1 pl-3 pr-0 text-slate-500 sm:py-1.5 sm:pl-4">
              <ChevronRight size={16} className={`transition ${expanded ? "rotate-90" : ""} ${canOpen ? "" : "opacity-30"}`} />
            </td>
            <td className="max-w-[260px] px-3 py-1 sm:py-1.5">
              {/* one line: username · full name (no avatar) */}
              <div className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap" title={v.fullName ? `${v.username} · ${v.fullName}` : v.username}>
                <span className={`truncate font-medium ${v.vendorId ? "text-slate-900" : "italic text-slate-600"}`}>{v.username}</span>
                {v.fullName && <span className="min-w-0 truncate text-xs text-slate-500 sm:text-sm">· {v.fullName}</span>}
                {v.disabled && <span className="flex-shrink-0 self-center rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">disabled</span>}
              </div>
            </td>
            <td className={`${td} text-slate-800`}>
              {v.players}
              <span className="text-xs text-slate-500 sm:text-sm"> · {v.activePlayers} played</span>
            </td>
            <td className={`${td} font-bold tabular-nums text-slate-900`}>{formatBalance(v.wagered)}</td>
            <td className={`${td} tabular-nums text-slate-800`}>{formatBalance(v.won)}</td>
            <td className={`${td} tabular-nums text-slate-800`}>{v.rewards > 0 ? formatBalance(v.rewards) : "—"}</td>
            <td className={td}>
              <span className={`rounded-full px-3 py-0.5 text-xs font-semibold tabular-nums sm:text-[13px] ${netPill(v.net)}`}>{formatBalance(v.net)}</span>
            </td>
            <td className={`${td} tabular-nums text-slate-800`}>{v.rtpActual === null ? "—" : `${v.rtpActual.toFixed(1)}%`}</td>
            <td className={`${td} tabular-nums text-slate-800`}>{v.spins.toLocaleString()}</td>
            <td className={`${td} tabular-nums text-slate-800`}>{v.vendorBalance === null ? "—" : formatBalance(v.vendorBalance)}</td>
            <td className={`${td} pr-4 font-semibold tabular-nums sm:pr-6 ${holdClass(v.holdTotal)}`}>{formatBalance(v.holdTotal)}</td>
          </tr>
          {expanded &&
            v.games.map((g) => {
              const thumb = GAME_THUMBNAILS[g.gameId];
              const gtd = "whitespace-nowrap px-3 py-0.5 text-xs tabular-nums text-slate-600 sm:text-sm";
              return (
                <tr key={g.gameId} className="bg-sky-50/50">
                  <td />
                  <td className="px-3 py-0.5" colSpan={2}>
                    <div className="flex min-w-0 items-center gap-2 pl-2">
                      {thumb ? (
                        <img src={thumb} alt="" className="h-5 w-5 flex-shrink-0 rounded object-cover shadow-sm sm:h-6 sm:w-6" />
                      ) : (
                        <span className="h-5 w-5 flex-shrink-0 rounded bg-slate-200 sm:h-6 sm:w-6" />
                      )}
                      <span className="truncate text-xs text-slate-700 sm:text-sm">{gameName(g.gameId)}</span>
                    </div>
                  </td>
                  <td className={gtd}>{formatBalance(g.wagered)}</td>
                  <td className={gtd}>{formatBalance(g.won)}</td>
                  <td className={gtd}>{g.rewards > 0 ? formatBalance(g.rewards) : "—"}</td>
                  <td className={`${gtd} font-semibold ${netClass(g.net)}`}>{formatBalance(g.net)}</td>
                  <td className={gtd}>{g.wagered > 0 ? `${((g.won / g.wagered) * 100).toFixed(1)}%` : "—"}</td>
                  <td className={gtd}>{g.spins.toLocaleString()}</td>
                  <td />
                  <td />
                </tr>
              );
            })}
        </Fragment>
      );
    });

  return (
    <div className="space-y-2 sm:space-y-3">
      {/* Totals — the Overview's compact top-card look */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <KpiCard icon={Coins} label="Total bets" value={money(totals.wagered)} accent="indigo" />
        <KpiCard icon={Trophy} label="Total wins" value={money(totals.won)} accent="amber" />
        <KpiCard icon={TrendingDown} label="Rewards paid" value={money(totals.rewards)} accent="rose" />
        <KpiCard icon={TrendingUp} label="House earnings" value={money(totals.net)} accent="emerald" />
      </div>

      {/* Filters: one row on desktop (xl), a tidy grid below it */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6 xl:flex xl:items-stretch">
        <div className="col-span-2 flex items-center gap-2 md:col-span-6 xl:flex-none">
          <div
            role="tablist"
            aria-label="Period"
            className="flex h-10 min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm"
          >
            {PRESETS.map((r) => {
              const on = !custom && preset === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setCustom(null);
                    setPreset(r.id);
                  }}
                  className={`h-full flex-1 whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium transition sm:px-3 sm:text-sm xl:flex-none 2xl:px-4 ${
                    on ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {r.label}
                </button>
              );
            })}
          </div>
          <span className="hidden h-7 w-px bg-slate-300 xl:block" aria-hidden />
        </div>

        <DateRangePicker
          value={custom}
          onApply={setCustom}
          onClear={() => setCustom(null)}
          className="col-span-2 sm:col-span-1 md:col-span-2 xl:min-w-0 xl:flex-1"
        />

        <VendorSearch
          query={query}
          onQuery={setQuery}
          vendors={searchOptions}
          selected={vendor}
          onSelect={setVendor}
          className="col-span-2 sm:col-span-1 md:col-span-4 xl:flex-1"
        />

        <LabelSelect
          label="Vendor"
          value={vendor}
          options={vendorOptions}
          onChange={(id) => {
            setVendor(id);
            // keep the search box in step with the picked vendor
            setQuery(id === "all" ? "" : (vendorOptions.find((o) => o.id === id)?.label ?? ""));
          }} className="md:col-span-2 xl:min-w-0 xl:flex-1" />
        <LabelSelect label="Activity" value={activity} options={ACTIVITIES} onChange={setActivity} className="md:col-span-2 xl:min-w-0 xl:flex-1" />

        <button
          type="button"
          onClick={reset}
          title="Reset filters"
          className={`col-span-2 flex items-center justify-center gap-2 px-3 font-medium md:col-span-2 xl:flex-none 2xl:px-4 ${CONTROL}`}
        >
          <RotateCcw size={16} className="text-slate-600" />
          <span className="xl:sr-only 2xl:not-sr-only">Reset</span>
        </button>
      </div>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {/* Breakdown */}
      {/* same look as the Overview's Recent activity: dark-gray title bar, light column header,
          compact striped rows, small navy avatars */}
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:h-[60px] sm:flex-nowrap sm:px-4 sm:py-0 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 ${GRAY_ICON}`}>
              <Layers className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Vendor breakdown</h2>
          </div>
          <div className="ml-auto flex flex-shrink-0 items-center gap-3 sm:gap-4">
            <span className="text-xs text-slate-300 sm:text-sm">
              {data ? (filtered ? `${rows.length} of ${data.vendors.length}` : rows.length) : "…"} vendor{(data ? (filtered ? data.vendors.length : rows.length) : 0) === 1 ? "" : "s"}
            </span>
            <span className="hidden h-6 w-px bg-white/15 sm:block" aria-hidden />
            <button
              type="button"
              onClick={exportCsv}
              disabled={rows.length === 0}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-sm font-semibold text-sky-300 ring-1 ring-white/15 transition hover:bg-white/15 hover:text-white disabled:cursor-not-allowed disabled:opacity-50 sm:h-9"
            >
              <Download size={16} />
              Export
            </button>
          </div>
        </div>

        <p
          title={DESCRIPTION}
          className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:truncate xl:whitespace-nowrap xl:text-xs min-[1340px]:text-[13px]"
        >
          {DESCRIPTION}
        </p>
        <div ref={tableBox} className="overflow-auto overscroll-contain" style={tableMax ? { maxHeight: tableMax } : undefined}>
          <table className="w-full min-w-[980px] border-separate border-spacing-0 text-left text-sm sm:text-base">
            {/* the whole header row stays at the top while the rows scroll */}
            <thead className="text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-100 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
                <th className="w-10 py-2 pl-3 sm:pl-4" aria-label="Expand" />
                {COLUMNS.map((c) => {
                  const dir = sort?.key === c.key ? sort.dir : null;
                  return (
                    <th
                      key={c.key}
                      aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"}
                      className="whitespace-nowrap px-3 py-0 last:pr-4 sm:last:pr-6"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(c.key)}
                        className={`flex items-center gap-1.5 py-2 uppercase tracking-wide hover:text-slate-900 ${dir ? "text-sky-700" : ""}`}
                      >
                        {c.label}
                        <SortIcon dir={dir} />
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="[&>tr:not(:first-child)>td]:border-t [&>tr>td]:border-slate-200/80">{body}</tbody>
          </table>
        </div>

        <div ref={noteBox} className="flex gap-2.5 border-t border-slate-200 bg-sky-50 px-3 py-2.5 text-xs leading-relaxed text-slate-700 sm:px-4 sm:py-3 sm:text-sm">
          <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-sky-500 sm:h-5 sm:w-5" />
          <p>
            <b className="text-slate-900">House hold</b> = the vendor's one hold for all its games: what its players can still win (each bet adds
            its game's RTP share, each win in any game takes from it; in Game Hold mode: bets − wins). Players can only win from their own
            vendor's hold, and never from another vendor's.
          </p>
        </div>
      </section>
    </div>
  );
}

function EmptyRow({ text }: { text: string }) {
  return (
    <tr>
      <td colSpan={COL_COUNT} className="px-5 py-8 text-center text-sm text-slate-500">
        {text}
      </td>
    </tr>
  );
}
