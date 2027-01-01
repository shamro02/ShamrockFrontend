import { MIN_TARGET_RTP_PERCENT, MAX_TARGET_RTP_PERCENT, fitFrequencies, isTargetRtpInBand, parseWholeX } from "../games/shared/rtpRules";
import { FreeSpinsPanel } from "./FreeSpinsPanel";
import { freeSpinsSharePercent, solveChanceForShare } from "./freeSpinsMath";
import type { MinRange } from "../games/shared/bonusRoundMinimum";
import { useEffect, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import {
  Buffalo777RtpConfig,
  Buffalo777TierKey,
  DEFAULT_BUFFALO_TARGET_RTP_PERCENT,
  computeBuffaloRtpPercent,
  getBuffaloDefaultConfig,
  getBuffaloRtpConfig,
  rescaleBuffaloTiers,
  setBuffaloRtpConfig,
  saveBuffaloRtpConfigToServer,
  syncBuffaloRtpConfigFromServer,
} from "../games/Buffalo777/api";
import { computeBuffaloFreeSpinsRtpPercent } from "../games/Buffalo777/api";

const TIER_LABELS: Record<Buffalo777TierKey, string> = {
  loss: "Loss",
  ten: "3x 10",
  jack: "3x Jack",
  queen: "3x Queen",
  king: "3x King",
  ace: "3x Ace",
  bull: "3x Bull",
  anyBar: "3x Any Bar",
  singleBar: "3x Single Bar",
  doubleBar: "3x Double Bar",
  tripleBar: "3x Triple Bar",
  moneyBag: "3x Money Bag",
  coin: "Free Games — 3x Gold Coin (starts 10 free spins, no prize)",
};

/** Same reel-symbol art the game itself uses, for a quick visual reference per row. */
const TIER_IMAGES: Partial<Record<Buffalo777TierKey, string>> = {
  ten: "/symbols/buffalo777/10.webp",
  jack: "/symbols/buffalo777/J.webp",
  queen: "/symbols/buffalo777/Q.webp",
  king: "/symbols/buffalo777/K.webp",
  ace: "/symbols/buffalo777/A.webp",
  anyBar: "/symbols/buffalo777/ANY.webp",
  bull: "/symbols/buffalo777/bull.webp",
  singleBar: "/symbols/buffalo777/SingleBar.webp",
  doubleBar: "/symbols/buffalo777/DoubleBar.webp",
  tripleBar: "/symbols/buffalo777/TripleBar.webp",
  moneyBag: "/symbols/buffalo777/MoneyBag.webp",
  coin: "/symbols/buffalo777/Coin.webp",
};

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${
    invalid ? "border-rose-500" : "border-slate-300"
  }`;
}

/**
 * Buffalo 777 is a fully offline, client-side test game (no backend) — this tab is its own
 * separate RTP control, built the same way AdminRtpPage.tsx works for every other game (a
 * `targetRtpPercent` + a directly-editable `tiers` table, frequencies validated to sum to
 * 100%, computed RTP validated against the target), except this one is saved to localStorage
 * instead of PUT to the server. The saved tiers themselves are the live odds Buffalo777's
 * local RNG (`games/Buffalo777/api.ts`'s `rollTier`) draws from — a change here takes effect
 * on the very next spin.
 */
export function AdminBuffaloRtpPage() {
  const [config, setConfig] = useState<Buffalo777RtpConfig>(() => getBuffaloRtpConfig());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** True until the server's saved config has been fetched — the page then shows that (the live
   * config every player loads), not just whatever this browser had. */
  const [loadingServer, setLoadingServer] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void syncBuffaloRtpConfigFromServer().then(() => {
      if (cancelled) return;
      const next = getBuffaloRtpConfig();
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

  const computedRtp = computeBuffaloRtpPercent(config.tiers, config.freeSpinMinRange);
  const frequencySum = config.tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const frequencyValid = Math.abs(frequencySum - 100) <= 0.01;
  const rtpValid = Math.abs(computedRtp - config.targetRtpPercent) <= 0.5;
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const isValid = frequencyValid && rtpValid && targetInBand;

  function updateTier(key: Buffalo777TierKey, patch: Partial<Buffalo777RtpConfig["tiers"][number]>) {
    setSavedOk(false);
    setConfig((prev) => ({
      ...prev,
      tiers: prev.tiers.map((t) => (t.key === key ? { ...t, ...patch } : t)),
    }));
  }

  // Same mechanism as AdminRtpPage.tsx's setTargetRtp — rescales every winning tier's
  // frequency proportionally so the config is instantly valid again at the new target; payout
  // multipliers and the freeSpin-less shape here are left untouched.
  function setTargetRtp(newTarget: number) {
    setSavedOk(false);
    const oldRtp = computeBuffaloRtpPercent(config.tiers, config.freeSpinMinRange);
    if (!Number.isFinite(oldRtp) || oldRtp <= 0) {
      setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget }));
      return;
    }
    const tiers = fitFrequencies(config.tiers, (t) => computeBuffaloRtpPercent(t, config.freeSpinMinRange), rescaleBuffaloTiers, newTarget);
    setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget, tiers }));
  }

  /** A new free spins minimum range, re-fitted to the same target: the paying rows move, the loss
   * row absorbs the difference (the free games chance and every pay stay as set). */
  function applyFreeSpinMinRange(freeSpinMinRange: MinRange) {
    setSavedOk(false);
    setConfig((prev) => ({
      ...prev,
      freeSpinMinRange,
      tiers: fitFrequencies(prev.tiers, (t) => computeBuffaloRtpPercent(t, freeSpinMinRange), rescaleBuffaloTiers, prev.targetRtpPercent),
    }));
  }

  /** `prev` with a new free games chance (the 3x Gold Coin row), re-fitted to the same target the same way. */
  function withFreeGamesPercent(prev: Buffalo777RtpConfig, percent: number): Buffalo777RtpConfig {
    const tiers = rescaleBuffaloTiers(
      prev.tiers.map((t) => (t.key === "coin" ? { ...t, frequencyPercent: percent } : t)),
      1
    );
    return {
      ...prev,
      tiers: fitFrequencies(tiers, (t) => computeBuffaloRtpPercent(t, prev.freeSpinMinRange), rescaleBuffaloTiers, prev.targetRtpPercent),
    };
  }

  function applyFreeGamesPercent(percent: number) {
    setSavedOk(false);
    setConfig((prev) => withFreeGamesPercent(prev, percent));
  }

  /** Free spins' share of the RTP (%), for any config. */
  const shareOf = (c: Buffalo777RtpConfig) =>
    freeSpinsSharePercent(computeBuffaloFreeSpinsRtpPercent(c.tiers, c.freeSpinMinRange), computeBuffaloRtpPercent(c.tiers, c.freeSpinMinRange));

  /** "Free spins pay X% of the RTP": the free games chance that does it (target RTP unchanged). */
  function applyFreeSpinsShare(sharePercent: number) {
    setSavedOk(false);
    setConfig((prev) => solveChanceForShare((p) => withFreeGamesPercent(prev, p), shareOf, sharePercent, 50, (c) => Math.abs(computeBuffaloRtpPercent(c.tiers, c.freeSpinMinRange) - c.targetRtpPercent) < 0.1));
  }

  /** Saves to the database (every player's game loads it from there) and to this browser. */
  async function save() {
    if (!isValid) return;
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveBuffaloRtpConfigToServer(config);
    } catch (err) {
      setSaveError(err instanceof Error ? `Couldn't save to the server: ${err.message}` : "Couldn't save to the server.");
      return;
    } finally {
      setSaving(false);
    }
    setBuffaloRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    setSavedOk(false);
    setConfig(getBuffaloDefaultConfig());
  }

  return (
    <div>
      <AdminPageHeader
        compact
        title="Buffalo 777 RTP"
        gameSlugs={["buffalo-777"]}
        description="Saved to the server — every player's Buffalo 777 loads this config each time the game opens. Spins still resolve in the player's browser."
      />

      <div className="rtp-body">
        <FreeSpinsPanel
          label="Free games (3x Gold Coin)"
          frequencyPercent={config.tiers.find((t) => t.key === "coin")?.frequencyPercent ?? null}
          range={config.freeSpinMinRange}
          onApply={applyFreeSpinMinRange}
          onFrequencyApply={applyFreeGamesPercent}
          frequencyNote="the 3x Gold Coin row"
          sharePercent={shareOf(config)}
          onShareApply={applyFreeSpinsShare}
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

          {!frequencyValid && (
            <p className="mt-3 text-sm text-rose-600">
              Frequencies must sum to 100% — currently {frequencySum.toFixed(2)}%.
            </p>
          )}
          {frequencyValid && !rtpValid && (
            <p className="mt-3 text-sm text-rose-600">
              Computed RTP ({computedRtp.toFixed(2)}%) doesn't match the target ({config.targetRtpPercent.toFixed(2)}%,
              ±0.5%). Adjust frequencies or payout multipliers below.
            </p>
          )}
        </div>

        <div className="admin-scroll overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <table className="w-full text-sm">
            <thead className="bg-[#132f58] text-left text-xs font-semibold uppercase tracking-wide text-white sm:text-[13px]">
              <tr>
                <th className="px-3 py-2">Outcome</th>
                <th className="px-3 py-2">Frequency %</th>
                <th className="px-3 py-2">Payout (x bet)</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {config.tiers.map((tier) => (
                <tr key={tier.key} className="border-t border-slate-200 even:bg-slate-50">
                  <td className="px-3 py-1.5 font-medium text-slate-800">
                    <div className="flex items-center gap-2">
                      {TIER_IMAGES[tier.key] && (
                        <img src={TIER_IMAGES[tier.key]} alt="" className="h-8 w-8 rounded object-contain bg-slate-100" />
                      )}
                      {TIER_LABELS[tier.key]}
                    </div>
                  </td>
                  <td className="px-3 py-1.5">
                    <input
                      type="number"
                      step="0.0001"
                      value={tier.frequencyPercent}
                      onChange={(e) => updateTier(tier.key, { frequencyPercent: Number(e.target.value) })}
                      className={inputClass(!frequencyValid)}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    {tier.payoutMultiplier === null ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <input
                        type="number"
                        step="1"
                min="0"
                        value={tier.payoutMultiplier}
                        onChange={(e) => updateTier(tier.key, { payoutMultiplier: parseWholeX(e.target.value) })}
                        className={inputClass()}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
            Reset to default ({DEFAULT_BUFFALO_TARGET_RTP_PERCENT}%)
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
