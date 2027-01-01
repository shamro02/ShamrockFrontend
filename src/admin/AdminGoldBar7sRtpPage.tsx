import { MIN_TARGET_RTP_PERCENT, MAX_TARGET_RTP_PERCENT, isTargetRtpInBand, parseWholeX } from "../games/shared/rtpRules";
import { Fragment, useEffect, useRef, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import {
  type GoldBar7sRtpConfig,
  type GoldBar7sStats,
  type PayKey,
  type TierKey,
  PAY_KEYS,
  PAY_SYMBOLS,
  LINE_COUNT,
  BRICK_TRIGGER_COUNT,
  GB7_SIMS,
  DEFAULT_GB7_TARGET_RTP_PERCENT,
  bonusChance,
  computeGoldBar7sStats,
  getGoldBar7sDefaultConfig,
  getGoldBar7sRtpConfig,
  setGoldBar7sRtpConfig,
  saveGoldBar7sRtpConfigToServer,
  syncGoldBar7sRtpConfigFromServer,
  solveGoldBar7sLoss,
} from "../games/GoldBar7s/api";
import { symbolUrl } from "../games/GoldBar7s/pixi/symbols";
import { PAY_ART, PAY_LABELS } from "../games/GoldBar7s/InfoScreen";

/** RTP is a simulation estimate (bonus rounds make wins heavy-tailed). */
const RTP_TOLERANCE = 1.5;

type Run = { kind: "solve" | "measure"; fraction: number };

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${invalid ? "border-rose-500" : "border-slate-300"}`;
}

/**
 * Gold Bar 7s RTP — symbol weights, pays (x the whole bet), the reel stop shape and the Gold Brick
 * Bonus settings. The saved config is what every player's game loads (see games/GoldBar7s/api.ts).
 * RTP is measured by simulating the real game, bonus rounds included; "Solve for target" moves only
 * the share of line wins turned into losing spins.
 */
export function AdminGoldBar7sRtpPage() {
  const [config, setConfig] = useState<GoldBar7sRtpConfig>(() => getGoldBar7sRtpConfig());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadingServer, setLoadingServer] = useState(true);
  const [savedOk, setSavedOk] = useState(false);
  const [stats, setStats] = useState<GoldBar7sStats | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [solveNote, setSolveNote] = useState<string | null>(null);
  const runId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void syncGoldBar7sRtpConfigFromServer().then(() => {
      if (cancelled) return;
      const next = getGoldBar7sRtpConfig();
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
  const valueWeightValid = config.brick.values.some((v) => v.weight > 0) && config.brick.values.every((v) => v.value >= 1);
  const rtpValid = stats !== null && Math.abs(stats.rtpPercent - config.targetRtpPercent) <= RTP_TOLERANCE;
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const brickValid = config.brick.baseChancePercent < 50 && config.brick.freeChancePercent < 50 && config.brick.freeSpins >= 1;
  const midValid = config.midStopPercent >= 0 && config.midStopPercent <= 100;
  const isValid = frequencyValid && rtpValid && run === null && targetInBand && brickValid && midValid && valueWeightValid;
  const exactBonusPercent = bonusChance(config.midStopPercent, config.brick.baseChancePercent) * 100;

  async function measure(target: GoldBar7sRtpConfig) {
    const id = ++runId.current;
    setRun({ kind: "measure", fraction: 0 });
    const result = await computeGoldBar7sStats(target, {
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
    const result = await solveGoldBar7sLoss(config, config.targetRtpPercent, (fraction) => {
      if (runId.current === id) setRun({ kind: "solve", fraction });
    });
    if (runId.current !== id) return;
    setConfig(result.config);
    setStats(result.stats);
    setRun(null);
    if (!result.reachable) {
      setSolveNote("The losing share alone can't reach the target — raise or lower the pays, the weights or the Gold Brick chance, then solve again.");
    }
  }

  function invalidate() {
    runId.current++;
    setRun(null);
    setStats(null);
    setSavedOk(false);
    setSolveNote(null);
  }

  function update(patch: (prev: GoldBar7sRtpConfig) => GoldBar7sRtpConfig) {
    invalidate();
    setConfig(patch);
  }

  const updateTier = (key: TierKey, frequencyPercent: number) =>
    update((prev) => ({ ...prev, tiers: prev.tiers.map((t) => (t.key === key ? { ...t, frequencyPercent } : t)) }));
  const updatePay = (key: PayKey, field: "x3" | "x4" | "x5", value: number) =>
    update((prev) => ({ ...prev, payouts: { ...prev.payouts, [key]: { ...prev.payouts[key], [field]: value } } }));
  const updateBrick = (patch: Partial<GoldBar7sRtpConfig["brick"]>) => update((prev) => ({ ...prev, brick: { ...prev.brick, ...patch } }));

  async function save() {
    if (!isValid || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveGoldBar7sRtpConfigToServer(config);
    } catch (err) {
      setSaveError(err instanceof Error ? `Couldn't save to the server: ${err.message}` : "Couldn't save to the server.");
      return;
    } finally {
      setSaving(false);
    }
    setGoldBar7sRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    invalidate();
    const next = getGoldBar7sDefaultConfig();
    setConfig(next);
    void measure(next);
  }

  const numberField = (label: string, value: number, onChange: (v: number) => void, step = "1", invalid = false) => (
    <div>
      <label className="block text-xs text-slate-500">{label}</label>
      <input
        type="number"
        step={step}
        min={0}
        value={value}
        onChange={(e) => onChange(step === "1" ? Math.max(0, Math.round(Number(e.target.value) || 0)) : Number(e.target.value))}
        className={`${inputClass(invalid)} mt-1 w-28`}
      />
    </div>
  );

  return (
    <div>
      <AdminPageHeader
        compact
        title="Gold Bar 7s RTP"
        gameSlugs={["gold-bar-7s"]}
        description="Saved to the server — every player's Gold Bar 7s loads this config each time the game opens. Spins still resolve in the player's browser."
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
                Brick Bonus starts: {stats.bonusPercent.toFixed(3)}% of spins (1 in {Math.round(100 / Math.max(stats.bonusPercent, 0.0001))})
              </div>
              <div className="text-slate-600">Brick Bonus pays: {stats.bonusRtpPercent.toFixed(2)}% of the RTP</div>
              <div className="text-slate-600">Average bonus: {stats.averageBonusX.toFixed(1)}x the bet</div>
              <div className="text-slate-600">Line wins turned into losses: {(config.forcedLossPercent ?? 0).toFixed(2)}%</div>
            </div>
          )}
          {!run && !stats && <p className="mt-3 text-sm text-amber-600">Changed since last measured — click "Solve for target" or "Measure current".</p>}
          {!run && stats && !rtpValid && (
            <p className="mt-2 text-sm text-rose-600">RTP is more than ±{RTP_TOLERANCE}% away from the target — click "Solve for target".</p>
          )}
          {solveNote && <p className="mt-2 text-sm font-medium text-rose-600">{solveNote}</p>}

          <p className="mt-3 text-xs text-slate-500">
            RTP is measured by simulating {GB7_SIMS.toLocaleString()} spins of the real game, every Brick Bonus included, so it can move by about 1%
            between runs. On {LINE_COUNT} lines the reels alone pay well over 100%, so "Solve for target" sets how many line wins are turned into losing
            spins; everything else stays as you set it.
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
              {PAY_KEYS.map((key) => {
                const tier = (PAY_SYMBOLS as string[]).includes(key) ? config.tiers.find((t) => t.key === key) : undefined;
                return (
                  <tr key={key} className="border-t border-slate-200 even:bg-slate-50">
                    <td className="px-3 py-1.5 font-medium text-slate-800">
                      <div className="flex items-center gap-2">
                        <div className="flex h-8 w-14 items-center justify-center gap-0.5 rounded bg-slate-100 px-0.5">
                          {PAY_ART[key].map((s) => (
                            <img key={s} src={symbolUrl(s)} alt="" className="max-h-7 min-w-0 flex-1 object-contain" />
                          ))}
                        </div>
                        {PAY_LABELS[key]}
                      </div>
                    </td>
                    <td className="px-3 py-1.5">
                      {tier ? (
                        <input
                          type="number"
                          step="0.01"
                          value={tier.frequencyPercent}
                          onChange={(e) => updateTier(tier.key, Number(e.target.value))}
                          className={inputClass(!frequencyValid)}
                        />
                      ) : (
                        <span className="text-xs text-slate-400">mixed</span>
                      )}
                    </td>
                    {(["x3", "x4", "x5"] as const).map((field) => (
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
                    ))}
                  </tr>
                );
              })}
              <tr className="border-t border-slate-200 bg-amber-50/60">
                <td className="px-3 py-1.5 font-medium text-slate-800">
                  <div className="flex items-center gap-2">
                    <img src={symbolUrl("WILD")} alt="" className="h-8 w-14 rounded bg-slate-100 object-contain" />
                    2x Wild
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
                  Substitutes for every 7 and Bar, reels 2–5 only; a winning line with a Wild pays x2.
                </td>
              </tr>
            </tbody>
          </table>
          <p className="border-t border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
            Pays are x the whole bet (whole numbers), left to right on any of the {LINE_COUNT} lines; each line pays its single best combination.
          </p>
        </div>

        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="text-sm font-semibold text-slate-800">Reel stops</div>
          <div className="mt-3 flex flex-wrap items-end gap-4">
            {numberField("Middle-row stops %", config.midStopPercent, (v) => update((prev) => ({ ...prev, midStopPercent: v })), "0.1", !midValid)}
            <p className="max-w-md text-xs text-slate-500">
              How often a reel stops with one symbol on the middle row (top and bottom empty) instead of two symbols on the top and bottom rows.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="flex items-center gap-3 text-sm font-semibold text-slate-800">
            <img src={symbolUrl("BRICK")} alt="" className="h-9 w-12 rounded object-contain" />
            Gold Brick Bonus — {BRICK_TRIGGER_COUNT}+ Gold Bricks start it
          </div>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {numberField("Chance % per slot (base)", config.brick.baseChancePercent, (v) => updateBrick({ baseChancePercent: v }), "0.01", !brickValid)}
            {numberField("Chance % per slot (free spins)", config.brick.freeChancePercent, (v) => updateBrick({ freeChancePercent: v }), "0.01", !brickValid)}
            {numberField("Free spins", config.brick.freeSpins, (v) => updateBrick({ freeSpins: v }))}
            {numberField("+ spins on 5+ bricks", config.brick.retriggerSpins, (v) => updateBrick({ retriggerSpins: v }))}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            With these settings the bonus starts on exactly {exactBonusPercent.toFixed(3)}% of spins (1 in {Math.round(100 / Math.max(exactBonusPercent, 0.0001))}).
          </p>

          <div className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Collect rounds by trigger bricks</div>
          <div className="mt-2 grid grid-cols-3 gap-3 sm:grid-cols-6">
            {config.brick.collectRounds.map((rounds, i) => (
              <Fragment key={i}>
                {numberField(`${i + BRICK_TRIGGER_COUNT} bricks`, rounds, (v) =>
                  updateBrick({ collectRounds: config.brick.collectRounds.map((r, j) => (j === i ? v : r)) })
                )}
              </Fragment>
            ))}
          </div>

          <div className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">Brick values (x the bet) and draw weights</div>
          <div className="mt-2 grid grid-cols-1 gap-3 min-[440px]:grid-cols-2 sm:grid-cols-4">
            {config.brick.values.map((v, i) => (
              <div key={i} className="flex items-end gap-2 rounded-lg border border-slate-200 p-2">
                {numberField("Value x", v.value, (value) =>
                  updateBrick({ values: config.brick.values.map((x, j) => (j === i ? { ...x, value: Math.max(1, value) } : x)) })
                )}
                {numberField(
                  "Weight",
                  v.weight,
                  (weight) => updateBrick({ values: config.brick.values.map((x, j) => (j === i ? { ...x, weight } : x)) }),
                  "0.1"
                )}
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            The trigger bricks' values plus the collect draws add up to the Brick Value; during free spins every Gold Brick pays it, and 5+ bricks add
            their values to it. A bonus where no brick lands pays the Brick Value once at the end.
          </p>
          {!valueWeightValid && <p className="mt-2 text-sm text-rose-600">At least one brick value needs a weight above 0.</p>}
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
            Reset to default ({DEFAULT_GB7_TARGET_RTP_PERCENT}%)
          </button>
          {!isValid && run === null && <span className="text-xs text-slate-500">Save unlocks when the measured RTP is on target.</span>}
          {savedOk && <div className="text-sm font-medium text-emerald-600">Saved to the server — players get it the next time the game loads.</div>}
          {saveError && <div className="text-sm font-medium text-rose-600">{saveError}</div>}
        </div>
      </div>
    </div>
  );
}
