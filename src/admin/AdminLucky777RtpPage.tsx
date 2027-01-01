import { useEffect, useMemo, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { MAX_LOSS_PERCENT, MAX_TARGET_RTP_PERCENT, MIN_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../games/shared/rtpRules";
import {
  getLucky777DefaultConfig,
  getLucky777RtpConfig,
  saveLucky777RtpConfigToServer,
  setLucky777RtpConfig,
  syncLucky777RtpConfigFromServer,
} from "../games/Lucky777/api";
import {
  BET_LEVELS,
  LINES,
  LINE_PAYS,
  MAX_SYMBOL_COUNT,
  SYMBOL_IDS,
  SYMBOL_NAMES,
  canReachTarget,
  measure,
  playShare,
  reelCountsProblem,
  reelsRtpPercent,
  symbolRtpPercent,
  type Lucky777RtpConfig,
  type SymbolId,
} from "../games/Lucky777/math";
import { symbolUrl } from "../games/Lucky777/client/files";
import { lucky777Meta } from "../games/Lucky777/meta";

const inputClass = (invalid = false) => `rounded-lg border bg-white px-2 py-1.5 text-sm text-slate-800 ${invalid ? "border-rose-500" : "border-slate-300"}`;

/**
 * Lucky 777 RTP: the target, and how many of each symbol sit on each reel. What the reels return is added up
 * exactly; the target is met by making a share of the spins lose. Pays are fixed (games/Lucky777/math.ts).
 * The server decides every spin with this config.
 */
export function AdminLucky777RtpPage() {
  const [config, setConfig] = useState<Lucky777RtpConfig>(getLucky777RtpConfig);
  const [loadingServer, setLoadingServer] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void syncLucky777RtpConfigFromServer().then(() => {
      if (cancelled) return;
      setConfig(getLucky777RtpConfig());
      setLoadingServer(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const { reelCounts } = config;
  const problem = useMemo(() => reelCountsProblem(reelCounts), [reelCounts]);
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const odds = useMemo(() => {
    if (problem) return null;
    const share = playShare(config);
    return {
      reels: reelsRtpPercent(reelCounts),
      // line wins are rounded to cents, which weighs more on small bets
      lowest: Math.min(...BET_LEVELS.map((bet) => reelsRtpPercent(reelCounts, bet))),
      reachable: canReachTarget(config),
      share,
      lossPercent: 100 * (1 - share * measure(reelCounts).hitRate),
    };
  }, [config, reelCounts, problem]);
  const isValid = targetInBand && !!odds?.reachable;
  const reelSizes = [0, 1, 2].map((reel) => SYMBOL_IDS.reduce((sum, id) => sum + reelCounts[id][reel], 0));

  function change(next: Lucky777RtpConfig) {
    setMessage(null);
    setConfig(next);
  }

  const setCount = (id: SymbolId, reel: number, value: number) =>
    change({ ...config, reelCounts: { ...reelCounts, [id]: reelCounts[id].map((n, r) => (r === reel ? value : n)) } });

  async function save() {
    if (!isValid || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      await saveLucky777RtpConfigToServer(config);
      setLucky777RtpConfig(config);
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
        title={`${lucky777Meta.name} RTP`}
        gameSlugs={[lucky777Meta.slug]}
        description="Saved to the server. Every Lucky 777 spin (normal play and hold mode) is decided on the server with this config."
      />

      <div className="max-w-4xl space-y-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="lucky-777-target" className="text-sm font-semibold text-slate-800">
              Target RTP %
            </label>
            <input
              id="lucky-777-target"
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
            {isValid && odds && <span className="text-sm font-medium text-emerald-600">Plays at {Math.min(config.targetRtpPercent, odds.reels).toFixed(2)}%</span>}
          </div>
          {odds && (
            <div className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3">
                <b>{odds.reels.toFixed(2)}%</b> is what the reels below return by themselves
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <b>{(100 * (1 - odds.share)).toFixed(1)}%</b> of spins are made to lose, to bring that down to the target
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <b>{odds.lossPercent.toFixed(1)}%</b> of all spins lose
                {odds.lossPercent > MAX_LOSS_PERCENT && <span className="text-amber-700"> (more than the usual {MAX_LOSS_PERCENT}% limit)</span>}
              </div>
            </div>
          )}
          {problem && <p className="mt-3 text-sm text-rose-600">{problem}.</p>}
          {odds && targetInBand && !odds.reachable && (
            <p className="mt-3 text-sm text-rose-600">
              These reels only return {odds.reels.toFixed(2)}%, so they can't reach {config.targetRtpPercent}%. Lower the target, or put more wilds or other high-paying symbols on them.
            </p>
          )}
          {odds?.reachable && targetInBand && odds.lowest < config.targetRtpPercent && (
            <p className="mt-3 text-sm text-amber-700">At some small bets these reels return only {odds.lowest.toFixed(2)}%, because line wins are rounded to whole cents.</p>
          )}
          {loadingServer && <p className="mt-3 text-xs text-slate-500">Loading the saved config from the server…</p>}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-1 font-semibold text-slate-800">Symbols on the reels</h2>
          <p className="mb-3 text-xs text-slate-500">
            How many of each symbol sit on each of the 3 reels; every stop is equally likely. Pays are x the line bet (the bet divided by {LINES}), and wins on several lines add up. The Wild stands in for every symbol.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-slate-800">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1">Symbol</th>
                  <th className="pr-3">Pays (x line bet)</th>
                  <th className="pr-3">Returns</th>
                  {reelSizes.map((_, reel) => (
                    <th key={reel}>Reel {reel + 1}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SYMBOL_IDS.map((id) => (
                  <tr key={id} className="border-t border-slate-100">
                    <td className="py-1.5 pr-3">
                      <span className="flex items-center gap-2">
                        <img src={symbolUrl(id)} alt="" className="h-9 w-9 rounded object-contain" />
                        {SYMBOL_NAMES[id]}
                      </span>
                    </td>
                    <td className="whitespace-nowrap pr-3 text-slate-600">{LINE_PAYS[id]}</td>
                    <td className="pr-3 text-slate-600">{problem ? "–" : `${symbolRtpPercent(reelCounts, id).toFixed(1)}%`}</td>
                    {reelCounts[id].map((n, reel) => (
                      <td key={reel} className="pr-2">
                        <input
                          type="number"
                          step="1"
                          min={0}
                          max={MAX_SYMBOL_COUNT}
                          aria-label={`${SYMBOL_NAMES[id]} on reel ${reel + 1}`}
                          value={n}
                          onChange={(e) => setCount(id, reel, Number(e.target.value))}
                          className={`w-16 ${inputClass(!Number.isInteger(n) || n < 0 || n > MAX_SYMBOL_COUNT)}`}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t border-slate-200 text-slate-500">
                  <td className="py-1.5" colSpan={3}>
                    Symbols on the reel
                  </td>
                  {reelSizes.map((size, reel) => (
                    <td key={reel} className="pl-2">
                      {size}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button onClick={() => void save()} disabled={!isValid || saving || loadingServer} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? "Saving…" : "Save"}
          </button>
          <button onClick={() => change(getLucky777DefaultConfig())} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">
            Reset to default
          </button>
          {message && <span className={`text-sm ${message.error ? "text-rose-600" : "text-emerald-600"}`}>{message.text}</span>}
        </div>
      </div>
    </div>
  );
}
