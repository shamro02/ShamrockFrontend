import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Lock, LockOpen, Scale } from "lucide-react";
import { apiClient } from "../api/client";
import { AdminPageHeader } from "./AdminPageHeader";
import { useDashboard } from "./dashboardContext";
import { MIN_TARGET_RTP_PERCENT, MAX_TARGET_RTP_PERCENT } from "../games/shared/rtpRules";
import { GAME_ADAPTERS, defaultTargetOf, retarget, type GameAdapter } from "./generalRtp/gameAdapters";

/**
 * General RTP — one place for the casino's overall RTP.
 *
 * The overall RTP is weighted by real money bet: a game that takes 70% of all bets counts for 70%
 * of the overall. Weights come from the spin history over the chosen window; if nothing has been
 * bet in that window, every adjustable game counts equally.
 *
 * Set a game's target by hand (and lock it), then Balance moves every unlocked game by the same
 * amount — staying within 50–92% — so the weighted overall lands on the overall target. Save writes
 * the page's settings, then re-tunes every changed game (both of its tables) with the game's own
 * code and saves them to the server, exactly like Save on that game's own RTP page.
 */

interface Overview {
  settings: { targetRtpPercent: number; windowDays: number; locked: string[]; generalLocked?: boolean };
  days: number;
  betting: { gameId: string; bet: number; win: number; spins: number }[];
  configs: { gameId: string; target: number | null; altTarget: number | null; hasConfig: boolean; hasAltConfig: boolean; useAlt: boolean }[];
}

interface Row {
  adapter: GameAdapter;
  bet: number;
  win: number;
  spins: number;
  /** Target players get now (the active table's), or the game's default if never saved. */
  savedTarget: number | null;
  useAlt: boolean;
  hasAltConfig: boolean;
}

type SaveStep = { gameId: string; name: string; status: "waiting" | "running" | "done" | "failed"; fraction: number; error?: string };

const WINDOWS = [7, 30, 90, 365];
const round2 = (n: number) => Math.round(n * 100) / 100;
const pct = (n: number | null | undefined, digits = 2) => (n === null || n === undefined || !Number.isFinite(n) ? "—" : `${n.toFixed(digits)}%`);
const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function AdminGeneralRtpPage() {
  const { base } = useDashboard();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(null);
  /** The overall target as typed (used while it's locked). */
  const [typedGeneral, setTypedGeneral] = useState(85);
  /** Locked: the overall target is fixed and Balance moves games to it. Unlocked: it follows the
   * games — change one game and the overall target moves with it. */
  const [generalLocked, setGeneralLocked] = useState(true);
  const [targets, setTargets] = useState<Record<string, number>>({});
  const [locked, setLocked] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [steps, setSteps] = useState<SaveStep[] | null>(null);
  const saving = steps !== null && steps.some((s) => s.status === "waiting" || s.status === "running");

  const load = useCallback(async (windowDays?: number) => {
    setLoadError(null);
    try {
      const { data } = await apiClient.get<Overview>("/api/admin/general-rtp", { params: windowDays ? { days: windowDays } : undefined });
      setOverview(data);
      setDays(data.days);
      return data;
    } catch {
      setLoadError("Couldn't load the overview — check the server and try again.");
      return null;
    }
  }, []);

  // First load: the page's saved settings + every game's saved target.
  useEffect(() => {
    void load().then((data) => {
      if (!data) return;
      setTypedGeneral(data.settings.targetRtpPercent);
      setGeneralLocked(data.settings.generalLocked ?? true);
      setLocked(new Set(data.settings.locked));
    });
  }, [load]);

  const rows: Row[] = useMemo(() => {
    if (!overview) return [];
    return GAME_ADAPTERS.map((adapter) => {
      const spins = overview.betting.filter((b) => adapter.spinIds.includes(b.gameId));
      const config = overview.configs.find((c) => c.gameId === adapter.gameId);
      const active = config ? (config.useAlt ? config.altTarget : config.target) : null;
      return {
        adapter,
        bet: spins.reduce((s, b) => s + b.bet, 0),
        win: spins.reduce((s, b) => s + b.win, 0),
        spins: spins.reduce((s, b) => s + b.spins, 0),
        savedTarget: active ?? config?.target ?? defaultTargetOf(adapter),
        useAlt: !!config?.useAlt,
        hasAltConfig: !!config?.hasAltConfig,
      };
    });
  }, [overview]);

  // Edited targets start from what's saved.
  useEffect(() => {
    setTargets((prev) => {
      const next = { ...prev };
      for (const r of rows) if (next[r.adapter.gameId] === undefined && r.savedTarget !== null) next[r.adapter.gameId] = r.savedTarget;
      return next;
    });
  }, [rows]);

  const totalBet = rows.reduce((s, r) => s + r.bet, 0);
  const totalWin = rows.reduce((s, r) => s + r.win, 0);
  const editable = (r: Row) => r.adapter.kind !== "own";
  /** Each game's weight in the overall: its share of the money bet (equal shares if nothing was bet). */
  const weightOf = useCallback(
    (r: Row) => {
      if (totalBet > 0) return r.bet / totalBet;
      const n = rows.filter(editable).length;
      return editable(r) && n > 0 ? 1 / n : 0;
    },
    [rows, totalBet]
  );
  const targetOf = (r: Row) => targets[r.adapter.gameId] ?? r.savedTarget;

  /** Weighted overall of the given targets (games with no known target are left out). */
  const overallOf = useCallback(
    (pick: (r: Row) => number | null) => {
      let w = 0;
      let sum = 0;
      for (const r of rows) {
        const t = pick(r);
        const weight = weightOf(r);
        if (t === null || weight <= 0) continue;
        w += weight;
        sum += weight * t;
      }
      return w > 0 ? sum / w : null;
    },
    [rows, weightOf]
  );
  const overallSaved = overallOf((r) => r.savedTarget);
  const overallNew = overallOf((r) => targetOf(r));
  const overallReal = totalBet > 0 ? (totalWin / totalBet) * 100 : null;
  const changed = rows.filter((r) => editable(r) && targetOf(r) !== null && r.savedTarget !== null && Math.abs((targetOf(r) as number) - r.savedTarget) > 1e-6);
  /** The overall target in effect: as typed when locked, else whatever the games add up to. */
  const generalTarget = generalLocked || overallNew === null ? typedGeneral : round2(overallNew);
  const offTarget = generalLocked && overallNew !== null && Math.abs(overallNew - generalTarget) > 0.05;

  /**
   * Balance: every unlocked adjustable game moves by the same amount d (clamped to the allowed
   * range), with d found by bisection so the weighted overall equals the overall target.
   */
  function balance() {
    setMessage(null);
    const free = rows.filter((r) => editable(r) && !locked.has(r.adapter.gameId) && weightOf(r) > 0);
    if (free.length === 0) {
      setMessage({ text: "Nothing to balance with — unlock at least one game that has bets in this window.", error: true });
      return;
    }
    const clamp = (t: number) => Math.min(MAX_TARGET_RTP_PERCENT, Math.max(MIN_TARGET_RTP_PERCENT, t));
    const withShift = (d: number) => (r: Row) => (free.includes(r) ? clamp((targetOf(r) as number) + d) : targetOf(r));
    let lo = -30;
    let hi = 30;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      const o = overallOf(withShift(mid)) ?? 0;
      if (o < generalTarget) lo = mid;
      else hi = mid;
    }
    const d = (lo + hi) / 2;
    const next = { ...targets };
    for (const r of free) next[r.adapter.gameId] = round2(clamp((targetOf(r) as number) + d));
    setTargets(next);
    const result = overallOf((r) => next[r.adapter.gameId] ?? r.savedTarget);
    if (result !== null && Math.abs(result - generalTarget) > 0.05) {
      setMessage({
        text: `Balanced as far as the ${MIN_TARGET_RTP_PERCENT}–${MAX_TARGET_RTP_PERCENT}% range allows: overall ${result.toFixed(2)}%. Unlock more games or change the locked ones.`,
        error: true,
      });
    } else {
      setMessage({ text: `Balanced — unlocked games moved by ${d >= 0 ? "+" : ""}${d.toFixed(2)} points. Press Save to apply.` });
    }
  }

  async function save() {
    if (saving) return;
    setMessage(null);
    const bad = changed.find((r) => {
      const t = targetOf(r) as number;
      return !(t >= MIN_TARGET_RTP_PERCENT && t <= MAX_TARGET_RTP_PERCENT);
    });
    if (bad) {
      setMessage({ text: `${bad.adapter.name}: target must be ${MIN_TARGET_RTP_PERCENT}–${MAX_TARGET_RTP_PERCENT}%.`, error: true });
      return;
    }
    try {
      await apiClient.put("/api/admin/general-rtp", { targetRtpPercent: generalTarget, windowDays: days ?? 30, locked: [...locked], generalLocked });
    } catch {
      setMessage({ text: "Couldn't save the page settings — nothing was changed.", error: true });
      return;
    }
    const plan: SaveStep[] = changed.map((r) => ({ gameId: r.adapter.gameId, name: r.adapter.name, status: "waiting", fraction: 0 }));
    setSteps(plan);
    const update = (gameId: string, patch: Partial<SaveStep>) =>
      setSteps((prev) => prev?.map((s) => (s.gameId === gameId ? { ...s, ...patch } : s)) ?? prev);

    for (const r of changed) {
      const id = r.adapter.gameId;
      const target = targetOf(r) as number;
      update(id, { status: "running" });
      try {
        const { data } = await apiClient.get<{ config: Record<string, unknown> | null; altConfig: Record<string, unknown> | null }>(
          `/api/admin/rtp-config/${id}`
        );
        type Cfg = Parameters<typeof retarget>[1];
        const hasAlt = !!data.altConfig;
        // Table 1 (and table 2 when it's been saved) — each re-tuned to the same target.
        const table1 = await retarget(r.adapter, data.config as Cfg, target, (f) => update(id, { fraction: hasAlt ? f / 2 : f }));
        await apiClient.put(`/api/admin/rtp-config/${id}`, { config: table1 });
        if (hasAlt) {
          const table2 = await retarget(r.adapter, data.altConfig as Cfg, target, (f) => update(id, { fraction: 0.5 + f / 2 }));
          await apiClient.put(`/api/admin/rtp-config/${id}?table=2`, { config: table2 });
        }
        update(id, { status: "done", fraction: 1 });
      } catch (err) {
        update(id, { status: "failed", error: err instanceof Error ? err.message : "Couldn't save" });
      }
    }
    const fresh = await load(days ?? undefined);
    if (fresh) {
      // Re-read every target from the server so the page shows exactly what's saved now.
      setTargets({});
    }
  }

  function toggleLock(gameId: string) {
    setLocked((prev) => {
      const next = new Set(prev);
      if (next.has(gameId)) next.delete(gameId);
      else next.add(gameId);
      return next;
    });
  }

  const failed = steps?.filter((s) => s.status === "failed") ?? [];
  const finished = steps !== null && !saving;

  return (
    <div>
      <AdminPageHeader
        title="General RTP"
        description="The casino's overall RTP, weighted by real money bet. Set games higher or lower; Balance keeps the overall on target."
      />

      {loadError && <div className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}</div>}

      <div className="max-w-6xl space-y-5">
        {/* Overall */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-end gap-5">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">Overall target RTP %</label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="number"
                  step="0.1"
                  min={MIN_TARGET_RTP_PERCENT}
                  max={MAX_TARGET_RTP_PERCENT}
                  value={generalTarget}
                  onChange={(e) => setTypedGeneral(Number(e.target.value))}
                  disabled={saving || !generalLocked}
                  title={generalLocked ? undefined : "Unlocked — follows the games' targets"}
                  className={`w-28 rounded-lg border px-3 py-2 text-lg font-bold [color-scheme:light] ${
                    generalLocked ? "border-slate-300 bg-white text-slate-800" : "border-emerald-300 bg-emerald-50 text-emerald-800"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => {
                    setMessage(null);
                    // Locking keeps whatever the overall is right now as the fixed target.
                    if (!generalLocked) setTypedGeneral(generalTarget);
                    setGeneralLocked((v) => !v);
                  }}
                  disabled={saving}
                  title={generalLocked ? "Locked — the overall target stays fixed; Balance moves games to it" : "Unlocked — the overall target follows the games"}
                  className={`rounded-lg p-2.5 ${generalLocked ? "bg-indigo-100 text-indigo-700" : "bg-emerald-100 text-emerald-700"}`}
                >
                  {generalLocked ? <Lock size={18} /> : <LockOpen size={18} />}
                </button>
              </div>
              <div className="mt-1 text-xs text-slate-500">{generalLocked ? "Locked — fixed target" : "Unlocked — follows the games"}</div>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">Weight games by bets in the last</label>
              <select
                value={days ?? 30}
                onChange={(e) => {
                  const d = Number(e.target.value);
                  setDays(d);
                  void load(d);
                }}
                disabled={saving}
                className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 [color-scheme:light]"
              >
                {WINDOWS.map((d) => (
                  <option key={d} value={d}>
                    {d} days
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={balance}
              disabled={saving || !overview || !generalLocked}
              title={generalLocked ? undefined : "Lock the overall target to balance the games to it"}
              className="flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-400 disabled:opacity-40"
            >
              <Scale size={16} /> Balance
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || !overview}
              className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
            >
              {saving ? "Saving…" : changed.length > 0 ? `Save (${changed.length} game${changed.length === 1 ? "" : "s"})` : "Save"}
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Stat label="Overall — saved targets" value={pct(overallSaved)} />
            <Stat label="Overall — with your changes" value={pct(overallNew)} tone={offTarget ? "warn" : "ok"} />
            <Stat label={`Real RTP paid (last ${days ?? 30} days)`} value={pct(overallReal)} />
            <Stat label={`Money bet (last ${days ?? 30} days)`} value={money(totalBet)} />
          </div>
          {offTarget && (
            <p className="mt-3 text-sm text-amber-700">
              The overall is {overallNew!.toFixed(2)}%, not {generalTarget}% — press Balance to fix it with the unlocked games.
            </p>
          )}
          {totalBet <= 0 && overview && (
            <p className="mt-3 text-sm text-slate-500">No bets in this window yet — every adjustable game counts equally.</p>
          )}
          {message && <p className={`mt-3 text-sm font-medium ${message.error ? "text-rose-600" : "text-emerald-700"}`}>{message.text}</p>}
          <p className="mt-3 text-xs text-slate-500">
            The overall is weighted by money bet: a game that takes most of the bets moves it the most. Real RTP is what was actually paid
            (won ÷ bet) — over a few hundred spins it swings a lot by luck, so judge it only on games with plenty of play. Each game can be
            set {MIN_TARGET_RTP_PERCENT}–{MAX_TARGET_RTP_PERCENT}%; its table 2 follows the same target.
          </p>
        </div>

        {/* Save progress */}
        {steps && steps.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="text-sm font-semibold text-slate-800">
              {saving ? "Re-tuning games…" : failed.length > 0 ? `Saved, but ${failed.length} game(s) failed` : "All changes saved"}
            </div>
            <ul className="mt-3 space-y-2">
              {steps.map((s) => (
                <li key={s.gameId} className="text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-slate-700">{s.name}</span>
                    <span
                      className={
                        s.status === "done" ? "text-emerald-600" : s.status === "failed" ? "text-rose-600" : s.status === "running" ? "text-indigo-600" : "text-slate-400"
                      }
                    >
                      {s.status === "done" ? "Saved ✓" : s.status === "failed" ? s.error : s.status === "running" ? `${Math.round(s.fraction * 100)}%` : "Waiting"}
                    </span>
                  </div>
                  {s.status === "running" && (
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200">
                      <div className="h-full bg-indigo-500 transition-all" style={{ width: `${s.fraction * 100}%` }} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {finished && <p className="mt-3 text-xs text-slate-500">Players get the new odds the next time they open each game.</p>}
          </div>
        )}

        {/* Games */}
        <div className="overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 shadow-[inset_0_-1px_0_#e2e8f0] sm:text-[13px]">
              <tr>
                <th className="px-3 py-2">Game</th>
                <th className="px-3 py-2 text-right">Share of bets</th>
                <th className="px-3 py-2 text-right">Spins</th>
                <th className="px-3 py-2 text-right">Real RTP</th>
                <th className="px-3 py-2 text-right">Saved target</th>
                <th className="px-3 py-2">New target</th>
                <th className="px-3 py-2 text-center">Lock</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const id = r.adapter.gameId;
                const t = targetOf(r);
                const isChanged = changed.includes(r);
                const isLocked = locked.has(id);
                const outOfRange = t !== null && !(t >= MIN_TARGET_RTP_PERCENT && t <= MAX_TARGET_RTP_PERCENT);
                return (
                  <tr key={id} className={`border-t border-slate-200 ${isChanged ? "bg-amber-50" : "even:bg-slate-50"}`}>
                    <td className="px-3 py-2">
                      {(r.adapter.pages ?? [{ name: r.adapter.name, page: r.adapter.page }]).map((p, i) => (
                        <span key={p.page}>
                          {i > 0 && " + "}
                          <Link to={p.page.replace(/^\/admin/, base)} className="font-medium text-slate-800 hover:text-indigo-600">
                            {p.name}
                          </Link>
                        </span>
                      ))}
                      <div className="text-xs text-slate-400">
                        {r.adapter.kind === "fit"
                          ? "re-tunes instantly"
                          : r.adapter.kind === "solve"
                            ? "re-tunes by simulation (~1 min)"
                            : "set on its own page"}
                        {r.useAlt && " · players on table 2"}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{pct(weightOf(r) * 100, 1)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-500">{r.spins.toLocaleString()}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{r.bet > 0 ? pct((r.win / r.bet) * 100) : "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{pct(r.savedTarget)}</td>
                    <td className="px-3 py-2">
                      {editable(r) ? (
                        <input
                          type="number"
                          step="0.1"
                          min={MIN_TARGET_RTP_PERCENT}
                          max={MAX_TARGET_RTP_PERCENT}
                          value={t ?? ""}
                          onChange={(e) => {
                            setMessage(null);
                            setTargets((prev) => ({ ...prev, [id]: Number(e.target.value) }));
                          }}
                          disabled={saving}
                          className={`w-24 rounded-lg border bg-white px-2 py-1.5 text-sm text-slate-800 [color-scheme:light] ${outOfRange ? "border-rose-500" : "border-slate-300"}`}
                        />
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center">
                      {editable(r) && (
                        <button
                          type="button"
                          onClick={() => toggleLock(id)}
                          disabled={saving}
                          title={isLocked ? "Locked — Balance won't change it" : "Unlocked — Balance may change it"}
                          className={`rounded-md p-1.5 ${isLocked ? "bg-indigo-100 text-indigo-700" : "text-slate-400 hover:bg-slate-100"}`}
                        >
                          {isLocked ? <Lock size={16} /> : <LockOpen size={16} />}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" }) {
  return (
    <div className={`rounded-lg border px-4 py-3 ${tone === "warn" ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-slate-50"}`}>
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-1 text-xl font-bold tabular-nums ${tone === "warn" ? "text-amber-700" : "text-slate-800"}`}>{value}</div>
    </div>
  );
}
