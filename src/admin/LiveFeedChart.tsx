import { useEffect, useRef, useState } from "react";
import { LoadingCover } from "./LoadingCover";
import { useAuth } from "../context/AuthContext";
import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { adminApi, type FeedBalanceLine, type FeedLinePoint } from "./adminApi";
import { formatBalance } from "./format";
import { useLiveEvent } from "./liveEvents";
import { playableGames } from "../games/registry";

/**
 * Live Feed → line chart of the balance going up and down at EVERY spin (like a price chart):
 *  - one player searched: their real "Balance after" each spin;
 *  - otherwise: all players' combined result (wins − bets) from 0 at the start of the period.
 * The highest and lowest points are marked. Each spin is one evenly spaced point (so quick spins
 * are all visible); hovering a point shows its time, balance, change, bet and win. Follows the
 * page's filters; with no end date new spins are added live. Data: backEnd feedCandlesController.ts
 * (getFeedBalanceLine).
 */

type Range = "today" | "week" | "month" | "year";
const RANGES: { id: Range; label: string; days: number }[] = [
  { id: "today", label: "Today", days: 0 },
  { id: "week", label: "Week", days: 7 },
  { id: "month", label: "Month", days: 30 },
  { id: "year", label: "Year", days: 365 },
];
const REFRESH_MS = 60_000;
const LINE = "#4f46e5";
const UP = "#10b981";
const DOWN = "#ef4444";

/** The period's first moment: today's local midnight, or that many days back (at local midnight). */
function rangeStart(days: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (days > 0) d.setDate(d.getDate() - (days - 1));
  return d.toISOString();
}
const dayStart = (d?: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : undefined);
const dayEnd = (d?: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : undefined);

const gameName = (slug: string) => (slug === "tiger-strike" ? "Tiger Strike" : (playableGames.find((g) => g.slug === slug)?.name ?? slug));
const fmtTime = (at: number, withDate: boolean) =>
  new Date(at * 1000).toLocaleString(undefined, {
    ...(withDate ? { month: "short", day: "numeric" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatBalance(Math.abs(n))}`;

/** The chart puts each spin at position 1, 2, 3… (evenly spaced); the real times are kept beside. */
const pos = (i: number) => (i + 1) as UTCTimestamp;

export function LiveFeedChart({
  gameId,
  username,
  vendorId = "all",
  from,
  to,
}: {
  gameId: string;
  username: string;
  /** Super Admin: a Vendor's id, "none" or "all". */
  vendorId?: string;
  from: string;
  to: string;
}) {
  const [range, setRange] = useState<Range>("today");
  const [data, setData] = useState<FeedBalanceLine | null>(null);
  const [error, setError] = useState<string | null>(null);
  // a new filter / period being loaded (not the quiet refresh every minute)
  const [loading, setLoading] = useState(true);
  const [hover, setHover] = useState<FeedLinePoint | null>(null);
  const custom = Boolean(from || to);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const lineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const zeroRef = useRef<IPriceLine | null>(null);
  /** The points on the chart — live spins are added at the end. */
  const pointsRef = useRef<FeedLinePoint[]>([]);
  const dataRef = useRef<FeedBalanceLine | null>(null);
  dataRef.current = data;
  const filterRef = useRef({ gameId, username, vendorId, to });
  filterRef.current = { gameId, username, vendorId, to };
  const { user } = useAuth();
  const meRef = useRef(user);
  meRef.current = user;
  /** Spans more than a day: times show the date too. */
  const longRef = useRef(false);

  // The chart itself, once.
  useEffect(() => {
    if (!boxRef.current) return;
    const timeAt = (t: Time) => pointsRef.current[(t as number) - 1]?.at;
    const chart = createChart(boxRef.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "#ffffff" }, textColor: "#475569", fontSize: 12 },
      grid: { vertLines: { visible: false }, horzLines: { color: "#f1f5f9" } },
      crosshair: { mode: CrosshairMode.Magnet },
      rightPriceScale: { borderColor: "#e2e8f0", scaleMargins: { top: 0.12, bottom: 0.12 } },
      timeScale: {
        borderColor: "#e2e8f0",
        rightOffset: 3,
        tickMarkFormatter: (t: Time) => {
          const at = timeAt(t);
          return at ? fmtTime(at, longRef.current).replace(/:\d\d(\s|$)/, "$1") : "";
        },
      },
      localization: {
        priceFormatter: (p: number) => formatBalance(p),
        timeFormatter: (t: Time) => {
          const at = timeAt(t);
          return at ? fmtTime(at, true) : "";
        },
      },
    });
    const line = chart.addLineSeries({
      color: LINE,
      lineWidth: 2,
      pointMarkersVisible: false,
      crosshairMarkerRadius: 5,
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
    });
    chart.subscribeCrosshairMove((param) => {
      setHover(param.time ? (pointsRef.current[(param.time as number) - 1] ?? null) : null);
    });
    chartRef.current = chart;
    lineRef.current = line;
    return () => {
      chart.remove();
      chartRef.current = null;
      lineRef.current = null;
      zeroRef.current = null;
    };
  }, []);

  /** Draws all points, marks the highest and lowest, and (for all players) the 0 line. */
  const draw = (d: FeedBalanceLine, fit: boolean) => {
    const line = lineRef.current;
    if (!line) return;
    const pts = pointsRef.current;
    longRef.current = pts.length > 1 && pts[pts.length - 1].at - pts[0].at > 86_400;
    line.setData(pts.map((p, i) => ({ time: pos(i), value: p.value })));
    // Few points: show each one as a dot too.
    line.applyOptions({ pointMarkersVisible: pts.length <= 120 });
    let hi = -1;
    let lo = -1;
    pts.forEach((p, i) => {
      if (hi < 0 || p.value > pts[hi].value) hi = i;
      if (lo < 0 || p.value < pts[lo].value) lo = i;
    });
    const markers: SeriesMarker<Time>[] = [];
    if (hi >= 0 && pts.length > 1) {
      markers.push({ time: pos(hi), position: "aboveBar", color: UP, shape: "arrowDown", text: `Highest ${formatBalance(pts[hi].value)}` });
      if (lo !== hi)
        markers.push({ time: pos(lo), position: "belowBar", color: DOWN, shape: "arrowUp", text: `Lowest ${formatBalance(pts[lo].value)}` });
      markers.sort((a, b) => (a.time as number) - (b.time as number));
    }
    line.setMarkers(markers);
    if (zeroRef.current) {
      line.removePriceLine(zeroRef.current);
      zeroRef.current = null;
    }
    if (d.mode === "players") {
      zeroRef.current = line.createPriceLine({
        price: 0,
        color: "#94a3b8",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: false,
        title: "start",
      });
    }
    if (fit) chartRef.current?.timeScale().fitContent();
  };

  // Data: on every filter / period change, and again every minute.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const load = (fit: boolean) =>
      adminApi
        .feedBalanceLine({
          gameId: gameId !== "all" ? gameId : undefined,
          username: username.trim() || undefined,
          vendorId: vendorId !== "all" ? vendorId : undefined,
          from: custom ? dayStart(from) : rangeStart(RANGES.find((r) => r.id === range)!.days),
          to: custom ? dayEnd(to) : undefined,
        })
        .then((d) => {
          if (cancelled) return;
          pointsRef.current = d.points;
          setData(d);
          draw(d, fit);
          setError(null);
        })
        .catch(() => !cancelled && setError("Couldn't load the chart."))
        .finally(() => !cancelled && setLoading(false));
    const handle = window.setTimeout(() => void load(true), username ? 300 : 0);
    const timer = window.setInterval(() => void load(false), REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, custom, gameId, username, vendorId, from, to]);

  // Live: every spin / jackpot that matches adds its point at the end. Tiger Strike visits come in with the
  // minute refresh (their live events carry running totals, not single plays).
  useLiveEvent((event) => {
    if (event.type !== "spin") return;
    const p = event.data;
    const f = filterRef.current;
    const d = dataRef.current;
    if (!d || f.to) return; // a chart that ends in the past doesn't move
    const kind = p.kind ?? "spin";
    if (kind === "tiger-strike") return;
    if (f.gameId !== "all" && p.gameId !== f.gameId) return;
    // a Vendor's chart: its own players only (the server already sends only those — a second guard)
    if (meRef.current?.role === "vendor" && p.vendorId !== undefined && p.vendorId !== meRef.current.id) return;
    if (f.vendorId !== "all" && (p.vendorId ?? null) !== (f.vendorId === "none" ? null : f.vendorId)) return;
    if (d.mode === "player") {
      if (p.userId !== d.player?.id) return;
    } else if (
      f.username.trim() &&
      !p.username.toLowerCase().includes(f.username.trim().toLowerCase()) &&
      !(p.fullName ?? "").toLowerCase().includes(f.username.trim().toLowerCase())
    ) {
      return;
    }
    const pts = pointsRef.current;
    const lastValue = pts.length ? pts[pts.length - 1].value : 0;
    const bet = kind === "jackpot" ? 0 : p.bet;
    const change = Math.round((p.winAmount - bet) * 100) / 100;
    const value = d.mode === "player" && kind === "spin" && p.balanceAfter !== null ? p.balanceAfter : Math.round((lastValue + change) * 100) / 100;
    pts.push({ at: Math.floor(new Date(p.createdAt).getTime() / 1000), value, change, bet, won: p.winAmount, gameId: p.gameId });
    const next: FeedBalanceLine = {
      ...d,
      points: pts,
      totals: {
        bet: Math.round((d.totals.bet + bet) * 100) / 100,
        paid: Math.round((d.totals.paid + p.winAmount) * 100) / 100,
        net: Math.round((d.totals.net + change) * 100) / 100,
      },
    };
    setData(next);
    draw(next, false);
  });

  const pts = pointsRef.current;
  const last = pts[pts.length - 1] ?? null;
  const first = pts[0] ?? null;
  const highest = pts.reduce<FeedLinePoint | null>((a, p) => (!a || p.value > a.value ? p : a), null);
  const lowest = pts.reduce<FeedLinePoint | null>((a, p) => (!a || p.value < a.value ? p : a), null);
  const shown = hover ?? last;
  const isPlayer = data?.mode === "player";
  const movement = first && last ? Math.round((last.value - (isPlayer ? first.value - first.change : 0)) * 100) / 100 : 0;

  return (
    <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-800">
            {isPlayer ? `${data?.player?.username ?? "Player"}'s balance` : "Players' result (all players together)"}
          </h2>
          <p className="text-xs text-slate-500">
            {isPlayer
              ? "Balance after every spin — up when the player wins, down when they lose."
              : "Wins − bets of all players at every spin, from 0 at the start of the period — up when players win, down when they lose."}{" "}
            Search a player to see their own balance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {custom && <span className="text-xs text-slate-500">Using the From / To dates</span>}
          <div className={`flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 ${custom ? "opacity-50" : ""}`}>
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                disabled={custom}
                onClick={() => setRange(r.id)}
                className={`rounded-md px-3 py-1 text-xs font-semibold ${!custom && range === r.id ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-white"}`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Summary: now, highest, lowest, movement over the period. */}
      <div className="mb-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <div className="text-slate-500">{isPlayer ? "Balance now" : "Result now"}</div>
          <div className="text-base font-semibold text-slate-800">{last ? formatBalance(last.value) : "—"}</div>
        </div>
        <div className="rounded-lg bg-emerald-50 px-3 py-2">
          <div className="text-emerald-700">Highest</div>
          <div className="text-base font-semibold text-emerald-700">{highest ? formatBalance(highest.value) : "—"}</div>
          {highest && <div className="text-[11px] text-emerald-700/70">{fmtTime(highest.at, true)}</div>}
        </div>
        <div className="rounded-lg bg-rose-50 px-3 py-2">
          <div className="text-rose-700">Lowest</div>
          <div className="text-base font-semibold text-rose-700">{lowest ? formatBalance(lowest.value) : "—"}</div>
          {lowest && <div className="text-[11px] text-rose-700/70">{fmtTime(lowest.at, true)}</div>}
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <div className="text-slate-500">
            Change in period · {pts.length} spin{pts.length === 1 ? "" : "s"}
          </div>
          <div className={`text-base font-semibold ${movement > 0 ? "text-emerald-600" : movement < 0 ? "text-rose-600" : "text-slate-800"}`}>
            {signed(movement)}
          </div>
          <div className="text-[11px] text-slate-500">
            bet {formatBalance(data?.totals.bet ?? 0)} · won {formatBalance(data?.totals.paid ?? 0)}
          </div>
        </div>
      </div>

      {/* The point under the mouse (or the latest one). */}
      <div className="mb-1 h-5 text-xs text-slate-600">
        {shown && (
          <>
            <b>{hover ? "Spin" : "Last spin"}</b> {fmtTime(shown.at, true)} · {gameName(shown.gameId)} · bet {formatBalance(shown.bet)} · won{" "}
            {formatBalance(shown.won)} ·{" "}
            <b className={shown.change > 0 ? "text-emerald-600" : shown.change < 0 ? "text-rose-600" : "text-slate-500"}>{signed(shown.change)}</b> →{" "}
            <b>{formatBalance(shown.value)}</b>
          </>
        )}
      </div>

      <div className="relative">
        <div ref={boxRef} className="h-[340px] w-full" />
        <LoadingCover show={loading} label="Loading chart..." />
      </div>
      {!error && data && pts.length === 0 && <p className="mt-2 text-xs text-slate-500">No spins in this period yet.</p>}
      {data?.truncated && <p className="mt-2 text-xs text-slate-500">Showing the latest 5,000 spins of this period.</p>}
      {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
    </div>
  );
}
