import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { RefreshCw, Trophy, Wallet } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { StatTile } from "./StatTile";
import { adminApi, type JackpotRecordsPage } from "./adminApi";
import { formatBalance } from "./format";
import { useDashboard } from "./dashboardContext";
import { gameName } from "./VendorGamesModal";
import { Pager } from "./Pager";
import { SearchBox } from "./SearchBox";

/**
 * Jackpot Record: who won which jackpot, for how much, in which game and when — only the players
 * under the logged-in account (a Vendor: its own players). View only; 10 per page, newest first.
 * The server decides whose records are sent (backEnd jackpotRecordsController.ts).
 */

const TIER_BADGE: Record<string, string> = {
  jackpot: "bg-amber-500 text-white",
  major: "bg-rose-500 text-white",
  minor: "bg-sky-500 text-white",
  mini: "bg-emerald-500 text-white",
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
  // short last page: empty rows keep the table (and the page buttons under it) at the same height
  const fillers = data && data.pages > 1 ? Math.max(0, pageSize - records.length) : 0;
  const showVendor = !isVendor;
  const columns = showVendor ? 7 : 6;

  return (
    <div>
      <AdminPageHeader
        title="Jackpot Record"
        description={isVendor ? "Every jackpot your players have won — who won what." : "Every jackpot won by the players under you — who won what."}
        actions={
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        }
      />

      <div className="mb-4">
        <SearchBox value={search} onChange={setSearch} placeholder="Search player username…" label="Search jackpot winners by username" />
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatTile label={query ? `Jackpots won by "${query}"` : "Jackpots won"} value={data ? String(data.total) : "…"} icon={Trophy} accent="amber" />
        <StatTile label="Total won" value={data ? formatBalance(data.totalAmount) : "…"} icon={Wallet} accent="emerald" />
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0] sm:text-[13px]">
            <tr>
              <th className="whitespace-nowrap px-3 py-2">Date</th>
              <th className="px-3 py-2">Player</th>
              <th className="px-3 py-2">Nick name</th>
              {showVendor && <th className="px-3 py-2">Vendor</th>}
              <th className="px-3 py-2">Jackpot</th>
              <th className="px-3 py-2">Game</th>
              <th className="px-3 py-2 text-right">Amount won</th>
            </tr>
          </thead>
          <tbody className="bg-white">
            {records.map((r) => (
              <tr key={r._id} className="h-11 border-t border-slate-200 even:bg-slate-50/80 transition-colors hover:bg-sky-50/60">
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">{r.paidAt ? new Date(r.paidAt).toLocaleString() : "-"}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  {r.playerDeleted ? (
                    <span className="text-slate-500 line-through" title="This player was deleted">
                      {r.username}
                    </span>
                  ) : (
                    <Link to={`${base}/users/${r.playerId}`} className="font-medium text-indigo-600 hover:underline">
                      {r.username}
                    </Link>
                  )}
                </td>
                <td className="px-3 py-2 text-slate-700">{r.nickname ?? "-"}</td>
                {showVendor && (
                  <td className="px-3 py-2">
                    {r.vendorUsername ? (
                      <span className="rounded-full bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700">{r.vendorUsername}</span>
                    ) : (
                      <span className="text-xs text-slate-400">No vendor</span>
                    )}
                  </td>
                )}
                <td className="px-3 py-2">
                  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${TIER_BADGE[r.tier] ?? "bg-slate-400 text-white"}`}>{r.tierLabel}</span>
                </td>
                <td className="px-3 py-2 text-slate-700">{r.gameId ? gameName(r.gameId) : "-"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-emerald-700">{formatBalance(r.amount)}</td>
              </tr>
            ))}
            {Array.from({ length: fillers }, (_, i) => (
              <tr key={`filler-${i}`} aria-hidden="true" className="h-11 border-t border-slate-100">
                <td colSpan={columns} />
              </tr>
            ))}
            {!loading && records.length === 0 && (
              <tr>
                <td colSpan={columns} className="px-3 py-6 text-center text-slate-500">
                  {error ??
                    (query
                      ? `No jackpots won by a player matching "${query}".`
                      : isVendor
                        ? "None of your players has won a jackpot yet."
                        : "No jackpots won yet.")}
                </td>
              </tr>
            )}
            {loading && !data && (
              <tr>
                <td colSpan={columns} className="px-3 py-6 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {data && <Pager page={page} pages={data.pages} total={data.total} pageSize={pageSize} loading={loading} onPage={setPage} noun="jackpot" />}
    </div>
  );
}
