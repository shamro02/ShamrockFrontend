import { useEffect, useMemo, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { MAX_LOSS_PERCENT, MAX_TARGET_RTP_PERCENT, MIN_TARGET_RTP_PERCENT, isTargetRtpInBand } from "../games/shared/rtpRules";
import {
  getLuckShamrockDefaultConfig,
  getLuckShamrockRtpConfig,
  saveLuckShamrockRtpConfigToServer,
  setLuckShamrockRtpConfig,
  syncLuckShamrockRtpConfigFromServer,
} from "../games/LuckShamrock/api";
import {
  LINES,
  LINE_PAYS,
  MAX_SYMBOL_COUNT,
  POT_SPINS,
  SYMBOL_IDS,
  SYMBOL_NAMES,
  canReachTarget,
  measure,
  playShare,
  reelCountsProblem,
  reelsRtpPercent,
  rtpParts,
  type LuckShamrockRtpConfig,
  type SymbolId,
} from "../games/LuckShamrock/math";
import { symbolUrl } from "../games/LuckShamrock/client/files";
import { luckShamrockMeta } from "../games/LuckShamrock/meta";

const inputClass = (invalid = false) => `rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${invalid ? "border-rose-500" : "border-slate-300"}`;

/** The page waits this long after the last key before it works out what new reels return. */
const MEASURE_DELAY_MS = 400;

/**
 * Luck Shamrock RTP: the target, and how many of each symbol sit on each reel. What the reels return is added
 * up exactly (the Pot of Gold and the share of winning spins come from a fixed series of spins, the same on
 * the server); the target is met by making a share of the spins lose. Pays and the Free Games' own reels are
 * fixed (games/LuckShamrock/math.ts). The server decides every spin with this config.
 */
export function AdminLuckShamrockRtpPage() {
  const [config, setConfig] = useState<LuckShamrockRtpConfig>(getLuckShamrockRtpConfig);
  const [loadingServer, setLoadingServer] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void syncLuckShamrockRtpConfigFromServer().then(() => {
      if (cancelled) return;
      setConfig(getLuckShamrockRtpConfig());
      setLoadingServer(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const { reelCounts } = config;
  const problem = useMemo(() => reelCountsProblem(reelCounts), [reelCounts]);
  // measuring takes a moment: only once the admin stops typing
  const [measured, setMeasured] = useState(reelCounts);
  useEffect(() => {
    if (problem) return;
    const timer = window.setTimeout(() => setMeasured(reelCounts), MEASURE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [reelCounts, problem]);
  const settled = SYMBOL_IDS.every((id) => measured[id].every((n, reel) => n === reelCounts[id][reel]));
  const targetInBand = isTargetRtpInBand(config.targetRtpPercent);
  const odds = useMemo(() => {
    const c = { targetRtpPercent: config.targetRtpPercent, reelCounts: measured };
    const m = measure(measured);
    const share = playShare(c);
    const every = (rate: number) => (rate > 0 ? Math.round(1 / (rate * share)) : null);
    return {
      reels: reelsRtpPercent(measured),
      reachable: canReachTarget(c),
      share,
      parts: rtpParts(measured, share),
      lossPercent: 100 * (1 - share * m.hitRate),
      rainbowEvery: every(m.rainbowRate),
      freeEvery: every(m.freeRate),
    };
  }, [measured, config.targetRtpPercent]);
  const isValid = targetInBand && !problem && settled && odds.reachable;
  const reelSizes = [0, 1, 2, 3, 4].map((reel) => SYMBOL_IDS.reduce((sum, id) => sum + reelCounts[id][reel], 0));

  function change(next: LuckShamrockRtpConfig) {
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
      await saveLuckShamrockRtpConfigToServer(config);
      setLuckShamrockRtpConfig(config);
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
        title={`${luckShamrockMeta.name} RTP`}
        gameSlugs={[luckShamrockMeta.slug]}
        description="Saved to the server. Every Luck Shamrock spin (normal play and hold mode) is decided on the server with this config."
      />

      <div className="rtp-body">
        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="luck-shamrock-target" className="text-sm font-semibold text-slate-800">
              Target RTP %
            </label>
            <input
              id="luck-shamrock-target"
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
                <b>{odds.reels.toFixed(2)}%</b> is what the reels below return by themselves
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{(100 * (1 - odds.share)).toFixed(1)}%</b> of spins are made to lose, to bring that down to the target
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{odds.lossPercent.toFixed(1)}%</b> of all spins lose
                {odds.lossPercent > MAX_LOSS_PERCENT && <span className="text-amber-700"> (more than the usual {MAX_LOSS_PERCENT}% limit)</span>}
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{odds.parts.lines.toFixed(1)}%</b> comes from the lines, <b>{odds.parts.pot.toFixed(1)}%</b> from the Pot of Gold
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{odds.parts.rainbow.toFixed(1)}%</b> from Wild Rainbow reels{odds.rainbowEvery ? `, about 1 in ${odds.rainbowEvery} spins` : " (never)"}
              </div>
              <div className="rounded-lg bg-sky-50/70 px-3 py-2 ring-1 ring-sky-100">
                <b>{(odds.parts.freeGames + odds.parts.scatter).toFixed(1)}%</b> from Free Games{odds.freeEvery ? `, about 1 in ${odds.freeEvery} spins` : " (never start)"}
              </div>
            </div>
          )}
          {problem && <p className="mt-3 text-sm text-rose-600">{problem}.</p>}
          {!problem && settled && targetInBand && !odds.reachable && (
            <p className="mt-3 text-sm text-rose-600">
              These reels only return {odds.reels.toFixed(2)}%, so they can't reach {config.targetRtpPercent}%. Lower the target, or put more wilds or other high-paying symbols on them.
            </p>
          )}
          {loadingServer && <p className="mt-3 text-xs text-slate-500">Loading the saved config from the server…</p>}
        </div>

        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <h2 className="mb-1 flex items-center gap-2 text-[15px] font-bold text-slate-900 before:h-4 before:w-1 before:rounded-full before:bg-sky-500">Symbols on the reels</h2>
          <p className="mb-3 text-xs text-slate-500">
            How many of each symbol sit on each of the 5 reels; every stop is equally likely. Pays are x the line bet (the bet divided by {LINES}), and wins on several lines add up. A Rainbow on reel 2, 3 or 4 turns that
            reel wild, 3 anywhere start the Free Games, and every {POT_SPINS}rd spin with a wild in a win or 2 Rainbows pays the Pot of Gold.
          </p>
          <div className="admin-scroll overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm text-slate-800">
              <thead className="bg-[#132f58] text-left text-xs font-semibold uppercase tracking-wide text-white">
                <tr className="[&>th]:px-2 [&>th]:py-2">
                  <th className="py-1">Symbol</th>
                  <th className="pr-3">Pays 3 / 4 / 5</th>
                  {reelSizes.map((_, reel) => (
                    <th key={reel}>Reel {reel + 1}</th>
                  ))}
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
                    <td className="whitespace-nowrap pr-3 text-slate-600">{id === "wild" ? "Wild" : id === "scatter" ? "Free Games" : LINE_PAYS[id].join(" / ")}</td>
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
                <tr className="border-t border-slate-200 bg-slate-100 font-semibold text-slate-600 [&>td]:px-2">
                  <td className="py-1.5" colSpan={2}>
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

        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => void save()} disabled={!isValid || saving || loadingServer} className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40">
            {saving ? "Saving…" : "Save"}
          </button>
          <button onClick={() => change(getLuckShamrockDefaultConfig())} className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-sky-400 hover:bg-sky-50">
            Reset to default
          </button>
          {message && <span className={`text-sm ${message.error ? "text-rose-600" : "text-emerald-600"}`}>{message.text}</span>}
        </div>
      </div>
    </div>
  );
}
