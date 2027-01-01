import { MIN_TARGET_RTP_PERCENT, MAX_TARGET_RTP_PERCENT, isTargetRtpInBand, parseWholeX } from "../games/shared/rtpRules";
import { useEffect, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { SymbolLabel } from "./SymbolLabel";
import {
  TopDollarRtpConfig,
  TierKey,
  BonusPoolKey,
  DEFAULT_TOP_DOLLAR_TARGET_RTP_PERCENT,
  computeTopDollarRtpPercent,
  getTopDollarDefaultConfig,
  getTopDollarRtpConfig,
  rescaleTopDollarTiers,
  setTopDollarRtpConfig,
  saveTopDollarRtpConfigToServer,
  syncTopDollarRtpConfigFromServer,
} from "../games/TopDollar/api";

const TIER_LABELS: Record<TierKey, string> = {
  loss: "Loss",
  seven: "3× Seven",
  tripleBar: "3× Triple Bar",
  doubleBar: "3× Double Bar",
  singleBar: "3× Single Bar",
  anyBar: "Any 3 Bars (mixed)",
  diamondOne: "1× Diamond (any reel)",
  diamondTwo: "2× Diamond (any reel)",
  diamondThree: "3× Diamond (any reel)",
  dollarBonus: "$ Bonus Trigger",
};

const BONUS_POOL_LABELS: Record<BonusPoolKey, string> = {
  dollarPoolFive: "Bonus pool: 5x",
  dollarPoolTen: "Bonus pool: 10x",
  dollarPoolTwenty: "Bonus pool: 20x",
  dollarPoolFifty: "Bonus pool: 50x",
  dollarPoolHundred: "Bonus pool: 100x",
  dollarPoolThousand: "Bonus pool: 1000x",
};

/** Reel symbol art (as in games/TopDollar) for each outcome. */
const TD = (f: string) => `/symbols/dollarGame/${f}`;
const TIER_IMAGES: Record<TierKey, string[]> = {
  loss: [],
  seven: [TD("7.webp")],
  tripleBar: [TD("TripleBar.webp")],
  doubleBar: [TD("doubleBar.webp")],
  singleBar: [TD("singleBar.webp")],
  anyBar: [TD("singleBar.webp"), TD("doubleBar.webp"), TD("TripleBar.webp")],
  diamondOne: [TD("daimond.webp")],
  diamondTwo: [TD("daimond.webp"), TD("daimond.webp")],
  diamondThree: [TD("daimond.webp"), TD("daimond.webp"), TD("daimond.webp")],
  dollarBonus: [TD("dollar.webp")],
};
const BONUS_POOL_IMAGE = [TD("dollar.webp")];

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${
    invalid ? "border-rose-500" : "border-slate-300"
  }`;
}

/**
 * Top Dollar is a fully offline, client-side test game (no backend) — this tab is its own
 * separate RTP control. "dollarBonus" (the bonus-round trigger) has no payoutMultiplier of its own
 * but its frequency is scaled along with every other win tier, since the bonus is most of this
 * game's RTP. No
 * celebration map or rule-tier map exists for this game (every win tier is a flat credited
 * amount, no overlay). The saved config *is* the live odds `spinRequest` reads from (see
 * games/TopDollar/api.ts) — a change here takes effect on the very next spin.
 */
export function AdminTopDollarRtpPage() {
  const [config, setConfig] = useState<TopDollarRtpConfig>(() => getTopDollarRtpConfig());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** True until the server's saved config has been fetched — the page then shows that (the live
   * config every player loads), not just whatever this browser had. */
  const [loadingServer, setLoadingServer] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void syncTopDollarRtpConfigFromServer().then(() => {
      if (cancelled) return;
      const next = getTopDollarRtpConfig();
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

  const computedRtp = computeTopDollarRtpPercent(config);
  const frequencySum = config.tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const poolFrequencySum = config.bonusPool.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const frequencyValid = Math.abs(frequencySum - 100) <= 0.01;
  const poolFrequencyValid = Math.abs(poolFrequencySum - 100) <= 0.01;
  const rtpValid = Math.abs(computedRtp - config.targetRtpPercent) <= 0.5;
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const isValid = frequencyValid && poolFrequencyValid && rtpValid && targetInBand;

  function updateTier(key: TierKey, patch: Partial<TopDollarRtpConfig["tiers"][number]>) {
    setSavedOk(false);
    setConfig((prev) => ({
      ...prev,
      tiers: prev.tiers.map((t) => (t.key === key ? { ...t, ...patch } : t)),
    }));
  }

  function updateBonusPool(key: BonusPoolKey, patch: Partial<TopDollarRtpConfig["bonusPool"][number]>) {
    setSavedOk(false);
    setConfig((prev) => ({
      ...prev,
      bonusPool: prev.bonusPool.map((t) => (t.key === key ? { ...t, ...patch } : t)),
    }));
  }

  // Same mechanism as AdminCrazy777RtpPage.tsx's setTargetRtp: rescale, then re-check and
  // rescale again a few times, since "loss" clamping at 0 can stop a single pass landing exactly.
  function setTargetRtp(newTarget: number) {
    setSavedOk(false);
    const oldRtp = computeTopDollarRtpPercent(config);
    if (!Number.isFinite(oldRtp) || oldRtp <= 0) {
      setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget }));
      return;
    }

    let tiers = rescaleTopDollarTiers(config.tiers, newTarget / oldRtp);
    for (let i = 0; i < 6; i++) {
      const current = computeTopDollarRtpPercent({ ...config, tiers });
      if (!Number.isFinite(current) || current <= 0 || Math.abs(current - newTarget) < 0.005) break;
      tiers = rescaleTopDollarTiers(tiers, newTarget / current);
    }

    setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget, tiers }));
  }

  /** Saves to the database (every player's game loads it from there) and to this browser. */
  async function save() {
    if (!isValid) return;
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveTopDollarRtpConfigToServer(config);
    } catch (err) {
      setSaveError(err instanceof Error ? `Couldn't save to the server: ${err.message}` : "Couldn't save to the server.");
      return;
    } finally {
      setSaving(false);
    }
    setTopDollarRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    setSavedOk(false);
    setConfig(getTopDollarDefaultConfig());
  }

  return (
    <div>
      <AdminPageHeader
        compact
        title="Top Dollar RTP"
        gameSlugs={["top-dollar"]}
        description="Saved to the server — every player's Top Dollar loads this config each time the game opens. Spins still resolve in the player's browser."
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
            Every pay, including the bonus pool, is an x of the bet, so RTP is the same at every bet level.
          </p>

          {!frequencyValid && (
            <p className="mt-3 text-sm text-rose-600">
              Line tier frequencies must sum to 100% — currently {frequencySum.toFixed(2)}%.
            </p>
          )}
          {!poolFrequencyValid && (
            <p className="mt-3 text-sm text-rose-600">
              Bonus pool frequencies must sum to 100% — currently {poolFrequencySum.toFixed(2)}%.
            </p>
          )}
          {frequencyValid && poolFrequencyValid && !rtpValid && (
            <p className="mt-3 text-sm text-rose-600">
              Computed RTP ({computedRtp.toFixed(2)}%) doesn't match the target ({config.targetRtpPercent.toFixed(2)}%,
              ±0.5%). Adjust frequencies or payout multipliers below, or change the target to match.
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
                  <td className="px-3 py-1.5 font-medium text-slate-800"><SymbolLabel images={TIER_IMAGES[tier.key]}>{TIER_LABELS[tier.key]}</SymbolLabel></td>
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

        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="text-sm font-semibold text-slate-800">Bonus pool (Take-It/Try-Again round)</div>
          <p className="mt-1 text-xs text-slate-500">
            Each of the 4 sequential offers sums 1-3 independent weighted draws from this pool (not admin-tunable —
            40%/40%/20% for 1/2/3 draws). Values are x of the player's bet. Frequencies here must separately sum to
            100%.
          </p>
          <div className="mt-3 admin-scroll overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
            <table className="w-full text-sm">
              <thead className="bg-[#132f58] text-left text-xs font-semibold uppercase tracking-wide text-white sm:text-[13px]">
                <tr>
                  <th className="px-3 py-2">Pool value</th>
                  <th className="px-3 py-2">Frequency %</th>
                  <th className="px-3 py-2">Payout (x bet)</th>
                </tr>
              </thead>
              <tbody className="bg-white">
                {config.bonusPool.map((tier) => (
                  <tr key={tier.key} className="border-t border-slate-200 even:bg-slate-50">
                    <td className="px-3 py-1.5 font-medium text-slate-800"><SymbolLabel images={BONUS_POOL_IMAGE}>{BONUS_POOL_LABELS[tier.key]}</SymbolLabel></td>
                    <td className="px-3 py-1.5">
                      <input
                        type="number"
                        step="0.01"
                        value={tier.frequencyPercent}
                        onChange={(e) => updateBonusPool(tier.key, { frequencyPercent: Number(e.target.value) })}
                        className={inputClass(!poolFrequencyValid)}
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        type="number"
                        step="1"
                min="0"
                        value={tier.payoutMultiplier}
                        onChange={(e) => updateBonusPool(tier.key, { payoutMultiplier: parseWholeX(e.target.value) })}
                        className={inputClass()}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
            Reset to default ({DEFAULT_TOP_DOLLAR_TARGET_RTP_PERCENT}%)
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
