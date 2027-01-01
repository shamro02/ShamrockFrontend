import { useEffect, useMemo, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { MAX_LOSS_PERCENT, MAX_TARGET_RTP_PERCENT, MIN_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../games/shared/rtpRules";
import {
  getMilkyMoolahDefaultConfig,
  getMilkyMoolahRtpConfig,
  saveMilkyMoolahRtpConfigToServer,
  setMilkyMoolahRtpConfig,
  syncMilkyMoolahRtpConfigFromServer,
} from "../games/MilkyMoolah/api";
import {
  FREE_SPINS,
  LINES,
  MAX_WEIGHT,
  METER_PER_LINE,
  PAYTABLE,
  SYMBOL_IDS,
  SYMBOL_NAMES,
  canReachTarget,
  freeSpinsRate,
  measure,
  playShare,
  reelsRtpPercent,
  rtpParts,
  weightsProblem,
  type MilkyMoolahRtpConfig,
  type SymbolId,
} from "../games/MilkyMoolah/math";
import { symbolUrl } from "../games/MilkyMoolah/client/files";
import { milkyMoolahMeta } from "../games/MilkyMoolah/meta";

const inputClass = (invalid = false) => `rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${invalid ? "border-rose-500" : "border-slate-300"}`;

/** The page waits this long after the last key before it works out what new weights return (~2 s of maths). */
const MEASURE_DELAY_MS = 600;

/**
 * Milky Moolah RTP: the target, and each symbol's weight. What the weights return is measured with a fixed
 * series of spins (the same numbers as on the server); the target is met by making a share of the spins
 * lose. Pays are fixed (games/MilkyMoolah/math.ts PAYTABLE). The server decides every spin with this config.
 */
export function AdminMilkyMoolahRtpPage() {
  const [config, setConfig] = useState<MilkyMoolahRtpConfig>(getMilkyMoolahRtpConfig);
  const [loadingServer, setLoadingServer] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void syncMilkyMoolahRtpConfigFromServer().then(() => {
      if (cancelled) return;
      setConfig(getMilkyMoolahRtpConfig());
      setLoadingServer(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const { weights } = config;
  const problem = weightsProblem(weights);
  // measuring takes a moment: only once the admin stops typing
  const [measured, setMeasured] = useState(weights);
  useEffect(() => {
    if (weightsProblem(weights)) return;
    const timer = window.setTimeout(() => setMeasured(weights), MEASURE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [weights]);
  const settled = SYMBOL_IDS.every((id) => measured[id] === weights[id]);
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const odds = useMemo(() => {
    const c = { targetRtpPercent: config.targetRtpPercent, weights: measured };
    const m = measure(measured);
    const share = playShare(c);
    const starts = freeSpinsRate(m.lineCounts, share);
    return {
      reels: reelsRtpPercent(measured),
      reachable: canReachTarget(c),
      share,
      parts: rtpParts(measured, share),
      lossPercent: 100 * (1 - share * m.hitRate),
      freeSpinsEvery: starts > 0 ? Math.round(1 / starts) : null,
      bonusEvery: m.bonusRate > 0 ? Math.round(1 / (m.bonusRate * share)) : null,
    };
  }, [measured, config.targetRtpPercent]);
  const isValid = targetInBand && !problem && settled && odds.reachable;
  const totalWeight = SYMBOL_IDS.reduce((sum, id) => sum + weights[id], 0);

  function change(next: MilkyMoolahRtpConfig) {
    setMessage(null);
    setConfig(next);
  }

  const setWeight = (id: SymbolId, value: number) => change({ ...config, weights: { ...weights, [id]: value } });

  async function save() {
    if (!isValid || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      await saveMilkyMoolahRtpConfigToServer(config);
      setMilkyMoolahRtpConfig(config);
      setMessage({ text: "Saved ✓" });
    } catch (err) {
      setMessage({ text: `Couldn't save to the server${err instanceof Error ? `: ${err.message}` : "."}`, error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <AdminPageHeader
        compact
        title={`${milkyMoolahMeta.name} RTP`}
        gameSlugs={[milkyMoolahMeta.slug]}
        description="Saved to the server. Every Milky Moolah spin (normal play and hold mode) is decided on the server with this config."
      />

      <div className="rtp-body">
        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="milky-moolah-target" className="text-sm font-semibold text-slate-800">
              Target RTP %
            </label>
            <input
              id="milky-moolah-target"
              type="number"
              step="0.01"
              min={MIN_TARGET_RTP_PERCENT}
              max={MAX_TARGET_RTP_PERCENT}
              value={config.targetRtpPercent}
              onChange={(e) => change({ ...config, targetRtpPercent: Number(e.target.value) })}
              className={`w-24 ${inputClass(!targetInBand)}`}
            />
            {!targetInBand && (
              <span className="text-sm font-medium text-rose-600">
                Must be {MIN_TARGET_RTP_PERCENT}-{MAX_TARGET_RTP_PERCENT}%
              </span>
            )}
            {isValid && <span className="text-sm font-medium text-emerald-600">Plays at {odds.parts.total.toFixed(2)}%</span>}
          </div>
          {!problem && !settled && <p className="mt-3 text-sm text-slate-500">Working out the new odds…</p>}
          {!problem && settled && (
            <div className="mt-2.5 grid gap-2 text-sm text-slate-700 sm:grid-cols-3">
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{odds.reels.toFixed(2)}%</b> is what the symbols below return by themselves
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{(100 * (1 - odds.share)).toFixed(1)}%</b> of spins are made to lose, to bring that down to the target
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{odds.lossPercent.toFixed(1)}%</b> of all spins lose
                {odds.lossPercent > MAX_LOSS_PERCENT && <span className="text-amber-700"> (more than the usual {MAX_LOSS_PERCENT}% limit)</span>}
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{odds.parts.lines.toFixed(1)}%</b> comes from the lines and combos
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{odds.parts.freeSpins.toFixed(1)}%</b> from Free Spins{odds.freeSpinsEvery ? `, about 1 in ${odds.freeSpinsEvery} spins` : ""}
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{odds.parts.bonus.toFixed(1)}%</b> from Treasure Run{odds.bonusEvery ? `, about 1 in ${odds.bonusEvery} spins` : " (never starts)"}
              </div>
            </div>
          )}
          {problem && <p className="mt-3 text-sm text-rose-600">{problem}.</p>}
          {!problem && settled && targetInBand && !odds.reachable && (
            <p className="mt-3 text-sm text-rose-600">
              These symbols only return {odds.reels.toFixed(2)}%, so they can't reach {config.targetRtpPercent}%. Lower the target, or raise the wild or another symbol's weight.
            </p>
          )}
          {loadingServer && <p className="mt-3 text-xs text-slate-500">Loading the saved config from the server…</p>}
        </div>

        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <h2 className="mb-1 flex items-center gap-2 text-[15px] font-bold text-slate-900 before:h-4 before:w-1 before:rounded-full before:bg-sky-500">Symbols on the reels</h2>
          <p className="mb-3 text-xs text-slate-500">
            A higher weight lands more often, the same on all 5 reels. Pays are x the line play (the bet divided by {LINES}), and wins on several lines add up. Every winning line fills the FREE % meter by{" "}
            {METER_PER_LINE}%, and a full meter gives {FREE_SPINS} Free Spins. 3 tractors start Treasure Run (counted here as if the player always picks the best lane).
          </p>
          <div className="admin-scroll overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm text-slate-800">
              <thead className="bg-[#132f58] text-left text-xs font-semibold uppercase tracking-wide text-white">
                <tr className="[&>th]:px-2 [&>th]:py-2">
                  <th className="py-1">Symbol</th>
                  <th className="pr-3">Pays 3 / 4 / 5</th>
                  <th>Weight</th>
                  <th>Share of the reels</th>
                </tr>
              </thead>
              <tbody>
                {SYMBOL_IDS.map((id) => (
                  <tr key={id} className="border-t border-slate-100 even:bg-slate-50 hover:bg-sky-50/60 [&>td]:px-2">
                    <td className="py-1.5 pr-3">
                      <span className="flex items-center gap-2">
                        <img src={symbolUrl(id)} alt="" className="h-9 w-9 rounded object-contain" />
                        {SYMBOL_NAMES[id]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap pr-3 text-slate-600">{id === "bonus" ? "Treasure Run" : PAYTABLE[id].join(" / ")}</td>
                    <td className="pr-2">
                      <input
                        type="number"
                        step="1"
                        min={0}
                        max={MAX_WEIGHT}
                        aria-label={`${SYMBOL_NAMES[id]} weight`}
                        value={weights[id]}
                        onChange={(e) => setWeight(id, Number(e.target.value))}
                        className={`w-20 ${inputClass(!Number.isInteger(weights[id]) || weights[id] < 0 || weights[id] > MAX_WEIGHT)}`}
                      />
                    </td>
                    <td className="text-slate-600">{totalWeight > 0 ? ((100 * weights[id]) / totalWeight).toFixed(1) : "0.0"}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => void save()} disabled={!isValid || saving || loadingServer} className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40">
            {saving ? "Saving…" : "Save"}
          </button>
          <button onClick={() => change(getMilkyMoolahDefaultConfig())} className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-sky-400 hover:bg-sky-50">
            Reset to default
          </button>
          {message && <span className={`text-sm ${message.error ? "text-rose-600" : "text-emerald-600"}`}>{message.text}</span>}
        </div>
      </div>
    </div>
  );
}
