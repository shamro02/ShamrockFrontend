import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useLiveRefresh } from "./liveEvents";
import Swal from "sweetalert2";
import { ChevronRight, Info, Plus, Save, Search, Store, Trash2, TriangleAlert, X } from "lucide-react";
import { CARD, CONTROL, GRAY_HEAD, GRAY_ICON, LabelSelect, Skel } from "./tableUi";
import { Modal } from "./accountUi";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, type GameHoldData, type GameHoldSettingValues, type VendorHoldRow } from "./adminApi";
import { formatBalance } from "./format";

/**
 * Game Hold (Super Admin only): EACH vendor has its own setting for its benchmark pool (all its
 * games; every game keeps its own RTP). In hold mode the benchmark pool runs through 7 segments (more can be added): each
 * collects up to its amount at about its collect RTP, releases exactly its release amount at about
 * its release RTP, then sends all that's left to the house hold pool; after the last one, segment 1
 * again. The house % on top scales the releases (keeping their shape) so they total (100 − it)% of
 * the collects. backEnd routes/admin/gameHold.ts and
 * services/houseHold.ts.
 */

type StageDraft = { collect: string; release: string; collectRtp: string; releaseRtp: string; percent: string };
/** The standard segments (always there); the ones added after them can be deleted. */
const BASE_SEGMENTS = 7;
/** A new segment: its amounts are left for the admin to fill in. */
const NEW_SEGMENT: StageDraft = { collect: "", release: "", collectRtp: "60", releaseRtp: "100", percent: "100" };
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

const INPUT =
  "h-8 w-[76px] rounded-md border border-slate-300 bg-white px-2.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-100 disabled:text-slate-500";

type ModeFilter = "all" | "hold" | "normal";
const MODES: { id: ModeFilter; label: string }[] = [
  { id: "all", label: "All modes" },
  { id: "hold", label: "Hold" },
  { id: "normal", label: "Normal" },
];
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
  const addStage = (key: string) => setDrafts((d) => ({ ...d, [key]: { ...d[key], stages: [...d[key].stages, { ...NEW_SEGMENT }] } }));
  const removeStage = (key: string, i: number) =>
    setDrafts((d) => ({ ...d, [key]: { ...d[key], stages: d[key].stages.filter((_, j) => j !== i) } }));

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
  /** The "How it works" popup (Info button, top right). */
  const [showInfo, setShowInfo] = useState(false);
  const maxSegments = data?.maxSegments ?? 20;
  const minBetX = data?.paySpinMinBetX ?? 3;

  // filters, and the vendor whose settings are open in the popup
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all");
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !showInfo) setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, showInfo]);
  const q = search.trim().toLowerCase();
  const shown = (data?.vendors ?? []).filter(
    (v) => (!q || v.vendor.toLowerCase().includes(q)) && (modeFilter === "all" || (modeFilter === "hold") === v.setting.enabled)
  );

  return (
    <div>
      <AdminPageHeader
        title="Game Hold"
        description="Each vendor has its own setting for its benchmark pool (all its games). Every game keeps its own RTP."
        actions={
          <button
            type="button"
            onClick={() => setShowInfo(true)}
            aria-haspopup="dialog"
            className="flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-4 text-sm font-semibold text-white shadow-sm hover:brightness-110"
          >
            <Info size={17} />
            Info
          </button>
        }
      />

      {/* "How it works" — opened by the Info button */}
      {showInfo && (
        <Modal
          title="How it works"
          subtitle="Game Hold: the benchmark pool, the house hold pool and the segments."
          wide
          onClose={() => setShowInfo(false)}
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                className="flex h-10 items-center rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-5 text-sm font-semibold text-white shadow-sm hover:brightness-110"
              >
                Got it
              </button>
            </div>
          }
        >
          <div className="text-sm leading-relaxed text-slate-700 [&_b]:text-slate-900">
        <ul className="list-disc space-y-2 pl-5 marker:text-sky-500">
          <li>
            Each vendor has two pools for all its games. The <b>benchmark pool</b> is the money in play: its players' bets go in and their wins come
            out. The <b>house hold pool</b> is what the house has kept, and players can't win it.
          </li>
          <li>
            <b>Normal:</b> that vendor's games play their own RTP (set on each game's RTP page).
          </li>
          <li>
            <b>Hold:</b> the benchmark pool goes through <b>7 segments</b> (plus any you add), each with its own RTPs. A segment <b>collects</b> until the pool holds its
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
            <b>House %</b> is the house's share of a whole cycle. The releases you type set the <b>shape</b>; they're scaled so together they
            total (100 − house %) of all the collects. E.g. collects totalling $1,000 at 30%: the releases total $700. <b>Default</b> fills in the
            standard segments at 30% (then Save).
          </li>
          <li>
            While releasing, one spin never wins more than {capPercent}% of the segment's release amount or {minBetX}× its bet, whichever is bigger,
            so the money spreads over many players. Every spin stays random.
          </li>
          <li>
            Switching hold on, changing the collect / release amounts, or adding / deleting a segment starts over at <b>segment 1</b> with the benchmark pool as it is now.
            Changing only RTPs or percentages keeps the segment it's in, and they apply from the next spin. To start everything from 0, use{" "}
            <b>Reset all data</b> on the Overview page (it keeps these settings).
          </li>
        </ul>
          </div>
        </Modal>
      )}

      {/* Filters */}
      <div className="mb-3 grid grid-cols-2 gap-2 md:flex md:items-stretch">
        <label className={`col-span-2 flex items-center gap-2.5 px-3 md:w-[320px] md:flex-none ${CONTROL}`}>
          <Search size={17} className="flex-shrink-0 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendor..."
            aria-label="Search vendors"
            autoComplete="off"
            className="h-full min-w-0 flex-1 bg-transparent placeholder:text-slate-400 focus:outline-none"
          />
          {search && (
            <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="text-slate-400 hover:text-slate-600">
              <X size={16} />
            </button>
          )}
        </label>
        <LabelSelect label="Mode" labelShown="never" value={modeFilter} options={MODES} onChange={setModeFilter} className="col-span-2 md:w-[200px] md:flex-none" />
      </div>

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {/* first load: grey cards in the same grid, the same size as the real ones */}
      {!data && !error && (
        <div aria-hidden className="grid gap-3 lg:grid-cols-2">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className={`flex flex-col gap-2 px-3 py-3 sm:px-4 ${CARD}`}>
              <span className="flex items-center gap-3">
                <span className="h-9 w-9 flex-shrink-0 animate-pulse rounded-lg bg-slate-200/90" />
                <Skel className={`text-base ${i % 2 ? "w-20" : "w-28"}`} />
                <Skel className="hidden w-20 text-xs sm:inline-block" />
                <Skel className="ml-auto w-24 text-sm" />
              </span>
              <span className="sm:hidden">
                <Skel className="w-20 text-xs" />
              </span>
              <span className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-sm">
                <Skel className="w-36" />
                <Skel className="w-36" />
                <Skel className="w-28" />
              </span>
            </div>
          ))}
        </div>
      )}
      {data && data.vendors.length === 0 && (
        <div className={`flex flex-col items-center gap-1.5 px-3 py-10 text-center ${CARD}`}>
          <Store className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
          <p className="text-lg font-bold text-slate-900">No vendors yet</p>
          <p className="text-sm text-slate-500">Each vendor's Game Hold settings appear here.</p>
        </div>
      )}
      {data && data.vendors.length > 0 && shown.length === 0 && <p className={`px-3 py-8 text-center text-sm text-slate-500 ${CARD}`}>No vendors match these filters.</p>}

      <div className="grid gap-3 lg:grid-cols-2">
        {shown.map((v) => {
          const d = drafts[v.vendorKey];
          if (!d) return null;
          const issue = problem(d);
          const rows = preview(d, v.hold, v.housePool);
          const played = scaledReleases(d);
          const totalCollect = d.stages.reduce((a, st) => a + (Number(st.collect) || 0), 0);
          const totalRelease = played.reduce((a, r) => a + r, 0);
          const c = v.cycle;
          const hasAdded = d.stages.length > BASE_SEGMENTS;
          const savedCount = v.setting.savedSegments ?? d.stages.length;
          const isOpen = selected === v.vendorKey;
          const noVendor = v.vendorKey === "none";
          const status = (dark: boolean) =>
            v.setting.enabled && c ? (
              <span
                className={`flex-shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${
                  c.phase === "pay" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                }`}
              >
                Segment {c.stage} · {c.phase === "pay" ? "releasing" : "collecting"} {formatBalance(c.done)} of {formatBalance(c.amount)} · RTP ~{Math.round(c.targetRtp)}%
              </span>
            ) : (
              <span className={`flex-shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-semibold ${dark ? "bg-white/15 text-slate-100" : "bg-slate-100 text-slate-600"}`}>
                Normal play
              </span>
            );
          const pools = (dark: boolean) => (
            <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-sm ${dark ? "text-slate-300" : "text-slate-500"}`}>
              {[
                { label: "Benchmark pool", value: v.hold, cls: v.hold < 0 ? "text-rose-400" : dark ? "text-white" : "text-slate-900" },
                { label: "House hold pool", value: v.housePool, cls: dark ? "text-sky-300" : "text-indigo-700" },
                { label: "Can still pay", value: v.payable, cls: v.payable < 0 ? "text-rose-400" : dark ? "text-white" : "text-slate-900" },
              ].map((x, i) => (
                <span key={x.label} className={`whitespace-nowrap ${i > 0 ? (dark ? "sm:border-l sm:border-white/20 sm:pl-4" : "sm:border-l sm:border-slate-200 sm:pl-4") : ""}`}>
                  {x.label} <b className={`font-bold tabular-nums ${x.cls}`}>{formatBalance(x.value)}</b>
                </span>
              ))}
            </div>
          );

          const close = () => {
            if (saving !== v.vendorKey) setSelected(null);
          };

          return (
            <Fragment key={v.vendorKey}>
              {/* the card: who, its state and its pools — click to open its settings */}
              <button
                type="button"
                onClick={() => setSelected(v.vendorKey)}
                aria-haspopup="dialog"
                className={`flex w-full flex-col gap-2 px-3 py-3 text-left transition hover:border-sky-300 hover:bg-sky-50/40 sm:px-4 ${CARD}`}
              >
                <span className="flex w-full min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                    <Store size={18} />
                  </span>
                  <span className={`truncate pr-1 text-base font-bold ${noVendor ? "italic text-slate-500" : "text-slate-900"}`}>{v.vendor}</span>
                  <span className="hidden min-w-0 sm:block">{status(false)}</span>
                  <span className="ml-auto flex flex-shrink-0 items-center gap-1.5 text-sm font-medium text-slate-500">
                    <span className="hidden sm:inline">View settings</span>
                    <ChevronRight size={18} />
                  </span>
                </span>
                <span className="sm:hidden">{status(false)}</span>
                <span className="min-w-0 border-t border-slate-100 pt-2">{pools(false)}</span>
              </button>

              {isOpen && (
                <div
                  className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/50 p-2 backdrop-blur-[2px] sm:p-4"
                  onMouseDown={(e) => {
                    if (e.target === e.currentTarget) close();
                  }}
                >
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={`Game Hold settings: ${v.vendor}`}
                    className="flex max-h-[calc(100vh-1rem)] w-full max-w-[1400px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl sm:max-h-[calc(100vh-2rem)]"
                  >
                    {/* the title bar: who, its state, its pools, close */}
                    <div className={`flex flex-shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3 sm:px-4 ${GRAY_HEAD}`}>
                      <span className="flex min-w-0 items-center gap-3">
                        <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
                          <Store size={17} />
                        </span>
                        <span className={`truncate pr-1 text-base font-bold sm:text-lg ${noVendor ? "italic text-slate-300" : "text-white"}`}>{v.vendor}</span>
                        {status(true)}
                      </span>
                      <span className="order-last w-full min-w-0 lg:order-none lg:w-auto lg:border-l lg:border-white/20 lg:pl-4">{pools(true)}</span>
                      <button
                        type="button"
                        onClick={close}
                        aria-label="Close"
                        className="ml-auto flex-shrink-0 rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                      >
                        <X size={20} />
                      </button>
                    </div>

                    <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="space-y-3 px-3 py-3 sm:px-4">
                {/* Mode, House %, Default */}
                <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                  <div>
                    <p className="mb-1 text-xs font-semibold text-slate-700 sm:text-[13px]">Mode</p>
                    <div role="tablist" aria-label="Mode" className="flex h-10 w-fit items-center gap-1 rounded-lg border border-slate-300/80 bg-white p-1 shadow-sm">
                      {[false, true].map((on) => (
                        <button
                          key={String(on)}
                          type="button"
                          role="tab"
                          aria-selected={d.enabled === on}
                          onClick={() => change(v.vendorKey, { enabled: on })}
                          className={`h-full rounded-md px-5 text-sm font-semibold transition ${
                            d.enabled === on ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
                          }`}
                        >
                          {on ? "Hold" : "Normal"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label htmlFor={`house-${v.vendorKey}`} className="mb-1 block text-xs font-semibold text-slate-700 sm:text-[13px]">
                      House %
                    </label>
                    <input
                      id={`house-${v.vendorKey}`}
                      type="number"
                      min={0}
                      max={99}
                      step="0.1"
                      disabled={!d.enabled}
                      value={d.housePercent}
                      onChange={(e) => change(v.vendorKey, { housePercent: e.target.value })}
                      className={`${INPUT} h-10 w-28`}
                    />
                  </div>
                  <p className="pb-2.5 text-sm text-slate-600">
                    Players get back <b className="text-slate-900">{Number.isFinite(Number(d.housePercent)) ? Math.round((100 - Number(d.housePercent)) * 10) / 10 : "—"}%</b> of each
                    cycle: {money(totalCollect)} collected, {money(totalRelease)} released.
                  </p>
                  <button
                    type="button"
                    disabled={!d.enabled}
                    onClick={() => data && change(v.vendorKey, { ...toDraft(data.defaults), enabled: d.enabled })}
                    className={`mb-0 px-4 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${CONTROL}`}
                  >
                    Default
                  </button>
                </div>

                {/* the segments */}
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[960px] border-separate border-spacing-0 text-left text-sm">
                    <thead className="text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]">
                      <tr className="[&>th]:align-bottom [&>th]:leading-tight [&>th]:bg-slate-100 [&>th]:px-2 [&>th]:py-2 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0] [&>th:first-child]:whitespace-nowrap [&>th:first-child]:pl-4">
                        {["Seg #", "Collect to ($)", "Collect RTP (%)", "Release ($)", "Release RTP (%)", "% to house", "Players lose in collect", "From house pool", "To house pool", "Carries on"].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                        {hasAdded && <th aria-label="Delete" />}
                      </tr>
                    </thead>
                    <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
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
                              aria-label={`Segment ${i + 1} ${key}`}
                              onChange={(e) => changeStage(v.vendorKey, i, { [key]: e.target.value })}
                              className={INPUT}
                            />
                          </td>
                        );
                        return (
                          <tr key={i} className={`transition-colors hover:bg-sky-50/60 ${current ? "bg-amber-50" : i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                            <td className="whitespace-nowrap py-1 pl-4 pr-2.5 font-bold text-slate-900">
                              {i + 1}
                              {current && <span className="ml-1.5 rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">now</span>}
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
                                aria-label={`Segment ${i + 1} release`}
                                onChange={(e) => changeStage(v.vendorKey, i, { release: e.target.value })}
                                className={INPUT}
                              />
                              {Math.abs(played[i] - Number(st.release)) >= 0.005 && (
                                <span className="block text-[11px] font-medium text-amber-700" title="Played as, after the house % scaling">
                                  → {money(played[i])}
                                </span>
                              )}
                            </td>
                            {field("releaseRtp", 100, 300, "0.1")}
                            <td className="px-2 py-1 tabular-nums text-slate-700">100</td>
                            <td className="whitespace-nowrap px-2 py-1 tabular-nums text-slate-800">
                              {money(pv.lose)}
                              {pv.carried > 0 && <span className="block text-[11px] text-slate-400">({money(pv.carried)} carried in)</span>}
                            </td>
                            <td className="whitespace-nowrap px-2 py-1 tabular-nums text-slate-800">
                              {pv.fromHouse > 0 ? money(pv.fromHouse) : "—"}
                              {pv.fromHouse > 0 && pv.houseAfter - pv.toHouse < 0 && <span className="block text-[11px] text-rose-600">(house at {money(pv.houseAfter - pv.toHouse)})</span>}
                            </td>
                            <td className="whitespace-nowrap px-2 py-1 font-semibold tabular-nums text-indigo-700">{pv.toHouse > 0 ? money(pv.toHouse) : "—"}</td>
                            <td className="whitespace-nowrap px-2 py-1 font-semibold tabular-nums text-emerald-700">{money(pv.carriesOn)}</td>
                            {hasAdded && (
                              <td className="py-1 pl-2 pr-4 text-right">
                                {i >= BASE_SEGMENTS && d.enabled && (
                                  <button
                                    type="button"
                                    onClick={() => removeStage(v.vendorKey, i)}
                                    aria-label={`Delete segment ${i + 1}`}
                                    title="Delete"
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-100"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <button
                  type="button"
                  disabled={!d.enabled || d.stages.length >= maxSegments}
                  onClick={() => addStage(v.vendorKey)}
                  title={d.stages.length >= maxSegments ? `Up to ${maxSegments} segments` : undefined}
                  className={`flex items-center gap-1.5 px-4 font-medium disabled:cursor-not-allowed disabled:opacity-50 ${CONTROL}`}
                >
                  <Plus size={16} /> Add new Segment
                </button>
                {v.setting.enabled && savedCount < d.stages.length && (
                  <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                    <TriangleAlert size={15} className="mt-0.5 flex-shrink-0" />
                    This vendor still plays the {savedCount} segments saved before.{" "}
                    {savedCount + 1 === d.stages.length ? `Segment ${d.stages.length} is new: set it` : `Segments ${savedCount + 1}–${d.stages.length} are new: set them`} and Save to play all {d.stages.length} (it starts again at segment 1).
                  </p>
                )}

                {/* what one pass would do, and Save */}
                <div className="flex flex-col gap-2 rounded-lg border border-sky-100 bg-sky-50/70 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <p
                    className="flex min-w-0 items-start gap-2 text-sm text-slate-700"
                    title={`One pass from segment 1 with the pools as they are now (${formatBalance(v.hold)} in play, ${formatBalance(v.housePool)} in the house hold pool), each collect reaching just its amount.`}
                  >
                    <Info size={18} className="mt-0.5 flex-shrink-0 text-sky-600" />
                    <span>
                      After segment {d.stages.length}, house hold pool would have{" "}
                      <b className={(rows[rows.length - 1]?.houseAfter ?? 0) < 0 ? "text-rose-600" : "text-indigo-700"}>{money(rows[rows.length - 1]?.houseAfter ?? 0)}</b> and
                      segment 1 starts again with <b className="text-slate-900">{money(rows[rows.length - 1]?.carriesOn ?? 0)}</b>.
                      <span className="block text-xs text-slate-500">
                        One pass from segment 1 with the pools as they are now ({formatBalance(v.hold)} in play, {formatBalance(v.housePool)} in the house hold pool).
                      </span>
                    </span>
                  </p>
                  <div className="flex flex-shrink-0 items-center justify-end gap-3">
                    {issue && <span className="text-xs font-medium text-rose-600">{issue}</span>}
                    <button
                      type="button"
                      disabled={saving === v.vendorKey}
                      onClick={() => void save(v)}
                      className="flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-6 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
                    >
                      <Save size={16} /> {saving === v.vendorKey ? "Saving…" : "Save"}
                    </button>
                  </div>
                </div>
              </div>
                    </div>
                  </div>
                </div>
              )}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
