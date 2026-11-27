import { useCallback, useEffect, useState } from "react";
import Swal from "sweetalert2";
import { Save } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, type GameHoldData, type GameHoldSettingValues, type VendorHoldRow } from "./adminApi";
import { formatBalance } from "./format";

/**
 * Game Hold (Super Admin only): EACH vendor has its own setting for its benchmark pool (all its
 * games; every game keeps its own RTP). In hold mode the benchmark pool runs through 4 segments: each
 * collects up to its amount at about its collect RTP, releases exactly its release amount at about
 * its release RTP, then sends its % of what's left to the house hold pool and carries the rest into
 * the next segment; after segment 4, segment 1 again. backEnd routes/admin/gameHold.ts and
 * services/houseHold.ts.
 */

type StageDraft = { collect: string; release: string; collectRtp: string; releaseRtp: string; percent: string };
type Draft = { enabled: boolean; stages: StageDraft[] };

const toDraft = (s: GameHoldSettingValues): Draft => ({
  enabled: s.enabled,
  stages: s.stages.map((st) => ({
    collect: String(st.collect),
    release: String(st.release),
    collectRtp: String(st.collectRtp ?? 40),
    releaseRtp: String(st.releaseRtp ?? 120),
    percent: String(st.percent ?? 0),
  })),
});

const nums = (st: StageDraft) => ({ collect: Number(st.collect), release: Number(st.release), percent: Number(st.percent) || 0 });

/** One pass of the 4 segments from segment 1, starting with the pools as they are now (`pool` in
 * play, `house` kept), every collect reaching just its amount — as the server runs them. */
function preview(d: Draft, pool: number, house: number) {
  let p = Math.max(pool, 0);
  let h = Math.max(house, 0);
  return d.stages.map((raw) => {
    const st = nums(raw);
    const carried = p;
    const lose = Math.max(st.collect - p, 0);
    p = Math.max(p, st.collect);
    const fromHouse = Math.min(Math.max(st.release - p, 0), h);
    const short = Math.max(st.release - p - h, 0);
    h -= fromHouse;
    p += fromHouse;
    p -= Math.min(st.release, p);
    const toHouse = (p * st.percent) / 100;
    h += toHouse;
    p -= toHouse;
    return { carried, lose, fromHouse, short, toHouse, carriesOn: p, houseAfter: h };
  });
}

/** The server's check: two passes of the segments; a release that would need more from the house
 * hold pool than it has then → the message. */
function planProblem(d: Draft, pool: number, house: number): string | null {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  let p = Math.max(pool, 0);
  let h = Math.max(house, 0);
  for (let loop = 0; loop < 2; loop++) {
    for (const [i, raw] of d.stages.entries()) {
      const st = nums(raw);
      p = Math.max(p, st.collect);
      if (st.release > p + 1e-6) {
        const need = st.release - p;
        if (need > h + 1e-6) {
          return `Segment ${i + 1}: it releases ${r2(st.release)} but would hold only ${r2(p)}, and the house hold pool would have ${r2(h)} — not the ${r2(need)} more it needs.`;
        }
        h -= need;
        p += need;
      }
      p -= st.release;
      const keep = (p * st.percent) / 100;
      h += keep;
      p -= keep;
    }
  }
  return null;
}

/** What's wrong with a draft, or null. Same rules as the server. */
function problem(d: Draft, pool: number, house: number): string | null {
  if (!d.enabled) return null;
  const fields = d.stages.flatMap((st) => [st.collect, st.release, st.collectRtp, st.releaseRtp, st.percent]);
  if (!fields.map(Number).every(Number.isFinite) || fields.some((f) => f === "")) return "Fill in every field.";
  for (const [i, st] of d.stages.entries()) {
    const [c, r, cr, rr, pc] = [st.collect, st.release, st.collectRtp, st.releaseRtp, st.percent].map(Number);
    if (c <= 0 || r <= 0) return `Segment ${i + 1}: amounts must be above 0.`;
    if (pc < 0 || pc > 100) return `Segment ${i + 1}: % to house must be from 0 to 100.`;
    if (cr < 0 || cr >= 100) return `Segment ${i + 1}: collect RTP must be below 100%.`;
    if (rr <= 100 || rr > 300) return `Segment ${i + 1}: release RTP must be above 100% (up to 300%).`;
  }
  return planProblem(d, pool, house);
}

const INPUT = "w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800 disabled:bg-slate-100 disabled:text-slate-400";
const money = (n: number) => (Number.isFinite(n) ? formatBalance(n) : "—");

export function AdminGameHoldPage() {
  const [data, setData] = useState<GameHoldData | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    adminApi
      .getGameHold()
      .then((d) => {
        setData(d);
        setDrafts(Object.fromEntries(d.vendors.map((v) => [v.vendorKey, toDraft(v.setting)])));
        setError(null);
      })
      .catch(() => setError("Couldn't load the game hold settings."));
  }, []);
  useEffect(load, [load]);

  const change = (key: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [key]: { ...d[key], ...patch } }));
  const changeStage = (key: string, i: number, patch: Partial<StageDraft>) =>
    setDrafts((d) => ({ ...d, [key]: { ...d[key], stages: d[key].stages.map((st, j) => (j === i ? { ...st, ...patch } : st)) } }));

  const save = async (row: VendorHoldRow) => {
    const d = drafts[row.vendorKey];
    const issue = problem(d, row.hold, row.housePool);
    if (issue) {
      await Swal.fire({ title: "Can't save", text: issue, icon: "warning" });
      return;
    }
    setSaving(row.vendorKey);
    try {
      await adminApi.saveGameHold(row.vendorKey, {
        enabled: d.enabled,
        stages: d.stages.map((st) => ({
          collect: Number(st.collect),
          release: Number(st.release),
          collectRtp: Number(st.collectRtp),
          releaseRtp: Number(st.releaseRtp),
          percent: Number(st.percent) || 0,
        })),
      });
      await Swal.fire({ title: "Saved", text: `${row.vendor}: ${d.enabled ? "hold mode on" : "plays normally"}.`, icon: "success", timer: 1600 });
      load();
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Please try again.";
      await Swal.fire({ title: "Couldn't save", text: msg, icon: "error" });
    } finally {
      setSaving(null);
    }
  };

  const capPercent = data?.paySpinCapPercent ?? 20;
  const minBetX = data?.paySpinMinBetX ?? 3;

  return (
    <div>
      <AdminPageHeader
        title="Game Hold"
        description="Each vendor has its own setting for its benchmark pool (all its games). Every game keeps its own RTP."
      />

      <div className="mb-5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
        <p className="font-semibold">How it works</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          <li>
            Each vendor has two pools for all its games. The <b>benchmark pool</b> is the money in play: its players' bets go in and their wins come
            out. The <b>house hold pool</b> is what the house has kept, and players can't win it.
          </li>
          <li>
            <b>Normal:</b> that vendor's games play their own RTP (set on each game's RTP page).
          </li>
          <li>
            <b>Hold:</b> the benchmark pool goes through <b>4 segments</b>, each with its own RTPs. A segment <b>collects</b> until the pool holds its
            collect amount (what was carried in counts, so if it already holds that much it skips straight on). Then it <b>releases exactly</b> its
            release amount, never more.
          </li>
          <li>
            If a release is bigger than what the pool holds, the difference comes from the <b>house hold pool</b>. If the house hold pool wouldn't have
            enough, the settings can't be saved.
          </li>
          <li>
            After the release, the segment's <b>% to house</b> of what's left goes to the house hold pool, and the rest carries into the next segment
            (after segment 4, segment 1). E.g. 300 left at 50%: 150 to the house hold pool, 150 into segment 1.
          </li>
          <li>
            While releasing, one spin never wins more than {capPercent}% of the segment's release amount or {minBetX}× its bet, whichever is bigger,
            so the money spreads over many players. Every spin stays random.
          </li>
          <li>
            Switching hold on, or changing the collect / release amounts, starts over at <b>segment 1</b> with the benchmark pool as it is now.
            Changing only RTPs or percentages keeps the segment it's in, and they apply from the next spin. To start everything from 0, use{" "}
            <b>Reset all data</b> on the Overview page (it keeps these settings).
          </li>
        </ul>
      </div>

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {!data && !error && <p className="px-3 py-6 text-center text-sm text-slate-500">Loading…</p>}
      {data && data.vendors.length === 0 && <p className="px-3 py-6 text-center text-sm text-slate-500">No vendors yet.</p>}

      <div className="space-y-4">
        {data?.vendors.map((v) => {
          const d = drafts[v.vendorKey];
          if (!d) return null;
          const issue = problem(d, v.hold, v.housePool);
          const rows = preview(d, v.hold, v.housePool);
          const c = v.cycle;
          return (
            <div key={v.vendorKey} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <p className={`text-base font-semibold ${v.vendorKey === "none" ? "italic text-slate-500" : "text-slate-800"}`}>{v.vendor}</p>
                <p className="text-sm text-slate-500">
                  Benchmark pool: <b className={v.hold < 0 ? "text-rose-600" : "text-slate-800"}>{formatBalance(v.hold)}</b>
                </p>
                <p className="text-sm text-slate-500">
                  House hold pool: <b className="text-indigo-700">{formatBalance(v.housePool)}</b>
                </p>
                <p className="text-sm text-slate-500">
                  Can still pay: <b className={v.payable < 0 ? "text-rose-600" : "text-slate-800"}>{formatBalance(v.payable)}</b>
                </p>
                {v.setting.enabled && c ? (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${c.phase === "pay" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}
                  >
                    Segment {c.stage} · {c.phase === "pay" ? "releasing" : "collecting"} {formatBalance(c.done)} of {formatBalance(c.amount)} · RTP ~
                    {Math.round(c.targetRtp)}%
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">normal play</span>
                )}
              </div>

              <div className="mt-4">
                <p className="mb-1 text-xs font-medium text-slate-500">Mode</p>
                <div className="flex w-fit gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                  {[false, true].map((on) => (
                    <button
                      key={String(on)}
                      type="button"
                      onClick={() => change(v.vendorKey, { enabled: on })}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                        d.enabled === on ? (on ? "bg-amber-500 text-white" : "bg-slate-600 text-white") : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      {on ? "Hold" : "Normal"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="text-sm">
                  <thead className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      {[
                        "Segment",
                        "Collect to ($)",
                        "Collect RTP (%)",
                        "Release ($)",
                        "Release RTP (%)",
                        "% to house",
                        "Players lose in collect",
                        "From house pool",
                        "To house pool",
                        "Carries on",
                      ].map((h) => (
                        <th key={h} className="whitespace-nowrap px-2 py-1">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {d.stages.map((st, i) => {
                      const pv = rows[i];
                      const current = v.setting.enabled && c?.stage === i + 1;
                      const field = (key: keyof StageDraft, min: number, max: number | undefined, step: string) => (
                        <td className="px-2 py-1">
                          <input
                            type="number"
                            min={min}
                            max={max}
                            step={step}
                            disabled={!d.enabled}
                            value={st[key]}
                            onChange={(e) => changeStage(v.vendorKey, i, { [key]: e.target.value })}
                            className={INPUT}
                          />
                        </td>
                      );
                      return (
                        <tr key={i} className={current ? "bg-amber-50" : ""}>
                          <td className="whitespace-nowrap px-2 py-1 font-medium text-slate-700">
                            {i + 1}
                            {current && <span className="ml-1 text-xs text-amber-700">(now)</span>}
                          </td>
                          {field("collect", 0, undefined, "0.01")}
                          {field("collectRtp", 0, 99, "0.1")}
                          {field("release", 0, undefined, "0.01")}
                          {field("releaseRtp", 101, 300, "0.1")}
                          {field("percent", 0, 100, "0.1")}
                          <td className="whitespace-nowrap px-2 py-1 text-slate-600">
                            {money(pv.lose)}
                            {pv.carried > 0 && <span className="ml-1 text-xs text-slate-400">({money(pv.carried)} carried in)</span>}
                          </td>
                          <td className={`whitespace-nowrap px-2 py-1 ${pv.short > 0 ? "text-rose-600" : "text-slate-600"}`}>
                            {pv.fromHouse > 0 ? money(pv.fromHouse) : "—"}
                            {pv.short > 0 && <span className="ml-1 text-xs">({money(pv.short)} short)</span>}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1 text-indigo-700">{pv.toHouse > 0 ? money(pv.toHouse) : "—"}</td>
                          <td className="whitespace-nowrap px-2 py-1 text-emerald-700">{money(pv.carriesOn)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="mt-2 px-2 text-xs text-slate-500">
                  One pass from segment 1 with the pools as they are now ({formatBalance(v.hold)} in play, {formatBalance(v.housePool)} in the house
                  hold pool), each collect reaching just its amount. After segment 4 the house hold pool would have{" "}
                  <b className="text-indigo-700">{money(rows[rows.length - 1]?.houseAfter ?? 0)}</b> and segment 1 starts again with{" "}
                  <b>{money(rows[rows.length - 1]?.carriesOn ?? 0)}</b>.
                </p>
              </div>

              <div className="mt-3 flex items-center justify-end gap-2">
                {issue && <span className="text-xs text-rose-600">{issue}</span>}
                <button
                  type="button"
                  disabled={saving === v.vendorKey}
                  onClick={() => void save(v)}
                  className="inline-flex items-center gap-1 rounded-md bg-indigo-500 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  <Save size={13} /> {saving === v.vendorKey ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
