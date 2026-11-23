import { Fragment, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Coins, TrendingDown, TrendingUp, Trophy } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { StatTile } from "./StatTile";
import { adminApi, type VendorEarningsRange, type VendorEarningsResponse } from "./adminApi";
import { formatBalance } from "./format";
import { gameName } from "./VendorGamesModal";

/**
 * Vendor Earnings (Super Admin only): what the house earned through each Vendor — its players'
 * bets, wins, the admin's Player Rewards and the net (green = the house earned, red = the Vendor's
 * players are up) — for a date range, next to the Vendor's balance and its house hold (what its
 * players can still win). Click a Vendor for the same per game.
 */

const RANGES: { id: VendorEarningsRange; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "7 days" },
  { id: "month", label: "30 days" },
  { id: "year", label: "1 year" },
  { id: "all", label: "All time" },
];

const netClass = (n: number) => (n > 0 ? "text-emerald-700" : n < 0 ? "text-rose-600" : "text-slate-500");
const HEAD = ["", "Vendor", "Players", "Bets", "Wins", "Rewards", "House earned", "RTP", "Spins", "Vendor balance", "House hold"];

export function AdminVendorEarningsPage() {
  const [range, setRange] = useState<VendorEarningsRange>("month");
  const [data, setData] = useState<VendorEarningsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    adminApi
      .getVendorEarnings(range)
      .then(setData)
      .catch(() => setError("Couldn't load vendor earnings."));
  }, [range]);

  return (
    <div>
      <AdminPageHeader
        title="Vendor Earnings"
        description="What the house earned through each vendor: its players' bets minus wins and rewards. Green = the house earned, red = the vendor's players are up. Click a vendor to see each game."
      />

      <div role="tablist" className="mb-4 flex w-fit flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            aria-selected={range === r.id}
            onClick={() => setRange(r.id)}
            className={`rounded-md px-3 py-1 text-xs font-medium ${range === r.id ? "bg-indigo-500 text-white" : "text-slate-500 hover:text-slate-700"}`}
          >
            {r.label}
          </button>
        ))}
      </div>

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Total bets" value={data ? formatBalance(data.totals.wagered) : "…"} icon={Coins} accent="indigo" />
        <StatTile label="Total wins" value={data ? formatBalance(data.totals.won) : "…"} icon={Trophy} accent="amber" />
        <StatTile label="Rewards paid" value={data ? formatBalance(data.totals.rewards) : "…"} icon={TrendingDown} accent="rose" />
        <StatTile label="House earnings" value={data ? formatBalance(data.totals.net) : "…"} icon={TrendingUp} accent="emerald" />
      </div>

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
            <tr>
              {HEAD.map((h, i) => (
                <th key={i} className="whitespace-nowrap px-3 py-2">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white">
            {data?.vendors.map((v) => {
              const key = v.vendorId ?? "none";
              const expanded = open === key;
              return (
                <Fragment key={key}>
                  <tr
                    className={`cursor-pointer border-t border-slate-200 hover:bg-sky-50 ${expanded ? "bg-sky-50" : "even:bg-slate-50"}`}
                    onClick={() => setOpen(expanded ? null : key)}
                  >
                    <td className="px-2 py-2 text-slate-400">
                      {v.games.length > 0 ? expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} /> : null}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`font-medium ${v.vendorId ? "text-slate-800" : "italic text-slate-500"}`}>{v.username}</span>
                      {v.disabled && <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600">disabled</span>}
                      {v.fullName && <div className="text-xs text-slate-400">{v.fullName}</div>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                      {v.players}
                      <span className="text-xs text-slate-400"> · {v.activePlayers} played</span>
                    </td>
                    <td className="px-3 py-2 text-slate-700">{formatBalance(v.wagered)}</td>
                    <td className="px-3 py-2 text-slate-700">{formatBalance(v.won)}</td>
                    <td className="px-3 py-2 text-slate-500">{v.rewards > 0 ? formatBalance(v.rewards) : "—"}</td>
                    <td className={`px-3 py-2 font-semibold ${netClass(v.net)}`}>{formatBalance(v.net)}</td>
                    <td className="px-3 py-2 text-slate-500">{v.rtpActual === null ? "—" : `${v.rtpActual.toFixed(1)}%`}</td>
                    <td className="px-3 py-2 text-slate-500">{v.spins.toLocaleString()}</td>
                    <td className="px-3 py-2 text-slate-700">{v.vendorBalance === null ? "—" : formatBalance(v.vendorBalance)}</td>
                    <td className="px-3 py-2 font-medium text-emerald-700">{formatBalance(v.holdTotal)}</td>
                  </tr>
                  {expanded &&
                    v.games.map((g) => (
                      <tr key={g.gameId} className="border-t border-slate-100 bg-slate-50/70 text-xs">
                        <td />
                        <td className="px-3 py-1.5 pl-6 text-slate-600" colSpan={2}>
                          {gameName(g.gameId)}
                        </td>
                        <td className="px-3 py-1.5 text-slate-600">{formatBalance(g.wagered)}</td>
                        <td className="px-3 py-1.5 text-slate-600">{formatBalance(g.won)}</td>
                        <td className="px-3 py-1.5 text-slate-500">{g.rewards > 0 ? formatBalance(g.rewards) : "—"}</td>
                        <td className={`px-3 py-1.5 font-medium ${netClass(g.net)}`}>{formatBalance(g.net)}</td>
                        <td className="px-3 py-1.5 text-slate-500">{g.wagered > 0 ? `${((g.won / g.wagered) * 100).toFixed(1)}%` : "—"}</td>
                        <td className="px-3 py-1.5 text-slate-500">{g.spins.toLocaleString()}</td>
                        <td />
                        <td className="px-3 py-1.5 font-medium text-emerald-700" title="What this vendor's players can still win in this game">
                          {formatBalance(g.hold)}
                        </td>
                      </tr>
                    ))}
                </Fragment>
              );
            })}
            {data && data.vendors.length === 0 && (
              <tr>
                <td colSpan={HEAD.length} className="px-3 py-6 text-center text-slate-500">
                  No vendors yet.
                </td>
              </tr>
            )}
            {!data && !error && (
              <tr>
                <td colSpan={HEAD.length} className="px-3 py-6 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-slate-500">
        <b>House hold</b> = what that vendor's players can still win (each bet adds its RTP share, each win takes from it). Players never win more
        than their own vendor's hold, and never from another vendor's.
      </p>
    </div>
  );
}
