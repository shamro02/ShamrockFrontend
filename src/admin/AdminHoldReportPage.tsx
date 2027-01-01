import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Dices, Gauge, Info, type LucideIcon, Repeat2, RefreshCw, ScrollText, TriangleAlert, Users } from "lucide-react";
import { useDashboard } from "./dashboardContext";
import { adminApi, type HoldReportData } from "./adminApi";
import { formatBalance, formatCount, formatDateTime } from "./format";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, LabelSelect, PERIODS, periodDays, Skel, type Period } from "./tableUi";

/**
 * Hold Report (the Super Admin, or an account given "hold_report.view" — only its own vendor(s)): everything from the real records for one vendor — its house hold
 * and Game Hold cycle now, every finished collect / release phase, its players' spins, and each
 * player's money in vs. their balance (who got above what they put in). backEnd routes/admin/holdReport.ts.
 */

// every number can be missing on an empty or older record: show "—" instead of failing
const num = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n);
const money = (n: number | null | undefined) => (num(n) ? formatBalance(n) : "—");
const count = (n: number | null | undefined) => (num(n) ? formatCount(n) : "—");
const pct = (n: number | null | undefined) => (num(n) ? `${n.toFixed(1)}%` : "—");
const signed = (n: number | null | undefined) => (num(n) ? `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatBalance(Math.abs(n))}` : "—");
const tone = (n: number | null | undefined) => (!num(n) || n === 0 ? "text-slate-500" : n > 0 ? "text-emerald-700" : "text-rose-600");
const below0 = (n: number | null | undefined) => num(n) && n < 0;

function duration(from: string | null, to: string): string {
  if (!from) return "—";
  const min = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

interface Stat {
  label: string;
  value: string;
  sub?: string;
  valueClass?: string;
}

/** A row of numbers in one card, split by thin lines (2 a row on phones). */
function StatStrip({ items, cols }: { items: Stat[]; cols: 4 | 5 }) {
  return (
    <div className={`grid grid-cols-2 gap-px bg-slate-200 ${cols === 5 ? "md:grid-cols-5" : "md:grid-cols-4"}`}>
      {items.map((s) => (
        <div key={s.label} className="min-w-0 bg-white px-3 py-2.5 sm:px-4 sm:py-3">
          <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">{s.label}</p>
          <p className={`mt-0.5 truncate text-lg font-extrabold leading-tight tracking-tight sm:text-xl ${s.valueClass ?? "text-slate-900"}`}>
            {s.value === "…" ? <Skel className="w-24" /> : s.value}
          </p>
          {s.sub === "…" ? (
            <p className="mt-0.5 text-xs leading-snug">
              <Skel className="w-32" />
            </p>
          ) : s.sub && (
            <p title={s.sub} className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-500">
              {s.sub}
            </p>
          )}
        </div>
      ))}
      {/* fill the last row so the lines stay even */}
      {Array.from({ length: (2 - (items.length % 2)) % 2 }, (_, i) => (
        <div key={`f${i}`} className="bg-white md:hidden" />
      ))}
    </div>
  );
}

/** A card with the dark title bar (icon, title, a count pill, extra on the right) and a one-line note. */
function Card({ icon: Icon, title, pill, right, note, children }: { icon: LucideIcon; title: string; pill?: string; right?: ReactNode; note?: string; children: ReactNode }) {
  return (
    <section className={`overflow-hidden ${CARD}`}>
      <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
            <Icon className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
          </span>
          <h2 className="truncate text-base font-bold text-white sm:text-lg">{title}</h2>
          {pill && <span className="flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10">{pill}</span>}
        </div>
        {right}
      </div>
      {note && (
        <p title={note} className="border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 sm:px-4 sm:text-[13px]">
          {note}
        </p>
      )}
      {children}
    </section>
  );
}

const TH = "[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:whitespace-nowrap [&>th]:bg-slate-100 [&>th]:px-3 [&>th]:py-2 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0] [&>th:first-child]:pl-4";
const TD = "whitespace-nowrap px-3 py-1 sm:py-1.5";
const TBODY = "[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t [&>tr>td:first-child]:pl-4";
const TABLE = "w-full border-separate border-spacing-0 text-left text-sm";
const HEAD = "text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]";
const row = (i: number, extra = "") => `transition-colors hover:bg-sky-50/60 ${extra || (i % 2 ? "bg-slate-50/80" : "bg-white")}`;

function Empty({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text?: string }) {
  return (
    <div className="flex flex-col items-center gap-1 bg-white px-3 py-8 text-center">
      <Icon className="h-9 w-9 text-sky-500" strokeWidth={1.8} />
      <p className="text-base font-bold text-slate-900">{title}</p>
      {text && <p className="text-sm text-slate-500">{text}</p>}
    </div>
  );
}

export function AdminHoldReportPage() {
  const { isAdmin, isVendor } = useDashboard();
  const [vendor, setVendor] = useState<string | null>(null);
  const [range, setRange] = useState<Period>("today");
  const [data, setData] = useState<HoldReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    adminApi
      .getHoldReport(vendor, "all", periodDays(range))
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((err) => setError(err?.response?.status === 404 && err.response.data?.error ? err.response.data.error : "Couldn't load the report."))
      .finally(() => setLoading(false));
  }, [vendor, range]);
  useEffect(load, [load]);

  const h = data?.hold;
  const c = h?.current;
  const vendorOptions = (data?.vendors ?? []).map((v) => ({ id: v.vendorKey, label: v.vendor }));
  const selected = data?.vendorKey ?? vendor ?? "";
  const rangeLabel = PERIODS.find((r) => r.id === range)?.label ?? "";

  return (
    <div className="space-y-2 sm:space-y-3">
      {/* Filters */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6 xl:flex xl:items-stretch">
        {/* a vendor only ever sees its own report: nothing to choose */}
        {!isVendor && (
          <LabelSelect
            label="Vendor"
            value={selected}
            options={vendorOptions.length ? vendorOptions : [{ id: "", label: "…" }]}
            onChange={setVendor}
            disabled={!vendorOptions.length}
            className="col-span-2 md:col-span-2 xl:w-[260px] xl:flex-none"
          />
        )}
        <div role="tablist" aria-label="Range" className="col-span-2 flex h-10 items-center gap-1 rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm md:col-span-3 xl:flex-none">
          {PERIODS.map((r) => (
            <button
              key={r.id}
              type="button"
              role="tab"
              aria-selected={range === r.id}
              onClick={() => setRange(r.id)}
              className={`h-full flex-1 whitespace-nowrap rounded-md px-3 text-sm font-medium transition xl:flex-none 2xl:px-4 ${
                range === r.id ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={load} disabled={loading} className={`col-span-2 flex items-center justify-center gap-2 px-4 font-medium disabled:opacity-60 md:col-span-1 xl:flex-none ${CONTROL}`}>
          <RefreshCw size={16} className={`text-slate-600 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
        <p className="col-span-2 flex items-center gap-2 text-xs text-slate-600 md:col-span-6 xl:ml-auto xl:min-w-0 sm:text-[13px]">
          <Info size={16} className="flex-shrink-0 text-sky-600" />
          <span className="xl:truncate" title="The range applies to the stages and spins. Player money is all time.">The range applies to the stages and spins. Player money is all time.</span>
        </p>
      </div>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {/* first load: the same cards, with grey bars where the numbers will be */}
      {!data && !error && (
        <>
          {(
            [
              [Gauge, "Game Hold now", undefined, ["Benchmark pool", "House hold pool", "Can still pay (normal)", "Mode", "Now"]],
              [Repeat2, "Held and released", rangeLabel, ["Collected from players", "Released to players", "To house hold pool", "House kept", "Full cycles (1→4)"]],
              [Dices, "Spins in the range", rangeLabel, ["Spins", "Bet", "Won", "RTP paid", "Spins that won"]],
            ] as const
          ).map(([icon, title, pill, labels]) => (
            <Card key={title} icon={icon} title={title} pill={pill}>
              <StatStrip cols={5} items={labels.map((label) => ({ label, value: "…", sub: "…" }))} />
            </Card>
          ))}
        </>
      )}

      {data && h && (
        <>
          {/* --- the hold now --- */}
          <Card
            icon={Gauge}
            title="Game Hold now"
            right={
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${
                  h.mode === "hold" ? "bg-emerald-400/15 text-emerald-300 ring-emerald-300/30" : "bg-white/10 text-slate-200 ring-white/10"
                }`}
              >
                {h.mode === "hold" ? "Game Hold on" : "Normal mode"}
              </span>
            }
          >
            <StatStrip
              cols={5}
              items={[
                { label: "Benchmark pool", value: money(h.hold), valueClass: below0(h.hold) ? "text-rose-600" : undefined, sub: "in play: bets − wins − house hold pool" },
                {
                  label: "House hold pool",
                  value: money(h.housePool),
                  valueClass: below0(h.housePool) ? "text-rose-600" : "text-indigo-700",
                  sub: below0(h.housePool) ? "below 0: paid out in advance, comes back from the segments' %" : "kept by the house (each segment's %)",
                },
                {
                  label: "Can still pay (normal)",
                  value: money(h.payable),
                  valueClass: below0(h.payable) ? "text-rose-600" : undefined,
                  sub:
                    h.mode === "hold"
                      ? below0(h.payable)
                        ? "not used in Game Hold — but below $0, Normal mode would pay nothing until it's back up"
                        : "not used in Game Hold mode"
                      : "what normal play can still pay",
                },
                {
                  label: "Mode",
                  value: h.mode === "hold" ? "Game Hold" : "Normal",
                  sub: h.mode === "hold" && num(h.rtpMin) ? `this stage: collect ~${h.rtpMin}% · release ~${h.rtpMax ?? "—"}%` : "games play their own RTP",
                },
                {
                  label: "Now",
                  value: c ? `Segment ${c.stage} · ${c.phase === "pay" ? "releasing" : "collecting"}` : "—",
                  sub: c ? `${money(c.done)} of ${money(c.amount)} · RTP ~${num(c.targetRtp) ? Math.round(c.targetRtp) : "—"}%` : isAdmin ? "turn Game Hold on to start the segments" : "Game Hold is off",
                  valueClass: c?.phase === "pay" ? "text-emerald-700" : c ? "text-amber-700" : "text-slate-400",
                },
              ]}
            />
            {c && (
              <div className="border-t border-slate-200 bg-white px-3 py-2 sm:px-4">
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full ${c.phase === "pay" ? "bg-emerald-500" : "bg-amber-500"}`}
                    style={{ width: `${num(c.done) && num(c.amount) ? Math.min(100, (c.done / Math.max(c.amount, 0.01)) * 100) : 0}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-slate-600">
                  This phase: started {c.startedAt ? formatDateTime(c.startedAt) : "—"} at a hold of {money(c.startHold)}
                  {num(c.wagered) && num(c.won) && c.wagered > 0 ? ` · bet ${money(c.wagered)}, won ${money(c.won)} (RTP ${((c.won / c.wagered) * 100).toFixed(1)}%)` : ""}
                </p>
              </div>
            )}
          </Card>

          {/* --- collected / released --- */}
          <Card icon={Repeat2} title="Held and released" pill={rangeLabel} note="Finished phases only, in the selected range. The phase running now isn't counted until it ends.">
            <StatStrip
              cols={5}
              items={[
                { label: "Collected from players", value: money(data.totals.collected), valueClass: "text-amber-700" },
                { label: "Released to players", value: money(data.totals.released), valueClass: "text-emerald-700" },
                {
                  label: "To house hold pool",
                  value: money(data.totals.toHouse),
                  valueClass: "text-indigo-700",
                  sub: num(data.totals.fromHouse) && data.totals.fromHouse > 0 ? `${money(data.totals.fromHouse)} taken back for bigger releases` : "each segment's % after its release",
                },
                { label: "House kept", value: signed(data.totals.kept), valueClass: tone(data.totals.kept), sub: "to house pool − taken back" },
                { label: "Full cycles (1→4)", value: count(data.totals.cyclesDone), sub: `${count(data.totals.phases)} phases finished` },
              ]}
            />
            <div className="max-h-[360px] overflow-auto border-t border-slate-200">
              <table className={`${TABLE} min-w-[900px]`}>
                <thead className={HEAD}>
                  <tr className={TH}>
                    {["Segment", "Set to (collect / release / %)", "Collects done", "Collected", "Releases done", "Released", "From house pool", "To house pool"].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className={TBODY}>
                  {data.perStage.map((r, i) => {
                    const st = h.stages?.[r.stage - 1];
                    const now = c?.stage === r.stage;
                    return (
                      <tr key={r.stage} className={row(i, now ? "bg-amber-50" : "")}>
                        <td className={`${TD} font-semibold text-slate-900`}>
                          {r.stage}
                          {now && <span className="ml-1.5 rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">now</span>}
                        </td>
                        <td className={`${TD} tabular-nums text-slate-600`}>{st ? `${money(st.collect)} / ${money(st.release)} / ${st.percent ?? 0}%` : "not saved yet"}</td>
                        <td className={`${TD} tabular-nums text-slate-800`}>{count(r.collects)}</td>
                        <td className={`${TD} font-semibold tabular-nums text-amber-700`}>{money(r.collected)}</td>
                        <td className={`${TD} tabular-nums text-slate-800`}>{count(r.releases)}</td>
                        <td className={`${TD} font-semibold tabular-nums text-emerald-700`}>{money(r.released)}</td>
                        <td className={`${TD} tabular-nums text-slate-600`}>{num(r.fromHouse) && r.fromHouse > 0 ? money(r.fromHouse) : "—"}</td>
                        <td className={`${TD} tabular-nums text-indigo-700`}>{money(r.toHouse)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {data.perStage.length === 0 && <Empty icon={Repeat2} title="No segments yet" text={isAdmin ? "Save the Game Hold stages to see them here." : undefined} />}
            </div>
          </Card>

          {/* --- spins --- */}
          <Card icon={Dices} title="Spins in the range" pill={rangeLabel}>
            <StatStrip
              cols={5}
              items={[
                { label: "Spins", value: count(data.spins.spins), sub: `${count(data.spins.players)} ${data.spins.players === 1 ? "player" : "players"}` },
                { label: "Bet", value: money(data.spins.wagered) },
                { label: "Won", value: money(data.spins.won) },
                { label: "RTP paid", value: pct(data.spins.rtp) },
                { label: "Spins that won", value: pct(data.spins.hitRate) },
              ]}
            />
          </Card>

          {/* --- players --- */}
          <Card
            icon={Users}
            title="Players vs. their deposit"
            pill={`${count(data.players.length)} ${data.players.length === 1 ? "player" : "players"} · all time`}
            note="Deposited = every balance added to the player (staff top-ups, starting balance, bonuses). Up on deposit = balance − (deposited − removed/withdrawn). Best = the most they were ever up."
          >
            <StatStrip
              cols={4}
              items={[
                {
                  label: "Ever got above deposit",
                  value: `${count(data.summary.everAbove)} of ${count(data.summary.players)}`,
                  sub: num(data.summary.players) && data.summary.players > 0 ? `${((data.summary.everAbove / data.summary.players) * 100).toFixed(0)}% of players` : undefined,
                  valueClass: "text-emerald-700",
                },
                { label: "Got $50+ above", value: count(data.summary.above50) },
                { label: "Above deposit right now", value: count(data.summary.nowAbove) },
                { label: "Money in / out", value: money(data.summary.deposited), sub: `out ${money(data.summary.removed)} · balances now ${money(data.summary.balances)}` },
              ]}
            />
            {num(data.summary.negativeBalances) && data.summary.negativeBalances > 0 && (
              <p className="flex items-center gap-2 border-t border-rose-100 bg-rose-50 px-3 py-2 text-xs text-rose-700 sm:px-4">
                <TriangleAlert size={15} className="flex-shrink-0" />
                {data.summary.negativeBalances} player(s) have a balance below $0 — a spin was allowed that the balance couldn't cover.
              </p>
            )}
            <div className="max-h-[480px] overflow-auto border-t border-slate-200">
              <table className={`${TABLE} min-w-[1150px]`}>
                <thead className={HEAD}>
                  <tr className={TH}>
                    {["Player", "Deposited", "Out", "Balance", "Up on deposit now", "Best up on deposit", "Highest balance", "Spins", "Bet", "Won", "RTP", "Last spin"].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className={TBODY}>
                  {data.players.map((p, i) => (
                    <tr key={p.userId} className={row(i)}>
                      <td className={`${TD} font-semibold text-slate-900`}>{p.username}</td>
                      <td className={`${TD} tabular-nums text-slate-800`}>{money(p.deposited)}</td>
                      <td className={`${TD} tabular-nums text-slate-500`}>{money(p.removed)}</td>
                      <td className={`${TD} font-semibold tabular-nums ${below0(p.balance) ? "text-rose-600" : "text-slate-800"}`}>{money(p.balance)}</td>
                      <td className={`${TD} font-semibold tabular-nums ${tone(p.nowAbove)}`}>{signed(p.nowAbove)}</td>
                      <td className={`${TD} font-semibold tabular-nums ${p.peakAbove === null ? "text-slate-400" : tone(p.peakAbove)}`}>{signed(p.peakAbove)}</td>
                      <td className={`${TD} tabular-nums text-slate-800`}>{money(p.peakBalance)}</td>
                      <td className={`${TD} tabular-nums text-slate-800`}>{count(p.spins)}</td>
                      <td className={`${TD} tabular-nums text-slate-800`}>{money(p.bet)}</td>
                      <td className={`${TD} tabular-nums text-slate-800`}>{money(p.won)}</td>
                      <td className={`${TD} tabular-nums text-slate-800`}>{pct(p.rtp)}</td>
                      <td className={`${TD} tabular-nums text-slate-500`}>{p.lastSpinAt ? formatDateTime(p.lastSpinAt) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.players.length === 0 && <Empty icon={Users} title="No players yet" text="Players under this vendor appear here." />}
            </div>
          </Card>

          {/* --- phase log --- */}
          <Card icon={ScrollText} title="Segment log" pill={`${count(data.log.length)} ${data.log.length === 1 ? "phase" : "phases"}`} note="Every finished collect / release phase, newest first (up to 100).">
            <div className="max-h-[480px] overflow-auto">
              <table className={`${TABLE} min-w-[1100px]`}>
                <thead className={HEAD}>
                  <tr className={TH}>
                    {["Ended", "Segment", "Phase", "Set to", "Pool change", "House hold pool", "Pool", "Bet", "Won", "RTP", "Took"].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className={TBODY}>
                  {data.log.map((l, i) => (
                    <tr key={i} className={row(i)}>
                      <td className={`${TD} tabular-nums text-slate-600`}>{formatDateTime(l.endedAt)}</td>
                      <td className={`${TD} font-semibold text-slate-900`}>{l.stage}</td>
                      <td className={TD}>
                        <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${l.phase === "pay" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                          {l.phase === "pay" ? "released" : "collected"}
                        </span>
                        {l.endedBy === "restart" && <span className="ml-1 text-xs text-slate-400">(cut short by a settings change)</span>}
                      </td>
                      <td className={`${TD} tabular-nums text-slate-600`}>{money(l.amount)}</td>
                      <td className={`${TD} font-semibold tabular-nums ${tone(l.change)}`}>{signed(l.change)}</td>
                      <td className={`${TD} tabular-nums text-indigo-700`}>
                        {num(l.toHouse) && l.toHouse > 0 ? `+${money(l.toHouse)} to it` : num(l.fromHouse) && l.fromHouse > 0 ? `−${money(l.fromHouse)} for the release` : "—"}
                      </td>
                      <td className={`${TD} tabular-nums text-slate-600`}>
                        {money(l.startHold)} → {money(l.endHold)}
                      </td>
                      <td className={`${TD} tabular-nums text-slate-800`}>{money(l.wagered)}</td>
                      <td className={`${TD} tabular-nums text-slate-800`}>{money(l.won)}</td>
                      <td className={`${TD} tabular-nums text-slate-800`}>{pct(l.rtp)}</td>
                      <td className={`${TD} text-slate-600`}>{duration(l.startedAt, l.endedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.log.length === 0 &&
                (h.mode === "hold" ? (
                  <Empty icon={ScrollText} title="No phase has finished yet" text="Finished collect / release phases in this range appear here." />
                ) : (
                  <Empty icon={ScrollText} title="Game Hold is off for this vendor" text={isAdmin ? "Turn it on (Game Hold page) to start the stages." : undefined} />
                ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
