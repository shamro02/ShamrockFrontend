import { useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import {
  RubberDuckRtpConfig,
  RubberDuckSymbol,
  DEFAULT_RUBBERDUCK_TARGET_RTP_PERCENT,
  computeRubberDuckRtpPercent,
  getRubberDuckDefaultConfig,
  getRubberDuckRtpConfig,
  rescaleRubberDuckTiers,
  setRubberDuckRtpConfig,
} from "../games/RubberDuck/api";

const TIER_LABELS: Record<RubberDuckSymbol, string> = {
  TRIPLE_7: "Triple 7 (weight + direct pay)",
  DOUBLE_7: "Double 7 (weight + direct pay)",
  SEVEN: "Seven (weight + direct pay)",
  BOAT: "Boat (weight + direct pay)",
  GUN: "Water Gun (weight + direct pay)",
  TOOL: "Tool (weight + direct pay)",
  SHAMPOO: "Shampoo (weight + direct pay)",
  TOWEL: "Towel (weight + direct pay)",
  BRUSH: "Brush (weight + direct pay)",
  SAFEGUARD: "Safeguard Soap (weight + direct pay)",
  CAP: "Cap (weight + direct pay)",
  POT: "Pot (weight + direct pay)",
  SOAP: "Soap (weight + direct pay)",
  SPONGE: "Sponge (weight + direct pay)",
  BONUS: "BONUS (weight + free-spin trigger)",
  AVOCADO: "Avocado (loss fruit — weight only)",
  BANANA: "Banana (loss fruit — weight only)",
  COCONUT: "Coconut (loss fruit — weight only)",
  GRAPES: "Grapes (loss fruit — weight only)",
  LEMON: "Lemon (loss fruit — weight only)",
  STRAWBERRY: "Strawberry (loss fruit — weight only)",
};

const TIER_IMAGES: Record<RubberDuckSymbol, string> = {
  TRIPLE_7: "/symbols/rubberDuck/tripple7.png",
  DOUBLE_7: "/symbols/rubberDuck/double7.png",
  SEVEN: "/symbols/rubberDuck/7.png",
  BOAT: "/symbols/rubberDuck/boat.png",
  GUN: "/symbols/rubberDuck/gun.png",
  TOOL: "/symbols/rubberDuck/tool.png",
  SHAMPOO: "/symbols/rubberDuck/shampoo.png",
  TOWEL: "/symbols/rubberDuck/towel.png",
  BRUSH: "/symbols/rubberDuck/brush.png",
  SAFEGUARD: "/symbols/rubberDuck/saveGaurd.png",
  CAP: "/symbols/rubberDuck/cap.png",
  POT: "/symbols/rubberDuck/pot.png",
  SOAP: "/symbols/rubberDuck/soap.png",
  SPONGE: "/symbols/rubberDuck/sponch.png",
  BONUS: "/symbols/rubberDuck/bonus.png",
  AVOCADO: "/symbols/rubberDuck/avacado.png",
  BANANA: "/symbols/rubberDuck/banana.png",
  COCONUT: "/symbols/rubberDuck/coconut.png",
  GRAPES: "/symbols/rubberDuck/grapes.png",
  LEMON: "/symbols/rubberDuck/lemon.png",
  STRAWBERRY: "/symbols/rubberDuck/strawberry.png",
};

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm text-slate-800 ${
    invalid ? "border-rose-500" : "border-slate-300"
  }`;
}

/**
 * Rubber Duck is a fully offline, client-side test game (no backend) — this tab is its own
 * separate RTP control. Unlike most other dedicated pages, this game has no single "loss" row —
 * the 6 fruit symbols jointly absorb whatever frequency the 14 paying symbols + BONUS don't use,
 * split evenly (same split a target-RTP rescale uses, preserving their equal-weight symmetry from
 * the shipped defaults). Changing the target RTP re-scales the 14 paying symbols' frequencies in
 * a single pass — exact, not approximate, since the free-spins feature's own RTP contribution is
 * multiplicatively tied to the base RTP here rather than an independent additive term. The saved
 * config *is* the live odds `spinRequest` reads from (see games/RubberDuck/api.ts) — a change here
 * takes effect on the very next spin.
 */
export function AdminRubberDuckRtpPage() {
  const [config, setConfig] = useState<RubberDuckRtpConfig>(() => getRubberDuckRtpConfig());
  const [savedOk, setSavedOk] = useState(false);

  const computedRtp = computeRubberDuckRtpPercent(config);
  const frequencySum = config.tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const frequencyValid = Math.abs(frequencySum - 100) <= 0.01;
  const rtpValid = Math.abs(computedRtp - config.targetRtpPercent) <= 0.5;
  const isValid = frequencyValid && rtpValid;

  function updateTier(key: RubberDuckSymbol, patch: Partial<RubberDuckRtpConfig["tiers"][number]>) {
    setSavedOk(false);
    setConfig((prev) => ({
      ...prev,
      tiers: prev.tiers.map((t) => (t.key === key ? { ...t, ...patch } : t)),
    }));
  }

  function updateThreshold(field: keyof RubberDuckRtpConfig["amountThresholds"], value: number) {
    setSavedOk(false);
    setConfig((prev) => ({ ...prev, amountThresholds: { ...prev.amountThresholds, [field]: value } }));
  }

  function setTargetRtp(newTarget: number) {
    setSavedOk(false);
    const oldRtp = computeRubberDuckRtpPercent(config);
    if (!Number.isFinite(oldRtp) || oldRtp <= 0) {
      setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget }));
      return;
    }
    const tiers = rescaleRubberDuckTiers(config.tiers, newTarget / oldRtp);
    setConfig((prev) => ({ ...prev, targetRtpPercent: newTarget, tiers }));
  }

  function save() {
    if (!isValid) return;
    setRubberDuckRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    setSavedOk(false);
    setConfig(getRubberDuckDefaultConfig());
  }

  return (
    <div>
      <AdminPageHeader
        title="Rubber Duck RTP"
        gameSlugs={["rubber-duck"]}
        description="Rubber Duck is a fully offline, client-side test game — this control lives entirely in the browser (no backend involved) and takes effect on the very next spin."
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
              Effective RTP: {computedRtp.toFixed(2)}%
              {rtpValid ? " ✓" : ""}
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Every reel that lands a paying symbol adds its own value to the spin's total, independently — no
            matching required, even a single occurrence pays in full. 3+ BONUS cells award 15 free spins (+10 more
            on a mid-round retrigger, not admin-tunable); every win pays 3× during free spins.
          </p>

          {!frequencyValid && (
            <p className="mt-3 text-sm text-rose-600">
              Frequencies must sum to 100% — currently {frequencySum.toFixed(2)}%.
            </p>
          )}
          {frequencyValid && !rtpValid && (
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
                <th className="px-3 py-2">Symbol</th>
                <th className="px-3 py-2">Frequency % (per reel)</th>
                <th className="px-3 py-2">Payout (per hit, x bet)</th>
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
                      step="0.00001"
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
                        step="1"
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
          <div className="text-sm font-semibold text-slate-800">Celebration thresholds</div>
          <p className="mt-1 text-xs text-slate-500">
            Cosmetic only — the real payout comes from the per-symbol table above. These are just the win-size
            cutoffs (as a multiple of bet) that decide which celebration overlay a spin shows.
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
            Reset to default ({DEFAULT_RUBBERDUCK_TARGET_RTP_PERCENT}%)
          </button>
          {savedOk && <div className="text-sm font-medium text-emerald-600">Saved — takes effect on the next spin.</div>}
        </div>
      </div>
    </div>
  );
}
