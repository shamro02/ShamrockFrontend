import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveRefresh } from "./liveEvents";
import Swal from "sweetalert2";
import { Save } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, type GameHoldData, type GameHoldSettingValues, type VendorHoldRow } from "./adminApi";
import { formatBalance } from "./format";

/**
 * Game Hold (Super Admin only): EACH vendor has its own setting for its benchmark pool (all its
 * games; every game keeps its own RTP). In hold mode the benchmark pool runs through 7 segments: each
 * collects up to its amount at about its collect RTP, releases exactly its release amount at about
 * its release RTP, then sends all that's left to the house hold pool; after segment 7, segment 1
 * again. The house % on top scales the releases (keeping their shape) so they total (100 − it)% of
 * the collects. backEnd routes/admin/gameHold.ts and
 * services/houseHold.ts.
 */

type StageDraft = { collect: string; release: string; collectRtp: string; releaseRtp: string; percent: string };
type Draft = { enabled: boolean; housePercent: string; stages: StageDraft[] };

const toDraft = (s: GameHoldSettingValues): Draft => ({
  enabled: s.enabled,
  housePercent: String(s.housePercent ?? 30),
  stages: s.stages.map((st) => ({
    collect: String(st.collect),
    release: String(st.release),
    collectRtp: String(st.collectRtp ?? 60),
    releaseRtp: String(st.releaseRtp ?? 100),
    percent: String(st.percent ?? 0),
  })),
});

/** The releases as they'll be played: scaled (shape kept) to total (100 − house %)% of the collects,
 * rounded to cents with the last segment taking the difference — as the server saves them. */
function scaledReleases(d: Draft): number[] {
  const collects = d.stages.map((st) => Number(st.collect) || 0);
  const releases = d.stages.map((st) => Number(st.release) || 0);
  const p = Number(d.housePercent);
  const totalCollect = collects.reduce((a, b) => a + b, 0);
  const totalRelease = releases.reduce((a, b) => a + b, 0);
  if (!(totalRelease > 0) || !(totalCollect > 0) || !Number.isFinite(p)) return releases;
  const target = Math.round(totalCollect * (100 - p)) / 100;
  const out = releases.map((r) => Math.round((r * target * 100) / totalRelease) / 100);
  const diff = Math.round((target - out.reduce((a, b) => a + b, 0)) * 100) / 100;
  out[out.length - 1] = Math.round((out[out.length - 1] + diff) * 100) / 100;
  return out;
}

/** One pass of the segments from segment 1, starting with the pools as they are now (`pool` in
 * play, `house` kept), every collect reaching just its amount — as the server runs them. A release
 * bigger than the pool takes the rest from the house hold pool, which may go below 0. */
function preview(d: Draft, pool: number, house: number) {
  let p = Math.max(pool, 0);
  let h = house;
  const releases = scaledReleases(d);
  return d.stages.map((raw, i) => {
    const st = { collect: Number(raw.collect), release: releases[i], percent: 100 };
    const carried = p;
    const lose = Math.max(st.collect - p, 0);
    p = Math.max(p, st.collect);
    const fromHouse = Math.max(st.release - p, 0);
    h -= fromHouse;
    p += fromHouse;
    p -= Math.min(st.release, p);
    const toHouse = (p * st.percent) / 100;
    h += toHouse;
    p -= toHouse;
    return { carried, lose, fromHouse, toHouse, carriesOn: p, houseAfter: h };
  });
}

/** What's wrong with a draft, or null. Same rules as the server. */
function problem(d: Draft): string | null {
  if (!d.enabled) return null;
  const hp = Number(d.housePercent);
  if (d.housePercent === "" || !Number.isFinite(hp) || hp < 0 || hp >= 100) return "House % must be from 0 to below 100.";
  const fields = d.stages.flatMap((st) => [st.collect, st.release, st.collectRtp, st.releaseRtp]);
  if (!fields.map(Number).every(Number.isFinite) || fields.some((f) => f === "")) return "Fill in every field.";
  for (const [i, st] of d.stages.entries()) {
    const [c, r, cr, rr] = [st.collect, st.release, st.collectRtp, st.releaseRtp].map(Number);
    if (c <= 0 || r <= 0) return `Segment ${i + 1}: amounts must be above 0.`;
    if (cr < 0 || cr >= 100) return `Segment ${i + 1}: collect RTP must be below 100%.`;
    if (rr < 100 || rr > 300) return `Segment ${i + 1}: release RTP must be from 100% to 300%.`;
  }
  return null;
}

const INPUT = "w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800 disabled:bg-slate-100 disabled:text-slate-400";
const money = (n: number) => (Number.isFinite(n) ? formatBalance(n) : "—");

export function AdminGameHoldPage() {
  const [data, setData] = useState<GameHoldData | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // only the newest load counts (a slower, older answer never puts old numbers back)
  const latest = useRef(0);
  const load = useCallback(() => {
    const mine = ++latest.current;
    adminApi
      .getGameHold()
      .then((d) => {
        if (mine !== latest.current) return;
        setData(d);
        setDrafts(Object.fromEntries(d.vendors.map((v) => [v.vendorKey, toDraft(v.setting)])));
        setError(null);
      })
      .catch(() => setError("Couldn't load the game hold settings."));
  }, []);
  useEffect(load, [load]);

  // live: the pools and segments follow the players' spins and Vendor Rewards; what's being typed in
  // the settings is never touched. Not while saving: the load after it brings the saved settings.
  const refreshPools = () => {
    if (saving || !data) return;
    const mine = ++latest.current;
    adminApi
      .getGameHold()
      .then((d) => {
        if (mine !== latest.current) return;
        setData(d);
        setDrafts((old) => ({ ...Object.fromEntries(d.vendors.map((v) => [v.vendorKey, toDraft(v.setting)])), ...old }));
      })
      .catch(() => {});
  };
  useLiveRefresh(refreshPools, { delayMs: 1500, types: ["spin", "balance", "vendor"] });

  const change = (key: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [key]: { ...d[key], ...patch } }));
  const changeStage = (key: string, i: number, patch: Partial<StageDraft>) =>
    setDrafts((d) => ({ ...d, [key]: { ...d[key], stages: d[key].stages.map((st, j) => (j === i ? { ...st, ...patch } : st)) } }));

  const save = async (row: VendorHoldRow) => {
    const d = drafts[row.vendorKey];
    const issue = problem(d);
    if (issue) {
      await Swal.fire({ title: "Can't save", text: issue, icon: "warning" });
      return;
    }
    setSaving(row.vendorKey);
    try {
      await adminApi.saveGameHold(row.vendorKey, {
        enabled: d.enabled,
        housePercent: Number(d.housePercent),
        stages: d.stages.map((st) => ({
          collect: Number(st.collect),
          release: Number(st.release),
          collectRtp: Number(st.collectRtp),
          releaseRtp: Number(st.releaseRtp),
          percent: 100,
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
            <b>Hold:</b> the benchmark pool goes through <b>7 segments</b>, each with its own RTPs. A segment <b>collects</b> until the pool holds its
            collect amount (what was carried in counts, so if it already holds that much it skips straight on). Then it <b>releases exactly</b> its
            release amount, never more.
          </li>
          <li>
            If a release is bigger than what the pool holds, the difference comes from the <b>house hold pool</b>, even if that takes it
            below $0 (the house pays it in advance and gets it back from the next segments' %).
          </li>
          <li>
            After the release, <b>all</b> that's left goes to the house hold pool, and the next segment starts from $0. Only what's
            left of a <b>Vendor Reward</b> stays: it carries on to the next segments until the players have won it.
          </li>
          <li>
            <b>House %</b> is the house's share of a whole cycle. The releases you type set the <b>shape</b>; they're scaled so all 7 total
            (100 − house %) of all 7 collects. E.g. collects totalling $1,000 at 30%: the releases total $700. <b>Default</b> fills in the
            standard segments at 30% (then Save).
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
          const issue = problem(d);
          const rows = preview(d, v.hold, v.housePool);
          const played = scaledReleases(d);
          const totalCollect = d.stages.reduce((a, st) => a + (Number(st.collect) || 0), 0);
          const totalRelease = played.reduce((a, r) => a + r, 0);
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
              <div className="mt-4 flex flex-wrap items-end gap-4">
                <div>
                  <p className="mb-1 text-xs font-medium text-slate-500">House %</p>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    step="0.1"
                    disabled={!d.enabled}
                    value={d.housePercent}
                    onChange={(e) => change(v.vendorKey, { housePercent: e.target.value })}
                    className={INPUT}
                  />
                </div>
                <p className="pb-1.5 text-xs text-slate-500">
                  Players get back <b>{Number.isFinite(Number(d.housePercent)) ? Math.round((100 - Number(d.housePercent)) * 10) / 10 : "—"}%</b> of
                  each cycle: {money(totalCollect)} collected, {money(totalRelease)} released.
                </p>
                <button
                  type="button"
                  disabled={!d.enabled}
                  onClick={() => data && change(v.vendorKey, { ...toDraft(data.defaults), enabled: d.enabled })}
                  className="mb-0.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  Default
                </button>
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
                          <td className="whitespace-nowrap px-2 py-1">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              disabled={!d.enabled}
                              value={st.release}
                              onChange={(e) => changeStage(v.vendorKey, i, { release: e.target.value })}
                              className={INPUT}
                            />
                            {Math.abs(played[i] - Number(st.release)) >= 0.005 && (
                              <span className="ml-1 text-xs text-amber-700" title="Played as, after the house % scaling">
                                → {money(played[i])}
                              </span>
                            )}
                          </td>
                          {field("releaseRtp", 100, 300, "0.1")}
                          <td className="px-2 py-1 text-slate-500">100</td>
                          <td className="whitespace-nowrap px-2 py-1 text-slate-600">
                            {money(pv.lose)}
                            {pv.carried > 0 && <span className="ml-1 text-xs text-slate-400">({money(pv.carried)} carried in)</span>}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1 text-slate-600">
                            {pv.fromHouse > 0 ? money(pv.fromHouse) : "—"}
                            {pv.fromHouse > 0 && pv.houseAfter - pv.toHouse < 0 && (
                              <span className="ml-1 text-xs text-rose-600">(house at {money(pv.houseAfter - pv.toHouse)})</span>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1 text-indigo-700">{pv.toHouse > 0 ? money(pv.toHouse) : "—"}</td>
                          <td className="whitespace-nowrap px-2 py-1 text-emerald-700">{money(pv.carriesOn)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {v.setting.enabled && (v.setting.savedSegments ?? d.stages.length) < d.stages.length && (
                  <p className="mt-2 px-2 text-xs font-medium text-amber-700">
                    This vendor still plays the {v.setting.savedSegments} segments saved before. Segments {(v.setting.savedSegments ?? 0) + 1}–
                    {d.stages.length} are new: set them and Save to play all {d.stages.length} (it starts again at segment 1).
                  </p>
                )}
                <p className="mt-2 px-2 text-xs text-slate-500">
                  One pass from segment 1 with the pools as they are now ({formatBalance(v.hold)} in play, {formatBalance(v.housePool)} in the house
                  hold pool), each collect reaching just its amount. After segment {d.stages.length} the house hold pool would have{" "}
                  <b className={(rows[rows.length - 1]?.houseAfter ?? 0) < 0 ? "text-rose-600" : "text-indigo-700"}>{money(rows[rows.length - 1]?.houseAfter ?? 0)}</b> and segment 1 starts again with{" "}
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
