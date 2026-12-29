import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronsDownUp, ChevronsUpDown, Download, Info, Layers, Percent, RotateCcw, Search, Store, TrendingUp, Wallet, X } from "lucide-react";
import { useDashboard } from "./dashboardContext";
import { adminApi, type PoolNumbers, type VendorPool, type VendorPools } from "./adminApi";
import { formatBalance, formatCount } from "./format";
import { useLiveRefresh } from "./liveEvents";
import { gameName, vendorRtpLink } from "./VendorGamesModal";
import { CARD, CONTROL, DateRangePicker, GRAY_HEAD, GRAY_ICON, KpiCard, LabelSelect, PERIODS, periodDays, SkeletonRows, SortIcon, useFitHeight, type Period } from "./tableUi";

/**
 * Vendor → Vendor Pools (Super Admin only): each Vendor's own pool — what its players bet and won,
 * the house's net and the real RTP so far — for a period or a custom date range. Open a Vendor to
 * see the same per game, next to the RTP that Vendor is set to for the game (its own settings, or
 * the default). Spins count under the Vendor the player was under when they played.
 * Search, the vendor filter, sorting and the totals row work on the loaded report.
 */


const money = (n: number) => formatBalance(n);
const netClass = (n: number) => (n > 0 ? "text-emerald-600" : n < 0 ? "text-rose-600" : "text-slate-500");
const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(2)}%`);

/** Real RTP vs the set RTP: green within 3 points, amber within 8, red beyond (few spins swing a lot). */
function rtpClass(actual: number | null, target: number | null): string {
  if (actual === null || target === null) return "text-slate-700";
  const off = Math.abs(actual - target);
  return off <= 3 ? "text-emerald-600" : off <= 8 ? "text-amber-600" : "text-rose-600";
}

const td = "whitespace-nowrap px-2 py-1 sm:py-1.5 2xl:px-3";

function Cells({ t, bold = false }: { t: PoolNumbers; bold?: boolean }) {
  const b = bold ? "font-bold" : "";
  return (
    <>
      <td className={`${td} tabular-nums text-slate-800 ${b}`}>{formatCount(t.players)}</td>
      <td className={`${td} tabular-nums text-slate-800 ${b}`}>{formatCount(t.spins)}</td>
      <td className={`${td} tabular-nums text-slate-800 ${b}`}>{money(t.wagered)}</td>
      <td className={`${td} tabular-nums text-slate-800 ${b}`}>{money(t.won)}</td>
      <td className={`${td} tabular-nums text-purple-700 ${b}`}>{t.rewards > 0 ? money(t.rewards) : "—"}</td>
      <td className={`${td} font-semibold tabular-nums ${netClass(t.net)} ${b}`}>{money(t.net)}</td>
      <td className={`${td} pr-4 font-medium tabular-nums text-slate-800 ${b}`}>{pct(t.rtpActual)}</td>
    </>
  );
}

function PoolGames({ pool, vendorId }: { pool: VendorPool; vendorId: string | null }) {
  const { base } = useDashboard();
  if (pool.games.length === 0) return <p className="px-2 py-2 text-xs text-slate-500">No play in this period.</p>;
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <table className="w-full text-xs sm:text-sm">
        <thead className="bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            {["Game", "Players", "Spins", "Bet", "Won", "Rewards", "Net", "Real RTP", "Set RTP"].map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-1.5">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pool.games.map((g) => {
            const link = vendorId ? vendorRtpLink(base, g.gameId, vendorId) : null;
            return (
              <tr key={g.gameId} className="border-t border-slate-100 hover:bg-sky-50/60">
                <td className="whitespace-nowrap px-3 py-1 font-semibold text-slate-800">{gameName(g.gameId)}</td>
                <td className="px-3 py-1 tabular-nums text-slate-700">{formatCount(g.players)}</td>
                <td className="px-3 py-1 tabular-nums text-slate-700">{formatCount(g.spins)}</td>
                <td className="px-3 py-1 tabular-nums text-slate-700">{money(g.wagered)}</td>
                <td className="px-3 py-1 tabular-nums text-slate-700">{money(g.won)}</td>
                <td className="px-3 py-1 tabular-nums text-purple-700">{g.rewards > 0 ? money(g.rewards) : "—"}</td>
                <td className={`px-3 py-1 font-semibold tabular-nums ${netClass(g.net)}`}>{money(g.net)}</td>
                <td className={`px-3 py-1 font-semibold tabular-nums ${rtpClass(g.rtpActual, g.targetRtpPercent)}`}>{pct(g.rtpActual)}</td>
                <td className="whitespace-nowrap px-3 py-1 text-slate-700">
                  {g.targetRtpPercent === null ? "default" : `${g.targetRtpPercent}%`}
                  {g.custom && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">own</span>}
                  {link && (
                    <Link to={link} className="ml-2 font-medium text-sky-700 hover:underline">
                      change
                    </Link>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

type Row = VendorPools["vendors"][number];
type SortKey = "vendor" | "players" | "spins" | "wagered" | "won" | "rewards" | "net" | "rtp";
const COLUMNS: { key: SortKey; label: string; value: (r: Row) => number | string }[] = [
  { key: "vendor", label: "Vendor", value: (r) => r.username.toLowerCase() },
  { key: "players", label: "Players", value: (r) => r.totals.players },
  { key: "spins", label: "Spins", value: (r) => r.totals.spins },
  { key: "wagered", label: "Bet", value: (r) => r.totals.wagered },
  { key: "won", label: "Won", value: (r) => r.totals.won },
  { key: "rewards", label: "Rewards", value: (r) => r.totals.rewards },
  { key: "net", label: "Net (house)", value: (r) => r.totals.net },
  { key: "rtp", label: "Real RTP", value: (r) => r.totals.rtpActual ?? -1 },
];

/** Totals of a filtered list, worked out the same way as the server's (net after rewards; RTP without them). */
function sum(list: PoolNumbers[]): PoolNumbers {
  const t = list.reduce(
    (a, r) => ({ wagered: a.wagered + r.wagered, won: a.won + r.won, rewards: a.rewards + r.rewards, spins: a.spins + r.spins, players: a.players + r.players }),
    { wagered: 0, won: 0, rewards: 0, spins: 0, players: 0 }
  );
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    ...t,
    wagered: r2(t.wagered),
    won: r2(t.won),
    rewards: r2(t.rewards),
    net: r2(t.wagered - t.won - t.rewards),
    rtpActual: t.wagered > 0 ? r2((t.won / t.wagered) * 100) : null,
  } as PoolNumbers;
}

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function AdminVendorPoolsPage() {
  const [range, setRange] = useState<Period>("today");
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const [pools, setPools] = useState<VendorPools | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" } | null>(null);

  // only the newest load counts: a slower, older answer never puts old numbers back
  const latest = useRef(0);
  const load = () => {
    const mine = ++latest.current;
    return adminApi
      .vendorPools("all", custom ?? periodDays(range))
      .then((p) => {
        if (mine !== latest.current) return;
        setPools(p);
        setError(null);
      })
      .catch(() => {
        if (mine === latest.current) setError("Couldn't load the vendor pools.");
      });
  };

  useEffect(() => {
    setPools(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, custom]);
  // live: totals refresh as players spin
  useLiveRefresh(() => void load(), { delayMs: 1500 });

  const query = search.trim().toLowerCase();
  const filtersOn = query !== "" || vendorId !== "";
  const rows = useMemo(() => {
    if (!pools) return [];
    const list = pools.vendors.filter(
      (v) => (!vendorId || v.vendorId === vendorId) && (!query || v.username.toLowerCase().includes(query) || (v.fullName ?? "").toLowerCase().includes(query))
    );
    if (!sort) return list;
    const col = COLUMNS.find((c) => c.key === sort.key)!;
    const k = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const x = col.value(a);
      const y = col.value(b);
      return (typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number)) * k;
    });
  }, [pools, vendorId, query, sort]);
  // "No vendor" play only belongs in the unfiltered view
  const unassigned = !filtersOn ? pools?.unassigned ?? null : null;
  const totals = useMemo(() => (pools && !filtersOn ? pools.totals : sum(rows.map((r) => r.totals))), [pools, filtersOn, rows]);

  const vendorOptions = useMemo(
    () => [{ id: "", label: "All vendors" }, ...(pools?.vendors ?? []).map((v) => ({ id: v.vendorId, label: v.username })).sort((a, b) => a.label.localeCompare(b.label))],
    [pools]
  );

  const resetAll = () => {
    setRange("today");
    setCustom(null);
    setSearch("");
    setVendorId("");
    setSort(null);
  };
  const resetOn = range !== "today" || custom !== null || filtersOn || sort !== null;

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s?.key !== key ? { key, dir: key === "vendor" ? "asc" : "desc" } : s.dir === (key === "vendor" ? "asc" : "desc") ? { key, dir: key === "vendor" ? "desc" : "asc" } : null));

  const exportCsv = () => {
    const header = ["Vendor", "Nick name", "Players", "Spins", "Bet", "Won", "Rewards", "Net (house)", "Real RTP %"];
    const line = (name: string, nick: string, t: PoolNumbers) =>
      [name, nick, t.players, t.spins, t.wagered, t.won, t.rewards, t.net, t.rtpActual ?? ""].map(csvCell).join(",");
    const lines = [header.join(","), ...rows.map((v) => line(v.username, v.fullName ?? "", v.totals))];
    if (unassigned) lines.push(line("No vendor", "", unassigned.totals));
    lines.push(line("Total", "", totals));
    const shown = custom ?? periodDays(range);
    const period = shown.from === shown.to ? shown.from : `${shown.from}_to_${shown.to}`;
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `vendor-pools-${period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // the table fills the rest of the screen (under it: the count and the note); only the table scrolls
  const tableBox = useRef<HTMLDivElement>(null);
  const belowBox = useRef<HTMLDivElement>(null);
  const tableMax = useFitHeight(tableBox, belowBox);

  const count = pools ? `${rows.length}${rows.length !== pools.vendors.length ? ` of ${pools.vendors.length}` : ""} ${pools.vendors.length === 1 ? "vendor" : "vendors"}` : "…";
  const allOpen = rows.length > 0 && rows.every((r) => open.has(r.vendorId)) && (!unassigned || open.has(""));
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const description = "Each vendor's own pool: what its players bet and won, the house's net and the real RTP. Open a vendor to see it per game.";

  return (
    <div className="space-y-2 sm:space-y-3">
      {/* Filters: one row on desktop (xl), a tidy grid below it */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6 xl:flex xl:items-stretch">
        <div role="tablist" aria-label="Period" className="col-span-2 flex h-10 items-center gap-1 rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm md:col-span-3 xl:flex-none">
          {PERIODS.map((r) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={!custom && range === r.id}
              onClick={() => {
                setCustom(null);
                setRange(r.id);
              }}
              className={`h-full flex-1 whitespace-nowrap rounded-md px-3 text-sm font-medium transition xl:flex-none 2xl:px-4 ${
                !custom && range === r.id ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <label className={`col-span-2 flex items-center gap-2.5 px-3 md:col-span-3 xl:min-w-0 xl:flex-1 ${CONTROL}`}>
          <Search size={17} className="flex-shrink-0 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendors..."
            aria-label="Search vendors by username or name"
            autoComplete="off"
            className="h-full min-w-0 flex-1 bg-transparent placeholder:text-slate-400 focus:outline-none"
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="text-slate-400 hover:text-slate-600">
              <X size={16} />
            </button>
          )}
        </label>
        <LabelSelect label="Vendor" labelShown="never" value={vendorId} options={vendorOptions} onChange={setVendorId} className="col-span-1 md:col-span-2 xl:min-w-0 xl:flex-1" />
        <DateRangePicker value={custom} onApply={setCustom} onClear={() => setCustom(null)} placeholder="Custom range" className="col-span-1 md:col-span-2 xl:min-w-0 xl:flex-1" />
        <button
          type="button"
          onClick={resetAll}
          disabled={!resetOn}
          className={`col-span-1 flex items-center justify-center gap-2 px-3 font-medium disabled:opacity-60 md:col-span-1 xl:flex-none 2xl:px-4 ${CONTROL}`}
        >
          <RotateCcw size={16} className="text-slate-600" />
          Reset
        </button>
        <button
          type="button"
          onClick={exportCsv}
          disabled={!pools}
          className="col-span-1 flex h-10 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-4 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-60 md:col-span-1 xl:flex-none"
        >
          <Download size={16} />
          Export
        </button>
      </div>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {/* Totals (they follow the filters) */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <KpiCard icon={Store} label="Vendors" value={pools ? formatCount(rows.length) : "…"} accent="indigo" />
        <KpiCard icon={Wallet} label="Total bet" value={pools ? money(totals.wagered) : "…"} accent="amber" />
        <KpiCard icon={TrendingUp} label="House net" value={pools ? money(totals.net) : "…"} accent={totals.net < 0 ? "rose" : "emerald"} />
        <KpiCard icon={Percent} label="Real RTP (all vendors)" value={pools ? pct(totals.rtpActual) : "…"} accent="violet" />
      </div>

      {/* The breakdown, and the note under it (its top gap is inside belowBox, so the table's height counts it) */}
      <div>
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:h-[60px] sm:flex-nowrap sm:px-4 sm:py-0 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 ${GRAY_ICON}`}>
              <Layers className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Vendor pool breakdown</h2>
            <span className="hidden flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10 sm:inline">{count}</span>
          </div>
          <div className="ml-auto flex flex-shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => setOpen(new Set([...rows.map((r) => r.vendorId), ...(unassigned ? [""] : [])]))}
              disabled={rows.length === 0 || allOpen}
              className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-sky-300 hover:bg-white/10 disabled:opacity-50"
            >
              <ChevronsUpDown size={16} />
              <span className="hidden sm:inline">Expand all</span>
            </button>
            <button
              type="button"
              onClick={() => setOpen(new Set())}
              disabled={open.size === 0}
              className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-sky-300 hover:bg-white/10 disabled:opacity-50"
            >
              <ChevronsDownUp size={16} />
              <span className="hidden sm:inline">Collapse all</span>
            </button>
          </div>
        </div>

        <p title={description} className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:truncate xl:whitespace-nowrap">
          {description}
        </p>

        <div ref={tableBox} className="flex flex-col overflow-auto overscroll-contain" style={tableMax ? { height: tableMax } : undefined}>
          <table className="w-full min-w-[960px] border-separate border-spacing-0 text-left text-sm sm:text-base">
            <thead className="text-xs font-semibold uppercase tracking-normal text-slate-600 sm:text-[13px] 2xl:tracking-wide">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-100 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
                {COLUMNS.map((c) => (
                  <th key={c.key} aria-sort={sort?.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className="whitespace-nowrap px-2 py-2 first:pl-4 last:pr-4 2xl:px-3">
                    <button type="button" onClick={() => toggleSort(c.key)} className="flex items-center gap-1.5 uppercase hover:text-slate-900">
                      {c.label}
                      <SortIcon dir={sort?.key === c.key ? sort.dir : null} />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
              {!pools && !error && <SkeletonRows cols={COLUMNS.length} cell={td} firstCell={`${td} pl-4`} />}
              {rows.map((v, i) => {
                const isOpen = open.has(v.vendorId);
                return (
                  <Fragment key={v.vendorId}>
                    <tr className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                      <td className={`${td} pl-3`}>
                        <button type="button" onClick={() => toggle(v.vendorId)} aria-expanded={isOpen} className="group flex items-start gap-1.5 text-left">
                          <ChevronDown size={16} className={`mt-0.5 flex-shrink-0 text-slate-500 transition-transform group-hover:text-sky-600 ${isOpen ? "rotate-180 text-sky-600" : ""}`} />
                          <span className="min-w-0">
                            <span className="block font-semibold leading-tight text-slate-900 group-hover:text-sky-700">{v.username}</span>
                            <span className="block text-xs leading-tight text-slate-500">
                              {v.fullName ?? ""}
                              {v.deleted && <span className="ml-1 rounded bg-rose-500 px-1.5 text-[10px] font-semibold text-white">deleted</span>}
                              {!v.deleted && v.disabled && <span className="ml-1 rounded bg-slate-400 px-1.5 text-[10px] font-semibold text-white">off</span>}
                              {v.blockedGames.length > 0 && <span className="ml-1 text-[10px] text-slate-500">{v.blockedGames.length} games blocked</span>}
                              {v.customRtpGames.length > 0 && (
                                <span className="ml-1 rounded bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">own RTP on {v.customRtpGames.length}</span>
                              )}
                            </span>
                          </span>
                        </button>
                      </td>
                      <Cells t={v.totals} />
                    </tr>
                    {isOpen && (
                      <tr className="bg-sky-50/50">
                        <td colSpan={COLUMNS.length} className="px-4 py-2 sm:pl-9">
                          <PoolGames pool={v} vendorId={v.vendorId} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {unassigned && (
                <Fragment>
                  <tr className="bg-amber-50/70">
                    <td className={`${td} pl-3`}>
                      <button type="button" onClick={() => toggle("")} aria-expanded={open.has("")} className="flex items-center gap-1.5 font-medium text-amber-800">
                        <ChevronDown size={16} className={`transition-transform ${open.has("") ? "rotate-180" : ""}`} />
                        No vendor
                      </button>
                    </td>
                    <Cells t={unassigned.totals} />
                  </tr>
                  {open.has("") && (
                    <tr className="bg-amber-50/40">
                      <td colSpan={COLUMNS.length} className="px-4 py-2 sm:pl-9">
                        <PoolGames pool={unassigned} vendorId={null} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )}
            </tbody>
            {pools && (rows.length > 0 || unassigned) && (
              <tfoot>
                <tr className="[&>td]:sticky [&>td]:bottom-0 [&>td]:z-10 [&>td]:bg-sky-50 [&>td]:shadow-[inset_0_1px_0_#cbd5e1]">
                  <td className={`${td} pl-4 font-bold text-slate-900`}>Total</td>
                  <Cells t={totals} bold />
                </tr>
              </tfoot>
            )}
          </table>
          {((!pools && error) || (pools && rows.length === 0 && !unassigned)) && (
            <div className="flex flex-1 items-center justify-center bg-white px-3 py-8 text-center">
              {!pools ? (
                <p className="text-sm text-slate-500">{error ? "—" : "Loading…"}</p>
              ) : pools.vendors.length === 0 ? (
                <div className="flex flex-col items-center gap-1.5">
                  <Layers className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
                  <p className="text-lg font-bold text-slate-900">No vendors yet</p>
                  <p className="text-sm text-slate-500">Vendor pools appear here once vendors are added.</p>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No vendors match these filters.</p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* the note and the RTP legend, one line on wide screens */}
      <div ref={belowBox} className="pt-2 sm:pt-3">
      <div className={`flex flex-col gap-2 px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:flex-row xl:items-center xl:justify-between ${CARD}`}>
        <p className="flex min-w-0 items-start gap-2 xl:items-center">
          <Info size={16} className="mt-0.5 flex-shrink-0 text-sky-600 xl:mt-0" />
          <span className="min-w-0 xl:truncate" title="Rewards are Player Rewards paid as free spins, excluded from Won and real RTP but deducted from net. Real RTP approaches set RTP after many spins, and few spins can vary greatly.">
            <b className="font-semibold text-slate-800">Rewards</b> are Player Rewards paid as free spins, excluded from Won and real RTP but deducted from net. Real RTP approaches set RTP after many spins, and few spins can vary greatly.
          </span>
        </p>
        <p className="flex flex-shrink-0 flex-wrap items-center gap-x-3 gap-y-1 xl:border-l xl:border-slate-200 xl:pl-4">
          <b className="font-semibold text-slate-800">RTP legend:</b>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Within 3 points
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
            Within 8 points
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            Beyond 8 points
          </span>
        </p>
      </div>
      </div>
      </div>
    </div>
  );
}
