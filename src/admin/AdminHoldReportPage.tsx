import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, type HoldReportData, type HoldReportRange } from "./adminApi";
import { formatBalance, formatCount, formatDateTime } from "./format";

/**
 * Hold Report (Super Admin only): everything from the real records for one vendor — its house hold
 * and Game Hold cycle now, every finished collect / release phase, its players' spins, and each
 * player's money in vs. their balance (who got above what they put in). backEnd routes/admin/holdReport.ts.
 */

const RANGES: { key: HoldReportRange; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "all", label: "All time" },
];

const pct = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)}%`);
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatBalance(Math.abs(n))}`;
const tone = (n: number) => (n > 0 ? "text-emerald-700" : n < 0 ? "text-rose-600" : "text-slate-500");

function duration(from: string | null, to: string): string {
  if (!from) return "—";
  const min = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

function Tile({ label, value, sub, valueClass = "text-slate-800" }: { label: string; value: string; sub?: string; valueClass?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-semibold ${valueClass}`}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
      {note && <p className="mb-2 text-xs text-slate-500">{note}</p>}
      {children}
    </section>
  );
}

const TH = "whitespace-nowrap px-3 py-2";
const TD = "whitespace-nowrap px-3 py-1.5";

export function AdminHoldReportPage() {
  const [vendor, setVendor] = useState<string | null>(null);
  const [range, setRange] = useState<HoldReportRange>("today");
  const [data, setData] = useState<HoldReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    adminApi
      .getHoldReport(vendor, range)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch(() => setError("Couldn't load the report."))
      .finally(() => setLoading(false));
  }, [vendor, range]);
  useEffect(load, [load]);

  const h = data?.hold;
  const c = h?.current;

  return (
    <div>
      <AdminPageHeader title="Hold Report" description="One vendor's house hold, its Game Hold stages, its players' spins and who got above their deposit — from the real records." />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <select
          value={data?.vendorKey ?? vendor ?? ""}
          onChange={(e) => setVendor(e.target.value)}
          className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800"
        >
          {data?.vendors.map((v) => (
            <option key={v.vendorKey} value={v.vendorKey}>
              {v.vendor}
            </option>
          ))}
        </select>
        <div className="flex gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium ${range === r.key ? "bg-sky-700 text-white" : "text-slate-500 hover:text-slate-700"}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
        <span className="text-xs text-slate-500">Range applies to the stages and spins. Player money is all time.</span>
      </div>

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {!data && !error && <p className="py-6 text-center text-sm text-slate-500">Loading…</p>}

      {data && h && (
        <>
          {/* --- the hold now --- */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Tile label="Benchmark pool" value={formatBalance(h.hold)} valueClass={h.hold < 0 ? "text-rose-600" : "text-slate-800"} sub="in play: bets − wins − house hold pool" />
            <Tile label="House hold pool" value={formatBalance(h.housePool)} valueClass={h.housePool < 0 ? "text-rose-600" : "text-indigo-700"} sub={h.housePool < 0 ? "below 0: paid out in advance, comes back from the segments' %" : "kept by the house (each segment's %)"} />
            <Tile
              label="Can still pay (normal)"
              value={formatBalance(h.payable)}
              valueClass={h.payable < 0 ? "text-rose-600" : "text-slate-800"}
              sub={
                h.mode === "hold"
                  ? h.payable < 0
                    ? "not used in Game Hold — but below $0, Normal mode would pay nothing until it's back up"
                    : "not used in Game Hold mode"
                  : "what normal play can still pay"
              }
            />
            <Tile
              label="Mode"
              value={h.mode === "hold" ? "Game Hold" : "Normal"}
              sub={h.mode === "hold" && h.rtpMin !== null ? `this stage: collect ~${h.rtpMin}% · release ~${h.rtpMax}%` : "games play their own RTP"}
            />
            <Tile
              label="Now"
              value={c ? `Segment ${c.stage} · ${c.phase === "pay" ? "releasing" : "collecting"}` : "—"}
              sub={c ? `${formatBalance(c.done)} of ${formatBalance(c.amount)} · RTP ~${Math.round(c.targetRtp)}%` : "turn Game Hold on to start the segments"}
              valueClass={c?.phase === "pay" ? "text-emerald-700" : c ? "text-amber-700" : "text-slate-400"}
            />
          </div>
          {c && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full ${c.phase === "pay" ? "bg-emerald-500" : "bg-amber-500"}`}
                style={{ width: `${Math.min(100, (c.done / Math.max(c.amount, 0.01)) * 100)}%` }}
              />
            </div>
          )}
          {c && (
            <p className="mt-1 text-xs text-slate-500">
              This phase: started {c.startedAt ? formatDateTime(c.startedAt) : "—"} at a hold of {formatBalance(c.startHold)}
              {c.wagered !== null && c.won !== null && c.wagered > 0
                ? ` · bet ${formatBalance(c.wagered)}, won ${formatBalance(c.won)} (RTP ${((c.won / c.wagered) * 100).toFixed(1)}%)`
                : ""}
            </p>
          )}

          {/* --- collected / released --- */}
          <Section title="Held and released" note="Finished phases only, in the selected range. The phase running now isn't counted until it ends.">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <Tile label="Collected from players" value={formatBalance(data.totals.collected)} valueClass="text-amber-700" />
              <Tile label="Released to players" value={formatBalance(data.totals.released)} valueClass="text-emerald-700" />
              <Tile
                label="To house hold pool"
                value={formatBalance(data.totals.toHouse)}
                valueClass="text-indigo-700"
                sub={data.totals.fromHouse > 0 ? `${formatBalance(data.totals.fromHouse)} taken back for bigger releases` : "each segment's % after its release"}
              />
              <Tile label="House kept" value={signed(data.totals.kept)} valueClass={tone(data.totals.kept)} sub="to house pool − taken back" />
              <Tile label="Full cycles (1→4)" value={formatCount(data.totals.cyclesDone)} sub={`${formatCount(data.totals.phases)} phases finished`} />
            </div>
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    {["Segment", "Set to (collect / release / %)", "Collects done", "Collected", "Releases done", "Released", "From house pool", "To house pool"].map((t) => (
                      <th key={t} className={TH}>
                        {t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="bg-white">
                  {data.perStage.map((r) => {
                    const st = h.stages?.[r.stage - 1];
                    return (
                      <tr key={r.stage} className={`border-t border-slate-100 ${c?.stage === r.stage ? "bg-amber-50" : ""}`}>
                        <td className={`${TD} font-medium text-slate-700`}>
                          {r.stage}
                          {c?.stage === r.stage && <span className="ml-1 text-xs text-amber-700">(now)</span>}
                        </td>
                        <td className={`${TD} text-slate-500`}>{st ? `${formatBalance(st.collect)} / ${formatBalance(st.release)} / ${st.percent ?? 0}%` : "not saved yet"}</td>
                        <td className={TD}>{formatCount(r.collects)}</td>
                        <td className={`${TD} text-amber-700`}>{formatBalance(r.collected)}</td>
                        <td className={TD}>{formatCount(r.releases)}</td>
                        <td className={`${TD} text-emerald-700`}>{formatBalance(r.released)}</td>
                        <td className={`${TD} text-slate-600`}>{r.fromHouse > 0 ? formatBalance(r.fromHouse) : "—"}</td>
                        <td className={`${TD} text-indigo-700`}>{formatBalance(r.toHouse)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>

          {/* --- spins --- */}
          <Section title="Spins in the range">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <Tile label="Spins" value={formatCount(data.spins.spins)} sub={`${formatCount(data.spins.players)} players`} />
              <Tile label="Bet" value={formatBalance(data.spins.wagered)} />
              <Tile label="Won" value={formatBalance(data.spins.won)} />
              <Tile label="RTP paid" value={pct(data.spins.rtp)} />
              <Tile label="Spins that won" value={pct(data.spins.hitRate)} />
            </div>
          </Section>

          {/* --- players --- */}
          <Section
            title="Players vs. their deposit"
            note="Deposited = every balance added to the player (staff top-ups, starting balance, bonuses). Up on deposit = balance − (deposited − removed/withdrawn). Best = the most they were ever up."
          >
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Tile
                label="Ever got above deposit"
                value={`${formatCount(data.summary.everAbove)} of ${formatCount(data.summary.players)}`}
                sub={data.summary.players > 0 ? `${((data.summary.everAbove / data.summary.players) * 100).toFixed(0)}% of players` : undefined}
                valueClass="text-emerald-700"
              />
              <Tile label="Got $50+ above" value={formatCount(data.summary.above50)} />
              <Tile label="Above deposit right now" value={formatCount(data.summary.nowAbove)} />
              <Tile
                label="Money in / out"
                value={formatBalance(data.summary.deposited)}
                sub={`out ${formatBalance(data.summary.removed)} · balances now ${formatBalance(data.summary.balances)}`}
              />
            </div>
            {data.summary.negativeBalances > 0 && (
              <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {data.summary.negativeBalances} player(s) have a balance below $0 — a spin was allowed that the balance couldn't cover.
              </p>
            )}
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    {["Player", "Deposited", "Out", "Balance", "Up on deposit now", "Best up on deposit", "Highest balance", "Spins", "Bet", "Won", "RTP", "Last spin"].map((t) => (
                      <th key={t} className={TH}>
                        {t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="bg-white">
                  {data.players.map((p) => (
                    <tr key={p.userId} className="border-t border-slate-100">
                      <td className={`${TD} font-medium text-slate-800`}>{p.username}</td>
                      <td className={TD}>{formatBalance(p.deposited)}</td>
                      <td className={`${TD} text-slate-500`}>{formatBalance(p.removed)}</td>
                      <td className={`${TD} ${p.balance < 0 ? "text-rose-600" : ""}`}>{formatBalance(p.balance)}</td>
                      <td className={`${TD} font-medium ${tone(p.nowAbove)}`}>{signed(p.nowAbove)}</td>
                      <td className={`${TD} font-medium ${p.peakAbove === null ? "text-slate-400" : tone(p.peakAbove)}`}>
                        {p.peakAbove === null ? "—" : signed(p.peakAbove)}
                      </td>
                      <td className={TD}>{formatBalance(p.peakBalance)}</td>
                      <td className={TD}>{formatCount(p.spins)}</td>
                      <td className={TD}>{formatBalance(p.bet)}</td>
                      <td className={TD}>{formatBalance(p.won)}</td>
                      <td className={TD}>{pct(p.rtp)}</td>
                      <td className={`${TD} text-slate-500`}>{p.lastSpinAt ? formatDateTime(p.lastSpinAt) : "—"}</td>
                    </tr>
                  ))}
                  {data.players.length === 0 && (
                    <tr>
                      <td colSpan={12} className="px-3 py-6 text-center text-slate-500">
                        No players yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Section>

          {/* --- phase log --- */}
          <Section title="Segment log" note="Every finished collect / release phase, newest first (up to 100).">
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    {["Ended", "Segment", "Phase", "Set to", "Pool change", "House hold pool", "Pool", "Bet", "Won", "RTP", "Took"].map((t) => (
                      <th key={t} className={TH}>
                        {t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="bg-white">
                  {data.log.map((l, i) => (
                    <tr key={i} className="border-t border-slate-100">
                      <td className={`${TD} text-slate-500`}>{formatDateTime(l.endedAt)}</td>
                      <td className={TD}>{l.stage}</td>
                      <td className={TD}>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${l.phase === "pay" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                          {l.phase === "pay" ? "released" : "collected"}
                        </span>
                        {l.endedBy === "restart" && <span className="ml-1 text-xs text-slate-400">(cut short by a settings change)</span>}
                      </td>
                      <td className={`${TD} text-slate-500`}>{formatBalance(l.amount)}</td>
                      <td className={`${TD} font-medium ${tone(l.change)}`}>{signed(l.change)}</td>
                      <td className={`${TD} text-indigo-700`}>
                        {l.toHouse > 0 ? `+${formatBalance(l.toHouse)} to it` : l.fromHouse > 0 ? `−${formatBalance(l.fromHouse)} for the release` : "—"}
                      </td>
                      <td className={`${TD} text-slate-500`}>
                        {formatBalance(l.startHold)} → {formatBalance(l.endHold)}
                      </td>
                      <td className={TD}>{l.wagered === null ? "—" : formatBalance(l.wagered)}</td>
                      <td className={TD}>{l.won === null ? "—" : formatBalance(l.won)}</td>
                      <td className={TD}>{pct(l.rtp)}</td>
                      <td className={`${TD} text-slate-500`}>{duration(l.startedAt, l.endedAt)}</td>
                    </tr>
                  ))}
                  {data.log.length === 0 && (
                    <tr>
                      <td colSpan={11} className="px-3 py-6 text-center text-slate-500">
                        {h.mode === "hold" ? "No phase has finished yet in this range." : "Game Hold is off for this vendor — turn it on (Game Hold page) to start the stages."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Section>
        </>
      )}
    </div>
  );
}
