import { useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { SymbolLabel } from "./SymbolLabel";
import {
  CrystalCloverRtpConfig,
  TierKey,
  SpecialTierKey,
  WinRuleId,
  WinTierName,
  DEFAULT_CRYSTAL_CLOVER_TARGET_RTP_PERCENT,
  computeCrystalCloverRtpPercent,
  getCrystalCloverDefaultConfig,
  getCrystalCloverRtpConfig,
  rescaleCrystalCloverTiers,
  setCrystalCloverRtpConfig,
} from "../games/CrystalClover/api";

const CELEBRATION_OPTIONS: { value: WinTierName | null; label: string }[] = [
  { value: null, label: "Simple Win (no overlay)" },
  { value: "BIG WIN", label: "Big Win" },
  { value: "MEGA WIN", label: "Mega Win" },
  { value: "JACKPOT", label: "Jackpot" },
];

const TIER_LABELS: Record<TierKey, string> = {
  loss: "Loss",
  simpleWin: "Simple Win",
  bigWin: "Big Win",
  megaWin: "Mega Win",
  jackpot: "Jackpot",
};

const WIN_TIER_KEYS: TierKey[] = ["simpleWin", "bigWin", "megaWin", "jackpot"];

const SPECIAL_TIER_LABELS: Record<SpecialTierKey, string> = {
  specialEmpty: "Nothing (×1)",
  multiplier2x: "2X Multiplier",
  multiplier4x: "4X Multiplier",
  multiplier8x: "8X Multiplier",
};

/** Which symbol combo cosmetically renders for each win rule id — purely decorative, payout
 * comes from whichever tier the rule is mapped to below. Same art/labels AdminRtpPage.tsx's own
 * (now unreachable for this game) CRYSTAL_CLOVER_RULE_IMAGES/LABELS used. */
const RULE_LABELS: Record<WinRuleId, string> = {
  SEVEN_CLOVER: "3× 7 Crystal Clover",
  TRIPLE_BAR: "3× TRIPLE BAR",
  DOUBLE_BAR: "3× DOUBLE BAR",
  BAR: "3× BAR",
  ANY_BAR: "Any 3 Bars (mixed)",
  ONE_WILD: "1 Wild + Any + Any",
  TWO_WILD: "2 Wilds + Any",
  THREE_WILD: "3× WILD",
};

const RULE_IMAGES: Record<WinRuleId, string> = {
  SEVEN_CLOVER: "/symbols/crystalClover/7clover.png",
  TRIPLE_BAR: "/symbols/crystalClover/trippleBar.png",
  DOUBLE_BAR: "/symbols/crystalClover/doubleBar.png",
  BAR: "/symbols/crystalClover/bar.png",
  ANY_BAR: "/symbols/crystalClover/bar.png",
  ONE_WILD: "/symbols/crystalClover/wild.png",
  TWO_WILD: "/symbols/crystalClover/wild.png",
  THREE_WILD: "/symbols/crystalClover/wild.png",
};

/** Images of the win rules currently mapped to `tier` (the symbols that make up that tier). */
function tierImages(ruleTierMap: Record<string, string>, tier: string): string[] {
  const rules = Object.entries(ruleTierMap).filter(([, t]) => t === tier).map(([r]) => r as WinRuleId);
  return [...new Set(rules.map((r) => RULE_IMAGES[r]))];
}

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm text-slate-800 ${
    invalid ? "border-rose-500" : "border-slate-300"
  }`;
}

/**
 * 7 Crystal Clover is a fully offline, client-side test game (no backend) — this tab is its own
 * separate RTP control, built the same way AdminShamrockRtpPage.tsx works, plus the extra
 * structure this game's shape needs: a MULTIPLIER_2X roll table (mirrors Crazy 777's reel 4) and
 * a reel-state-chance control. Changing the target RTP re-scales the win-tier frequencies in a
 * single pass — RTP here is linear in the line tiers' own frequencies (the multiplier EV depends
 * only on the special table, untouched by this), same as 5x Rewind, unlike Crazy 777. The saved
 * config *is* the live odds `spinRequest` reads from (see games/CrystalClover/api.ts) — a change
 * here takes effect on the very next spin.
 */
export function AdminCrystalCloverRtpPage() {
  const [config, setConfig] = useState<CrystalCloverRtpConfig>(() => getCrystalCloverRtpConfig());
  const [savedOk, setSavedOk] = useState(false);

  const computedRtp = computeCrystalCloverRtpPercent(config);
  const frequencySum = config.tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const specialFrequencySum = config.specialReelTiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const frequencyValid = Math.abs(frequencySum - 100) <= 0.01;
  const specialFrequencyValid = Math.abs(specialFrequencySum - 100) <= 0.01;
  const rtpValid = Math.abs(computedRtp - config.targetRtpPercent) <= 0.5;
  const isValid = frequencyValid && specialFrequencyValid && rtpValid;

  function updateTier(key: TierKey, patch: Partial<CrystalCloverRtpConfig["tiers"][number]>) {
    setSavedOk(false);
    setConfig((prev) => ({
      ...prev,
      tiers: prev.tiers.map((t) => (t.key === key ? { ...t, ...patch } : t)),
    }));
  }

  function updateSpecialTier(key: SpecialTierKey, patch: Partial<CrystalCloverRtpConfig["specialReelTiers"][number]>) {
    setSavedOk(false);
    setConfig((prev) => ({
      ...prev,
      specialReelTiers: prev.specialReelTiers.map((t) => (t.key === key ? { ...t, ...patch } : t)),
    }));
  }

  function updateCelebration(key: TierKey, value: WinTierName | null) {
    setSavedOk(false);
    setConfig((prev) => ({ ...prev, celebrationMap: { ...prev.celebrationMap, [key]: value } }));
  }

  function updateRule(ruleId: WinRuleId, tierKey: TierKey) {
    setSavedOk(false);
    setConfig((prev) => ({ ...prev, ruleTierMap: { ...prev.ruleTierMap, [ruleId]: tierKey } }));
  }

  function updateReelState(centerRowChancePercent: number) {
    setSavedOk(false);
    setConfig((prev) => ({ ...prev, reelStateConfig: { centerRowChancePercent } }));
  }

  // Same mechanism as Buffalo's/Shamrock's page — a single rescale pass lands exactly on target,
  // since RTP here is linear in the line tiers' own frequencies.
  function setTargetRtp(newTarget: number) {
    setSavedOk(false);
    const oldRtp = computeCrystalCloverRtpPercent(config);
    if (!Number.isFinite(oldRtp) || oldRtp <= 0) {
      setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget }));
      return;
    }
    const tiers = rescaleCrystalCloverTiers(config.tiers, newTarget / oldRtp);
    setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget, tiers }));
  }

  function save() {
    if (!isValid) return;
    setCrystalCloverRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    setSavedOk(false);
    setConfig(getCrystalCloverDefaultConfig());
  }

  return (
    <div>
      <AdminPageHeader
        title="7 Crystal Clover RTP"
        gameSlugs={["crystal-clover"]}
        description="7 Crystal Clover is a fully offline, client-side test game — this control lives entirely in the browser (no backend involved) and takes effect on the very next spin."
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
              className={inputClass(!rtpValid)}
            />
            <div className={`text-sm font-medium ${rtpValid ? "text-emerald-600" : "text-rose-600"}`}>
              Effective RTP (lower bound): {computedRtp.toFixed(2)}%
              {rtpValid ? " ✓" : ""}
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            All 9 paylines are evaluated for real every spin, so a spin can incidentally rack up extra wins beyond
            the one it was built for — this preview is a closed-form lower bound, the true realized RTP can run a
            bit above it.
          </p>

          {!frequencyValid && (
            <p className="mt-3 text-sm text-rose-600">
              Line tier frequencies must sum to 100% — currently {frequencySum.toFixed(2)}%.
            </p>
          )}
          {!specialFrequencyValid && (
            <p className="mt-3 text-sm text-rose-600">
              Multiplier roll frequencies must sum to 100% — currently {specialFrequencySum.toFixed(2)}%.
            </p>
          )}
          {frequencyValid && specialFrequencyValid && !rtpValid && (
            <p className="mt-3 text-sm text-rose-600">
              Computed RTP ({computedRtp.toFixed(2)}%) doesn't match the target ({config.targetRtpPercent.toFixed(2)}%,
              ±0.5%). Adjust frequencies or payout multipliers below, or change the target to match.
            </p>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
              <tr>
                <th className="px-3 py-2">Outcome</th>
                <th className="px-3 py-2">Frequency %</th>
                <th className="px-3 py-2">Payout (x bet)</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {config.tiers.map((tier) => (
                <tr key={tier.key} className="border-t border-slate-200 even:bg-slate-50">
                  <td className="px-3 py-2 font-medium text-slate-800"><SymbolLabel images={tierImages(config.ruleTierMap, tier.key)}>{TIER_LABELS[tier.key]}</SymbolLabel></td>
                  <td className="px-3 py-2">
                    <input
                      type="number"
                      step="0.0001"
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
                        step="0.0001"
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
          <div className="text-sm font-semibold text-slate-800">MULTIPLIER_2X roll</div>
          <p className="mt-1 text-xs text-slate-500">
            Fully independent from the table above — rolled every spin regardless of win/loss, applied as a flat
            multiplier on top of whatever the table above pays. Frequencies here must separately sum to 100%.
          </p>
          <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-indigo-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
                <tr>
                  <th className="px-3 py-2">Outcome</th>
                  <th className="px-3 py-2">Frequency %</th>
                  <th className="px-3 py-2">Multiplier</th>
                </tr>
              </thead>
              <tbody className="bg-white">
                {config.specialReelTiers.map((tier) => (
                  <tr key={tier.key} className="border-t border-slate-200 even:bg-slate-50">
                    <td className="px-3 py-2 font-medium text-slate-800"><SymbolLabel images={tier.key === "specialEmpty" ? [] : ["/symbols/crystalClover/2X.png"]}>{SPECIAL_TIER_LABELS[tier.key]}</SymbolLabel></td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        step="0.01"
                        value={tier.frequencyPercent}
                        onChange={(e) => updateSpecialTier(tier.key, { frequencyPercent: Number(e.target.value) })}
                        className={inputClass(!specialFrequencyValid)}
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
                          onChange={(e) => updateSpecialTier(tier.key, { payoutMultiplier: Number(e.target.value) })}
                          className={inputClass()}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-semibold text-slate-800">Reel state chance</div>
          <p className="mt-1 text-xs text-slate-500">
            Each reel always shows either 1 symbol on the center payline or 2 symbols on the top+bottom paylines —
            never all 3. This is the chance it picks the center-only state (only applies to reels the designated
            winning line doesn't already force).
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

        <details className="rounded-xl border border-slate-200 bg-white p-5">
          <summary className="cursor-pointer text-sm font-semibold text-slate-800">
            Which celebration each win shows (cosmetic only — payout comes from the table above)
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {WIN_TIER_KEYS.map((key) => (
              <div key={key} className="flex items-center justify-between gap-2 text-sm">
                <span className="text-slate-600">{TIER_LABELS[key]}</span>
                <select
                  value={config.celebrationMap[key] ?? ""}
                  onChange={(e) => updateCelebration(key, (e.target.value || null) as WinTierName | null)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                >
                  {CELEBRATION_OPTIONS.map((opt) => (
                    <option key={opt.label} value={opt.value ?? ""}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </details>

        <details className="rounded-xl border border-slate-200 bg-white p-5">
          <summary className="cursor-pointer text-sm font-semibold text-slate-800">
            Which tier each winning line combo pays as (cosmetic id, real payout comes from whichever tier it's
            mapped to)
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(Object.entries(config.ruleTierMap) as [WinRuleId, TierKey][]).map(([ruleId, tierKey]) => (
              <div key={ruleId} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2 text-slate-600">
                  <img src={RULE_IMAGES[ruleId]} alt="" className="h-6 w-6 rounded object-contain bg-slate-100" />
                  {RULE_LABELS[ruleId]}
                </span>
                <select
                  value={tierKey}
                  onChange={(e) => updateRule(ruleId, e.target.value as TierKey)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-800"
                >
                  {WIN_TIER_KEYS.map((k) => (
                    <option key={k} value={k}>
                      {TIER_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </details>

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
            Reset to default ({DEFAULT_CRYSTAL_CLOVER_TARGET_RTP_PERCENT}%)
          </button>
          {savedOk && <div className="text-sm font-medium text-emerald-600">Saved — takes effect on the next spin.</div>}
        </div>
      </div>
    </div>
  );
}
