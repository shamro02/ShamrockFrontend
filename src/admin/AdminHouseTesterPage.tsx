import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, RotateCcw } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, type GameHoldData, type VendorHoldRow } from "./adminApi";
import { formatBalance } from "./format";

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

export function AdminHouseTesterPage() {
  const [data, setData] = useState<GameHoldData | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The tested % per vendor (missing = its real %). */
  const [tested, setTested] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [all, setAll] = useState(0);
  /** How many cycles to project the house hold pool over. */
  const [cyclesText, setCyclesText] = useState("10");
  const cycles = Math.min(Math.max(Math.floor(Number(cyclesText)) || 1, 1), 100000);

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

  const vendors = useMemo(() => data?.vendors ?? [], [data]);
  const realOf = (v: VendorHoldRow) => v.setting.housePercent ?? 30;
  const testOf = (v: VendorHoldRow) => tested[v.vendorKey] ?? clamp(realOf(v));

  // the whole site at the tested %s, per cycle of every vendor
  const sum = vendors.reduce(
    (acc, v) => {
      const real = cycleAt(v, realOf(v));
      const test = cycleAt(v, testOf(v));
      return { real: acc.real + real.share, test: acc.test + test.share };
    },
    { real: 0, test: 0 }
  );

  return (
    <div>
      <AdminPageHeader
        title="Vendor Share Tester"
        description="Every vendor's current vendor share % (the House % on Game Hold), and a slider to test another: the releases, the vendor share and the whole cycle follow it. Display only: nothing is saved."
        actions={
          <button
            type="button"
            onClick={() => {
              setTested({});
              void load();
            }}
            className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw size={15} /> Reload real values
          </button>
        }
      />

      <div className="mb-5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
        <p>
          <b>Vendor share %</b> (the House % on Game Hold) = what the vendor keeps of each cycle. At <b>+30%</b> players get back 70% of what they lose in the collects and the vendor share
          keeps 30%. At <b>0%</b> it breaks even. Below 0 the releases are bigger than the collects: at <b>−20%</b> players get back 120% and the
          vendor share <b>pays back</b> 20% of the collects every cycle, out of its house hold pool.
        </p>
      </div>

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {!data && !error && <p className="px-3 py-6 text-center text-sm text-slate-500">Loading…</p>}

      {data && vendors.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium text-slate-700">Test every vendor's share at</span>
            <input type="range" min={MIN} max={MAX} step={1} value={all} onChange={(e) => setAll(Number(e.target.value))} className="w-48 accent-indigo-500" />
            <span className={`w-14 text-sm font-semibold ${tone(all)}`}>{all}%</span>
            <button
              type="button"
              onClick={() => setTested(Object.fromEntries(vendors.map((v) => [v.vendorKey, all])))}
              className="rounded-md bg-indigo-500 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-400"
            >
              Apply to all
            </button>
            <button
              type="button"
              onClick={() => setTested({})}
              className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Back to real
            </button>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            Cycles
            <input
              type="number"
              min={1}
              step={1}
              value={cyclesText}
              onChange={(e) => setCyclesText(e.target.value)}
              className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800"
            />
          </label>
          <p className="text-sm text-slate-500">
            All vendors, one cycle each: current <b className={tone(sum.real)}>{signed(round2(sum.real))}</b> · testing{" "}
            <b className={tone(sum.test)}>{signed(round2(sum.test))}</b>
          </p>
        </div>
      )}

      <div className="space-y-4">
        {vendors.map((v) => {
          const real = realOf(v);
          const test = testOf(v);
          const changed = test !== clamp(real);
          const r = cycleAt(v, real);
          const t = cycleAt(v, test);
          const pool = v.housePool;
          // how long the house hold pool lasts when the vendor share pays back each cycle
          const cyclesLeft = t.share < 0 ? (pool > 0 ? pool / -t.share : 0) : null;
          const lowest = Math.min(0, ...t.segments.map((s) => s.running));
          return (
            <div key={v.vendorKey} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <p className={`text-base font-semibold ${v.vendorKey === "none" ? "italic text-slate-500" : "text-slate-800"}`}>{v.vendor}</p>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${v.setting.enabled ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}
                >
                  {v.setting.enabled ? "Hold" : "Normal"}
                </span>
                <p className="text-sm text-slate-500">
                  Current vendor share: <b className="text-slate-800">{pct(real)}</b>
                  {real > MAX && <span className="ml-1 text-xs text-amber-700">(above the slider's +60)</span>}
                </p>
                <p className="text-sm text-slate-500">
                  House hold pool: <b className={pool < 0 ? "text-rose-600" : "text-indigo-700"}>{formatBalance(pool)}</b>
                </p>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span className="w-8 text-right text-xs text-slate-400">{MIN}</span>
                <input
                  type="range"
                  min={MIN}
                  max={MAX}
                  step={1}
                  value={test}
                  onChange={(e) => setTested((m) => ({ ...m, [v.vendorKey]: Number(e.target.value) }))}
                  className="w-full max-w-md accent-indigo-500"
                  aria-label={`Test vendor share % for ${v.vendor}`}
                />
                <span className="w-8 text-xs text-slate-400">+{MAX}</span>
                <span className={`text-sm font-semibold ${tone(test)}`}>Testing vendor share: {test}%</span>
                {changed && (
                  <button
                    type="button"
                    onClick={() =>
                      setTested((m) => {
                        const next = { ...m };
                        delete next[v.vendorKey];
                        return next;
                      })
                    }
                    className="flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw size={12} /> Reset
                  </button>
                )}
              </div>

              <div className="mt-3 overflow-x-auto">
                <table className="text-sm text-slate-800">
                  <thead className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-2 py-1">Per cycle</th>
                      <th className="px-2 py-1 text-right">Current ({pct(real)})</th>
                      <th className="bg-indigo-50 px-2 py-1 text-right text-indigo-700">Testing ({test}%)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="px-2 py-1 text-slate-600">Players lose in the collects</td>
                      <td className="px-2 py-1 text-right text-slate-800">{formatBalance(r.collected)}</td>
                      <td className="bg-indigo-50/60 px-2 py-1 text-right font-medium text-slate-900">{formatBalance(t.collected)}</td>
                    </tr>
                    <tr>
                      <td className="px-2 py-1 text-slate-600">Released back to players</td>
                      <td className="px-2 py-1 text-right text-slate-800">{formatBalance(r.released)}</td>
                      <td className="bg-indigo-50/60 px-2 py-1 text-right font-medium text-slate-900">{formatBalance(t.released)}</td>
                    </tr>
                    <tr>
                      <td className="px-2 py-1 text-slate-600">Players get back</td>
                      <td className="px-2 py-1 text-right text-slate-800">{pct(r.back)}</td>
                      <td className="bg-indigo-50/60 px-2 py-1 text-right font-medium text-slate-900">{pct(t.back)}</td>
                    </tr>
                    <tr className="border-t border-slate-200 font-semibold">
                      <td className="px-2 py-1 text-slate-700">Vendor share</td>
                      <td className={`px-2 py-1 text-right ${tone(r.share)}`}>{signed(r.share)}</td>
                      <td className={`bg-indigo-50/60 px-2 py-1 text-right ${tone(t.share)}`}>
                        {signed(t.share)}
                        {t.share < 0 && <span className="ml-1 text-xs font-medium">(pays back)</span>}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {t.share < 0 && (
                <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  At {test}% this vendor pays back <b>{formatBalance(-t.share)}</b> every cycle.{" "}
                  {pool > 0 ? (
                    <>
                      Its house hold pool ({formatBalance(pool)}) covers about <b>{(Math.floor((cyclesLeft ?? 0) * 10) / 10).toString()}</b>{" "}
                      {cyclesLeft !== null && cyclesLeft >= 0.95 && cyclesLeft < 1.05 ? "cycle" : "cycles"}, then it goes below $0.
                    </>
                  ) : (
                    <>Its house hold pool is already at {formatBalance(pool)}, so every cycle takes it further below $0.</>
                  )}
                </p>
              )}
              {t.share >= 0 && lowest < 0 && (
                <p className="mt-2 text-xs text-amber-700">
                  Ends the cycle up, but dips to {signed(lowest)} inside it (a segment releases more than it collects) — the pool must cover that.
                </p>
              )}

              <div className="mt-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  House hold pool after {cycles} {cycles === 1 ? "cycle" : "cycles"} (now {formatBalance(pool)})
                </p>
                <div className="flex flex-wrap gap-x-8 gap-y-1">
                  <span>
                    Current ({pct(real)}): <b className={tone(pool + cycles * r.share)}>{formatBalance(round2(pool + cycles * r.share))}</b>{" "}
                    <span className="text-xs text-slate-500">({signed(round2(cycles * r.share))})</span>
                  </span>
                  <span>
                    Testing ({test}%): <b className={tone(pool + cycles * t.share)}>{formatBalance(round2(pool + cycles * t.share))}</b>{" "}
                    <span className="text-xs text-slate-500">({signed(round2(cycles * t.share))})</span>
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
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

              <button
                type="button"
                onClick={() => setOpen((o) => ({ ...o, [v.vendorKey]: !(o[v.vendorKey] ?? true) }))}
                className="mt-3 flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
              >
                {(open[v.vendorKey] ?? true) ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Segments: current ({pct(real)}) vs testing ({test}%)
              </button>
              {(open[v.vendorKey] ?? true) && (
                <div className="mt-2 overflow-x-auto">
                  <table className="text-sm text-slate-800">
                    <thead className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="whitespace-nowrap px-2 py-1">Segment</th>
                        <th className="whitespace-nowrap px-2 py-1">Collect</th>
                        <th className="whitespace-nowrap bg-slate-50 px-2 py-1">Current release ({pct(real)})</th>
                        <th className="whitespace-nowrap bg-slate-50 px-2 py-1">Current vendor share</th>
                        <th className="whitespace-nowrap bg-indigo-50 px-2 py-1 text-indigo-700">Testing release ({test}%)</th>
                        <th className="whitespace-nowrap bg-indigo-50 px-2 py-1 text-indigo-700">Testing vendor share</th>
                        <th className="whitespace-nowrap bg-indigo-50 px-2 py-1 text-indigo-700">Testing running in cycle</th>
                      </tr>
                    </thead>
                    <tbody>
                      {t.segments.map((s, i) => {
                        const cur = r.segments[i];
                        return (
                          <tr key={i} className="border-t border-slate-100">
                            <td className="px-2 py-1 font-medium text-slate-700">{i + 1}</td>
                            <td className="px-2 py-1 text-slate-800">{formatBalance(s.collect)}</td>
                            <td className="bg-slate-50 px-2 py-1 text-slate-800">{formatBalance(cur.release)}</td>
                            <td className={`bg-slate-50 px-2 py-1 ${tone(cur.net)}`}>{signed(cur.net)}</td>
                            <td className="bg-indigo-50/60 px-2 py-1 font-medium text-slate-900">{formatBalance(s.release)}</td>
                            <td className={`bg-indigo-50/60 px-2 py-1 font-medium ${tone(s.net)}`}>{signed(s.net)}</td>
                            <td className={`bg-indigo-50/60 px-2 py-1 ${tone(s.running)}`}>{signed(s.running)}</td>
                          </tr>
                        );
                      })}
                      <tr className="border-t-2 border-slate-200 font-semibold">
                        <td className="px-2 py-1 text-slate-700">Total</td>
                        <td className="px-2 py-1 text-slate-800">{formatBalance(t.collected)}</td>
                        <td className="bg-slate-50 px-2 py-1 text-slate-800">{formatBalance(r.released)}</td>
                        <td className={`bg-slate-50 px-2 py-1 ${tone(r.share)}`}>{signed(r.share)}</td>
                        <td className="bg-indigo-50/60 px-2 py-1 text-slate-900">{formatBalance(t.released)}</td>
                        <td className={`bg-indigo-50/60 px-2 py-1 ${tone(t.share)}`}>{signed(t.share)}</td>
                        <td className="bg-indigo-50/60 px-2 py-1" />
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
        {data && vendors.length === 0 && <p className="px-3 py-6 text-center text-sm text-slate-500">No vendors yet.</p>}
      </div>
    </div>
  );
}
