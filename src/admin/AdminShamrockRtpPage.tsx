import { MIN_TARGET_RTP_PERCENT, MAX_TARGET_RTP_PERCENT, isTargetRtpInBand, parseWholeX } from "../games/shared/rtpRules";
import { useEffect, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { FreeSpinsPanel } from "./FreeSpinsPanel";
import { freeSpinsSharePercent, solveChanceForShare } from "./freeSpinsMath";
import { minimumWeights } from "../games/shared/bonusRoundMinimum";
import { SymbolLabel } from "./SymbolLabel";
import {
  OutcomeKey,
  ShamrockOutcomeRow,
  ShamrockRtpConfig,
  DEFAULT_SHAMROCK_TARGET_RTP_PERCENT,
  computeShamrockRtpPercent,
  fitShamrockOutcomesToTarget,
  rescaleShamrockOutcomes,
  getFreeSpinMinWin,
  getShamrockDefaultConfig,
  getShamrockRtpConfig,
  setShamrockRtpConfig,
  saveShamrockRtpConfigToServer,
  syncShamrockRtpConfigFromServer,
} from "../games/ShamrockSpin/api";
import { computeShamrockFreeSpinsRtpPercent, type ShamrockRtpConfig as ShamrockShareConfig } from "../games/ShamrockSpin/api";

/** `prev` with a new Free Spin row chance, re-fitted to the same target (the loss row absorbs it). */
function withFreeSpinPercent(prev: ShamrockShareConfig, percent: number): ShamrockShareConfig {
  const outcomes = rescaleShamrockOutcomes(
    prev.outcomes.map((o) => (o.key === "freeSpin" ? { ...o, frequencyPercent: percent } : o)),
    1
  );
  return {
    ...prev,
    outcomes: fitShamrockOutcomesToTarget(outcomes, prev.freeSpinsGranted, getFreeSpinMinWin(prev), prev.targetRtpPercent, minimumWeights(prev.freeSpinMinRange)),
  };
}

/** Free spins' share of the RTP (%). */
const shamrockShareOf = (c: ShamrockShareConfig) => freeSpinsSharePercent(computeShamrockFreeSpinsRtpPercent(c), computeShamrockRtpPercent(c));

const ASSET_BASE = "/symbols/shamrockSpin";
const SHAMROCK = `${ASSET_BASE}/Shamrock Spin.webp`;
const GREEN = `${ASSET_BASE}/Green 7.webp`;
const ORANGE = `${ASSET_BASE}/Orange 7.webp`;
const YELLOW = `${ASSET_BASE}/Yellow 7.webp`;
const TRIPLE = `${ASSET_BASE}/BAR BAR BAR.webp`;
const DOUBLE = `${ASSET_BASE}/BAR BAR.webp`;
const SINGLE = `${ASSET_BASE}/BAR.webp`;

/** Label + symbol art for every outcome row. Each winning line combo is its own row with its own
 * x values — there are no Big/Mega/Jackpot tiers in this game. */
const OUTCOME_LABELS: Record<OutcomeKey, { label: string; images: string[] }> = {
  loss: { label: "Loss", images: [] },
  freeSpin: { label: "Free Spin (bonus round trigger)", images: [`${ASSET_BASE}/Shamrock Spin 3.webp`] },
  WILD_JACKPOT: { label: "3× Shamrock Spin (wild)", images: [SHAMROCK] },
  GREEN_SEVEN: { label: "3× Green 7", images: [GREEN] },
  ORANGE_SEVEN: { label: "3× Orange 7", images: [ORANGE] },
  YELLOW_SEVEN: { label: "3× Yellow 7", images: [YELLOW] },
  TRIPLE_BAR: { label: "3× BAR BAR BAR", images: [TRIPLE] },
  DOUBLE_BAR: { label: "3× BAR BAR", images: [DOUBLE] },
  SINGLE_BAR: { label: "3× BAR", images: [SINGLE] },
  ANY_SEVENS: { label: "Any 3 Sevens (mixed)", images: [GREEN, ORANGE, YELLOW] },
  ANY_BARS: { label: "Any 3 BARs (mixed)", images: [TRIPLE, DOUBLE, SINGLE] },
  TWO_WILDS: { label: "2 Wilds + Any", images: [SHAMROCK] },
  ONE_WILD: { label: "1 Wild + Any + Any", images: [SHAMROCK] },
};

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${
    invalid ? "border-rose-500" : "border-slate-300"
  }`;
}

/**
 * Shamrock Spin is a fully offline, client-side test game (no backend) — this tab is its own
 * separate RTP control. Every winning line combo (3× Green 7, 3× BAR BAR, …) is its own row with
 * its own frequency and its own base / free-spin x values; a spin pays exactly the x value of the
 * combo the payline shows. There is no Big/Mega/Jackpot grouping and no celebration overlay. The
 * saved config *is* the live odds `spinRequest` reads from (see games/ShamrockSpin/api.ts) — a
 * change here takes effect on the very next spin.
 */
export function AdminShamrockRtpPage() {
  const [config, setConfig] = useState<ShamrockRtpConfig>(() => getShamrockRtpConfig());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** True until the server's saved config has been fetched — the page then shows that (the live
   * config every player loads), not just whatever this browser had. */
  const [loadingServer, setLoadingServer] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void syncShamrockRtpConfigFromServer().then(() => {
      if (cancelled) return;
      const next = getShamrockRtpConfig();
      const changed = JSON.stringify(next) !== JSON.stringify(config);
      if (changed) setConfig(next);
      setLoadingServer(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [savedOk, setSavedOk] = useState(false);

  const computedRtp = computeShamrockRtpPercent(config);
  const frequencySum = config.outcomes.reduce((sum, o) => sum + o.frequencyPercent, 0);
  const frequencyValid = Math.abs(frequencySum - 100) <= 0.01;
  const rtpValid = Math.abs(computedRtp - config.targetRtpPercent) <= 0.5;
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const isValid = frequencyValid && rtpValid && targetInBand;

  function updateOutcome(key: OutcomeKey, patch: Partial<ShamrockOutcomeRow>) {
    setSavedOk(false);
    setConfig((prev) => ({
      ...prev,
      outcomes: prev.outcomes.map((o) => (o.key === key ? { ...o, ...patch } : o)),
    }));
  }

  // Rescales every winning row's frequency so the config is instantly valid again at the new
  // target; x values, the free-spin trigger frequency, and freeSpinsGranted are untouched.
  function setTargetRtp(newTarget: number) {
    setSavedOk(false);
    const oldRtp = computeShamrockRtpPercent(config);
    if (!Number.isFinite(oldRtp) || oldRtp <= 0 || !Number.isFinite(newTarget) || newTarget <= 0) {
      setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget }));
      return;
    }
    const outcomes = fitShamrockOutcomesToTarget(
      config.outcomes,
      config.freeSpinsGranted,
      getFreeSpinMinWin(config),
      newTarget,
      minimumWeights(config.freeSpinMinRange)
    );
    setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget, outcomes }));
  }

  /** Saves to the database (every player's game loads it from there) and to this browser. */
  async function save() {
    if (!isValid) return;
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveShamrockRtpConfigToServer(config);
    } catch (err) {
      setSaveError(err instanceof Error ? `Couldn't save to the server: ${err.message}` : "Couldn't save to the server.");
      return;
    } finally {
      setSaving(false);
    }
    setShamrockRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    setSavedOk(false);
    setConfig(getShamrockDefaultConfig());
  }

  return (
    <div>
      <AdminPageHeader
        compact
        title="Shamrock Spin RTP"
        gameSlugs={["shamrock-spin"]}
        description="Saved to the server — every player's Shamrock Spin loads this config each time the game opens. Spins still resolve in the player's browser."
      />

      <div className="rtp-body">
        <FreeSpinsPanel
          frequencyPercent={config.outcomes.find((o) => o.key === "freeSpin")?.frequencyPercent ?? null}
          range={config.freeSpinMinRange}
          onApply={(freeSpinMinRange) => {
            setSavedOk(false);
            // Re-fit to the same target: the winning rows move, the loss row absorbs the difference.
            setConfig((prev) => ({
              ...prev,
              freeSpinMinRange,
              outcomes: fitShamrockOutcomesToTarget(
                prev.outcomes,
                prev.freeSpinsGranted,
                getFreeSpinMinWin(prev),
                prev.targetRtpPercent,
                minimumWeights(freeSpinMinRange)
              ),
            }));
          }}
          onFrequencyApply={(percent) => {
            setSavedOk(false);
            setConfig((prev) => withFreeSpinPercent(prev, percent));
          }}
          frequencyNote="the Free Spin row"
          sharePercent={shamrockShareOf(config)}
          onShareApply={(share) => {
            setSavedOk(false);
            setConfig((prev) => solveChanceForShare((p) => withFreeSpinPercent(prev, p), shamrockShareOf, share, 15, (c) => Math.abs(computeShamrockRtpPercent(c) - c.targetRtpPercent) < 0.1));
          }}
          shareNote="Free spins here include the rounds wild line wins start, so the share can't go below their part."
          rtpPercent={computedRtp}
          targetRtpPercent={config.targetRtpPercent}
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
              onChange={(e) => setTargetRtp(Math.min(MAX_TARGET_RTP_PERCENT, Number(e.target.value)))}
              className={inputClass(!rtpValid)}
            />
            {!targetInBand && (
              <span className="text-sm font-medium text-rose-600">
                Must be {MIN_TARGET_RTP_PERCENT}-{MAX_TARGET_RTP_PERCENT}%
              </span>
            )}
            <div className={`text-sm font-medium ${rtpValid ? "text-emerald-600" : "text-rose-600"}`}>
              Effective RTP: {computedRtp.toFixed(2)}%
              {rtpValid ? " ✓" : ""}
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Changing the target rescales every symbol's frequency proportionally (Loss absorbs the rest). Effective RTP
            includes free spins awarded by the Free Spin trigger and by Shamrock wilds on winning lines.
          </p>

          {!frequencyValid && (
            <p className="mt-3 text-sm text-rose-600">
              Frequencies must sum to 100% — currently {frequencySum.toFixed(2)}%.
            </p>
          )}
          {frequencyValid && !rtpValid && (
            <p className="mt-3 text-sm text-rose-600">
              Computed RTP ({computedRtp.toFixed(2)}%) doesn't match the target ({config.targetRtpPercent.toFixed(2)}%,
              ±0.5%). Adjust frequencies or x values below, or change the target to match.
            </p>
          )}
        </div>

        <div className="admin-scroll overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <table className="w-full text-sm">
            <thead className="bg-[#132f58] text-left text-xs font-semibold uppercase tracking-wide text-white sm:text-[13px]">
              <tr>
                <th className="px-3 py-2">Outcome</th>
                <th className="px-3 py-2">Frequency %</th>
                <th className="px-3 py-2">Base payout (x bet)</th>
                <th className="px-3 py-2">Free-spin payout (x bet)</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {config.outcomes.map((row) => (
                <tr key={row.key} className="border-t border-slate-200 even:bg-slate-50">
                  <td className="px-3 py-1.5 font-medium text-slate-800">
                    <SymbolLabel images={OUTCOME_LABELS[row.key].images}>{OUTCOME_LABELS[row.key].label}</SymbolLabel>
                  </td>
                  <td className="px-3 py-1.5">
                    <input
                      type="number"
                      step="0.0001"
                      value={row.frequencyPercent}
                      onChange={(e) => updateOutcome(row.key, { frequencyPercent: Number(e.target.value) })}
                      className={inputClass(!frequencyValid)}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    {row.payoutMultiplier === null ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <input
                        type="number"
                        step="1"
                min="0"
                        value={row.payoutMultiplier}
                        onChange={(e) => updateOutcome(row.key, { payoutMultiplier: parseWholeX(e.target.value) })}
                        className={inputClass()}
                      />
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    {row.freeSpinPayoutMultiplier === null ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <input
                        type="number"
                        step="1"
                min="0"
                        value={row.freeSpinPayoutMultiplier}
                        onChange={(e) => updateOutcome(row.key, { freeSpinPayoutMultiplier: parseWholeX(e.target.value) })}
                        className={inputClass()}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <label className="text-sm font-semibold text-slate-800">Free spins granted</label>
          <p className="mt-1 text-xs text-slate-500">
            Bonus spins awarded when the "Free Spin" outcome hits. Each bonus spin independently rolls its own outcome
            using the frequencies above (with the free-spin payout column); the Free Spin trigger can retrigger at half
            its normal frequency.
          </p>
          <input
            type="number"
            step="1"
            value={config.freeSpinsGranted}
            onChange={(e) => {
              setSavedOk(false);
              setConfig((prev) => ({ ...prev, freeSpinsGranted: Number(e.target.value) }));
            }}
            className={`${inputClass()} mt-2`}
          />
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
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-sky-400 hover:bg-sky-50"
          >
            Reset to default ({DEFAULT_SHAMROCK_TARGET_RTP_PERCENT}%)
          </button>
          {savedOk && (
            <div className="text-sm font-medium text-emerald-600">Saved to the server — players get it the next time the game loads.</div>
          )}
          {saveError && <div className="text-sm font-medium text-rose-600">{saveError}</div>}
        </div>
      </div>
    </div>
  );
}
