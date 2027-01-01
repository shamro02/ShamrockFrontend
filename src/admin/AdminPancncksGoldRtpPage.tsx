import { MIN_TARGET_RTP_PERCENT, MAX_TARGET_RTP_PERCENT, isTargetRtpInBand, parseWholeX } from "../games/shared/rtpRules";
import { useEffect, useRef, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import {
  type PancncksGoldRtpConfig,
  type PancncksGoldStats,
  type PayKey,
  type TierKey,
  CARD_SYMBOLS,
  LINE_COUNT,
  PREMIUM_SYMBOLS,
  PG_SIMS,
  DEFAULT_PG_TARGET_RTP_PERCENT,
  computePancncksGoldStats,
  getPancncksGoldDefaultConfig,
  getPancncksGoldRtpConfig,
  setPancncksGoldRtpConfig,
  savePancncksGoldRtpConfigToServer,
  syncPancncksGoldRtpConfigFromServer,
  solvePancncksGoldLoss,
} from "../games/PancncksGold/api";
import { symbolUrl } from "../games/PancncksGold/pixi/symbols";
import { PAY_LABELS } from "../games/PancncksGold/InfoScreen";

/** RTP is a simulation estimate. */
const RTP_TOLERANCE = 1.5;

type Run = { kind: "solve" | "measure"; fraction: number };

const CARD_LABELS: Record<string, string> = { A: "A", K: "K", Q: "Q", J: "J", TEN: "10" };

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${invalid ? "border-rose-500" : "border-slate-300"}`;
}

/**
 * Pancnck's Gold RTP — symbol weights, pays (x the line bet) and the odds of each multiplier a Wild
 * turns into. The saved config is what every player's game loads (see games/PancncksGold/api.ts).
 * RTP is measured by simulating the real game; "Solve for target" moves only the share of winning
 * spins turned into losing spins.
 */
export function AdminPancncksGoldRtpPage() {
  const [config, setConfig] = useState<PancncksGoldRtpConfig>(() => getPancncksGoldRtpConfig());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadingServer, setLoadingServer] = useState(true);
  const [savedOk, setSavedOk] = useState(false);
  const [stats, setStats] = useState<PancncksGoldStats | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [solveNote, setSolveNote] = useState<string | null>(null);
  const runId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void syncPancncksGoldRtpConfigFromServer().then(() => {
      if (cancelled) return;
      const next = getPancncksGoldRtpConfig();
      if (JSON.stringify(next) !== JSON.stringify(config)) {
        setConfig(next);
        void measure(next);
      }
      setLoadingServer(false);
    });
    void measure(config);
    return () => {
      cancelled = true;
      runId.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const frequencySum = config.tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const frequencyValid = Math.abs(frequencySum - 100) <= 0.01;
  const multValid = config.wildMultipliers.some((m) => m.weight > 0);
  const rtpValid = stats !== null && Math.abs(stats.rtpPercent - config.targetRtpPercent) <= RTP_TOLERANCE;
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const isValid = frequencyValid && multValid && rtpValid && run === null && targetInBand;
  const multTotal = config.wildMultipliers.reduce((s, m) => s + m.weight, 0);

  async function measure(target: PancncksGoldRtpConfig) {
    const id = ++runId.current;
    setRun({ kind: "measure", fraction: 0 });
    const result = await computePancncksGoldStats(target, {
      onProgress: (fraction) => runId.current === id && setRun({ kind: "measure", fraction }),
    });
    if (runId.current !== id) return;
    setStats(result);
    setRun(null);
  }

  async function solve() {
    const id = ++runId.current;
    setSavedOk(false);
    setSolveNote(null);
    setRun({ kind: "solve", fraction: 0 });
    const result = await solvePancncksGoldLoss(config, config.targetRtpPercent, (fraction) => {
      if (runId.current === id) setRun({ kind: "solve", fraction });
    });
    if (runId.current !== id) return;
    setConfig(result.config);
    setStats(result.stats);
    setRun(null);
    if (!result.reachable) {
      setSolveNote("The reels pay under the target even with no forced losses — raise the pays, the paying symbols' weights or the Wild, then solve again.");
    }
  }

  function invalidate() {
    runId.current++;
    setRun(null);
    setStats(null);
    setSavedOk(false);
    setSolveNote(null);
  }

  function update(patch: (prev: PancncksGoldRtpConfig) => PancncksGoldRtpConfig) {
    invalidate();
    setConfig(patch);
  }

  const updateTier = (key: TierKey, frequencyPercent: number) =>
    update((prev) => ({ ...prev, tiers: prev.tiers.map((t) => (t.key === key ? { ...t, frequencyPercent } : t)) }));
  const updatePay = (key: PayKey, field: "x3" | "x4" | "x5", value: number) =>
    update((prev) => ({ ...prev, payouts: { ...prev.payouts, [key]: { ...prev.payouts[key], [field]: value } } }));
  const updateMultiplier = (value: number, weight: number) =>
    update((prev) => ({ ...prev, wildMultipliers: prev.wildMultipliers.map((m) => (m.value === value ? { ...m, weight } : m)) }));

  async function save() {
    if (!isValid || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await savePancncksGoldRtpConfigToServer(config);
    } catch (err) {
      setSaveError(err instanceof Error ? `Couldn't save to the server: ${err.message}` : "Couldn't save to the server.");
      return;
    } finally {
      setSaving(false);
    }
    setPancncksGoldRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    invalidate();
    const next = getPancncksGoldDefaultConfig();
    setConfig(next);
    void measure(next);
  }

  const weightInput = (key: TierKey) => (
    <input
      type="number"
      step="0.01"
      value={config.tiers.find((t) => t.key === key)?.frequencyPercent ?? 0}
      onChange={(e) => updateTier(key, Number(e.target.value))}
      className={inputClass(!frequencyValid)}
    />
  );

  const payInputs = (key: PayKey) =>
    (["x3", "x4", "x5"] as const).map((field) => (
      <td key={field} className="px-3 py-1.5">
        <input
          type="number"
          step="1"
          min="0"
          value={config.payouts[key][field]}
          onChange={(e) => updatePay(key, field, parseWholeX(e.target.value))}
          className={`${inputClass()} w-20`}
        />
      </td>
    ));

  return (
    <div>
      <AdminPageHeader
        compact
        title="Pancnck's Gold RTP"
        gameSlugs={["pancncks-gold"]}
        description="Saved to the server — every player's Pancnck's Gold loads this config each time the game opens. Spins still resolve in the player's browser."
      />

      <div className="rtp-body">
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
              disabled={run !== null || !frequencyValid || !multValid || !(config.targetRtpPercent > 0)}
              className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-4 py-1.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
            >
              Solve for target
            </button>
            <button
              onClick={() => void measure(config)}
              disabled={run !== null || !frequencyValid || !multValid}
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
              <div className="text-slate-600">Average winning spin: {stats.averageWinX.toFixed(2)}x the bet</div>
              <div className="text-slate-600">Spins winning with a multiplier: {stats.multiplierWinPercent.toFixed(2)}%</div>
              <div className="text-slate-600">Reels alone (no forced losses): {stats.naturalRtpPercent.toFixed(2)}%</div>
              <div className="text-slate-600">Winning spins turned into losses: {(config.forcedLossPercent ?? 0).toFixed(2)}%</div>
            </div>
          )}
          {!run && !stats && <p className="mt-3 text-sm text-amber-600">Changed since last measured — click "Solve for target" or "Measure current".</p>}
          {!run && stats && !rtpValid && (
            <p className="mt-2 text-sm text-rose-600">RTP is more than ±{RTP_TOLERANCE}% away from the target — click "Solve for target".</p>
          )}
          {solveNote && <p className="mt-2 text-sm font-medium text-rose-600">{solveNote}</p>}

          <p className="mt-3 text-xs text-slate-500">
            RTP is measured by simulating {PG_SIMS.toLocaleString()} spins of the real game, so it can move by about 0.5% between runs. "Solve for
            target" sets how many winning spins are turned into losing spins; everything else stays as you set it.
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
              {PREMIUM_SYMBOLS.map((key) => (
                <tr key={key} className="border-t border-slate-200 even:bg-slate-50">
                  <td className="px-3 py-1.5 font-medium text-slate-800">
                    <div className="flex items-center gap-2">
                      <img src={symbolUrl(key)} alt="" className="h-8 w-10 rounded bg-slate-800 object-contain" />
                      {PAY_LABELS[key]}
                    </div>
                  </td>
                  <td className="px-3 py-1.5">{weightInput(key)}</td>
                  {payInputs(key)}
                </tr>
              ))}
              <tr className="border-t border-slate-200 bg-slate-50">
                <td className="px-3 py-1.5 font-medium text-slate-800">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-20 items-center gap-0.5 rounded bg-slate-800 px-0.5">
                      {CARD_SYMBOLS.map((s) => (
                        <img key={s} src={symbolUrl(s)} alt="" className="max-h-7 min-w-0 flex-1 object-contain" />
                      ))}
                    </div>
                    {PAY_LABELS.CARDS}
                  </div>
                </td>
                <td className="px-3 py-1.5 text-xs text-slate-400">any mix — weights below</td>
                {payInputs("CARDS")}
              </tr>
              {CARD_SYMBOLS.map((key) => (
                <tr key={key} className="border-t border-slate-100 bg-slate-50/60">
                  <td className="py-1.5 pl-10 pr-3 text-slate-700">
                    <div className="flex items-center gap-2">
                      <img src={symbolUrl(key)} alt="" className="h-7 w-8 rounded bg-slate-800 object-contain" />
                      {CARD_LABELS[key]}
                    </div>
                  </td>
                  <td className="px-3 py-1.5">{weightInput(key)}</td>
                  <td colSpan={3} className="px-3 py-1.5 text-xs text-slate-400">
                    pays as part of any 10 J Q K A
                  </td>
                </tr>
              ))}
              <tr className="border-t border-slate-200 bg-amber-50/60">
                <td className="px-3 py-1.5 font-medium text-slate-800">
                  <div className="flex items-center gap-2">
                    <img src={symbolUrl("WILD")} alt="" className="h-8 w-10 rounded bg-slate-800 object-contain" />
                    Wild
                  </div>
                </td>
                <td className="px-3 py-1.5">{weightInput("WILD")}</td>
                <td colSpan={3} className="px-3 py-2 text-xs text-slate-500">
                  Reels 2–5 only. Turns into a 2x–5x multiplier (odds below) that substitutes for every symbol.
                </td>
              </tr>
            </tbody>
          </table>
          <p className="border-t border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
            Pays are x the line bet (total bet ÷ {LINE_COUNT}, whole numbers), left to right on any of the {LINE_COUNT} lines; each line pays its single
            best combination and every winning line is added together.
          </p>
        </div>

        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="text-sm font-semibold text-slate-800">What a Wild turns into</div>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {config.wildMultipliers.map((m) => (
              <div key={m.value} className="flex items-end gap-2 rounded-lg border border-slate-200 p-2">
                <img src={symbolUrl(`X${m.value}` as "X2" | "X3" | "X4" | "X5")} alt="" className="h-9 w-12 rounded bg-slate-800 object-contain" />
                <div>
                  <label className="block text-xs text-slate-500">
                    Weight ({multTotal > 0 ? ((m.weight / multTotal) * 100).toFixed(1) : "0"}%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={m.weight}
                    onChange={(e) => updateMultiplier(m.value, Math.max(0, Number(e.target.value)))}
                    className={`${inputClass(!multValid)} mt-1 w-20`}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Multipliers on the same winning line add together (2x + 3x = 5x) and multiply that line's pay. A line made only of multipliers pays as
            Beer.
          </p>
          {!multValid && <p className="mt-2 text-sm text-rose-600">At least one multiplier needs a weight above 0.</p>}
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
            Reset to default ({DEFAULT_PG_TARGET_RTP_PERCENT}%)
          </button>
          {!isValid && run === null && <span className="text-xs text-slate-500">Save unlocks when the measured RTP is on target.</span>}
          {savedOk && <div className="text-sm font-medium text-emerald-600">Saved to the server — players get it the next time the game loads.</div>}
          {saveError && <div className="text-sm font-medium text-rose-600">{saveError}</div>}
        </div>
      </div>
    </div>
  );
}
