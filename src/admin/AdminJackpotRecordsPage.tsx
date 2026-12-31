import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Crown, RefreshCw, Trophy, Wallet } from "lucide-react";
import { adminApi, type JackpotRecordsPage } from "./adminApi";
import { formatBalance, formatFullDateTime } from "./format";
import { useDashboard } from "./dashboardContext";
import { gameName } from "./VendorGamesModal";
import { GAME_THUMBNAILS } from "../games/thumbnails";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, KpiCard, SkeletonRows, TablePager, useFitHeight, SuggestSearch } from "./tableUi";

/**
 * Jackpot Record: who won which jackpot, for how much, in which game and when — only the players
 * under the logged-in account (a Vendor: its own players). View only; 10 per page, newest first.
 * The server decides whose records are sent (backEnd jackpotRecordsController.ts).
 */

const TIER_BADGE: Record<string, string> = {
  jackpot: "bg-gradient-to-r from-amber-400 to-orange-500 text-white",
  major: "bg-gradient-to-r from-rose-500 to-pink-500 text-white",
  minor: "bg-gradient-to-r from-sky-500 to-indigo-500 text-white",
  mini: "bg-gradient-to-r from-emerald-500 to-teal-500 text-white",
};

export function AdminJackpotRecordsPage() {
  const { base, isVendor } = useDashboard();
  const [data, setData] = useState<JackpotRecordsPage | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // search by player username — on the server, a moment after typing stops; a new search starts
  // again from page 1 (set during render, so only one request is sent)
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  const [shownQuery, setShownQuery] = useState(query);
  if (shownQuery !== query) {
    setShownQuery(query);
    setPage(1);
  }
  // only the newest request's answer is shown (paging quickly can answer out of order)
  const requestRef = useRef(0);

  const load = () => {
    const id = ++requestRef.current;
    setLoading(true);
    setError(null);
    adminApi
      .jackpotRecords(page, query || undefined)
      .then((res) => {
        if (id !== requestRef.current) return;
        setData(res);
        if (res.page !== page) setPage(res.page);
      })
      .catch(() => id === requestRef.current && setError("Couldn't load the jackpot records."))
      .finally(() => id === requestRef.current && setLoading(false));
  };
  useEffect(load, [page, query]);

  const records = data?.records ?? [];
  const pageSize = data?.pageSize ?? 10;
  const showVendor = !isVendor;
  const head = ["Date", "Player", ...(showVendor ? ["Vendor"] : []), "Jackpot", "Game", "Amount won"];
  const td = "whitespace-nowrap px-3 py-1 sm:py-1.5";
  // the biggest win on this page (a little crown next to it)
  const top = records.reduce((m, r) => Math.max(m, r.amount), 0);

  // the table fills the rest of the screen (under it: the pager); only the table scrolls
  const tableBox = useRef<HTMLDivElement>(null);
  const footBox = useRef<HTMLDivElement>(null);
  const tableMax = useFitHeight(tableBox, footBox);
  // paging: the skeleton while a new page comes (rows stay in place, nothing jumps)
  const busy = loading && (!data || data.page !== page || shownQuery !== query);

  return (
    <div>
      {/* Filters */}
      <div className="mb-3 grid grid-cols-2 gap-2 md:flex md:items-stretch">
        <SuggestSearch value={search} onChange={setSearch} options={(data?.records ?? []).map((r) => ({ id: r.username, label: r.username, sub: r.nickname }))} placeholder="Search player username..." ariaLabel="Search jackpot winners by username" noun="players" className="col-span-2 md:min-w-0 md:max-w-[420px] md:flex-1" />
        <button type="button" onClick={load} disabled={loading} className={`col-span-2 flex items-center justify-center gap-2 px-4 font-medium disabled:opacity-70 md:ml-auto ${CONTROL}`}>
          <RefreshCw size={16} className={`text-sky-600 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Totals */}
      <div className="mb-3 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3">
        <KpiCard icon={Trophy} label={query ? `Won by "${query}"` : "Jackpots won"} value={data ? data.total.toLocaleString() : "…"} accent="amber" />
        <KpiCard icon={Wallet} label="Total won" value={data ? formatBalance(data.totalAmount) : "…"} accent="emerald" />
        <div className="col-span-2 lg:col-span-1">
          <KpiCard icon={Crown} label="Average win" value={data ? (data.total > 0 ? formatBalance(data.totalAmount / data.total) : "—") : "…"} accent="violet" />
        </div>
      </div>

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex items-center justify-between gap-3 px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
              <Trophy className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Jackpot winners</h2>
            <span className="flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10">{data ? data.total.toLocaleString() : "…"}</span>
          </div>
        </div>
        <p className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px] xl:truncate xl:whitespace-nowrap">
          {isVendor ? "Every jackpot your players have won — who won what, in which game and when. Newest first." : "Every jackpot won by the players under you — who won what, in which game and when. Newest first."}
        </p>

        <div ref={tableBox} className="flex flex-col overflow-auto overscroll-contain" style={tableMax ? { height: tableMax } : undefined}>
          <table className={`w-full border-separate border-spacing-0 text-left text-sm sm:text-base ${showVendor ? "min-w-[860px]" : "min-w-[720px]"}`}>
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
              {busy && <SkeletonRows cols={head.length} rows={pageSize} cell={td} firstCell={`${td} pl-4`} />}
              {!busy &&
                records.map((r, i) => {
                  const thumb = r.gameId ? GAME_THUMBNAILS[r.gameId] : undefined;
                  return (
                    <tr key={r._id} className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                      <td className={`${td} pl-4 text-[13px] tabular-nums text-slate-600 sm:text-sm`}>{r.paidAt ? formatFullDateTime(r.paidAt) : "—"}</td>
                      <td className={td}>
                        {r.playerDeleted ? (
                          <span className="text-slate-500 line-through" title="This player was deleted">
                            {r.username}
                          </span>
                        ) : (
                          <Link to={`${base}/users/${r.playerId}`} className="font-semibold text-sky-700 hover:underline">
                            {r.username}
                          </Link>
                        )}
                        {r.nickname && <span className="ml-1.5 text-xs text-slate-500">{r.nickname}</span>}
                      </td>
                      {showVendor && (
                        <td className={td}>
                          {r.vendorUsername ? (
                            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-700">{r.vendorUsername}</span>
                          ) : (
                            <span className="text-xs text-slate-400">No vendor</span>
                          )}
                        </td>
                      )}
                      <td className={td}>
                        <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold uppercase tracking-wide shadow-sm ${TIER_BADGE[r.tier] ?? "bg-slate-400 text-white"}`}>
                          <Trophy size={12} />
                          {r.tierLabel}
                        </span>
                      </td>
                      <td className={td}>
                        <span className="flex items-center gap-2">
                          {thumb ? <img src={thumb} alt="" className="h-7 w-7 flex-shrink-0 rounded-md object-cover shadow-sm" /> : <span className="h-7 w-7 flex-shrink-0 rounded-md bg-slate-100" />}
                          <span className="text-slate-800">{r.gameId ? gameName(r.gameId) : "—"}</span>
                        </span>
                      </td>
                      <td className={`${td} pr-4 text-right font-bold tabular-nums text-emerald-700`}>
                        {r.amount === top && records.length > 1 && <Crown size={14} className="mr-1 inline text-amber-500" aria-label="Biggest on this page" />}
                        {formatBalance(r.amount)}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
          {!busy && data && records.length === 0 && (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 bg-white px-3 py-10 text-center">
              <Trophy className="h-10 w-10 text-amber-500" strokeWidth={1.8} />
              <p className="text-lg font-bold text-slate-900">{query ? "No matching winners" : "No jackpots won yet"}</p>
              <p className="text-sm text-slate-500">
                {query ? `No jackpots won by a player matching "${query}".` : isVendor ? "When one of your players wins a jackpot, it shows up here." : "Jackpot wins show up here."}
              </p>
            </div>
          )}
        </div>

        <TablePager page={page} pages={data?.pages ?? 1} total={data ? data.total : null} pageSize={pageSize} loading={loading} onPage={setPage} noun="jackpot" footRef={footBox} />
      </section>
    </div>
  );
}
