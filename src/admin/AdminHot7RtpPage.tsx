import { useEffect, useMemo, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { MAX_LOSS_PERCENT, MAX_TARGET_RTP_PERCENT, MIN_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../games/shared/rtpRules";
import {
  getHot7DefaultConfig,
  getHot7RtpConfig,
  saveHot7RtpConfigToServer,
  setHot7RtpConfig,
  syncHot7RtpConfigFromServer,
} from "../games/Hot7/api";
import {
  COUNT_IDS,
  BUY_PRICE_X,
  FEATURES,
  FEATURE_PAYS,
  FEATURE_RETURN,
  FEATURE_SPINS,
  FEATURE_TYPES,
  LINES,
  MAX_FEATURE_COUNT,
  MAX_SYMBOL_COUNT,
  PAYS,
  REELS,
  TRIGGER_COUNT,
  canReachTarget,
  countName,
  featureMaxX,
  featureMinX,
  linesRtpPercent,
  playShare,
  reelCountsProblem,
  reelSize,
  reelsFeatures,
  reelsHitRate,
  rtpPercentOf,
  type CountId,
  type Hot7RtpConfig,
} from "../games/Hot7/math";
import { FEATURE_LOOK, SYMBOL_ASSETS } from "../games/Hot7/client/assets";
import { hot7Meta } from "../games/Hot7/meta";

const REEL_LIST = Array.from({ length: REELS }, (_, i) => i);
const inputClass = (invalid = false) => `rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${invalid ? "border-rose-500" : "border-slate-300"}`;

/**
 * Hot 7 RTP: the target, and how many of each symbol sit on each reel. The reels' own RTP, hit rate and
 * feature chance are exact (no simulation); the target is met by making a share of the spins lose. Pays are
 * fixed (games/Hot7/math.ts PAYS and FEATURES), and the Buy Bonus prices follow the target. The server
 * decides every spin with this config.
 */
export function AdminHot7RtpPage() {
  const [config, setConfig] = useState<Hot7RtpConfig>(getHot7RtpConfig);
  const [loadingServer, setLoadingServer] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void syncHot7RtpConfigFromServer().then(() => {
      if (cancelled) return;
      setConfig(getHot7RtpConfig());
      setLoadingServer(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const { reelCounts } = config;
  const problem = reelCountsProblem(reelCounts);
  const reels = useMemo(() => {
    if (reelCountsProblem(reelCounts)) return null;
    const features = reelsFeatures(reelCounts);
    const lines = linesRtpPercent(reelCounts);
    return { rtp: lines + features.rtpPercent, lines, features, hitRate: reelsHitRate(reelCounts) };
  }, [reelCounts]);
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const reachable = !problem && canReachTarget(config);
  const isValid = targetInBand && reachable;
  const share = reels ? playShare(config) : 0;
  const lossPercent = reels ? 100 * (1 - share * reels.hitRate) : 0;

  function change(next: Hot7RtpConfig) {
    setMessage(null);
    setConfig(next);
  }

  const setCount = (id: CountId, reel: number, value: number) =>
    change({ ...config, reelCounts: { ...reelCounts, [id]: reelCounts[id].map((n, r) => (r === reel ? value : n)) } });

  async function save() {
    if (!isValid || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      await saveHot7RtpConfigToServer(config);
      setHot7RtpConfig(config);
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
        title={`${hot7Meta.name} RTP`}
        gameSlugs={[hot7Meta.slug]}
        description="Saved to the server. Every Hot 7 spin (normal play and hold mode) is decided on the server with this config."
      />

      <div className="grid items-start gap-3 2xl:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
            <div className="flex flex-wrap items-center gap-3">
              <label htmlFor="hot-7-target" className="text-sm font-semibold text-slate-800">
                Target RTP %
              </label>
              <input
                id="hot-7-target"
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
              <div className="mt-2.5 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
                <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                  <b>{reels.rtp.toFixed(2)}%</b> is what the reels below return by themselves: {reels.lines.toFixed(2)}% on the lines and {reels.features.rtpPercent.toFixed(2)}% in the Fire Reels
                </div>
                <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                  {reels.features.chance > 0 ? (
                    <>
                      The Fire Reels start about <b>1 in {Math.round(1 / (reels.features.chance * share))}</b> spins
                    </>
                  ) : (
                    "The Fire Reels never start with these reels (they can still be bought)"
                  )}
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
                These reels only return {reels.rtp.toFixed(2)}%, so they can't reach {config.targetRtpPercent}%. Lower the target, or put more high-paying or feature symbols on the reels.
              </p>
            )}
            {loadingServer && <p className="mt-3 text-xs text-slate-500">Loading the saved config from the server…</p>}
          </div>

          <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
            <h2 className="mb-1 flex items-center gap-2 text-[15px] font-bold text-slate-900 before:h-4 before:w-1 before:rounded-full before:bg-sky-500">Buy Bonus prices</h2>
            <p className="mb-3 text-xs text-slate-500">
              Fixed prices, whatever the target above. A bought bonus always pays back at least {FEATURE_PAYS[0][0] * 100}% of its price, sometimes 3x to 10x, and{" "}
              {(FEATURE_RETURN * 100).toFixed(0)}% on average, so bought bonuses keep less for the house than normal spins do. Which feature the reels start is picked at random from the symbols that landed.
            </p>
            <div className="grid gap-2 sm:grid-cols-4">
              {FEATURE_TYPES.map((type) => (
                <div key={type} className="rounded-lg bg-sky-50/70 px-3 py-2.5 text-center text-sm text-slate-700 ring-1 ring-sky-100">
                  <img src={`/symbols/hot7/${FEATURE_LOOK[type].badge}.webp`} alt="" className="mx-auto mb-1 h-12 object-contain" />
                  <div className="font-semibold text-slate-800">{FEATURES[type].name}</div>
                  <div>
                    costs <b>{BUY_PRICE_X[type]}x</b> the bet
                  </div>
                  <div>{FEATURE_SPINS[type]} free spins</div>
                  <div className="text-xs text-slate-500">
                    pay {featureMinX(type)}x to {featureMaxX(type)}x the bet
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-3">
          <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
            <h2 className="mb-1 flex items-center gap-2 text-[15px] font-bold text-slate-900 before:h-4 before:w-1 before:rounded-full before:bg-sky-500">Symbols on each reel</h2>
            <p className="mb-3 text-xs text-slate-500">
              How many of each symbol sit on the reel: every position is equally likely. Pays are x the whole bet on each of the {LINES.length} lines, and wins on several lines add up. Each reel has a feature
              symbol of its own: {TRIGGER_COUNT} or more in view start the Fire Reels.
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
                  {COUNT_IDS.map((id) => (
                    <tr key={id} className="border-t border-slate-100 even:bg-slate-50 hover:bg-sky-50/60 [&>td]:px-2">
                      <td className="py-1.5 pr-3">
                        <span className="flex items-center gap-2">
                          <img src={`/symbols/hot7/${SYMBOL_ASSETS[id === "feature" ? "featureWildfire" : id]}.webp`} alt="" className="h-8 w-10 object-contain" />
                          {countName(id)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap pr-3 text-slate-600">{id === "feature" ? "-" : PAYS[id].join(" / ")}</td>
                      {REEL_LIST.map((r) => {
                        const max = id === "feature" ? MAX_FEATURE_COUNT : MAX_SYMBOL_COUNT;
                        const n = reelCounts[id][r];
                        return (
                          <td key={r} className="pr-2">
                            <input
                              type="number"
                              step="1"
                              min={0}
                              max={max}
                              aria-label={`${countName(id)} on reel ${r + 1}`}
                              value={n}
                              onChange={(e) => setCount(id, r, Number(e.target.value))}
                              className={`w-16 ${inputClass(!Number.isInteger(n) || n < 0 || n > max)}`}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-100 font-semibold text-slate-600 [&>td]:px-2">
                    <td className="py-1.5" colSpan={2}>
                      Positions on the reel
                    </td>
                    {REEL_LIST.map((r) => (
                      <td key={r}>{reelSize(reelCounts, r)}</td>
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
            <button onClick={() => change(getHot7DefaultConfig())} className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-sky-400 hover:bg-sky-50">
              Reset to default
            </button>
            {message && <span className={`text-sm ${message.error ? "text-rose-600" : "text-emerald-600"}`}>{message.text}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
