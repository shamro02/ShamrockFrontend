import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronsDownUp, ChevronsUpDown, Coins, Download, RotateCcw, Search, Store, TrendingUp, Users, X } from "lucide-react";
import { useDashboard } from "./dashboardContext";
import { adminApi, AdminUser, VendorReport, VendorReportTotals } from "./adminApi";
import { formatBalance, formatCount } from "./format";
import { patchPlayers, useLiveEvent, useLiveRefresh, useOfflinePoll } from "./liveEvents";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, KpiCard, LabelSelect, Skel, SkeletonRows, useFitHeight } from "./tableUi";

/**
 * Vendor → Vendor Report (Super Admin): every Vendor and the players under it — players, balance in
 * circulation, money added / removed, wagered / won and profit (all-time and today). Open a row to
 * see that Vendor's players. Players are managed by their Vendor; this page only reports.
 * Filters, sort and the totals row all work on the loaded report (nothing extra is asked of the server).
 */

const money = (n: number) => formatBalance(n);
const profitClass = (n: number) => (n > 0 ? "text-emerald-600" : n < 0 ? "text-rose-600" : "text-slate-500");

type Row = VendorReport["vendors"][number];

type Activity = "all" | "played" | "today" | "idle" | "online" | "empty";
const ACTIVITIES: { id: Activity; label: string; keep: (r: Row) => boolean }[] = [
  { id: "all", label: "All activity", keep: () => true },
  { id: "played", label: "Has wagers", keep: (r) => r.wagered > 0 },
  { id: "today", label: "Played today", keep: (r) => r.wageredToday > 0 },
  { id: "idle", label: "No wagers yet", keep: (r) => r.wagered === 0 },
  { id: "online", label: "Players online now", keep: (r) => r.onlinePlayers > 0 },
  { id: "empty", label: "No players", keep: (r) => r.players === 0 },
];

type Sort = "newest" | "oldest" | "az" | "players" | "balance" | "profit" | "today";
const byDate = (a: Row, b: Row) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
const SORTS: { id: Sort; label: string; compare: (a: Row, b: Row) => number }[] = [
  { id: "newest", label: "Newest first", compare: (a, b) => byDate(b, a) },
  { id: "oldest", label: "Oldest first", compare: byDate },
  { id: "az", label: "Vendor A–Z", compare: (a, b) => a.username.localeCompare(b.username) },
  { id: "players", label: "Most players", compare: (a, b) => b.players - a.players || byDate(b, a) },
  { id: "balance", label: "Highest balance", compare: (a, b) => b.balance - a.balance || byDate(b, a) },
  { id: "profit", label: "Highest profit", compare: (a, b) => b.profit - a.profit || byDate(b, a) },
  { id: "today", label: "Highest profit today", compare: (a, b) => b.profitToday - a.profitToday || byDate(b, a) },
];

const SUM_KEYS: (keyof VendorReportTotals)[] = [
  "players",
  "activePlayers",
  "onlinePlayers",
  "balance",
  "moneyAdded",
  "moneyRemoved",
  "wagered",
  "won",
  "profit",
  "wageredToday",
  "wonToday",
  "profitToday",
];
function sum(list: VendorReportTotals[]): VendorReportTotals {
  const t = Object.fromEntries(SUM_KEYS.map((k) => [k, 0])) as unknown as VendorReportTotals;
  for (const r of list) for (const k of SUM_KEYS) t[k] += r[k];
  return t;
}

const td = "whitespace-nowrap px-2 py-1 sm:py-1.5 2xl:px-3";

function Cells({ t, bold = false }: { t: VendorReportTotals; bold?: boolean }) {
  const b = bold ? "font-bold" : "";
  return (
    <>
      <td className={`${td} tabular-nums text-slate-800 ${b}`}>
        {formatCount(t.activePlayers)} <span className={bold ? "" : "text-slate-400"}>/ {formatCount(t.players)}</span>
      </td>
      <td className={`${td} tabular-nums text-slate-800 ${b}`}>{formatCount(t.onlinePlayers)}</td>
      <td className={`${td} tabular-nums text-amber-600 ${b}`}>{money(t.balance)}</td>
      <td className={`${td} tabular-nums text-emerald-600 ${b}`}>{money(t.moneyAdded)}</td>
      <td className={`${td} tabular-nums text-rose-600 ${b}`}>{money(t.moneyRemoved)}</td>
      <td className={`${td} tabular-nums text-slate-800 ${b}`}>{money(t.wagered)}</td>
      <td className={`${td} tabular-nums text-slate-800 ${b}`}>{money(t.won)}</td>
      <td className={`${td} font-semibold tabular-nums ${profitClass(t.profit)} ${b}`}>{money(t.profit)}</td>
      <td className={`${td} pr-4 tabular-nums ${profitClass(t.profitToday)} ${b}`}>{money(t.profitToday)}</td>
    </>
  );
}

/** The players under one Vendor (loaded when its row is opened). */
function VendorPlayers({ vendorId }: { vendorId: string }) {
  const { base } = useDashboard();
  const [players, setPlayers] = useState<AdminUser[] | null>(null);
  useEffect(() => {
    adminApi
      .listUsers("all", vendorId)
      .then(setPlayers)
      .catch(() => setPlayers([]));
  }, [vendorId]);
  // live: balances and online dots update in place
  useLiveEvent((e) => setPlayers((list) => (list ? patchPlayers(list, e) : list)));
  // no live stream right now → quietly re-load every few seconds instead
  useOfflinePoll(() => {
    adminApi.listUsers("all", vendorId).then(setPlayers).catch(() => {});
  });

  if (!players)
    return (
      <div aria-hidden className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3">
            <Skel className="w-24 text-xs" />
            <Skel className="w-28 text-xs" />
            <Skel className="w-16 text-xs" />
            <Skel className="hidden w-14 text-xs sm:inline-block" />
          </div>
        ))}
      </div>
    );
  if (players.length === 0) return <p className="px-2 py-2 text-xs text-slate-500">No players under this vendor yet.</p>;
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <table className="w-full text-xs sm:text-sm">
        <thead className="bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-1.5">Player</th>
            <th className="px-3 py-1.5">Name</th>
            <th className="px-3 py-1.5">Balance</th>
            <th className="px-3 py-1.5">Status</th>
            <th className="px-3 py-1.5">Joined</th>
          </tr>
        </thead>
        <tbody>
          {players.map((p) => (
            <tr key={p._id} className="border-t border-slate-100 hover:bg-sky-50/60">
              <td className="px-3 py-1">
                <Link to={`${base}/users/${p._id}`} className="font-semibold text-sky-700 hover:underline">
                  {p.username}
                </Link>
                {p.online && <span title="Online" className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />}
              </td>
              <td className="px-3 py-1 text-slate-700">{p.fullName ?? "-"}</td>
              <td className="px-3 py-1 tabular-nums text-amber-600">{money(p.balance)}</td>
              <td className="px-3 py-1 text-slate-600">{p.deletedAt ? "deleted" : p.disabled ? "disabled" : "active"}</td>
              <td className="px-3 py-1 tabular-nums text-slate-500">{new Date(p.createdAt).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function AdminVendorReportPage() {
  const [report, setReport] = useState<VendorReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [activity, setActivity] = useState<Activity>("all");
  const [sort, setSort] = useState<Sort>("newest");

  useEffect(() => {
    adminApi
      .vendorReport()
      .then(setReport)
      .catch(() => setError("Couldn't load the report."));
  }, []);
  // live: every total refreshes as players spin, get money, or come online / go offline
  useLiveRefresh(
    () => {
      adminApi.vendorReport().then(setReport).catch(() => {});
    },
    { delayMs: 1200 }
  );

  const query = search.trim().toLowerCase();
  const filtersOn = query !== "" || vendorId !== "" || activity !== "all";
  const rows = useMemo(() => {
    if (!report) return [];
    const keep = ACTIVITIES.find((a) => a.id === activity)!.keep;
    const list = report.vendors.filter(
      (v) =>
        (!vendorId || v.vendorId === vendorId) &&
        (!query || v.username.toLowerCase().includes(query) || (v.fullName ?? "").toLowerCase().includes(query)) &&
        keep(v)
    );
    return list.sort(SORTS.find((s) => s.id === sort)!.compare);
  }, [report, vendorId, query, activity, sort]);
  // "No vendor" players only belong in the unfiltered view
  const unassigned = !filtersOn ? report?.unassigned ?? null : null;
  const totals = useMemo(() => (report && !filtersOn ? report.totals : sum(rows)), [report, filtersOn, rows]);

  const clearFilters = () => {
    setSearch("");
    setVendorId("");
    setActivity("all");
  };

  const vendorOptions = useMemo(
    () => [{ id: "", label: "All vendors" }, ...(report?.vendors ?? []).map((v) => ({ id: v.vendorId, label: v.username })).sort((a, b) => a.label.localeCompare(b.label))],
    [report]
  );

  const exportCsv = () => {
    const header = ["Vendor", "Nick name", "Active players", "Players", "Online", "Balance", "Money added", "Money removed", "Wagered", "Won", "Profit", "Profit today"];
    const line = (name: string, nick: string, t: VendorReportTotals) =>
      [name, nick, t.activePlayers, t.players, t.onlinePlayers, t.balance, t.moneyAdded, t.moneyRemoved, t.wagered, t.won, t.profit, t.profitToday].map(csvCell).join(",");
    const lines = [header.join(","), ...rows.map((v) => line(v.username, v.fullName ?? "", v))];
    if (unassigned) lines.push(line("No vendor", "", unassigned));
    lines.push(line("Total", "", totals));
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `vendor-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // the table fills the rest of the screen (under it: the count); only the table scrolls
  const tableBox = useRef<HTMLDivElement>(null);
  const footBox = useRef<HTMLDivElement>(null);
  const tableMax = useFitHeight(tableBox, footBox);

  const head = ["Vendor", "Players (active / total)", "Online", "Balance", "Money added", "Money removed", "Wagered", "Won", "Profit", "Profit today"];
  const count = report ? `${rows.length}${rows.length !== report.vendors.length ? ` of ${report.vendors.length}` : ""} ${report.vendors.length === 1 ? "vendor" : "vendors"}` : "…";
  const allOpen = rows.length > 0 && rows.every((r) => open.has(r.vendorId));
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const description = "Every vendor and the players under it. Players are managed by their vendor — open a row to see its players.";

  return (
    <div className="space-y-2 sm:space-y-3">
      {/* Filters: one row on desktop (xl), a tidy grid below it */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6 xl:flex xl:items-stretch">
        <label className={`col-span-2 flex items-center gap-2.5 px-3 md:col-span-2 xl:min-w-0 xl:flex-[1.3] ${CONTROL}`}>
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
        <LabelSelect label="Vendor" labelShown="never" value={vendorId} options={vendorOptions} onChange={setVendorId} className="col-span-1 md:col-span-1 xl:w-[220px] xl:flex-none" />
        <LabelSelect label="Activity" labelShown="never" value={activity} options={ACTIVITIES} onChange={setActivity} className="col-span-1 md:col-span-1 xl:w-[220px] xl:flex-none" />
        <button
          type="button"
          onClick={clearFilters}
          disabled={!filtersOn}
          className={`col-span-1 flex items-center justify-center gap-2 px-3 font-medium disabled:opacity-60 xl:flex-none 2xl:px-4 ${CONTROL}`}
        >
          <RotateCcw size={16} className="text-slate-600" />
          Clear filters
        </button>
        <button
          type="button"
          onClick={exportCsv}
          disabled={!report}
          className="col-span-1 flex h-10 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-4 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-60 xl:ml-auto xl:flex-none"
        >
          <Download size={16} />
          Export
        </button>
      </div>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {/* Totals (they follow the filters) */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <KpiCard icon={Store} label="Vendors" value={report ? formatCount(rows.length) : "…"} accent="indigo" />
        <KpiCard icon={Users} label="Players" value={report ? formatCount(totals.players) : "…"} accent="emerald" />
        <KpiCard icon={Coins} label="Balance in circulation" value={report ? money(totals.balance) : "…"} accent="amber" />
        <KpiCard icon={TrendingUp} label="Profit (all time)" value={report ? money(totals.profit) : "…"} accent={totals.profit < 0 ? "rose" : "violet"} />
      </div>

      {/* The breakdown */}
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:h-[60px] sm:flex-nowrap sm:px-4 sm:py-0 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 ${GRAY_ICON}`}>
              <Store className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Vendor breakdown</h2>
            <span className="hidden flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10 sm:inline">{count}</span>
          </div>
          <div className="ml-auto flex flex-shrink-0 items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => setOpen(new Set(rows.map((r) => r.vendorId)))}
              disabled={rows.length === 0 || allOpen}
              className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-sky-300 hover:bg-white/10 disabled:opacity-50"
            >
              <ChevronsUpDown size={16} />
              <span className="hidden md:inline">Expand all</span>
            </button>
            <button
              type="button"
              onClick={() => setOpen(new Set())}
              disabled={open.size === 0}
              className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-sky-300 hover:bg-white/10 disabled:opacity-50"
            >
              <ChevronsDownUp size={16} />
              <span className="hidden md:inline">Collapse all</span>
            </button>
            <span className="hidden h-6 w-px bg-white/15 sm:block" aria-hidden />
            <LabelSelect
              label="Sort"
              labelShown="never"
              value={sort}
              options={SORTS}
              onChange={setSort}
              className="w-[150px] sm:w-[190px] [&>button]:h-8 [&>button]:border-white/15 [&>button]:bg-white/10 [&>button]:text-white [&>button_span]:text-white [&>button_svg]:text-slate-300"
            />
          </div>
        </div>

        <p title={description} className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:truncate xl:whitespace-nowrap">
          {description}
        </p>

        <div ref={tableBox} className="flex flex-col overflow-auto overscroll-contain" style={tableMax ? { height: tableMax } : undefined}>
          <table className="w-full min-w-[1100px] border-separate border-spacing-0 text-left text-sm sm:text-base">
            <thead className="text-xs font-semibold uppercase tracking-normal text-slate-600 sm:text-[13px] 2xl:tracking-wide">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-100 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
                {head.map((h) => (
                  <th key={h} className="whitespace-nowrap px-2 py-2 first:pl-4 last:pr-4 2xl:px-3">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
              {!report && !error && <SkeletonRows cols={head.length} cell={td} firstCell={`${td} pl-4`} />}
              {rows.map((v, i) => {
                const isOpen = open.has(v.vendorId);
                return (
                  <Fragment key={v.vendorId}>
                    <tr className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                      <td className={`${td} pl-3`}>
                        <button
                          type="button"
                          onClick={() => toggle(v.vendorId)}
                          aria-expanded={isOpen}
                          className="group flex items-start gap-1.5 text-left"
                        >
                          <ChevronDown size={16} className={`mt-0.5 flex-shrink-0 text-slate-500 transition-transform group-hover:text-sky-600 ${isOpen ? "rotate-180 text-sky-600" : ""}`} />
                          <span className="min-w-0">
                            <span className="block font-semibold leading-tight text-slate-900 group-hover:text-sky-700">{v.username}</span>
                            {(v.fullName || v.disabled) && (
                              <span className="block text-xs leading-tight text-slate-500">
                                {v.fullName ?? ""}
                                {v.disabled && <span className="ml-1 rounded bg-slate-400 px-1.5 text-[10px] font-semibold text-white">off</span>}
                              </span>
                            )}
                          </span>
                        </button>
                      </td>
                      <Cells t={v} />
                    </tr>
                    {isOpen && (
                      <tr className="bg-sky-50/50">
                        <td colSpan={head.length} className="px-4 py-2 sm:pl-9">
                          <VendorPlayers vendorId={v.vendorId} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {unassigned && (
                <tr className="bg-amber-50/70">
                  <td className={`${td} pl-4 font-medium text-amber-800`}>No vendor</td>
                  <Cells t={unassigned} />
                </tr>
              )}
            </tbody>
            {report && rows.length > 0 && (
              <tfoot>
                <tr className="[&>td]:sticky [&>td]:bottom-0 [&>td]:z-10 [&>td]:bg-sky-50 [&>td]:shadow-[inset_0_1px_0_#cbd5e1]">
                  <td className={`${td} pl-4 font-bold text-slate-900`}>Total</td>
                  <Cells t={totals} bold />
                </tr>
              </tfoot>
            )}
          </table>
          {((!report && error) || (report && rows.length === 0 && !unassigned)) && (
            <div className="flex flex-1 items-center justify-center bg-white px-3 py-8 text-center">
              {!report ? (
                <p className="text-sm text-slate-500">{error ? "—" : "Loading…"}</p>
              ) : report.vendors.length === 0 ? (
                <div className="flex flex-col items-center gap-1.5">
                  <Store className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
                  <p className="text-lg font-bold text-slate-900">No vendors yet</p>
                  <p className="text-sm text-slate-500">Vendors appear here once they are added.</p>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No vendors match these filters.</p>
              )}
            </div>
          )}
        </div>

        <div ref={footBox} className="border-t border-slate-200 bg-white px-3 py-2 sm:px-4">
          <p className="text-sm text-slate-600">
            {report ? `${formatCount(rows.length)} ${rows.length === 1 ? "vendor" : "vendors"} · ${formatCount(totals.players)} ${totals.players === 1 ? "player" : "players"}` : <Skel className="w-40" />}
          </p>
        </div>
      </section>
    </div>
  );
}
