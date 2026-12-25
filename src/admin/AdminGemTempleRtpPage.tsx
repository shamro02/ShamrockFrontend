import { useEffect, useMemo, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { MIN_TARGET_RTP_PERCENT, MAX_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../games/shared/rtpRules";
import {
  computeGemTempleRtpPercent,
  computeGemTempleTableRtpPercent,
  getGemTempleDefaultConfig,
  getGemTempleRtpConfig,
  playTiers,
  saveGemTempleRtpConfigToServer,
  setGemTempleRtpConfig,
  syncGemTempleRtpConfigFromServer,
} from "../games/GemTemple/api";
import { EXTRA_BET_X, MULTIPLIERS, NUDGES, cleanNudgeWeights, effectiveMultiplier, rescaleTiers, type Mode, type GemTempleRtpConfig } from "../games/GemTemple/math";
import { SYMBOL_LABEL, symbolImageUrl } from "../games/GemTemple/pixi/symbols";

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm text-slate-800 ${invalid ? "border-rose-500" : "border-slate-300"}`;
}

const symbolName = (s: keyof typeof SYMBOL_LABEL) => SYMBOL_LABEL[s];

/**
 * Gem Temple RTP. The server decides every spin (normal play and hold mode) with this config:
 * each mode (normal, Extra Bet) re-fits the table's frequencies to the target RTP with its own
 * multiplier reel, so both play at the target. Pays are fixed (games/GemTemple/math.ts PAYS).
 */
export function AdminGemTempleRtpPage() {
  const [config, setConfig] = useState<GemTempleRtpConfig>(() => getGemTempleRtpConfig());
  const [loadingServer, setLoadingServer] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void syncGemTempleRtpConfigFromServer().then(() => {
      if (cancelled) return;
      setConfig(getGemTempleRtpConfig());
      setLoadingServer(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const pictures = useMemo(() => {
    const out: Record<string, string> = {};
    for (const r of config.tiers) if (r.symbol && !out[r.symbol]) out[r.symbol] = symbolImageUrl(r.symbol);
    return out;
  }, [config.tiers]);

  const tableRtp = computeGemTempleTableRtpPercent(config);
  const frequencySum = config.tiers.reduce((s, t) => s + t.frequencyPercent, 0);
  const frequencyValid = Math.abs(frequencySum - 100) <= 0.01;
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const rtpValid = Math.abs(tableRtp - config.targetRtpPercent) <= 0.5;
  const isValid = frequencyValid && targetInBand && rtpValid;

  const plays = (mode: Mode) => {
    const tiers = playTiers(config, mode);
    return { rtp: computeGemTempleRtpPercent(config, mode), loss: tiers.find((t) => !t.symbol)?.frequencyPercent ?? 0 };
  };
  const normal = plays("normal");
  const extra = plays("extra");

  function change(next: GemTempleRtpConfig) {
    setSavedOk(false);
    setConfig(next);
  }

  function setFrequency(i: number, value: number) {
    const tiers = config.tiers.map((t, j) => (j === i ? { ...t, frequencyPercent: Math.max(0, value) } : t));
    // the losing row takes what the others leave
    const wins = tiers.reduce((s, t) => (t.symbol ? s + t.frequencyPercent : s), 0);
    change({ ...config, tiers: tiers.map((t) => (t.symbol ? t : { ...t, frequencyPercent: Math.round(Math.max(0, 100 - wins) * 10000) / 10000 })) });
  }

  function setTarget(target: number) {
    const rtp = computeGemTempleTableRtpPercent(config);
    const tiers = Number.isFinite(rtp) && rtp > 0 && target > 0 ? rescaleTiers(config.tiers, target / rtp) : config.tiers;
    change({ ...config, targetRtpPercent: target, tiers });
  }

  function setWeight(mode: Mode, i: number, value: number) {
    const w = config.multiplierWeights[mode].map((x, j) => (j === i ? Math.max(0, value) : x));
    change({ ...config, multiplierWeights: { ...config.multiplierWeights, [mode]: w } });
  }

  function setNudgeWeight(i: number, value: number) {
    change({ ...config, nudgeWeights: cleanNudgeWeights(config.nudgeWeights).map((x, j) => (j === i ? Math.max(0, value) : x)) });
  }

  const nudgeWeights = cleanNudgeWeights(config.nudgeWeights);
  const reelTotal = (mode: Mode) => config.multiplierWeights[mode].reduce((s, x) => s + x, 0) + (mode === "extra" ? nudgeWeights.reduce((s, x) => s + x, 0) : 0);

  async function save() {
    if (!isValid || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveGemTempleRtpConfigToServer(config);
    } catch (err) {
      setSaveError(err instanceof Error ? `Couldn't save to the server: ${err.message}` : "Couldn't save to the server.");
      return;
    } finally {
      setSaving(false);
    }
    setGemTempleRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  return (
    <div>
      <AdminPageHeader
        title="Gem Temple RTP"
        gameSlugs={["gem-temple"]}
        description="Saved to the server. Every Gem Temple spin (normal play and hold mode) is decided on the server with this config, normal and Extra Bet each fitted to the target RTP."
      />

      <div className="max-w-4xl space-y-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm font-semibold text-slate-800">Target RTP %</label>
            <input
              type="number"
              step="0.01"
              min={MIN_TARGET_RTP_PERCENT}
              max={MAX_TARGET_RTP_PERCENT}
              value={config.targetRtpPercent}
              onChange={(e) => setTarget(Math.min(MAX_TARGET_RTP_PERCENT, Number(e.target.value)))}
              className={inputClass(!targetInBand)}
            />
            {!targetInBand && (
              <span className="text-sm font-medium text-rose-600">
                Must be {MIN_TARGET_RTP_PERCENT}-{MAX_TARGET_RTP_PERCENT}%
              </span>
            )}
            <span className={`text-sm font-medium ${rtpValid ? "text-emerald-600" : "text-rose-600"}`}>Table RTP: {tableRtp.toFixed(2)}%</span>
          </div>
          <div className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 p-3">
              <b>Normal</b> plays at {normal.rtp.toFixed(2)}% · {normal.loss.toFixed(1)}% of spins lose · average multiplier{" "}
              {effectiveMultiplier(config.multiplierWeights.normal, [], "normal").toFixed(2)}x
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <b>Extra Bet</b> (costs {EXTRA_BET_X}x) plays at {extra.rtp.toFixed(2)}% · {extra.loss.toFixed(1)}% of spins lose · worth{" "}
              {effectiveMultiplier(config.multiplierWeights.extra, nudgeWeights, "extra").toFixed(2)}x a grid win, Nudge Spins included
            </div>
          </div>
          {!frequencyValid && <p className="mt-3 text-sm text-rose-600">Frequencies must add up to 100%. Now {frequencySum.toFixed(2)}%.</p>}
          {frequencyValid && !rtpValid && (
            <p className="mt-3 text-sm text-rose-600">
              The table's RTP ({tableRtp.toFixed(2)}%) is more than 0.5 from the target. Change frequencies, or type the target again to re-fit them.
            </p>
          )}
          {loadingServer && <p className="mt-3 text-xs text-slate-500">Loading the saved config from the server…</p>}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-1 font-semibold text-slate-800">Outcomes (normal play)</h2>
          <p className="mb-3 text-xs text-slate-500">The pay is x the bet, before the multiplier reel. Extra Bet uses the same shape, re-fitted to the target.</p>
          <table className="w-full text-sm text-slate-800">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1">Outcome</th>
                <th>Pay (x bet)</th>
                <th>Frequency %</th>
              </tr>
            </thead>
            <tbody>
              {config.tiers.map((t, i) => (
                <tr key={t.key} className="border-t border-slate-100">
                  <td className="flex items-center gap-2 py-1.5">
                    {t.symbol ? <img src={pictures[t.symbol]} alt="" className="h-8 w-10 object-contain" /> : <span className="h-8 w-10" />}
                    {t.symbol ? `3 × ${symbolName(t.symbol)} on ${t.lines} line${t.lines > 1 ? "s" : ""}` : "Loss"}
                  </td>
                  <td>{t.payoutMultiplier ?? "-"}</td>
                  <td>
                    {t.symbol ? (
                      <input type="number" step="0.001" min={0} value={t.frequencyPercent} onChange={(e) => setFrequency(i, Number(e.target.value))} className={inputClass()} />
                    ) : (
                      <span className="text-slate-600">{t.frequencyPercent.toFixed(3)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-1 font-semibold text-slate-800">Multiplier reel weights</h2>
          <p className="mb-3 text-xs text-slate-500">How often the reel lands on each value. Extra Bet never lands on 1x. Ex Nudge (Extra Bet only) pays the grid at 1x and gives that many Nudge Spins: free spins at the same bet, without Ex Nudge on the reel.</p>
          <table className="w-full text-sm text-slate-800">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="py-1">Multiplier</th>
                <th>Normal</th>
                <th>Extra Bet</th>
              </tr>
            </thead>
            <tbody>
              {MULTIPLIERS.map((m, i) => (
                <tr key={m} className="border-t border-slate-100">
                  <td className="py-1.5 font-semibold">x{m}</td>
                  {(["normal", "extra"] as Mode[]).map((mode) => {
                    const w = config.multiplierWeights[mode];
                    const total = reelTotal(mode);
                    const off = mode === "extra" && m === 1;
                    return (
                      <td key={mode}>
                        {off ? (
                          <span className="text-slate-400">off</span>
                        ) : (
                          <span className="flex items-center gap-2">
                            <input type="number" step="0.01" min={0} value={w[i]} onChange={(e) => setWeight(mode, i, Number(e.target.value))} className={inputClass()} />
                            <span className="text-xs text-slate-500">{total > 0 ? ((100 * w[i]) / total).toFixed(2) : "0"}%</span>
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {NUDGES.map((n, i) => (
                <tr key={`nudge${n}`} className="border-t border-slate-100">
                  <td className="py-1.5 font-semibold">Ex Nudge {n}</td>
                  <td>
                    <span className="text-slate-400">off</span>
                  </td>
                  <td>
                    <span className="flex items-center gap-2">
                      <input type="number" step="0.01" min={0} value={nudgeWeights[i]} onChange={(e) => setNudgeWeight(i, Number(e.target.value))} className={inputClass()} />
                      <span className="text-xs text-slate-500">{reelTotal("extra") > 0 ? ((100 * nudgeWeights[i]) / reelTotal("extra")).toFixed(2) : "0"}%</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center gap-3">
          <button onClick={() => void save()} disabled={!isValid || saving} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? "Saving…" : "Save"}
          </button>
          <button onClick={() => change(getGemTempleDefaultConfig())} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">
            Reset to default
          </button>
          {savedOk && <span className="text-sm text-emerald-600">Saved ✓</span>}
          {saveError && <span className="text-sm text-rose-600">{saveError}</span>}
        </div>
      </div>
    </div>
  );
}
