import { useEffect, useMemo, useRef, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Coins, Download, Hash, Percent, RotateCcw, TrendingUp, Wallet } from "lucide-react";
import { adminApi, EarningsResponse, EarningsRange } from "./adminApi";
import { formatBalance, formatCount } from "./format";
import { useLiveRefresh } from "./liveEvents";
import { slotGames } from "../games/registry";
import { CARD, CONTROL, DateRangePicker, GRAY_HEAD, GRAY_ICON, KpiCard, LabelSelect, shortDay, useFitHeight } from "./tableUi";

/**
 * Earnings: wagered, paid out and net over time — for a preset period or a custom date range,
 * all games or one. The chart always shows the whole period (empty hours / days count as 0).
 */

const RANGES: { value: EarningsRange; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
];

type ChartKind = "line" | "area" | "bar";
const CHART_KINDS: { id: ChartKind; label: string }[] = [
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
  { id: "bar", label: "Bars" },
];

/** Series colours (also the legend). */
const SERIES = [
  { key: "wagered", name: "Wagered", color: "#3b82f6" },
  { key: "totalWin", name: "Paid out", color: "#f59e0b" },
  { key: "net", name: "Net", color: "#10b981" },
] as const;

type Point = { at: number; label: string; wagered: number; totalWin: number; net: number; spinCount: number };

/** The start of the hour / day / month `t` falls in (local time). */
function floorTo(t: Date, unit: "hour" | "day" | "month"): number {
  if (unit === "hour") return new Date(t.getFullYear(), t.getMonth(), t.getDate(), t.getHours()).getTime();
  if (unit === "day") return new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
  return new Date(t.getFullYear(), t.getMonth(), 1).getTime();
}
function nextOf(t: number, unit: "hour" | "day" | "month"): number {
  const d = new Date(t);
  if (unit === "hour") return new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime();
  if (unit === "day") return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  return new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
}
const labelOf = (t: number, unit: "hour" | "day" | "month") =>
  new Date(t).toLocaleString(
    undefined,
    unit === "hour" ? { hour: "numeric", minute: "2-digit" } : unit === "day" ? { month: "short", day: "numeric" } : { month: "short", year: "2-digit" }
  );

/** Every hour / day / month of the period, with the server's figures where there were spins. */
function fillSeries(data: EarningsResponse | null, range: EarningsRange): { points: Point[]; unit: "hour" | "day" | "month" } {
  const unit = data?.bucketUnit ?? (range === "today" ? "hour" : range === "year" ? "month" : "day");
  if (!data) return { points: [], unit };
  const byBucket = new Map<number, Omit<Point, "at" | "label">>();
  for (const p of data.series) {
    const k = floorTo(new Date(p.bucket), unit);
    const cur = byBucket.get(k) ?? { wagered: 0, totalWin: 0, net: 0, spinCount: 0 };
    byBucket.set(k, { wagered: cur.wagered + p.wagered, totalWin: cur.totalWin + p.totalWin, net: cur.net + p.net, spinCount: cur.spinCount + p.spinCount });
  }
  const now = new Date();
  // the whole period: today = midnight → 11 PM; presets = start → now; custom = its days
  const start = data.start ? new Date(data.start) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end =
    range === "today" && !data.from ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) : data.end ? new Date(data.end) : now;
  const points: Point[] = [];
  for (let t = floorTo(start, unit); t < end.getTime() && points.length < 400; t = nextOf(t, unit)) {
    const v = byBucket.get(t) ?? { wagered: 0, totalWin: 0, net: 0, spinCount: 0 };
    points.push({ at: t, label: labelOf(t, unit), ...v });
  }
  return { points, unit };
}

const money = (n: number) => formatBalance(n);
const axisMoney = (n: number) =>
  Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : Math.abs(n) >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(2)}`;

export function AdminEarningsPage() {
  const [range, setRange] = useState<EarningsRange>("today");
  const [custom, setCustom] = useState<{ from: string; to: string } | null>(null);
  const [gameId, setGameId] = useState<string>("");
  const [kind, setKind] = useState<ChartKind>("line");
  const [data, setData] = useState<EarningsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchData = () => adminApi.getEarnings(range, gameId || undefined, custom ?? undefined);
  useEffect(() => {
    let live = true;
    setError(null);
    fetchData()
      .then((d) => live && setData(d))
      .catch(() => live && setError("Couldn't load the earnings."));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, gameId, custom]);
  // live: the figures refresh as players spin
  useLiveRefresh(
    () => {
      fetchData().then(setData).catch(() => {});
    },
    { types: ["spin"], delayMs: 1500 }
  );

  const { points } = useMemo(() => fillSeries(data, range), [data, range]);
  const hasActivity = points.some((p) => p.spinCount > 0);
  const periodLabel = custom ? `${shortDay(custom.from)} – ${shortDay(custom.to)}` : RANGES.find((r) => r.value === range)!.label;
  const gameOptions = useMemo(() => [{ id: "", label: "All games" }, ...slotGames.map((g) => ({ id: g.slug, label: g.name }))], []);
  const s = data?.summary;

  const reset = () => {
    setRange("today");
    setCustom(null);
    setGameId("");
  };

  const exportCsv = () => {
    if (!data) return;
    const head = ["Time", "Wagered", "Paid out", "Net", "Spins"];
    const lines = points.map((p) => [`"${new Date(p.at).toLocaleString()}"`, p.wagered.toFixed(2), p.totalWin.toFixed(2), p.net.toFixed(2), p.spinCount].join(","));
    const total = ["Total", data.summary.wagered.toFixed(2), data.summary.paidOut.toFixed(2), data.summary.net.toFixed(2), data.summary.spinCount].join(",");
    const blob = new Blob([[head.join(","), ...lines, total].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `earnings-${gameId || "all-games"}-${custom ? `${custom.from}_to_${custom.to}` : range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // the chart card fills the rest of the screen
  const chartBox = useRef<HTMLDivElement>(null);
  const chartH = useFitHeight(chartBox);

  // only a few time labels fit; always the first and the last
  const tickEvery = Math.max(1, Math.ceil(points.length / 12));
  const lastIdx = points.length - 1;
  // when the last point is off the step, drop the step tick just before it so the two labels don't collide
  const lastStep = lastIdx - (lastIdx % tickEvery);
  const ticks = points
    .filter((_, i) => i === lastIdx || (i % tickEvery === 0 && (i !== lastStep || i === 0)))
    .map((p) => p.label);
  const yMax = Math.max(1, ...points.map((p) => Math.max(p.wagered, p.totalWin, p.net)));

  const common = {
    data: points,
    margin: { top: 8, right: 30, bottom: 0, left: 4 },
  };
  const axes = (
    <>
      <CartesianGrid stroke="#e2e8f0" strokeDasharray="4 4" vertical={false} />
      <XAxis dataKey="label" ticks={ticks} interval={0} stroke="#94a3b8" tick={{ fill: "#475569", fontSize: 12 }} tickLine={{ stroke: "#94a3b8" }} />
      <YAxis
        stroke="#94a3b8"
        tick={{ fill: "#475569", fontSize: 12 }}
        tickFormatter={axisMoney}
        width={64}
        domain={hasActivity ? [(min: number) => Math.min(0, min), "auto"] : [0, yMax]}
        allowDecimals
      />
      {hasActivity && (
        <Tooltip
          formatter={(v, name) => [money(Number(v ?? 0)), String(name)]}
          contentStyle={{ background: "#0f172a", border: "none", borderRadius: 8, color: "#fff", fontSize: 12 }}
          labelStyle={{ color: "#cbd5e1", marginBottom: 4 }}
          itemStyle={{ color: "#fff" }}
          cursor={{ stroke: "#94a3b8", strokeDasharray: "3 3", fill: "rgba(148,163,184,0.12)" }}
        />
      )}
    </>
  );

  return (
    <div className="space-y-2 sm:space-y-3">
      {/* Filters: one row on desktop */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6 xl:flex xl:items-stretch">
        <LabelSelect label="Game" labelShown="never" value={gameId} options={gameOptions} onChange={setGameId} className="col-span-2 md:col-span-2 xl:w-[220px] xl:flex-none" />
        <div
          role="tablist"
          aria-label="Period"
          className="col-span-2 flex h-10 items-center gap-1 rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm md:col-span-4 xl:flex-none"
        >
          {RANGES.map((r) => {
            const on = !custom && range === r.value;
            return (
              <button
                key={r.value}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => {
                  setCustom(null);
                  setRange(r.value);
                }}
                className={`h-full flex-1 whitespace-nowrap rounded-md px-3 text-sm font-medium transition xl:flex-none 2xl:px-4 ${
                  on ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {r.label}
              </button>
            );
          })}
        </div>
        <span className="hidden w-px self-stretch bg-slate-300 xl:block" aria-hidden />
        <DateRangePicker
          value={custom}
          onApply={setCustom}
          onClear={() => setCustom(null)}
          placeholder="Custom range"
          className="col-span-2 md:col-span-2 xl:w-[230px] xl:flex-none"
        />
        <button type="button" onClick={reset} className={`flex items-center justify-center gap-2 px-3 font-medium md:col-span-2 xl:ml-auto xl:flex-none xl:px-4 ${CONTROL}`}>
          <RotateCcw size={16} className="text-slate-600" />
          Reset
        </button>
        <button
          type="button"
          onClick={exportCsv}
          disabled={!data}
          className={`flex items-center justify-center gap-2 px-3 font-semibold text-sky-700 disabled:opacity-50 md:col-span-2 xl:flex-none xl:px-4 ${CONTROL}`}
        >
          <Download size={16} />
          Export
        </button>
      </div>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {/* Totals — the Overview's compact cards */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-6">
        <KpiCard icon={Coins} label="Wagered" value={s ? money(s.wagered) : "…"} accent="indigo" />
        <KpiCard icon={TrendingUp} label="Paid out" value={s ? money(s.paidOut) : "…"} accent="amber" />
        <KpiCard icon={Wallet} label="Net" value={s ? money(s.net) : "…"} accent={s && s.net < 0 ? "rose" : "emerald"} />
        <KpiCard icon={Percent} label="Hold %" value={s ? `${s.holdPercent.toFixed(1)}%` : "…"} accent="violet" />
        <KpiCard icon={Hash} label="Spin count" value={s ? formatCount(s.spinCount) : "…"} accent="sky" />
        <KpiCard icon={Percent} label="Actual RTP" value={s ? `${s.rtpActual.toFixed(1)}%` : "…"} accent="amber" />
      </div>

      {/* Chart */}
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5 sm:h-[60px] sm:flex-nowrap sm:px-4 sm:py-0 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg sm:h-9 sm:w-9 ${GRAY_ICON}`}>
              <BarChart3 className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Earnings over time</h2>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex items-center gap-3 text-sm text-slate-200">
              {SERIES.map((x) => (
                <span key={x.key} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: x.color }} />
                  {x.name}
                </span>
              ))}
            </div>
            <span className="hidden h-6 w-px bg-white/15 sm:block" aria-hidden />
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-sky-300 ring-1 ring-white/10">{periodLabel}</span>
            <LabelSelect
              label="Chart"
              labelShown="never"
              value={kind}
              options={CHART_KINDS}
              onChange={setKind}
              className="w-[104px] [&>button]:h-8 [&>button]:border-white/15 [&>button]:bg-white/10 [&>button]:text-white [&>button_span]:text-white [&>button_svg]:text-slate-300"
            />
          </div>
        </div>

        <div ref={chartBox} className="relative bg-white px-2 pb-2 pt-4 sm:px-4" style={{ height: chartH ?? 360 }}>
          <ResponsiveContainer width="100%" height="100%">
            {kind === "bar" ? (
              <BarChart {...common} barGap={2}>
                {axes}
                {SERIES.map((x) => (
                  <Bar key={x.key} dataKey={x.key} name={x.name} fill={x.color} radius={[3, 3, 0, 0]} maxBarSize={18} />
                ))}
              </BarChart>
            ) : kind === "area" ? (
              <AreaChart {...common}>
                {axes}
                {SERIES.map((x) => (
                  <Area key={x.key} type="monotone" dataKey={x.key} name={x.name} stroke={x.color} fill={x.color} fillOpacity={0.12} strokeWidth={2} dot={false} />
                ))}
              </AreaChart>
            ) : (
              <LineChart {...common}>
                {axes}
                {SERIES.map((x) => (
                  <Line key={x.key} type="monotone" dataKey={x.key} name={x.name} stroke={x.color} strokeWidth={2.2} dot={false} activeDot={{ r: 4 }} />
                ))}
              </LineChart>
            )}
          </ResponsiveContainer>

          {/* nothing in this period: say so over the empty axes */}
          {data && !hasActivity && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                <BarChart3 className="h-7 w-7" />
              </span>
              <p className="mt-1 text-lg font-bold text-slate-900">No earnings activity for this period</p>
              <p className="text-sm text-slate-500">Try a different date range or game.</p>
            </div>
          )}
          {/* loading: grey bars where the chart will draw (white over the empty axes) */}
          {!data && !error && (
            <div aria-hidden className="absolute inset-0 flex items-end gap-1.5 bg-white px-4 pb-8 pt-6 sm:gap-3 sm:px-8">
              {[55, 72, 40, 88, 63, 78, 48, 92, 58, 70, 45, 82].map((h, i) => (
                <div key={i} className={`flex-1 animate-pulse rounded-t-md bg-slate-200/90 ${i > 6 ? "hidden sm:block" : ""}`} style={{ height: `${h}%` }} />
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
