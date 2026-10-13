import { useEffect, useRef, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { SymbolLabel } from "./SymbolLabel";
import {
  SizzlingRtpConfig,
  SizzlingStats,
  SizzlingTierRow,
  SizzlingSymbol,
  computeSizzlingStats,
  getSizzlingDefaultConfig,
  getSizzlingRtpConfig,
  setSizzlingRtpConfig,
  solveSizzlingPays,
} from "../games/SizzlingSevens/api";
import { ANY_BAR_PAYOUT, FREE_GAMES_MIN_WIN_X, LINE_COST, PURE_WILD_PAYOUT } from "../games/SizzlingSevens/config";

const TIER_LABELS: Record<SizzlingSymbol, string> = {
  RED_7: "3x Red 7",
  BLUE_7: "3x Blue 7",
  TRIPLE_BAR: "3x Triple Bar",
  DOUBLE_BAR: "3x Double Bar",
  BAR: "3x Bar",
  BONUS: "3x Bonus (scatter — also starts Free Games)",
  WILD_2X: "3x Wild (pure, no matching symbol)",
};

/** Same reel-symbol art the game itself uses. */
const TIER_IMAGES: Record<SizzlingSymbol, string[]> = {
  RED_7: ["/symbols/sizzling7s/red-7.png"],
  BLUE_7: ["/symbols/sizzling7s/blue-7.png"],
  BAR: ["/symbols/sizzling7s/bar.png"],
  DOUBLE_BAR: ["/symbols/sizzling7s/bar2.png"],
  TRIPLE_BAR: ["/symbols/sizzling7s/bar3.png"],
  WILD_2X: ["/symbols/sizzling7s/2xWild.png"],
  BONUS: ["/symbols/sizzling7s/bonus.png"],
};

/** Every pay is stored relative to the game's internal LINE_COST (each winning line pays
 * pay × bet / LINE_COST), i.e. 30x the real "x bet" value. This page shows and edits x bet. */
const toX = (stored: number) => +(stored / LINE_COST).toFixed(5);
const fromX = (x: number) => x * LINE_COST;

/** RTP is a simulation estimate (free-games multipliers up to 30x make wins heavy-tailed), so it's
 * allowed a wider band than the exact-math pages' ±0.5%. */
const RTP_TOLERANCE = 1.0;

type Run = { kind: "solve" | "measure"; fraction: number };

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm text-slate-800 ${
    invalid ? "border-rose-500" : "border-slate-300"
  }`;
}

/**
 * Sizzling 7s is a fully offline, client-side test game (no backend) — this tab is its own
 * separate RTP control, saved to localStorage; the saved config is what spinRequest scores with
 * (see games/SizzlingSevens/api.ts), so a change takes effect on the very next spin.
 *
 * RTP is measured by a 2M-round simulation built on the game's own win-calc (base spin + the
 * full Free Games round: awards, Mystery Pick, retriggers, multipliers, minimum-win floor), on
 * demand rather than on every edit. "Solve for target" scales the whole pay table together; the
 * game's few fixed pays don't scale, so it steps toward the target over a few measurements.
 */
export function AdminSizzlingRtpPage() {
  const [config, setConfig] = useState<SizzlingRtpConfig>(() => getSizzlingRtpConfig());
  const [stats, setStats] = useState<SizzlingStats | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  /** Bumped to abandon a running simulation (on unmount, on edit, or when a new one starts). */
  const runId = useRef(0);

  const frequencySum = config.tiers.reduce((sum, t) => sum + t.frequencyPercent, 0);
  const frequencyValid = Math.abs(frequencySum - 100) <= 0.01;
  const rtpValid = stats !== null && Math.abs(stats.rtpPercent - config.targetRtpPercent) <= RTP_TOLERANCE;
  const isValid = frequencyValid && rtpValid && run === null;

  async function measure(target: SizzlingRtpConfig) {
    const id = ++runId.current;
    setRun({ kind: "measure", fraction: 0 });
    const result = await computeSizzlingStats(target, {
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
    const result = await solveSizzlingPays(config, config.targetRtpPercent, (fraction) => {
      if (runId.current === id) setRun({ kind: "solve", fraction });
    });
    if (runId.current !== id) return;
    setConfig(result.config);
    setStats(result.stats);
    setUnreachable(!result.reachable);
    setRun(null);
  }

  // Measure what's currently saved when the page opens.
  useEffect(() => {
    void measure(config);
    return () => {
      runId.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Any change to the odds or pays invalidates the last measurement. */
  function updateTier(key: SizzlingSymbol, patch: Partial<SizzlingTierRow>) {
    runId.current++;
    setRun(null);
    setStats(null);
    setUnreachable(false);
    setSavedOk(false);
    setConfig((prev) => ({ ...prev, tiers: prev.tiers.map((t) => (t.key === key ? { ...t, ...patch } : t)) }));
  }

  function updateThreshold(patch: Partial<SizzlingRtpConfig["amountThresholds"]>) {
    setSavedOk(false);
    setConfig((prev) => ({ ...prev, amountThresholds: { ...prev.amountThresholds, ...patch } }));
  }

  function save() {
    if (!isValid) return;
    setSizzlingRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    runId.current++;
    setRun(null);
    setStats(null);
    setUnreachable(false);
    setSavedOk(false);
    setConfig(getSizzlingDefaultConfig());
  }

  return (
    <div>
      <AdminPageHeader
        title="Sizzling 7s RTP"
        gameSlugs={["sizzling-7s"]}
        description="Sizzling 7s is a fully offline, client-side test game — this control lives entirely in the browser (no backend involved) and takes effect on the very next spin."
      />

      <div className="max-w-3xl space-y-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm font-semibold text-slate-800">Target RTP %</label>
            <input
              type="number"
              step="0.1"
              value={config.targetRtpPercent}
              onChange={(e) => {
                setSavedOk(false);
                setConfig((prev) => ({ ...prev, targetRtpPercent: Number(e.target.value) }));
              }}
              disabled={run !== null}
              className={inputClass(stats !== null && !rtpValid)}
            />
            <button
              onClick={() => void solve()}
              disabled={run !== null || !frequencyValid || !(config.targetRtpPercent > 0)}
              className="rounded-lg bg-indigo-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-40"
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
            <div className="mt-3 flex flex-wrap gap-6 text-sm">
              <div className={`font-medium ${rtpValid ? "text-emerald-600" : "text-rose-600"}`}>
                Effective RTP: {stats.rtpPercent.toFixed(2)}%{rtpValid ? " ✓" : ""}
              </div>
              <div className="text-slate-600">Loss rate (info): {stats.lossPercent.toFixed(2)}% of spins pay nothing</div>
            </div>
          )}
          {!run && !stats && (
            <p className="mt-3 text-sm text-amber-600">Changed since last measured — click "Solve for target" or "Measure current".</p>
          )}
          {!run && stats && !rtpValid && !unreachable && (
            <p className="mt-2 text-sm text-rose-600">
              RTP is more than ±{RTP_TOLERANCE}% away from the target — click "Solve for target".
            </p>
          )}
          {!run && unreachable && (
            <p className="mt-2 text-sm text-rose-600">
              This target is too low to reach: the game's fixed pays alone return more than it. Raise the target.
            </p>
          )}

          <p className="mt-3 text-xs text-slate-500">
            RTP is measured by simulating 2,000,000 spins of the real game, including every Free Games round, so it can
            move by about 1% between runs. "Solve for target" scales every pay in the table below up or down together,
            keeping their proportions (about 30–40 seconds); symbol frequencies stay as you set them.
          </p>

          {!frequencyValid && (
            <p className="mt-3 text-sm text-rose-600">Frequencies must sum to 100% — currently {frequencySum.toFixed(2)}%.</p>
          )}
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
              <tr>
                <th className="px-3 py-2">Symbol</th>
                <th className="px-3 py-2">Frequency %</th>
                <th className="px-3 py-2">Pays (x bet)</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {config.tiers.map((tier) => (
                <tr key={tier.key} className="border-t border-slate-200 even:bg-slate-50">
                  <td className="px-3 py-2 font-medium text-slate-800">
                    <SymbolLabel images={TIER_IMAGES[tier.key]}>{TIER_LABELS[tier.key]}</SymbolLabel>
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
                    <input
                      type="number"
                      step="0.001"
                      value={toX(tier.payoutMultiplier)}
                      onChange={(e) => updateTier(tier.key, { payoutMultiplier: fromX(Number(e.target.value)) })}
                      className={inputClass()}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-500">
          Symbol pays are per winning line (27 lines). The Bonus pay is for 3+ Bonus anywhere. Wilds double a line's pay for
          each Wild in it (x2 / x4 / x8).
        </p>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-semibold text-slate-800">Fixed pays (not scaled by Solve)</div>
          <p className="mt-1 text-xs text-slate-500">
            Built into the game, not admin settings: any mix of 3 bars pays x{toX(ANY_BAR_PAYOUT)} bet; 1 or 2 pure Wilds pay
            x{toX(PURE_WILD_PAYOUT[1])} / x{toX(PURE_WILD_PAYOUT[2])} bet; every Free Games round pays at least{" "}
            {FREE_GAMES_MIN_WIN_X[0]}–{FREE_GAMES_MIN_WIN_X[1]}x bet in total.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-sm font-semibold text-slate-800">Celebration thresholds (multiple of total bet)</div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(
              [
                ["bigWinMin", "Big Win at"],
                ["megaWinMin", "Mega Win at"],
                ["jackpotMin", "Jackpot at"],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className="flex flex-col gap-1 text-xs font-medium text-slate-600">
                {label}
                <input
                  type="number"
                  step="0.1"
                  value={config.amountThresholds[field]}
                  onChange={(e) => updateThreshold({ [field]: Number(e.target.value) })}
                  className={inputClass()}
                />
              </label>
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
            disabled={run !== null}
            className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40"
          >
            Reset to default (85% RTP)
          </button>
          {!isValid && run === null && (
            <span className="text-xs text-slate-500">Save unlocks when the measured RTP is on target.</span>
          )}
          {savedOk && <div className="text-sm font-medium text-emerald-600">Saved — takes effect on the next spin.</div>}
        </div>
      </div>
    </div>
  );
}
