import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Info, Percent, PiggyBank, RotateCcw, SlidersHorizontal, Store, TrendingDown, TrendingUp, TriangleAlert, X } from "lucide-react";
import { Modal } from "./accountUi";
import { adminApi, type GameHoldData, type VendorHoldRow } from "./adminApi";
import { formatBalance } from "./format";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, KpiCard, LabelSelect, Skel, SuggestSearch } from "./tableUi";

/**
 * House % Tester (Super Admin only): every vendor with its REAL house % (dashboard → Game Hold), and
 * a slider from −60 to +60 to test "what if". Display only — nothing is saved and the game isn't
 * touched. For the tested %, the releases are scaled the way Game Hold scales them (their shape
 * kept, total = (100 − %) of the collects), so a negative % shows how much the vendor's share pays
 * back each cycle, and how many cycles its house hold pool could stand that.
 */

const MIN = -60;
const MAX = 60;
const clamp = (n: number) => Math.min(Math.max(n, MIN), MAX);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The releases at house % `p`: shape kept, total (100 − p)% of the collects (as the server saves them). */
function scaled(collects: number[], releases: number[], p: number): number[] {
  const totalCollect = collects.reduce((a, b) => a + b, 0);
  const totalRelease = releases.reduce((a, b) => a + b, 0);
  const target = round2((totalCollect * (100 - p)) / 100);
  // no release shape to keep: spread by the collects
  const base = totalRelease > 0 ? releases : collects;
  const baseTotal = totalRelease > 0 ? totalRelease : totalCollect;
  if (!(baseTotal > 0)) return releases.map(() => 0);
  const out = base.map((r) => round2((r * target) / baseTotal));
  out[out.length - 1] = round2(out[out.length - 1] + target - out.reduce((a, b) => a + b, 0));
  return out;
}

/** One cycle at house % `p`, from the vendor's real segments. */
function cycleAt(v: VendorHoldRow, p: number) {
  const collects = v.setting.stages.map((s) => s.collect);
  const releases = scaled(
    collects,
    v.setting.stages.map((s) => s.release),
    p
  );
  const collected = round2(collects.reduce((a, b) => a + b, 0));
  const released = round2(releases.reduce((a, b) => a + b, 0));
  let running = 0;
  const segments = collects.map((c, i) => {
    const net = round2(c - releases[i]);
    running = round2(running + net);
    return { collect: c, release: releases[i], net, running };
  });
  return { collected, released, share: round2(collected - released), back: collected > 0 ? (released / collected) * 100 : 0, segments };
}

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${formatBalance(Math.abs(n))}`;
const pct = (n: number) => `${Math.round(n * 10) / 10}%`;
const tone = (n: number) => (n < 0 ? "text-rose-600" : n > 0 ? "text-emerald-700" : "text-slate-700");

type ModeFilter = "all" | "hold" | "normal";
const MODES: { id: ModeFilter; label: string }[] = [
  { id: "all", label: "All modes" },
  { id: "hold", label: "Hold" },
  { id: "normal", label: "Normal" },
];

const NAVY = "bg-gradient-to-r from-[#0b1f3c] via-[#132f58] to-[#1c4078]";
const NAVY_PILL = "bg-gradient-to-r from-[#1e3a8a] to-[#312e81]";
/** The slider: a gradient filled part (set inline), a white round thumb with a blue ring. */
const RANGE =
  "h-2.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-full outline-none [&::-moz-range-thumb]:h-6 [&::-moz-range-thumb]:w-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-[5px] [&::-moz-range-thumb]:border-indigo-600 [&::-moz-range-thumb]:bg-white [&::-webkit-slider-thumb]:h-6 [&::-webkit-slider-thumb]:w-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[5px] [&::-webkit-slider-thumb]:border-indigo-600 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-md";
const GRADIENT_BTN = "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm hover:brightness-110";

/** The −60 … +60 slider with its ends and the tested value. */
function ShareSlider({ value, onChange, label, wide }: { value: number; onChange: (n: number) => void; label: string; wide?: boolean }) {
  return (
    <div className={`flex min-w-0 items-center gap-2 ${wide ? "flex-1" : ""}`}>
      <span className="w-7 flex-shrink-0 text-right text-xs tabular-nums text-slate-400">{MIN}</span>
      <input
        type="range"
        min={MIN}
        max={MAX}
        step={1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="h-2 min-w-0 flex-1 cursor-pointer accent-indigo-500"
      />
      <span className="w-7 flex-shrink-0 text-xs tabular-nums text-slate-400">+{MAX}</span>
      <span className={`w-12 flex-shrink-0 rounded-md bg-slate-100 py-0.5 text-center text-sm font-bold tabular-nums ${tone(value)}`}>{value}%</span>
    </div>
  );
}

export function AdminHouseTesterPage() {
  const [data, setData] = useState<GameHoldData | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The tested % per vendor (missing = its real %). */
  const [tested, setTested] = useState<Record<string, number>>({});
  const [all, setAll] = useState(0);
  /** How many cycles to project the house hold pool over. */
  const [cyclesText, setCyclesText] = useState("10");
  const cycles = Math.min(Math.max(Math.floor(Number(cyclesText)) || 1, 1), 100000);
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all");
  /** The vendor shown in the popup, and the vendors whose segments table is folded. */
  const [selected, setSelected] = useState<string | null>(null);
  const [segClosed, setSegClosed] = useState<Set<string>>(new Set());
  const flip = (set: Set<string>, key: string) => {
    const n = new Set(set);
    if (n.has(key)) n.delete(key);
    else n.add(key);
    return n;
  };
  const toggleSegs = (key: string) => setSegClosed((s) => flip(s, key));
  const [showInfo, setShowInfo] = useState(false);

  const load = () =>
    adminApi
      .getGameHold()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch(() => setError("Couldn't load the vendors."));
  useEffect(() => {
    void load();
  }, []);

  // Esc closes the vendor popup
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const vendors = useMemo(() => data?.vendors ?? [], [data]);
  const realOf = (v: VendorHoldRow) => v.setting.housePercent ?? 30;
  const testOf = (v: VendorHoldRow) => tested[v.vendorKey] ?? clamp(realOf(v));
  const setOne = (key: string, n: number) => setTested((m) => ({ ...m, [key]: n }));
  const resetOne = (key: string) =>
    setTested((m) => {
      const next = { ...m };
      delete next[key];
      return next;
    });

  // the whole site at the tested %s, per cycle of every vendor
  const sum = vendors.reduce(
    (acc, v) => {
      const real = cycleAt(v, realOf(v));
      const test = cycleAt(v, testOf(v));
      return { real: acc.real + real.share, test: acc.test + test.share, payBack: acc.payBack + (test.share < 0 ? 1 : 0) };
    },
    { real: 0, test: 0, payBack: 0 }
  );

  const q = search.trim().toLowerCase();
  const shown = vendors.filter((v) => (!q || v.vendor.toLowerCase().includes(q)) && (modeFilter === "all" || (modeFilter === "hold") === v.setting.enabled));
  const anyTested = Object.keys(tested).length > 0;

  return (
    <div>
      {/* Filters */}
      <div className="mb-3 grid grid-cols-2 gap-2 md:flex md:items-stretch">
        <SuggestSearch value={search} onChange={setSearch} options={vendors.map((v) => ({ id: v.vendorKey, label: v.vendor }))} placeholder="Search vendor..." ariaLabel="Search vendors" noun="vendors" className="col-span-2 md:w-[300px] md:flex-none" />
        <LabelSelect label="Mode" labelShown="never" value={modeFilter} options={MODES} onChange={setModeFilter} className="col-span-2 md:w-[180px] md:flex-none" />
        <button
          type="button"
          onClick={() => {
            setTested({});
            void load();
          }}
          className={`flex items-center justify-center gap-2 px-4 font-medium md:ml-auto ${CONTROL}`}
        >
          <RotateCcw size={16} className="text-sky-600" />
          <span className="truncate">Reload real values</span>
        </button>
        <button type="button" onClick={() => setShowInfo(true)} className={`flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold ${GRADIENT_BTN}`}>
          <Info size={17} />
          Info
        </button>
      </div>

      {/* Totals: all vendors, one cycle each */}
      <div className="mb-3 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <KpiCard icon={Store} label="Vendors" value={data ? String(vendors.length) : "…"} accent="indigo" />
        <KpiCard icon={sum.real < 0 ? TrendingDown : TrendingUp} label="Current share · 1 cycle" value={data ? signed(round2(sum.real)) : "…"} accent={sum.real < 0 ? "rose" : "emerald"} />
        <KpiCard icon={Percent} label="Testing share · 1 cycle" value={data ? signed(round2(sum.test)) : "…"} accent={sum.test < 0 ? "rose" : "violet"} />
        <KpiCard icon={PiggyBank} label="Paying back (testing)" value={data ? String(sum.payBack) : "…"} accent={sum.payBack > 0 ? "amber" : "sky"} />
      </div>

      {/* Test every vendor at once */}
      <section className={`mb-3 overflow-hidden ${CARD}`}>
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
          <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
            <SlidersHorizontal className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
          </span>
          <h2 className="truncate text-base font-bold text-white sm:text-lg">Test all vendors</h2>
          <span className="flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10">Display only · nothing is saved</span>
        </div>
        <div className="flex flex-col gap-3 px-3 py-3 sm:px-4 lg:flex-row lg:items-center">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <span className="flex-shrink-0 text-sm font-medium text-slate-700">Every vendor's share at</span>
            <ShareSlider value={all} onChange={setAll} label="Test every vendor's share" wide />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <button
              type="button"
              disabled={!data || vendors.length === 0}
              onClick={() => setTested(Object.fromEntries(vendors.map((v) => [v.vendorKey, all])))}
              className={`flex h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold disabled:opacity-50 ${GRADIENT_BTN}`}
            >
              Apply to all
            </button>
            <button type="button" disabled={!anyTested} onClick={() => setTested({})} className={`px-4 font-medium disabled:opacity-50 ${CONTROL}`}>
              Back to real
            </button>
            <label className={`col-span-2 flex items-center gap-2 px-3 sm:col-span-1 ${CONTROL}`}>
              <span className="text-sm font-medium text-slate-600">Cycles</span>
              <input
                type="number"
                min={1}
                step={1}
                value={cyclesText}
                onChange={(e) => setCyclesText(e.target.value)}
                aria-label="Cycles to project"
                className="h-full w-full min-w-0 bg-transparent text-sm font-semibold tabular-nums text-slate-900 focus:outline-none sm:w-20"
              />
            </label>
          </div>
        </div>
      </section>

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {/* first load: grey cards in the same grid and size as the real ones */}
      {!data && !error && (
        <div aria-hidden className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="overflow-hidden rounded-2xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
              <div className={`flex items-center gap-3 px-3 py-2.5 sm:px-4 ${NAVY}`}>
                <span className="h-9 w-9 flex-shrink-0 animate-pulse rounded-lg bg-white/15" />
                <span className={`inline-block h-[1em] animate-pulse rounded bg-white/20 text-base sm:text-lg ${i % 2 ? "w-24" : "w-32"}`} />
                <span className="ml-auto h-5 w-14 animate-pulse rounded-md bg-white/20" />
              </div>
              <div className="grid grid-cols-3 gap-2 px-3 pt-3 sm:px-4">
                {[0, 1, 2].map((k) => (
                  <div key={k} className="rounded-xl bg-slate-50 px-2 py-2 text-center ring-1 ring-slate-200">
                    <Skel className="w-14 text-[11px]" />
                    <Skel className="block mx-auto w-16 text-base sm:text-lg" />
                  </div>
                ))}
              </div>
              <div className="px-3 pt-3 sm:px-4">
                <div className="h-2 animate-pulse rounded-full bg-slate-200" />
                <div className="mt-1 h-[16.5px]" />
              </div>
              <div className="flex items-center gap-2 border-t border-slate-200/80 px-3 py-2.5 sm:px-4">
                <Skel className="w-32 text-sm" />
                <Skel className="ml-auto w-20 text-sm" />
              </div>
            </div>
          ))}
        </div>
      )}

      {data && vendors.length === 0 && (
        <div className={`flex flex-col items-center gap-1.5 px-3 py-10 text-center ${CARD}`}>
          <Store className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
          <p className="text-lg font-bold text-slate-900">No vendors yet</p>
          <p className="text-sm text-slate-500">Each vendor's share appears here to test.</p>
        </div>
      )}
      {data && vendors.length > 0 && shown.length === 0 && <p className={`px-3 py-8 text-center text-sm text-slate-500 ${CARD}`}>No vendors match these filters.</p>}

      <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {shown.map((v) => {
          const real = realOf(v);
          const test = testOf(v);
          const changed = test !== clamp(real);
          const r = cycleAt(v, real);
          const t = cycleAt(v, test);
          const pool = v.housePool;
          // how long the house hold pool lasts when the vendor share pays back each cycle
          const cyclesLeft = t.share < 0 ? (pool > 0 ? pool / -t.share : 0) : null;
          const lowest = Math.min(0, ...t.segments.map((s) => s.running));
          const noVendor = v.vendorKey === "none";
          const isOpen = selected === v.vendorKey;
          const segsOpen = !segClosed.has(v.vendorKey);
          // the slider's filled part, as a % of its width
          const fill = ((test - MIN) / (MAX - MIN)) * 100;

          return (
            <div key={v.vendorKey} className="contents">
              {/* the summary card — click to open the full test in a popup */}
              <button
                type="button"
                onClick={() => setSelected(v.vendorKey)}
                aria-haspopup="dialog"
                className={`group flex flex-col overflow-hidden rounded-2xl border bg-white text-left shadow-[0_6px_20px_rgba(15,23,42,0.08)] transition hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(15,23,42,0.14)] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  changed ? "border-indigo-300 ring-2 ring-indigo-200" : "border-slate-300/70"
                }`}
              >
                <span className={`flex w-full items-center gap-3 px-3 py-2.5 text-white sm:px-4 ${NAVY}`}>
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-sky-400/15 text-sky-300 ring-1 ring-sky-300/30">
                    <Store size={19} />
                  </span>
                  <span className={`min-w-0 flex-1 truncate text-base font-bold sm:text-lg ${noVendor ? "italic text-slate-300" : ""}`}>{v.vendor}</span>
                  {changed && <span className="flex-shrink-0 rounded-full bg-indigo-400/30 px-2 py-0.5 text-xs font-semibold text-indigo-100 ring-1 ring-indigo-300/40">Testing</span>}
                  <span className={`flex-shrink-0 rounded-md px-2 py-0.5 text-xs font-bold ${v.setting.enabled ? "bg-amber-300 text-amber-950" : "bg-sky-200 text-sky-900"}`}>
                    {v.setting.enabled ? "Hold" : "Normal"}
                  </span>
                </span>
                <span className="grid w-full grid-cols-3 gap-2 px-3 pt-3 sm:px-4">
                  {[
                    { label: "Current share", value: pct(real), cls: "text-slate-900", box: "bg-slate-50 ring-slate-200" },
                    { label: "Testing share", value: `${test}%`, cls: "text-indigo-700", box: "bg-indigo-50/70 ring-indigo-100" },
                    { label: "Hold pool", value: formatBalance(pool), cls: pool < 0 ? "text-rose-600" : "text-sky-700", box: "bg-sky-50 ring-sky-100" },
                  ].map((s) => (
                    <span key={s.label} className={`min-w-0 rounded-xl px-2 py-2 text-center ring-1 ${s.box}`}>
                      <span className="block truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500">{s.label}</span>
                      <span className={`block truncate text-base font-extrabold tabular-nums sm:text-lg ${s.cls}`}>{s.value}</span>
                    </span>
                  ))}
                </span>
                {/* where the tested share sits on the −60 … +60 scale */}
                <span className="block w-full px-3 pt-3 sm:px-4">
                  <span className="relative block h-2 rounded-full bg-slate-200">
                    <span className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-cyan-500 to-indigo-600" style={{ width: `${fill}%` }} />
                    <span className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-indigo-600 bg-white shadow" style={{ left: `${fill}%` }} />
                  </span>
                  <span className="mt-1 flex justify-between text-[11px] tabular-nums text-slate-400">
                    <span>{MIN}</span>
                    <span>0</span>
                    <span>+{MAX}</span>
                  </span>
                </span>
                <span className="mt-auto flex w-full items-center gap-2 border-t border-slate-200/80 px-3 py-2.5 text-sm sm:px-4">
                  <span className="text-slate-600">Per cycle:</span>
                  <b className={`tabular-nums ${tone(t.share)}`}>{signed(t.share)}</b>
                  {(t.share < 0 || lowest < 0) && <TriangleAlert size={16} className={t.share < 0 ? "text-rose-500" : "text-amber-500"} aria-label="Has a warning" />}
                  <span className="ml-auto flex items-center gap-1 font-semibold text-sky-700 group-hover:text-indigo-700">
                    Open test <ChevronRight size={16} className="transition-transform group-hover:translate-x-0.5" />
                  </span>
                </span>
              </button>

              {isOpen && (
                <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/60 p-2 backdrop-blur-[2px] sm:p-3" onMouseDown={(e) => e.target === e.currentTarget && setSelected(null)}>
                  <div role="dialog" aria-modal="true" aria-label={`Vendor share test · ${v.vendor}`} className="flex max-h-[96vh] w-full max-w-[1200px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
                    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-1 text-white sm:px-4 ${NAVY}`}>
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-sky-400/15 text-sky-300 ring-1 ring-sky-300/30">
                          <Store size={19} />
                        </span>
                        <span className={`truncate pr-1 text-lg font-bold ${noVendor ? "italic text-slate-300" : ""}`}>{v.vendor}</span>
                        <span className={`flex-shrink-0 rounded-md px-2 py-0.5 text-xs font-bold ${v.setting.enabled ? "bg-amber-300 text-amber-950" : "bg-sky-200 text-sky-900"}`}>
                          {v.setting.enabled ? "Hold" : "Normal"}
                        </span>
                      </span>
                      <span className="order-last flex w-full min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-300 md:order-none md:w-auto">
                        <span className="whitespace-nowrap md:border-l md:border-white/20 md:pl-4">
                          Current vendor share: <b className="text-base text-white">{pct(real)}</b>
                          {real > MAX && <span className="ml-1 text-xs text-amber-300">(above +60)</span>}
                        </span>
                        <span className="whitespace-nowrap sm:border-l sm:border-white/20 sm:pl-4">
                          House hold pool: <b className={`text-base ${pool < 0 ? "text-rose-300" : "text-cyan-300"}`}>{formatBalance(pool)}</b>
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelected(null)}
                        aria-label="Close"
                        className="ml-auto flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-slate-200 hover:bg-white/10 hover:text-white"
                      >
                        <X size={20} />
                      </button>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <div className="space-y-2 bg-gradient-to-b from-slate-50 to-white p-2 sm:p-3">
                  {/* the slider */}
                  <div className="flex flex-col gap-2 rounded-xl border border-sky-200/70 bg-white px-3 py-1.5 shadow-sm sm:flex-row sm:items-center sm:gap-4 sm:px-4">
                    <span className="flex-shrink-0 text-base font-bold text-slate-900">Testing vendor share</span>
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="flex-shrink-0 text-sm tabular-nums text-slate-500">{MIN}</span>
                      <input
                        type="range"
                        min={MIN}
                        max={MAX}
                        step={1}
                        value={test}
                        onChange={(e) => setOne(v.vendorKey, Number(e.target.value))}
                        aria-label={`Test vendor share % for ${v.vendor}`}
                        className={RANGE}
                        style={{ background: `linear-gradient(to right, #06b6d4 0%, #4f46e5 ${fill}%, #e2e8f0 ${fill}%, #e2e8f0 100%)` }}
                      />
                      <span className="flex-shrink-0 text-sm tabular-nums text-slate-500">+{MAX}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`flex h-9 min-w-[84px] items-center justify-center rounded-lg px-4 text-lg font-extrabold tabular-nums text-white shadow-md ${NAVY_PILL}`}>{test}%</span>
                      <button
                        type="button"
                        onClick={() => resetOne(v.vendorKey)}
                        disabled={!changed}
                        title={`Back to the real ${pct(real)}`}
                        aria-label={`Reset ${v.vendor} to its real share`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300/80 bg-white text-slate-600 shadow-sm hover:bg-slate-50 disabled:opacity-40"
                      >
                        <RotateCcw size={16} />
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-3 lg:grid-cols-2">
                    {/* per cycle: current vs testing */}
                    <div className="overflow-hidden rounded-xl border border-sky-200/70 bg-white shadow-sm">
                      <table className="w-full border-separate border-spacing-0 text-left text-sm">
                        <thead>
                          <tr className="bg-sky-50 [&>th]:px-3 [&>th]:py-1.5 sm:[&>th]:px-4">
                            <th className="text-sm font-bold text-slate-900 sm:text-base">Per cycle</th>
                            <th className="text-right font-semibold text-slate-700">Current ({pct(real)})</th>
                            <th className="bg-indigo-50 text-right font-semibold text-indigo-700">Testing ({test}%)</th>
                          </tr>
                        </thead>
                        <tbody className="[&>tr>td]:border-t [&>tr>td]:border-slate-200/80">
                          {[
                            { label: "Players lose in the collects", cur: formatBalance(r.collected), tst: formatBalance(t.collected) },
                            { label: "Released back to players", cur: formatBalance(r.released), tst: formatBalance(t.released) },
                            { label: "Players get back", cur: pct(r.back), tst: pct(t.back) },
                          ].map((row) => (
                            <tr key={row.label}>
                              <td className="px-3 py-1 text-slate-700 sm:px-4">{row.label}</td>
                              <td className="whitespace-nowrap px-3 py-1 text-right tabular-nums text-slate-800 sm:px-4">{row.cur}</td>
                              <td className="whitespace-nowrap bg-indigo-50/50 px-3 py-1 text-right font-semibold tabular-nums text-slate-900 sm:px-4">{row.tst}</td>
                            </tr>
                          ))}
                          <tr>
                            <td className="px-3 py-1 font-bold text-slate-900 sm:px-4">Vendor share</td>
                            <td className={`whitespace-nowrap px-3 py-1 text-right font-bold tabular-nums sm:px-4 ${tone(r.share)}`}>{signed(r.share)}</td>
                            <td className={`whitespace-nowrap bg-indigo-50/50 px-3 py-1 text-right font-bold tabular-nums sm:px-4 ${tone(t.share)}`}>
                              {signed(t.share)}
                              {t.share < 0 && <span className="ml-1 text-xs font-medium">(pays back)</span>}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    {/* the house hold pool after N cycles */}
                    <div className="flex flex-col overflow-hidden rounded-xl border border-sky-200/70 bg-white shadow-sm">
                      <p className="bg-sky-50 px-3 py-1.5 text-base font-bold text-slate-900 sm:px-4 sm:text-lg">
                        House hold pool after {cycles} {cycles === 1 ? "cycle" : "cycles"}
                      </p>
                      <div className="grid flex-1 grid-cols-3 items-center gap-2 px-3 py-2 sm:px-4">
                        <div className="rounded-xl bg-sky-100/80 px-2 py-2 text-center">
                          <p className="text-sm font-semibold text-slate-600">Now</p>
                          <p className={`truncate text-lg font-extrabold tabular-nums sm:text-xl ${pool < 0 ? "text-rose-600" : "text-sky-700"}`}>{formatBalance(pool)}</p>
                        </div>
                        {[
                          { label: `Current (${pct(real)})`, share: r.share, cls: "text-slate-700" },
                          { label: `Testing (${test}%)`, share: t.share, cls: "text-indigo-700" },
                        ].map((x) => (
                          <div key={x.label} className="min-w-0 border-l border-slate-200 px-1 text-center">
                            <p className={`truncate text-sm font-semibold ${x.cls}`}>{x.label}</p>
                            <p className={`truncate text-lg font-extrabold tabular-nums sm:text-xl ${tone(pool + cycles * x.share)}`}>{formatBalance(round2(pool + cycles * x.share))}</p>
                            <p className="truncate text-xs tabular-nums text-slate-500 sm:text-sm">({signed(round2(cycles * x.share))})</p>
                          </div>
                        ))}
                      </div>
                      <p className="px-3 pb-2 text-center text-xs text-slate-600 sm:px-4 sm:text-sm">
                        {t.share < 0
                          ? pool > 0
                            ? `Testing: the pool reaches $0 after ${Math.ceil(pool / -t.share)} ${Math.ceil(pool / -t.share) === 1 ? "cycle" : "cycles"}.`
                            : "Testing: the pool is already at or below $0 and keeps falling."
                          : t.share > 0
                            ? pool < 0
                              ? `Testing: the pool is back to $0 after ${Math.ceil(-pool / t.share)} ${Math.ceil(-pool / t.share) === 1 ? "cycle" : "cycles"}.`
                              : `Testing: +${formatBalance(t.share)} each cycle (${formatBalance(round2(t.share * 10))} per 10 cycles).`
                            : "Testing: breaks even, the pool stays where it is."}
                      </p>
                    </div>
                  </div>

                  {t.share < 0 && (
                    <p className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-sm font-medium text-rose-700 sm:px-4">
                      <TriangleAlert size={20} className="mt-px flex-shrink-0 text-rose-500" />
                      <span>
                        At {test}% this vendor pays back <b>{formatBalance(-t.share)}</b> every cycle.{" "}
                        {pool > 0 ? (
                          <>
                            Its house hold pool ({formatBalance(pool)}) covers about <b>{(Math.floor((cyclesLeft ?? 0) * 10) / 10).toString()}</b>{" "}
                            {cyclesLeft !== null && cyclesLeft >= 0.95 && cyclesLeft < 1.05 ? "cycle" : "cycles"}, then it goes below $0.
                          </>
                        ) : (
                          <>Its house hold pool is already at {formatBalance(pool)}, so every cycle takes it further below $0.</>
                        )}
                      </span>
                    </p>
                  )}
                  {t.share >= 0 && lowest < 0 && (
                    <p className="flex items-start gap-2.5 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-800 sm:px-4">
                      <TriangleAlert size={20} className="mt-px flex-shrink-0 text-amber-500" />
                      Ends the cycle up, but dips to {signed(lowest)} inside it (a segment releases more than it collects) — the pool must cover that.
                    </p>
                  )}

                  {/* the segments: a navy bar that folds the table */}
                  <div className="overflow-hidden rounded-xl border border-sky-200/70 bg-white shadow-sm">
                    <button
                      type="button"
                      onClick={() => toggleSegs(v.vendorKey)}
                      aria-expanded={segsOpen}
                      className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm font-bold text-white sm:px-4 ${NAVY}`}
                    >
                      <ChevronDown size={20} className={`flex-shrink-0 transition-transform ${segsOpen ? "" : "-rotate-90"}`} />
                      Segments: current ({pct(real)}) vs testing ({test}%)
                    </button>
                    {segsOpen && (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[860px] border-separate border-spacing-0 text-left text-sm">
                          <thead className="bg-[#132f58] text-[11px] font-bold uppercase tracking-wide text-white sm:text-xs">
                            <tr className="bg-[#132f58] [&>th]:whitespace-nowrap [&>th]:bg-[#132f58] [&>th]:px-3 [&>th]:py-1.5">
                              <th className="!pl-4">Segment</th>
                              <th>Collect</th>
                              <th>Current release ({pct(real)})</th>
                              <th>Current vendor share</th>
                              <th className="border-l border-white/15">Testing release ({test}%)</th>
                              <th>Testing vendor share</th>
                              <th className="border-l border-white/15">Testing running in cycle</th>
                            </tr>
                          </thead>
                          <tbody className="[&>tr>td]:border-t [&>tr>td]:border-slate-200/80">
                            {t.segments.map((s, i) => {
                              const cur = r.segments[i];
                              return (
                                <tr key={i} className={`transition-colors hover:bg-sky-50/70 ${i % 2 ? "bg-slate-50/70" : "bg-white"}`}>
                                  <td className="py-2 pl-4 pr-3 font-bold text-slate-900">{i + 1}</td>
                                  <td className="px-3 py-1 tabular-nums text-slate-800">{formatBalance(s.collect)}</td>
                                  <td className="px-3 py-1 tabular-nums text-slate-800">{formatBalance(cur.release)}</td>
                                  <td className={`px-3 py-1 font-semibold tabular-nums ${tone(cur.net)}`}>{signed(cur.net)}</td>
                                  <td className="border-l border-slate-200 bg-sky-50/50 px-3 py-1 tabular-nums text-slate-900">{formatBalance(s.release)}</td>
                                  <td className={`bg-sky-50/50 px-3 py-1 font-semibold tabular-nums ${tone(s.net)}`}>{signed(s.net)}</td>
                                  <td className={`border-l border-slate-200 bg-sky-50/50 px-3 py-1 font-semibold tabular-nums ${tone(s.running)}`}>{signed(s.running)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-sky-100/80 font-bold [&>td]:border-t [&>td]:border-sky-200">
                              <td className="py-2.5 pl-4 pr-3 text-base text-slate-900">Total</td>
                              <td className="px-3 py-1.5 tabular-nums text-slate-900">{formatBalance(t.collected)}</td>
                              <td className="px-3 py-1.5 tabular-nums text-slate-900">{formatBalance(r.released)}</td>
                              <td className={`px-3 py-1.5 tabular-nums ${tone(r.share)}`}>{signed(r.share)}</td>
                              <td className="border-l border-sky-200 px-3 py-1.5 tabular-nums text-slate-900">{formatBalance(t.released)}</td>
                              <td className={`px-3 py-1.5 tabular-nums ${tone(t.share)}`}>{signed(t.share)}</td>
                              <td className="border-l border-sky-200 px-3 py-2.5" />
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {showInfo && (
        <Modal
          title="How it works"
          subtitle="Vendor Share Tester: display only, nothing is saved and the games aren't touched."
          wide
          onClose={() => setShowInfo(false)}
          footer={
            <div className="flex justify-end">
              <button type="button" onClick={() => setShowInfo(false)} className={`h-10 rounded-lg px-5 text-sm font-semibold ${GRADIENT_BTN}`}>
                Got it
              </button>
            </div>
          }
        >
          <div className="space-y-3 text-sm leading-relaxed text-slate-700">
            <p>Every vendor's current vendor share % (the House % on Game Hold), and a slider to test another: the releases, the vendor share and the whole cycle follow it.</p>
            <p>
              <b>Vendor share %</b> (the House % on Game Hold) = what the vendor keeps of each cycle. At <b>+30%</b> players get back 70% of what they lose in the collects and the
              vendor share keeps 30%. At <b>0%</b> it breaks even.
            </p>
            <p>
              Below 0 the releases are bigger than the collects: at <b>−20%</b> players get back 120% and the vendor share <b>pays back</b> 20% of the collects every cycle, out of
              its house hold pool.
            </p>
            <p>
              The tested releases keep each vendor's segment shape and are scaled to (100 − %) of the collects, the same way Game Hold scales them. <b>Cycles</b> sets how far ahead
              the house hold pool is projected.
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}
