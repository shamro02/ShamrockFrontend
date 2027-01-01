import { MIN_TARGET_RTP_PERCENT, MAX_TARGET_RTP_PERCENT, isTargetRtpInBand, parseWholeX } from "../games/shared/rtpRules";
import { useEffect, useRef, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import {
  Crazy7RtpConfig,
  Crazy7Stats,
  RegularSymbol,
  TierKey,
  REGULAR_SYMBOLS,
  LINE_COUNT,
  C7_SIMS,
  DEFAULT_C7_TARGET_RTP_PERCENT,
  computeCrazy7Stats,
  getCrazy7DefaultConfig,
  getCrazy7RtpConfig,
  setCrazy7RtpConfig,
  saveCrazy7RtpConfigToServer,
  syncCrazy7RtpConfigFromServer,
} from "../games/Crazy7/api";
import { solveCrazy7Loss } from "../games/Crazy7/api";
import { FreeSpinsPanel } from "./FreeSpinsPanel";
import { freeSpinsSharePercent, solveIncreasingAsync } from "./freeSpinsMath";
import { eitherAtLeast, solveIncreasing } from "./freeSpinsMath";
import type { MinRange } from "../games/shared/bonusRoundMinimum";
import { symbolUrl } from "../games/Crazy7/pixi/symbols";

const SYMBOL_LABELS: Record<RegularSymbol, string> = {
  BAR: "BAR",
  CHERRY: "Cherry",
  LEMON: "Lemon",
  APPLE: "Apple",
  WATERMELON: "Watermelon",
  GRAPES: "Grapes",
  ORANGE: "Orange",
};

/** Good Luck and 7 land on reels 2-4 only: 9 cells. */
const SCATTER_CELLS = 9;

/** RTP is a simulation estimate (free games rounds make wins heavy-tailed). */
const RTP_TOLERANCE = 1.5;

type Run = { kind: "solve" | "measure"; fraction: number };

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${invalid ? "border-rose-500" : "border-slate-300"}`;
}

/**
 * Crazy 7 RTP — the 7 paying symbols' weights, their pays (x the whole bet), and the Good Luck /
 * 7 free games settings. The saved config is what every player's game loads (see
 * games/Crazy7/api.ts). RTP is measured by simulating the real game, free games included.
 */
export function AdminCrazy7RtpPage() {
  const [config, setConfig] = useState<Crazy7RtpConfig>(() => getCrazy7RtpConfig());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadingServer, setLoadingServer] = useState(true);
  const [savedOk, setSavedOk] = useState(false);
  const [stats, setStats] = useState<Crazy7Stats | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  /** Result note of the last free spins range change. */
  const [rangeNote, setRangeNote] = useState<{ text: string; error?: boolean } | null>(null);
  const runId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void syncCrazy7RtpConfigFromServer().then(() => {
      if (cancelled) return;
      const next = getCrazy7RtpConfig();
      const changed = JSON.stringify(next) !== JSON.stringify(config);
      if (changed) {
        setConfig(next);
        void measure(next);
      }
      setLoadingServer(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const frequencySum = config.tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const frequencyValid = Math.abs(frequencySum - 100) <= 0.01;
  const rtpValid = stats !== null && Math.abs(stats.rtpPercent - config.targetRtpPercent) <= RTP_TOLERANCE;
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const scatterValid = config.scatterRules.bonusChancePercent + config.scatterRules.sevenChancePercent < 30;
  const isValid = frequencyValid && rtpValid && run === null && targetInBand && scatterValid;

  async function measure(target: Crazy7RtpConfig) {
    const id = ++runId.current;
    setRun({ kind: "measure", fraction: 0 });
    const result = await computeCrazy7Stats(target, {
      onProgress: (fraction) => runId.current === id && setRun({ kind: "measure", fraction }),
    });
    if (runId.current !== id) return;
    setStats(result);
    setRun(null);
  }

  async function solve() {
    const id = ++runId.current;
    setSavedOk(false);
    setRun({ kind: "solve", fraction: 0 });
    // The reels alone pay far over 100% with these pays, so the target is met with the losing share.
    const result = await solveCrazy7Loss(config, config.targetRtpPercent, (fraction) => {
      if (runId.current === id) setRun({ kind: "solve", fraction });
    });
    if (runId.current !== id) return;
    setConfig(result.config);
    setStats(result.stats);
    setRun(null);
  }

  useEffect(() => {
    void measure(config);
    return () => {
      runId.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function invalidate() {
    runId.current++;
    setRun(null);
    setStats(null);
    setSavedOk(false);
  }

  function updateTier(key: TierKey, frequencyPercent: number) {
    invalidate();
    setConfig((prev) => ({ ...prev, tiers: prev.tiers.map((t) => (t.key === key ? { ...t, frequencyPercent } : t)) }));
  }

  function updateSymbolPayout(symbol: RegularSymbol, patch: Partial<{ x3: number; x4: number; x5: number }>) {
    invalidate();
    setConfig((prev) => ({ ...prev, symbolPayouts: { ...prev.symbolPayouts, [symbol]: { ...prev.symbolPayouts[symbol], ...patch } } }));
  }

  function updateScatterRules(patch: Partial<Crazy7RtpConfig["scatterRules"]>) {
    invalidate();
    setConfig((prev) => ({ ...prev, scatterRules: { ...prev.scatterRules, ...patch } }));
  }

  function updateSevenGames(patch: Partial<{ x3: number; x4: number; x5: number }>) {
    invalidate();
    setConfig((prev) => ({
      ...prev,
      scatterRules: { ...prev.scatterRules, sevenFreeGames: { ...prev.scatterRules.sevenFreeGames, ...patch } },
    }));
  }

  /** Applies a change (built by `prepare`), then re-solves the losing share (forced losses) so the
   * RTP stays on target — symbol weights and pays stay as set. */
  async function applyKeepingTarget(
    prepare: (onProgress: (fraction: number) => void) => Promise<Crazy7RtpConfig> | Crazy7RtpConfig,
    doneText: string
  ) {
    setSavedOk(false);
    setRangeNote(null);
    const id = ++runId.current;
    setRun({ kind: "solve", fraction: 0 });
    const next = await prepare((f) => {
      if (runId.current === id) setRun({ kind: "solve", fraction: f * 0.4 });
    });
    if (runId.current !== id) return;
    setConfig(next);
    const result = await solveCrazy7Loss(next, next.targetRtpPercent, (f) => {
      if (runId.current === id) setRun({ kind: "solve", fraction: 0.4 + f * 0.6 });
    });
    if (runId.current !== id) return;
    setConfig(result.config);
    setStats(result.stats);
    setRun(null);
    setRangeNote(
      result.reachable
        ? { text: `${doneText} — losing spins adjusted to keep ${next.targetRtpPercent}%. Press Save to keep it.` }
        : {
            text: "Losing spins alone can't reach the target here — lower the range, the free spins chance or the pays.",
            error: true,
          }
    );
  }

  function applyFreeSpinMinRange(freeSpinMinRange: MinRange) {
    void applyKeepingTarget(() => ({ ...config, freeSpinMinRange }), `Range ${freeSpinMinRange.minX}x–${freeSpinMinRange.maxX}x applied`);
  }

  function applyFreeGamesPercent(percent: number) {
    void applyKeepingTarget(() => {
      // Good Luck and 7 chances scaled together so 3+ Good Lucks or 3+ 7s comes on exactly `percent`.
      const t = config.scatterRules.bonusChancePercent || 1;
      const j = config.scatterRules.sevenChancePercent;
      const k = solveIncreasing((x) => eitherAtLeast(SCATTER_CELLS, 3, (t * x) / 100, (j * x) / 100) * 100, percent, 0, 29.9 / (t + j));
      const round = (v: number) => Math.round(v * 1000) / 1000;
      return { ...config, scatterRules: { ...config.scatterRules, bonusChancePercent: round(t * k), sevenChancePercent: round(j * k) } };
    }, `Free spins set to ${percent}% of spins`);
  }

  /** "Free spins pay X% of the RTP": the Good Luck and 7 chances (scaled together) whose free games
   * pay that part of the target RTP — found by quick simulations (more Bonuses also make rounds
   * longer, so it can't be worked out in one step; the losing spins only touch paid spins) — then
   * the losing spins re-solved to keep the target as usual. */
  function applyFreeSpinsShare(sharePercent: number) {
    const wanted = (sharePercent / 100) * config.targetRtpPercent;
    const t = config.scatterRules.bonusChancePercent || 1;
    const j = config.scatterRules.sevenChancePercent;
    const round = (v: number) => Math.round(v * 1000) / 1000;
    const withScale = (k: number) => ({
      ...config,
      scatterRules: { ...config.scatterRules, bonusChancePercent: round(t * k), sevenChancePercent: round(j * k) },
    });
    void applyKeepingTarget(async (onProgress) => {
      const k = await solveIncreasingAsync(
        async (x) => (await computeCrazy7Stats(withScale(x), { sims: 200000, seed: 7 })).freeGamesRtpPercent,
        wanted,
        0.01,
        29.9 / (t + j),
        12,
        onProgress
      );
      return withScale(k);
    }, `Free spins set to ${sharePercent}% of the RTP`);
  }

  async function save() {
    if (!isValid || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveCrazy7RtpConfigToServer(config);
    } catch (err) {
      setSaveError(err instanceof Error ? `Couldn't save to the server: ${err.message}` : "Couldn't save to the server.");
      return;
    } finally {
      setSaving(false);
    }
    setCrazy7RtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    invalidate();
    const next = getCrazy7DefaultConfig();
    setConfig(next);
    void measure(next);
  }

  const numberField = (label: string, value: number, onChange: (v: number) => void, step = "1") => (
    <div>
      <label className="block text-xs text-slate-500">{label}</label>
      <input
        type="number"
        step={step}
        min={0}
        value={value}
        onChange={(e) => onChange(step === "1" ? parseWholeX(e.target.value) : Number(e.target.value))}
        className={`${inputClass()} mt-1 w-28`}
      />
    </div>
  );

  return (
    <div>
      <AdminPageHeader
        compact
        title="Lucky Fruit RTP"
        gameSlugs={["crazy-7"]}
        description="Saved to the server — every player's Lucky Fruit loads this config each time the game opens. Spins still resolve in the player's browser."
      />

      <div className="rtp-body">
        <FreeSpinsPanel
          frequencyPercent={stats?.freeGamesPercent ?? null}
          range={config.freeSpinMinRange}
          onApply={applyFreeSpinMinRange}
          onFrequencyApply={applyFreeGamesPercent}
          sharePercent={stats ? freeSpinsSharePercent(stats.freeGamesRtpPercent, stats.rtpPercent) : null}
          onShareApply={applyFreeSpinsShare}
          shareNote="Found by simulation (takes a little while); if it lands a little off, press Apply again to fine-tune."
          frequencyNote="the Good Luck and 7 chances per cell (reels 2-4), scaled together"
          disabled={run !== null}
          note={rangeNote && <span className={rangeNote.error ? "font-medium text-rose-600" : "font-medium text-emerald-700"}>{rangeNote.text}</span>}
        />
        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm font-semibold text-slate-800">Target RTP %</label>
            <input
              type="number"
              step="0.01"
              min={MIN_TARGET_RTP_PERCENT}
              max={MAX_TARGET_RTP_PERCENT}
              value={config.targetRtpPercent}
              onChange={(e) => {
                setSavedOk(false);
                setConfig((prev) => ({ ...prev, targetRtpPercent: Math.min(MAX_TARGET_RTP_PERCENT, Number(e.target.value)) }));
              }}
              disabled={run !== null}
              className={inputClass(stats !== null && !rtpValid)}
            />
            {!targetInBand && (
              <span className="text-sm font-medium text-rose-600">
                Must be {MIN_TARGET_RTP_PERCENT}-{MAX_TARGET_RTP_PERCENT}%
              </span>
            )}
            <button
              onClick={() => void solve()}
              disabled={run !== null || !frequencyValid || !(config.targetRtpPercent > 0)}
              className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-4 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
            >
              Solve for target
            </button>
            <button
              onClick={() => void measure(config)}
              disabled={run !== null || !frequencyValid}
              className="rounded-lg border border-slate-300 px-4 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
            >
              Measure current
            </button>
          </div>

          {run && (
            <div className="mt-4">
              <div className="text-xs text-slate-500">
                {run.kind === "solve" ? "Solving" : "Measuring"} — simulating spins… {Math.round(run.fraction * 100)}%
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full bg-indigo-500 transition-all" style={{ width: `${run.fraction * 100}%` }} />
              </div>
            </div>
          )}

          {!run && stats && (
            <div className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <div className={`font-medium ${rtpValid ? "text-emerald-600" : "text-rose-600"}`}>
                Effective RTP: {stats.rtpPercent.toFixed(2)}%{rtpValid ? " ✓" : ""}
              </div>
              <div className="text-slate-600">Losing spins: {stats.lossPercent.toFixed(2)}%</div>
              <div className="text-slate-600">
                Free games start: {stats.freeGamesPercent.toFixed(2)}% of spins (1 in {Math.round(100 / Math.max(stats.freeGamesPercent, 0.0001))})
              </div>
              <div className="text-slate-600">Free games pay: {stats.freeGamesRtpPercent.toFixed(2)}% of the RTP</div>
              <div className="text-slate-600">Line wins turned into losses: {(config.forcedLossPercent ?? 0).toFixed(2)}%</div>
            </div>
          )}
          {!run && !stats && <p className="mt-3 text-sm text-amber-600">Changed since last measured — click "Solve for target" or "Measure current".</p>}
          {!run && stats && !rtpValid && (
            <p className="mt-2 text-sm text-rose-600">RTP is more than ±{RTP_TOLERANCE}% away from the target — click "Solve for target".</p>
          )}

          <p className="mt-3 text-xs text-slate-500">
            RTP is measured by simulating {C7_SIMS.toLocaleString()} spins of the real game, every free games round included, so it can move by about 1%
            between runs. On {LINE_COUNT} lines the reels alone pay well over 100%, so "Solve for target" sets how many
            line wins are turned into losing spins; the symbol weights, pays and the Good Luck / 7 settings stay as you set them.
          </p>
          {!frequencyValid && <p className="mt-3 text-sm text-rose-600">Weights must sum to 100% — currently {frequencySum.toFixed(2)}%.</p>}
        </div>

        <div className="admin-scroll overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <table className="w-full text-sm">
            <thead className="bg-[#132f58] text-left text-xs font-semibold uppercase tracking-wide text-white sm:text-[13px]">
              <tr>
                <th className="px-3 py-2">Symbol</th>
                <th className="px-3 py-2">Weight %</th>
                <th className="px-3 py-2">X3</th>
                <th className="px-3 py-2">X4</th>
                <th className="px-3 py-2">X5</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {REGULAR_SYMBOLS.map((symbol) => {
                const tier = config.tiers.find((t) => t.key === symbol)!;
                return (
                  <tr key={symbol} className="border-t border-slate-200 even:bg-slate-50">
                    <td className="px-3 py-1.5 font-medium text-slate-800">
                      <div className="flex items-center gap-2">
                        <img src={symbolUrl(symbol)} alt="" className="h-8 w-8 rounded bg-slate-100 object-contain" />
                        {SYMBOL_LABELS[symbol]}
                      </div>
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        type="number"
                        step="0.01"
                        value={tier.frequencyPercent}
                        onChange={(e) => updateTier(symbol, Number(e.target.value))}
                        className={inputClass(!frequencyValid)}
                      />
                    </td>
                    {(["x3", "x4", "x5"] as const).map((field) => (
                      <td key={field} className="px-3 py-1.5">
                        <input
                          type="number"
                          step="1"
                          min="0"
                          value={config.symbolPayouts[symbol][field]}
                          onChange={(e) => updateSymbolPayout(symbol, { [field]: parseWholeX(e.target.value) })}
                          className={`${inputClass()} w-20`}
                        />
                      </td>
                    ))}
                  </tr>
                );
              })}
              <tr className="border-t border-slate-200 bg-amber-50/60">
                <td className="px-3 py-1.5 font-medium text-slate-800">
                  <div className="flex items-center gap-2">
                    <img src={symbolUrl("WILD")} alt="" className="h-8 w-9 rounded bg-slate-100 object-contain" />
                    WILD
                  </div>
                </td>
                <td className="px-3 py-1.5">
                  <input
                    type="number"
                    step="0.01"
                    value={config.tiers.find((t) => t.key === "WILD")?.frequencyPercent ?? 0}
                    onChange={(e) => updateTier("WILD", Number(e.target.value))}
                    className={inputClass(!frequencyValid)}
                  />
                </td>
                <td colSpan={3} className="px-3 py-2 text-xs text-slate-500">
                  Bell — substitutes for every paying symbol (not Good Luck / 7), reels 2–5 only, no pay of its own.
                </td>
              </tr>
            </tbody>
          </table>
          <p className="border-t border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
            Pays are x the whole bet (win = bet × x, whole numbers), left to right on any of the {LINE_COUNT} lines; every winning line is added together.
          </p>
        </div>

        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="flex items-center gap-3 text-sm font-semibold text-slate-800">
            <img src={symbolUrl("BONUS")} alt="" className="h-9 w-10 rounded object-contain" />
            Good Luck (bonus, reels 2–4) — 3+ start free games; each Good Luck during free games adds free games
          </div>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
            {numberField("Chance % (per cell)", config.scatterRules.bonusChancePercent, (v) => updateScatterRules({ bonusChancePercent: v }), "0.01")}
            {numberField("Free games (3+)", config.scatterRules.bonusFreeGames, (v) => updateScatterRules({ bonusFreeGames: v }))}
            {numberField("+ per Good Luck in free games", config.scatterRules.bonusExtraFreeGames, (v) => updateScatterRules({ bonusExtraFreeGames: v }))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="flex items-center gap-3 text-sm font-semibold text-slate-800">
            <img src={symbolUrl("SEVEN")} alt="" className="h-9 w-10 rounded object-contain" />
            7 (scatter, reels 2–4) — 3 / 4 / 5+ start free games (never appears during free games)
          </div>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {numberField("Chance % (per cell)", config.scatterRules.sevenChancePercent, (v) => updateScatterRules({ sevenChancePercent: v }), "0.01")}
            {numberField("3 × 7", config.scatterRules.sevenFreeGames.x3, (v) => updateSevenGames({ x3: v }))}
            {numberField("4 × 7", config.scatterRules.sevenFreeGames.x4, (v) => updateSevenGames({ x4: v }))}
            {numberField("5+ × 7", config.scatterRules.sevenFreeGames.x5, (v) => updateSevenGames({ x5: v }))}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Good Luck and 7 are rolled on every reel 2–4 cell at their own chance, before the symbol weights. Neither pays a prize. Both on the same
            spin add their free games together. Every free games round pays at least a random 4x–10x of the bet.
          </p>
          {!scatterValid && <p className="mt-2 text-sm text-rose-600">Good Luck + 7 chance must stay under 30%.</p>}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => void save()}
            disabled={!isValid || saving || loadingServer}
            className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
          >
            {saving ? "Saving…" : loadingServer ? "Loading…" : "Save"}
          </button>
          <button
            onClick={resetToDefault}
            disabled={run !== null}
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-sky-400 hover:bg-sky-50 disabled:opacity-40"
          >
            Reset to default ({DEFAULT_C7_TARGET_RTP_PERCENT}%)
          </button>
          {!isValid && run === null && <span className="text-xs text-slate-500">Save unlocks when the measured RTP is on target.</span>}
          {savedOk && <div className="text-sm font-medium text-emerald-600">Saved to the server — players get it the next time the game loads.</div>}
          {saveError && <div className="text-sm font-medium text-rose-600">{saveError}</div>}
        </div>
      </div>
    </div>
  );
}
