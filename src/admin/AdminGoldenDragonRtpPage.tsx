import { useEffect, useMemo, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { MAX_LOSS_PERCENT, MAX_TARGET_RTP_PERCENT, MIN_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../games/shared/rtpRules";
import {
  getGoldenDragonDefaultConfig,
  getGoldenDragonRtpConfig,
  saveGoldenDragonRtpConfigToServer,
  setGoldenDragonRtpConfig,
  syncGoldenDragonRtpConfigFromServer,
} from "../games/GoldenDragon/api";
import {
  LINES,
  MAX_SYMBOL_COUNT,
  REELS,
  SYMBOLS,
  SYMBOL_IDS,
  WILD,
  canReachTarget,
  playShare,
  reelCountsProblem,
  reelsHitRate,
  reelsRtpPercent,
  rtpPercentOf,
  wildAllowed,
  type GoldenDragonRtpConfig,
  type SymbolId,
} from "../games/GoldenDragon/math";
import { SYMBOL_FILES } from "../games/GoldenDragon/client/manifest";
import { goldenDragonMeta } from "../games/GoldenDragon/meta";

const REEL_LIST = Array.from({ length: REELS }, (_, i) => i);
const inputClass = (invalid = false) => `rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${invalid ? "border-rose-500" : "border-slate-300"}`;

/**
 * Golden Dragon RTP: the target, and how many of each symbol sit on each reel. The reels' own RTP and
 * hit rate are exact (no simulation); the target is met by making a share of the spins lose. Pays are
 * fixed (games/GoldenDragon/math.ts SYMBOLS). The server decides every spin with this config.
 */
export function AdminGoldenDragonRtpPage() {
  const [config, setConfig] = useState<GoldenDragonRtpConfig>(getGoldenDragonRtpConfig);
  const [loadingServer, setLoadingServer] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void syncGoldenDragonRtpConfigFromServer().then(() => {
      if (cancelled) return;
      setConfig(getGoldenDragonRtpConfig());
      setLoadingServer(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const { reelCounts } = config;
  const problem = reelCountsProblem(reelCounts);
  const reels = useMemo(() => (reelCountsProblem(reelCounts) ? null : { rtp: reelsRtpPercent(reelCounts), hitRate: reelsHitRate(reelCounts) }), [reelCounts]);
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const reachable = !problem && canReachTarget(config);
  const isValid = targetInBand && reachable;
  const share = reels ? playShare(config) : 0;
  const lossPercent = reels ? 100 * (1 - share * reels.hitRate) : 0;

  function change(next: GoldenDragonRtpConfig) {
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
      await saveGoldenDragonRtpConfigToServer(config);
      setGoldenDragonRtpConfig(config);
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
        title={`${goldenDragonMeta.name} RTP`}
        gameSlugs={[goldenDragonMeta.slug]}
        description="Saved to the server. Every Golden Dragon spin (normal play and hold mode) is decided on the server with this config."
      />

      <div className="rtp-body">
        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="golden-dragon-target" className="text-sm font-semibold text-slate-800">
              Target RTP %
            </label>
            <input
              id="golden-dragon-target"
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
            {isValid && <span className="text-sm font-medium text-emerald-600">Plays at {rtpPercentOf(config).toFixed(2)}%</span>}
          </div>
          {reels && (
            <div className="mt-2.5 grid gap-2 text-sm text-slate-700 sm:grid-cols-3">
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{reels.rtp.toFixed(2)}%</b> is what the reels below return by themselves
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{(100 * (1 - share)).toFixed(1)}%</b> of spins are made to lose, to bring that down to the target
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{lossPercent.toFixed(1)}%</b> of all spins lose
                {lossPercent > MAX_LOSS_PERCENT && <span className="text-amber-700"> (more than the usual {MAX_LOSS_PERCENT}% limit)</span>}
              </div>
            </div>
          )}
          {problem && <p className="mt-3 text-sm text-rose-600">{problem}.</p>}
          {!problem && targetInBand && !reachable && reels && (
            <p className="mt-3 text-sm text-rose-600">
              These reels only return {reels.rtp.toFixed(2)}%, so they can't reach {config.targetRtpPercent}%. Lower the target, or put more wilds or high-paying symbols on the reels.
            </p>
          )}
          {loadingServer && <p className="mt-3 text-xs text-slate-500">Loading the saved config from the server…</p>}
        </div>

        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <h2 className="mb-1 flex items-center gap-2 text-[15px] font-bold text-slate-900 before:h-4 before:w-1 before:rounded-full before:bg-sky-500">Symbols on each reel</h2>
          <p className="mb-3 text-xs text-slate-500">
            How many of each symbol sit on the reel: every position is equally likely. Pays are x the whole bet on each of the {LINES.length} lines, and wins on several lines add up. The wild pays
            nothing by itself and stays on reels 2, 3 and 4.
          </p>
          <div className="admin-scroll overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm text-slate-800">
              <thead className="bg-[#132f58] text-left text-xs font-semibold uppercase tracking-wide text-white">
                <tr className="[&>th]:px-2 [&>th]:py-2">
                  <th className="py-1">Symbol</th>
                  <th className="pr-3">Pays 3 / 4 / 5</th>
                  {REEL_LIST.map((r) => (
                    <th key={r}>Reel {r + 1}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SYMBOL_IDS.map((id) => (
                  <tr key={id} className="border-t border-slate-100 even:bg-slate-50 hover:bg-sky-50/60 [&>td]:px-2">
                    <td className="py-1.5 pr-3">
                      <span className="flex items-center gap-2">
                        <img src={`/symbols/goldenDragon/symbols/${SYMBOL_FILES[id]}.webp`} alt="" className="h-8 w-10 object-contain" />
                        {SYMBOLS[id].name}
                      </span>
                    </td>
                    <td className="whitespace-nowrap pr-3 text-slate-600">{id === WILD ? "-" : SYMBOLS[id].pays.join(" / ")}</td>
                    {REEL_LIST.map((r) => (
                      <td key={r} className="pr-2">
                        {id === WILD && !wildAllowed(r) ? (
                          <span className="text-slate-400">off</span>
                        ) : (
                          <input
                            type="number"
                            step="1"
                            min={0}
                            max={MAX_SYMBOL_COUNT}
                            aria-label={`${SYMBOLS[id].name} on reel ${r + 1}`}
                            value={reelCounts[id][r]}
                            onChange={(e) => setCount(id, r, Number(e.target.value))}
                            className={`w-16 ${inputClass(!Number.isInteger(reelCounts[id][r]) || reelCounts[id][r] < 0 || reelCounts[id][r] > MAX_SYMBOL_COUNT)}`}
                          />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200 bg-slate-100 font-semibold text-slate-600 [&>td]:px-2">
                  <td className="py-1.5" colSpan={2}>
                    Positions on the reel
                  </td>
                  {REEL_LIST.map((r) => (
                    <td key={r}>{SYMBOL_IDS.reduce((sum, id) => sum + reelCounts[id][r], 0)}</td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => void save()} disabled={!isValid || saving || loadingServer} className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40">
            {saving ? "Saving…" : "Save"}
          </button>
          <button onClick={() => change(getGoldenDragonDefaultConfig())} className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-sky-400 hover:bg-sky-50">
            Reset to default
          </button>
          {message && <span className={`text-sm ${message.error ? "text-rose-600" : "text-emerald-600"}`}>{message.text}</span>}
        </div>
      </div>
    </div>
  );
}
