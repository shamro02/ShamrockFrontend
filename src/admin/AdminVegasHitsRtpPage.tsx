import { useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import {
  VegasHitsRtpConfig,
  TierKey,
  WildRules,
  DEFAULT_VEGASHITS_TARGET_RTP_PERCENT,
  computeVegasHitsStats,
  getVegasHitsDefaultConfig,
  getVegasHitsRtpConfig,
  setVegasHitsRtpConfig,
  solveVegasHitsLossPercent,
  solveVegasHitsRtpPercent,
} from "../games/VegasHits/api";

const TIER_LABELS: Record<TierKey, string> = {
  GREEN_7: "1 Green 7 (weight + 3x pay)",
  DOUBLE_GREEN_7: "2 Green 7s (weight + 3x pay)",
  TRIPLE_GREEN_7: "3 Green 7s (weight + 3x pay)",
  RED_7: "RED 7 (weight + 3x pay)",
  BLUE_7: "BLUE 7 (weight + 3x pay)",
  WILD: "WILD (weight + pure-Wild pay)",
  BONUS: "BONUS (weight + scatter pay)",
};

const TIER_IMAGES: Record<TierKey, string> = {
  GREEN_7: "/symbols/vegasHit/Green7.png",
  DOUBLE_GREEN_7: "/symbols/vegasHit/DoubleGreen7.png",
  TRIPLE_GREEN_7: "/symbols/vegasHit/TripleGreen7.png",
  RED_7: "/symbols/vegasHit/Red7.png",
  BLUE_7: "/symbols/vegasHit/Blue7.png",
  WILD: "/symbols/vegasHit/redHot.png",
  BONUS: "/symbols/vegasHit/Bonus.png",
};

const LINE_COST = 30;

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm text-slate-800 ${
    invalid ? "border-rose-500" : "border-slate-300"
  }`;
}

/**
 * Vegas Hits is a fully offline, client-side test game (no backend) — this tab is its own
 * separate RTP control. Unlike every other dedicated page, RTP and loss% here are *estimated* via
 * a 200,000-round seeded Monte Carlo simulation (the real math — 5 overlapping paylines × wild ×
 * scatter × a retriggering free-games chain — is combinatorially too large to enumerate exactly),
 * ported from the same simulation the generic admin page already ran for this game, synchronously
 * on every render, with no debouncing — this page matches that existing behavior rather than
 * adding new UX for it. There's also no dedicated "loss" row (every one of the 7 symbols is a
 * real, always-drawn reel symbol), so changing Target RTP % or Target Loss % runs a gamma-search
 * that reshapes all 7 weights together (deferred behind a "Solving..." state, since each search
 * pass itself runs thousands of cheaper simulated rounds) rather than a plain proportional
 * rescale. The saved config *is* the live odds `spinRequest` reads from (see
 * games/VegasHits/api.ts) — a change here takes effect on the very next spin.
 */
export function AdminVegasHitsRtpPage() {
  const [config, setConfig] = useState<VegasHitsRtpConfig>(() => getVegasHitsRtpConfig());
  const [savedOk, setSavedOk] = useState(false);
  const [solving, setSolving] = useState(false);

  const stats = computeVegasHitsStats(config);
  const frequencySum = config.tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const frequencyValid = Math.abs(frequencySum - 100) <= 0.01;
  const rtpValid = Math.abs(stats.rtpPercent - config.targetRtpPercent) <= 0.5;
  const lossValid = Math.abs(stats.lossPercent - config.targetLossPercent) <= 1.0;
  const isValid = frequencyValid && rtpValid && lossValid && !solving;

  function updateTier(key: TierKey, patch: Partial<VegasHitsRtpConfig["tiers"][number]>) {
    setSavedOk(false);
    setConfig((prev) => ({
      ...prev,
      tiers: prev.tiers.map((t) => (t.key === key ? { ...t, ...patch } : t)),
    }));
  }

  function updateThreshold(field: keyof VegasHitsRtpConfig["amountThresholds"], value: number) {
    setSavedOk(false);
    setConfig((prev) => ({ ...prev, amountThresholds: { ...prev.amountThresholds, [field]: value } }));
  }

  function updateWildRules(patch: Partial<WildRules>) {
    setSavedOk(false);
    setConfig((prev) => ({ ...prev, wildRules: { ...prev.wildRules, ...patch } }));
  }

  function updateReelState(centerRowChancePercent: number) {
    setSavedOk(false);
    setConfig((prev) => ({ ...prev, reelStateConfig: { centerRowChancePercent } }));
  }

  // Deferred a tick behind a "Solving..." state rather than freezing the page — each search pass
  // runs several thousand simulated rounds per gamma candidate tried.
  function setTargetRtp(newTarget: number) {
    setSavedOk(false);
    setSolving(true);
    window.setTimeout(() => {
      const tiers = solveVegasHitsRtpPercent(config, newTarget);
      setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget, tiers }));
      setSolving(false);
    }, 0);
  }

  function setTargetLoss(newTarget: number) {
    setSavedOk(false);
    setSolving(true);
    window.setTimeout(() => {
      const tiers = solveVegasHitsLossPercent(config, newTarget);
      setConfig((prev) => ({ ...prev, targetLossPercent: newTarget, tiers }));
      setSolving(false);
    }, 0);
  }

  function save() {
    if (!isValid) return;
    setVegasHitsRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    setSavedOk(false);
    setConfig(getVegasHitsDefaultConfig());
  }

  return (
    <div>
      <AdminPageHeader
        title="Vegas Hits RTP"
        description="Vegas Hits is a fully offline, client-side test game — this control lives entirely in the browser (no backend involved) and takes effect on the very next spin."
      />

      <div className="max-w-4xl space-y-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm font-semibold text-slate-800">Target RTP %</label>
            <input
              type="number"
              step="0.01"
              value={config.targetRtpPercent}
              onChange={(e) => setTargetRtp(Number(e.target.value))}
              disabled={solving}
              className={inputClass(!rtpValid)}
            />
            <div className={`text-sm font-medium ${rtpValid ? "text-emerald-600" : "text-rose-600"}`}>
              Effective RTP: {stats.rtpPercent.toFixed(2)}%
              {rtpValid ? " ✓" : ""}
            </div>
            {solving && <div className="text-sm font-medium text-slate-500">Solving...</div>}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="text-sm font-semibold text-slate-800">Target Loss %</label>
            <input
              type="number"
              step="0.01"
              value={config.targetLossPercent}
              onChange={(e) => setTargetLoss(Number(e.target.value))}
              disabled={solving}
              className={inputClass(!lossValid)}
            />
            <div className={`text-sm font-medium ${lossValid ? "text-emerald-600" : "text-rose-600"}`}>
              Effective Loss: {stats.lossPercent.toFixed(2)}%
              {lossValid ? " ✓" : ""}
            </div>
          </div>

          <p className="mt-3 text-xs text-slate-500">
            Both numbers are estimated from a 200,000-round simulation — exact enumeration isn't possible here (5
            overlapping paylines × wild × scatter × a retriggering free-games chain). Changing either target
            reshapes all 7 symbol weights together via a search (no dedicated "loss" row exists to absorb slack
            the way most other games' tables do); payout multipliers and wild rules are never touched by this.
          </p>

          {!frequencyValid && (
            <p className="mt-3 text-sm text-rose-600">
              Frequencies must sum to 100% — currently {frequencySum.toFixed(2)}%.
            </p>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
              <tr>
                <th className="px-3 py-2">Symbol</th>
                <th className="px-3 py-2">Frequency %</th>
                <th className="px-3 py-2">3-match payout (x line bet)</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {config.tiers.map((tier) => (
                <tr key={tier.key} className="border-t border-slate-200 even:bg-slate-50">
                  <td className="px-3 py-2 font-medium text-slate-800">
                    <div className="flex items-center gap-2">
                      <img src={TIER_IMAGES[tier.key]} alt="" className="h-7 w-7 rounded object-contain bg-slate-100" />
                      {TIER_LABELS[tier.key]}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      step="0.01"
                      value={tier.frequencyPercent}
                      onChange={(e) => updateTier(tier.key, { frequencyPercent: Number(e.target.value) })}
                      className={inputClass(!frequencyValid)}
                    />
                  </td>
                  <td className="px-3 py-2">
                    {tier.payoutMultiplier === null ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <input
                        type="number"
                        step="0.01"
                        value={tier.payoutMultiplier}
                        onChange={(e) => updateTier(tier.key, { payoutMultiplier: Number(e.target.value) })}
                        className={inputClass()}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-semibold text-slate-800">RED HOT 3X wild rules</div>
          <p className="mt-1 text-xs text-slate-500">
            None of these correspond to a reel symbol above — they're the wild's own payout rules. The 4 "bet"
            fields use the same internal LINE_COST=30 reference every symbol payout above does (hence the x-bet
            conversion shown under each); the 2 multiplier fields are plain ratios applied to whatever real symbol
            the wild helped complete.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs text-slate-500">1 Wild, no match (bet)</label>
              <input
                type="number"
                step="0.01"
                value={config.wildRules.onePureBet}
                onChange={(e) => updateWildRules({ onePureBet: Number(e.target.value) })}
                className={`${inputClass()} mt-1 w-32`}
              />
              <div className="mt-1 text-[11px] text-slate-500">= x{(config.wildRules.onePureBet / LINE_COST).toFixed(4)} bet</div>
            </div>
            <div>
              <label className="block text-xs text-slate-500">2 Wild, no match (bet)</label>
              <input
                type="number"
                step="0.01"
                value={config.wildRules.twoPureBet}
                onChange={(e) => updateWildRules({ twoPureBet: Number(e.target.value) })}
                className={`${inputClass()} mt-1 w-32`}
              />
              <div className="mt-1 text-[11px] text-slate-500">= x{(config.wildRules.twoPureBet / LINE_COST).toFixed(4)} bet</div>
            </div>
            <div>
              <label className="block text-xs text-slate-500">3 Wild (bet)</label>
              <input
                type="number"
                step="0.01"
                value={config.wildRules.threePureBet}
                onChange={(e) => updateWildRules({ threePureBet: Number(e.target.value) })}
                className={`${inputClass()} mt-1 w-32`}
              />
              <div className="mt-1 text-[11px] text-slate-500">= x{(config.wildRules.threePureBet / LINE_COST).toFixed(4)} bet</div>
            </div>
            <div>
              <label className="block text-xs text-slate-500">Any 7 mixed, no Wild (bet)</label>
              <input
                type="number"
                step="0.01"
                value={config.wildRules.anyMixBet}
                onChange={(e) => updateWildRules({ anyMixBet: Number(e.target.value) })}
                className={`${inputClass()} mt-1 w-32`}
              />
              <div className="mt-1 text-[11px] text-slate-500">= x{(config.wildRules.anyMixBet / LINE_COST).toFixed(4)} bet</div>
            </div>
            <div>
              <label className="block text-xs text-slate-500">1 Wild completes a match (x)</label>
              <input
                type="number"
                step="0.1"
                value={config.wildRules.oneCompleteMultiplier}
                onChange={(e) => updateWildRules({ oneCompleteMultiplier: Number(e.target.value) })}
                className={`${inputClass()} mt-1 w-32`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500">2 Wild complete a match (x)</label>
              <input
                type="number"
                step="0.1"
                value={config.wildRules.twoCompleteMultiplier}
                onChange={(e) => updateWildRules({ twoCompleteMultiplier: Number(e.target.value) })}
                className={`${inputClass()} mt-1 w-32`}
              />
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-semibold text-slate-800">Reel state chance</div>
          <p className="mt-1 text-xs text-slate-500">
            Each reel always shows either 1 symbol on the center payline or 2 symbols on the top+bottom paylines —
            never all 3. This is the chance it picks the center-only state.
          </p>
          <div className="mt-3">
            <label className="block text-xs text-slate-500">Center-row chance (%)</label>
            <input
              type="number"
              step="1"
              min={0}
              max={100}
              value={config.reelStateConfig.centerRowChancePercent}
              onChange={(e) => updateReelState(Number(e.target.value))}
              className={`${inputClass()} mt-1 w-32`}
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-semibold text-slate-800">Celebration thresholds</div>
          <p className="mt-1 text-xs text-slate-500">
            Cosmetic only — the real payout comes from the tables above. These are just the win-size cutoffs (as a
            multiple of total bet) that decide which celebration overlay a spin shows.
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {(
              [
                ["bigWinMin", "Big Win min (x bet)"],
                ["megaWinMin", "Mega Win min (x bet)"],
                ["jackpotMin", "Jackpot min (x bet)"],
              ] as const
            ).map(([field, label]) => (
              <div key={field}>
                <label className="block text-xs text-slate-500">{label}</label>
                <input
                  type="number"
                  value={config.amountThresholds[field]}
                  onChange={(e) => updateThreshold(field, Number(e.target.value))}
                  className={`${inputClass()} mt-1 w-full`}
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={save}
            disabled={!isValid}
            className="rounded-lg bg-indigo-500 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-40"
          >
            Save
          </button>
          <button
            onClick={resetToDefault}
            className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            Reset to default ({DEFAULT_VEGASHITS_TARGET_RTP_PERCENT}%)
          </button>
          {savedOk && <div className="text-sm font-medium text-emerald-600">Saved — takes effect on the next spin.</div>}
        </div>
      </div>
    </div>
  );
}
