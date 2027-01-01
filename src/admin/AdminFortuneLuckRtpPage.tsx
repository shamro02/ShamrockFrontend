import { MIN_TARGET_RTP_PERCENT, MAX_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../games/shared/rtpRules";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import {
  type CoinValue,
  type JackpotKey,
  type FortuneLuckRtpConfig,
  type FortuneLuckStats,
  type PaySymbol,
  type TierKey,
  JACKPOT_KEYS,
  PAY_SYMBOLS,
  UNITS_PER_BET,
  CV_SIMS,
  DEFAULT_CV_TARGET_RTP_PERCENT,
  computeFortuneLuckStats,
  getFortuneLuckDefaultConfig,
  getFortuneLuckRtpConfig,
  setFortuneLuckRtpConfig,
  saveFortuneLuckRtpConfigToServer,
  syncFortuneLuckRtpConfigFromServer,
  solveFortuneLuckLoss,
} from "../games/FortuneLuck/api";
import { symbolUrl } from "../games/FortuneLuck/symbols";

/** RTP is a simulation estimate (features make wins heavy-tailed). */
const RTP_TOLERANCE = 1.5;

type Run = { kind: "solve" | "measure"; fraction: number };

function inputClass(invalid = false): string {
  return `w-24 rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${invalid ? "border-rose-500" : "border-slate-300"}`;
}

/**
 * Fortune Luck RTP — symbol weights, pays (units: {UNITS_PER_BET} = the whole bet), red coins,
 * the Vault Pick jackpots, Free Spins, Vault Lock and the Buy Feature. The saved config is what
 * every player's game loads (see games/FortuneLuck/api.ts). RTP is measured by simulating the real
 * game; "Solve for target" moves only the losing share.
 */
export function AdminFortuneLuckRtpPage() {
  const [config, setConfig] = useState<FortuneLuckRtpConfig>(() => getFortuneLuckRtpConfig());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadingServer, setLoadingServer] = useState(true);
  const [savedOk, setSavedOk] = useState(false);
  const [stats, setStats] = useState<FortuneLuckStats | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [solveNote, setSolveNote] = useState<string | null>(null);
  const runId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void syncFortuneLuckRtpConfigFromServer().then(() => {
      if (cancelled) return;
      const next = getFortuneLuckRtpConfig();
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
  const rtpValid = stats !== null && Math.abs(stats.rtpPercent - config.targetRtpPercent) <= RTP_TOLERANCE;
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const lf = config.vaultLock;
  const vaultChanceValid = lf.redChancePercent + lf.goldChancePercent + lf.greenChancePercent + lf.plusChancePercent <= 100;
  const otherValid =
    config.redCoin.chancePercent <= 60 &&
    config.redCoin.triggerCount >= 3 &&
    config.redCoin.triggerCount <= 15 &&
    config.freeGame.spins >= 1 &&
    config.freeGame.goldChancePercent <= 60 &&
    lf.spins >= 1 &&
    vaultChanceValid &&
    config.stackPercent <= 95;
  const isValid = frequencyValid && rtpValid && run === null && targetInBand && otherValid;

  async function measure(target: FortuneLuckRtpConfig) {
    const id = ++runId.current;
    setRun({ kind: "measure", fraction: 0 });
    const result = await computeFortuneLuckStats(target, {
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
    const result = await solveFortuneLuckLoss(config, config.targetRtpPercent, (fraction) => {
      if (runId.current === id) setRun({ kind: "solve", fraction });
    });
    if (runId.current !== id) return;
    setConfig(result.config);
    setStats(result.stats);
    setRun(null);
    if (!result.reachable) {
      setSolveNote("The losing share alone can't reach the target — raise the pays, the red coin chance or the feature settings, then solve again.");
    }
  }

  function invalidate() {
    runId.current++;
    setRun(null);
    setStats(null);
    setSavedOk(false);
    setSolveNote(null);
  }

  function update(patch: (prev: FortuneLuckRtpConfig) => FortuneLuckRtpConfig) {
    invalidate();
    setConfig(patch);
  }

  const updateTier = (key: TierKey, frequencyPercent: number) =>
    update((prev) => ({ ...prev, tiers: prev.tiers.map((t) => (t.key === key ? { ...t, frequencyPercent } : t)) }));
  const updatePay = (key: PaySymbol, field: "x3" | "x4" | "x5", value: number) =>
    update((prev) => ({ ...prev, payouts: { ...prev.payouts, [key]: { ...prev.payouts[key], [field]: value } } }));
  const patchRed = (p: Partial<FortuneLuckRtpConfig["redCoin"]>) => update((prev) => ({ ...prev, redCoin: { ...prev.redCoin, ...p } }));
  const patchFree = (p: Partial<FortuneLuckRtpConfig["freeGame"]>) => update((prev) => ({ ...prev, freeGame: { ...prev.freeGame, ...p } }));
  const patchVault = (p: Partial<FortuneLuckRtpConfig["vaultLock"]>) => update((prev) => ({ ...prev, vaultLock: { ...prev.vaultLock, ...p } }));
  const patchJackpot = (key: JackpotKey, p: Partial<FortuneLuckRtpConfig["bonusGame"]["tiers"][number]>) =>
    update((prev) => ({ ...prev, bonusGame: { ...prev.bonusGame, tiers: prev.bonusGame.tiers.map((t) => (t.key === key ? { ...t, ...p } : t)) } }));

  async function save() {
    if (!isValid || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveFortuneLuckRtpConfigToServer(config);
    } catch (err) {
      setSaveError(err instanceof Error ? `Couldn't save to the server: ${err.message}` : "Couldn't save to the server.");
      return;
    } finally {
      setSaving(false);
    }
    setFortuneLuckRtpConfig(config);
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    invalidate();
    const next = getFortuneLuckDefaultConfig();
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
        onChange={(e) => onChange(step === "1" ? Math.max(0, Math.round(Number(e.target.value) || 0)) : Math.max(0, Number(e.target.value) || 0))}
        className={`${inputClass(invalid)} mt-1 w-28`}
      />
    </div>
  );

  const valuesEditor = (title: string, values: CoinValue[], onChange: (v: CoinValue[]) => void) => (
    <div className="mt-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</div>
      <div className="mt-2 grid grid-cols-1 gap-3 min-[440px]:grid-cols-2 sm:grid-cols-3">
        {values.map((v, i) => (
          <div key={i} className="flex items-end gap-2 rounded-lg border border-slate-200 p-2">
            {numberField("Value x bet", v.value, (value) => onChange(values.map((x, j) => (j === i ? { ...x, value: Math.max(0.01, value) } : x))), "0.01")}
            {numberField("Weight", v.weight, (weight) => onChange(values.map((x, j) => (j === i ? { ...x, weight } : x))), "0.1")}
          </div>
        ))}
      </div>
    </div>
  );

  const section = (icon: string | null, title: string, children: ReactNode) => (
    <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
      <div className="flex items-center gap-3 text-sm font-semibold text-slate-800">
        {icon && <img src={icon} alt="" className="h-9 w-9 rounded object-contain" />}
        {title}
      </div>
      {children}
    </div>
  );

  return (
    <div>
      <AdminPageHeader
        compact
        title="Fortune Luck RTP"
        gameSlugs={["fortune-luck"]}
        description="Saved to the server — every player's Fortune Luck loads this config each time the game opens. Spins still resolve in the player's browser."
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
                Bonus Choice: {stats.featurePercent.toFixed(3)}% of spins (1 in {Math.round(100 / Math.max(stats.featurePercent, 0.0001))})
              </div>
              <div className="text-slate-600">Features pay: {stats.featureRtpPercent.toFixed(2)}% of the RTP</div>
              <div className="text-slate-600">
                Vault Pick: {stats.bonusGamePercent.toFixed(3)}% of spins, {stats.bonusGameRtpPercent.toFixed(2)}% of the RTP
              </div>
              <div className="text-slate-600">
                Average Free Spins {stats.averageFreeGameX.toFixed(1)}x · Fortune {stats.averageVaultX.toFixed(1)}x
              </div>
              <div className={`${stats.buyRtpPercent > 100 ? "font-medium text-rose-600" : "text-slate-600"}`}>
                Special Feature RTP: {stats.buyRtpPercent.toFixed(1)}%
              </div>
              <div className="text-slate-600">Wins turned into losses: {(config.forcedLossPercent ?? 0).toFixed(2)}%</div>
            </div>
          )}
          {!run && !stats && <p className="mt-3 text-sm text-amber-600">Changed since last measured — click "Solve for target" or "Measure current".</p>}
          {!run && stats && !rtpValid && (
            <p className="mt-2 text-sm text-rose-600">RTP is more than ±{RTP_TOLERANCE}% away from the target — click "Solve for target".</p>
          )}
          {solveNote && <p className="mt-2 text-sm font-medium text-rose-600">{solveNote}</p>}
          <p className="mt-3 text-xs text-slate-500">
            RTP is measured by simulating {CV_SIMS.toLocaleString()} spins of the real game (both features, every jackpot unlocked), so it can move by
            about 1% between runs. "Solve for target" sets how many winning spins (ways wins and feature triggers) are turned into losing spins;
            everything else stays as you set it.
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
              {PAY_SYMBOLS.map((key) => {
                const tier = config.tiers.find((t) => t.key === key)!;
                return (
                  <tr key={key} className="border-t border-slate-200 even:bg-slate-50">
                    <td className="px-3 py-1.5 font-medium text-slate-800">
                      <div className="flex items-center gap-2">
                        <img src={symbolUrl(key)} alt="" className="h-8 w-8 rounded object-contain" />
                        {key}
                      </div>
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        type="number"
                        step="0.01"
                        value={tier.frequencyPercent}
                        onChange={(e) => updateTier(key, Number(e.target.value))}
                        className={inputClass(!frequencyValid)}
                      />
                    </td>
                    {(["x3", "x4", "x5"] as const).map((field) => (
                      <td key={field} className="px-3 py-1.5">
                        <input
                          type="number"
                          step="1"
                          min="0"
                          value={config.payouts[key][field]}
                          onChange={(e) => updatePay(key, field, Math.max(0, Math.round(Number(e.target.value) || 0)))}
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
                    <img src={symbolUrl("WILD")} alt="" className="h-8 w-8 rounded object-contain" />
                    Wild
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
                  Reels 2–4 only; substitutes for every symbol except coins.
                </td>
              </tr>
            </tbody>
          </table>
          <p className="border-t border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">
            Pays are per way, in units: {UNITS_PER_BET} units = the whole bet (at a 1.00 bet one unit is 0.02). 243 ways, left to right.
          </p>
        </div>

        {section(
          null,
          "Reels",
          <div className="mt-3 flex flex-wrap items-end gap-4">
            {numberField("Stack %", config.stackPercent, (v) => update((p) => ({ ...p, stackPercent: v })), "0.1", config.stackPercent > 95)}
            <p className="max-w-md text-xs text-slate-500">How often a position repeats the symbol above it (stacked symbols make more ways).</p>
          </div>
        )}

        {section(
          symbolUrl("RED"),
          `Red coins — ${config.redCoin.triggerCount}+ start the Bonus Choice`,
          <>
            <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {numberField("Chance % per position", config.redCoin.chancePercent, (v) => patchRed({ chancePercent: v }), "0.01", config.redCoin.chancePercent > 60)}
              {numberField("Coins to trigger", config.redCoin.triggerCount, (v) => patchRed({ triggerCount: v }), "1", config.redCoin.triggerCount < 3 || config.redCoin.triggerCount > 15)}
            </div>
            {valuesEditor("Red coin values (x the bet)", config.redCoin.values, (values) => patchRed({ values }))}
          </>
        )}

        {section(
          symbolUrl("WILD"),
          "Vault Pick (jackpot pick)",
          <>
            <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {numberField("Chance % when a Wild lands", config.bonusGame.chancePercent, (v) => update((p) => ({ ...p, bonusGame: { ...p.bonusGame, chancePercent: v } })), "0.01")}
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {JACKPOT_KEYS.map((k) => {
                const t = config.bonusGame.tiers.find((x) => x.key === k)!;
                return (
                  <div key={k} className="rounded-lg border border-slate-200 p-3">
                    <div className="text-xs font-semibold text-slate-700">{k}</div>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {numberField("Pays x bet", t.x, (x) => patchJackpot(k, { x }), "1")}
                      {numberField("Weight", t.weight, (weight) => patchJackpot(k, { weight }), "0.1")}
                      {numberField("Unlock bet", t.unlockBet, (unlockBet) => patchJackpot(k, { unlockBet }), "0.01")}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {section(
          symbolUrl("GOLD"),
          "Free Spins",
          <>
            <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {numberField("Free games", config.freeGame.spins, (v) => patchFree({ spins: v }))}
              {numberField("Gold coin chance %", config.freeGame.goldChancePercent, (v) => patchFree({ goldChancePercent: v }), "0.01")}
              {numberField("Gold coins for + spins", config.freeGame.retriggerCount, (v) => patchFree({ retriggerCount: Math.max(1, v) }))}
              {numberField("+ spins", config.freeGame.retriggerSpins, (v) => patchFree({ retriggerSpins: v }))}
              {numberField("Full Board chance %", config.freeGame.fullReelChancePercent, (v) => patchFree({ fullReelChancePercent: v }), "0.001")}
              {numberField("Full Board pays x", config.freeGame.fullReelX, (v) => patchFree({ fullReelX: v }))}
              {numberField("Special Feature price x (0 = off)", config.buyFeatureX, (v) => update((p) => ({ ...p, buyFeatureX: v })))}
            </div>
            {valuesEditor("Gold coin values (x the bet)", config.freeGame.goldValues, (goldValues) => patchFree({ goldValues }))}
          </>
        )}

        {section(
          symbolUrl("GREEN"),
          "Fortune",
          <>
            <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
              {numberField("Spins", lf.spins, (v) => patchVault({ spins: v }))}
              {numberField("Red coin %", lf.redChancePercent, (v) => patchVault({ redChancePercent: v }), "0.01", !vaultChanceValid)}
              {numberField("Gold coin %", lf.goldChancePercent, (v) => patchVault({ goldChancePercent: v }), "0.01", !vaultChanceValid)}
              {numberField("Green coin %", lf.greenChancePercent, (v) => patchVault({ greenChancePercent: v }), "0.01", !vaultChanceValid)}
              {numberField("+1 SPIN %", lf.plusChancePercent, (v) => patchVault({ plusChancePercent: v }), "0.01", !vaultChanceValid)}
              {numberField("Full Board pays x", lf.fullReelX, (v) => patchVault({ fullReelX: v }))}
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={lf.greenCollectsEverySpin} onChange={(e) => patchVault({ greenCollectsEverySpin: e.target.checked })} />
              Green coins collect on every spin (off: only the spin they land)
            </label>
            {valuesEditor("Red coin values (x the bet)", lf.redValues, (redValues) => patchVault({ redValues }))}
            {valuesEditor("Gold coin values (x the bet)", lf.goldValues, (goldValues) => patchVault({ goldValues }))}
            {valuesEditor("Green coin values (x the bet)", lf.greenValues, (greenValues) => patchVault({ greenValues }))}
          </>
        )}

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
            Reset to default ({DEFAULT_CV_TARGET_RTP_PERCENT}%)
          </button>
          {!isValid && run === null && <span className="text-xs text-slate-500">Save unlocks when the measured RTP is on target.</span>}
          {savedOk && <div className="text-sm font-medium text-emerald-600">Saved to the server — players get it the next time the game loads.</div>}
          {saveError && <div className="text-sm font-medium text-rose-600">{saveError}</div>}
        </div>
      </div>
    </div>
  );
}
