import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Percent, Store, TrendingUp, Wallet } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { useDashboard } from "./dashboardContext";
import { StatTile } from "./StatTile";
import { adminApi, type TigerStrikeStatsRange, type PoolNumbers, type VendorPool, type VendorPools } from "./adminApi";
import { formatBalance, formatCount } from "./format";
import { useLiveRefresh } from "./liveEvents";
import { gameName, vendorRtpLink } from "./VendorGamesModal";

/**
 * Vendor → Vendor Pools (Super Admin only): each Vendor's own pool — what its players bet and won,
 * the house's net and the real RTP so far — for a date range. Open a Vendor to see the same per
 * game, next to the RTP that Vendor is set to for the game (its own settings, or the default).
 * Spins count under the Vendor the player was under when they played.
 */

const RANGES: { id: TigerStrikeStatsRange; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "7 days" },
  { id: "month", label: "30 days" },
  { id: "all", label: "All time" },
];

const money = (n: number) => formatBalance(n);
const netClass = (n: number) => (n > 0 ? "text-emerald-600" : n < 0 ? "text-rose-600" : "text-slate-500");
const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(2)}%`);

/** Real RTP vs the set RTP: green within 3 points, amber within 8, red beyond (few spins swing a lot). */
function rtpClass(actual: number | null, target: number | null): string {
  if (actual === null || target === null) return "text-slate-700";
  const off = Math.abs(actual - target);
  return off <= 3 ? "text-emerald-600" : off <= 8 ? "text-amber-600" : "text-rose-600";
}

function Cells({ t }: { t: PoolNumbers }) {
  return (
    <>
      <td className="px-3 py-2 text-slate-700">{formatCount(t.players)}</td>
      <td className="px-3 py-2 text-slate-700">{formatCount(t.spins)}</td>
      <td className="px-3 py-2 text-slate-700">{money(t.wagered)}</td>
      <td className="px-3 py-2 text-slate-700">{money(t.won)}</td>
      <td className="px-3 py-2 text-purple-700">{t.rewards > 0 ? money(t.rewards) : "—"}</td>
      <td className={`px-3 py-2 font-medium ${netClass(t.net)}`}>{money(t.net)}</td>
      <td className="px-3 py-2 font-medium text-slate-700">{pct(t.rtpActual)}</td>
    </>
  );
}

function PoolGames({ pool, vendorId }: { pool: VendorPool; vendorId: string | null }) {
  const { base } = useDashboard();
  if (pool.games.length === 0) return <p className="px-2 py-2 text-xs text-slate-500">No play in this period.</p>;
  return (
    <table className="w-full text-xs">
      <thead className="text-left text-slate-500">
        <tr>
          {["Game", "Players", "Spins", "Bet", "Won", "Rewards", "Net", "Real RTP", "Set RTP"].map((h) => (
            <th key={h} className="px-2 py-1 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {pool.games.map((g) => {
          const link = vendorId ? vendorRtpLink(base, g.gameId, vendorId) : null;
          return (
            <tr key={g.gameId} className="border-t border-slate-200/70">
              <td className="px-2 py-1 font-medium text-slate-800">{gameName(g.gameId)}</td>
              <td className="px-2 py-1 text-slate-700">{formatCount(g.players)}</td>
              <td className="px-2 py-1 text-slate-700">{formatCount(g.spins)}</td>
              <td className="px-2 py-1 text-slate-700">{money(g.wagered)}</td>
              <td className="px-2 py-1 text-slate-700">{money(g.won)}</td>
              <td className="px-2 py-1 text-purple-700">{g.rewards > 0 ? money(g.rewards) : "—"}</td>
              <td className={`px-2 py-1 font-medium ${netClass(g.net)}`}>{money(g.net)}</td>
              <td className={`px-2 py-1 font-medium ${rtpClass(g.rtpActual, g.targetRtpPercent)}`}>{pct(g.rtpActual)}</td>
              <td className="px-2 py-1 text-slate-700">
                {g.targetRtpPercent === null ? "default" : `${g.targetRtpPercent}%`}
                {g.custom && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800">own</span>}
                {link && (
                  <Link to={link} className="ml-2 text-indigo-600 hover:underline">
                    change
                  </Link>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function AdminVendorPoolsPage() {
  const [range, setRange] = useState<TigerStrikeStatsRange>("today");
  const [pools, setPools] = useState<VendorPools | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = (r: TigerStrikeStatsRange) =>
    adminApi
      .vendorPools(r)
      .then((p) => {
        setPools(p);
        setError(null);
      })
      .catch(() => setError("Couldn't load the vendor pools."));

  useEffect(() => {
    setPools(null);
    void load(range);
  }, [range]);
  // live: totals refresh as players spin
  useLiveRefresh(() => void load(range), { delayMs: 1500 });

  const head = ["Vendor", "Players", "Spins", "Bet", "Won", "Rewards", "Net (house)", "Real RTP"];

  return (
    <div>
      <AdminPageHeader
        title="Vendor Pools"
        description="Each vendor's own pool: what its players bet and won, the house's net and the real RTP. Open a vendor to see it per game."
        actions={
          <div role="tablist" aria-label="Period" className="flex w-fit gap-1 rounded-lg border border-slate-200 bg-white p-1">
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
        }
      />

      {error && <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {pools && (
        <>
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Vendors" value={formatCount(pools.vendors.length)} icon={Store} accent="indigo" />
            <StatTile label="Total bet" value={money(pools.totals.wagered)} icon={Wallet} accent="amber" />
            <StatTile label="House net" value={money(pools.totals.net)} icon={TrendingUp} accent="emerald" />
            <StatTile label="Real RTP (all vendors)" value={pct(pools.totals.rtpActual)} icon={Percent} accent="indigo" />
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
                <tr>
                  {head.map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white">
                {pools.vendors.map((v) => {
                  const isOpen = open === v.vendorId;
                  return (
                    <Fragment key={v.vendorId}>
                      <tr className="border-t border-slate-200 even:bg-slate-50 hover:bg-sky-50">
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => setOpen(isOpen ? null : v.vendorId)}
                            aria-expanded={isOpen}
                            className="flex items-center gap-1.5 font-medium text-slate-800 hover:text-indigo-600"
                          >
                            <ChevronDown size={14} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
                            {v.username}
                          </button>
                          <span className="ml-5 block text-xs text-slate-500">
                            {v.fullName ?? ""}
                            {v.deleted && <span className="ml-1 rounded bg-rose-500 px-1.5 text-[10px] text-white">deleted</span>}
                            {!v.deleted && v.disabled && <span className="ml-1 rounded bg-slate-400 px-1.5 text-[10px] text-white">disabled</span>}
                            {v.blockedGames.length > 0 && <span className="ml-1 text-[10px] text-slate-500">{v.blockedGames.length} games blocked</span>}
                            {v.customRtpGames.length > 0 && (
                              <span className="ml-1 rounded bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">
                                own RTP on {v.customRtpGames.length}
                              </span>
                            )}
                          </span>
                        </td>
                        <Cells t={v.totals} />
                      </tr>
                      {isOpen && (
                        <tr className="border-t border-slate-100 bg-sky-50/40">
                          <td colSpan={head.length} className="px-6 py-2">
                            <PoolGames pool={v} vendorId={v.vendorId} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {pools.unassigned && (
                  <Fragment>
                    <tr className="border-t border-slate-200 bg-amber-50/60">
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setOpen(open === "" ? null : "")}
                          className="flex items-center gap-1.5 text-sm text-amber-800"
                        >
                          <ChevronDown size={14} className={`transition-transform ${open === "" ? "rotate-180" : ""}`} />
                          No vendor
                        </button>
                      </td>
                      <Cells t={pools.unassigned.totals} />
                    </tr>
                    {open === "" && (
                      <tr className="border-t border-slate-100 bg-amber-50/30">
                        <td colSpan={head.length} className="px-6 py-2">
                          <PoolGames pool={pools.unassigned} vendorId={null} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )}
                {pools.vendors.length === 0 && !pools.unassigned && (
                  <tr>
                    <td colSpan={head.length} className="px-3 py-6 text-center text-slate-500">
                      No vendors yet.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-100 font-semibold">
                <tr>
                  <td className="px-3 py-2 text-slate-800">Total</td>
                  <Cells t={pools.totals} />
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="mt-3 text-xs text-slate-500">
            "Rewards" are Player Rewards (paid as free spins) — kept out of "Won" and the real RTP, but taken off the net. Real RTP only settles near the set RTP after many spins — with few spins one big win swings it a lot. Real RTP is green within 3
            points of the set RTP, amber within 8, red beyond.
          </p>
        </>
      )}
      {!pools && !error && <p className="text-sm text-slate-500">Loading…</p>}
    </div>
  );
}
