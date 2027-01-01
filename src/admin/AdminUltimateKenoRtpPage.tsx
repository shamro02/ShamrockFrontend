import { useEffect, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { cardStats, getProfile } from "../games/UltimateKeno/client/engine/index.js";
import {
  DEFAULT_TARGET_RTP_PERCENT,
  RTP_CHOICES,
  getUltimateKenoConfig,
  getUltimateKenoDefaultConfig,
  isBetLevel,
  profileOf,
  saveUltimateKenoConfigToServer,
  syncUltimateKenoConfigFromServer,
  type UltimateKenoConfig,
} from "../games/UltimateKeno/api";
import { ultimateKenoMeta } from "../games/UltimateKeno/meta";

const LEVELS = [
  { level: 1, label: "1, 2 or 3 cards (no bonus)" },
  { level: 2, label: "All 4 cards: card A (2x)" },
  { level: 3, label: "All 4 cards: card B (3x)" },
  { level: 4, label: "All 4 cards: card C (4x)" },
  { level: 5, label: "All 4 cards: card D (5x)" },
];
const PICKS = [3, 4, 5, 6, 7, 8, 9, 10];
const HITS = [2, 3, 4, 5, 6, 7, 8, 9, 10];

function parseBetLevels(text: string): number[] | null {
  const nums = text.split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  return nums.length > 0 && nums.every(isBetLevel) ? [...new Set(nums)].sort((a, b) => a - b) : null;
}

/**
 * Ultimate Keno RTP: the admin picks one of the game's ready-made pay tables (by RTP) and the bets
 * per card. The pays aren't edited one by one: each card's bonus level has its own table, worked out
 * together with its bonus so that every card returns the same.
 */
export function AdminUltimateKenoRtpPage() {
  const [config, setConfig] = useState<UltimateKenoConfig>(getUltimateKenoConfig);
  const [betText, setBetText] = useState(() => config.betLevels.join(", "));
  const [level, setLevel] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  function show(next: UltimateKenoConfig) {
    setConfig(next);
    setBetText(next.betLevels.join(", "));
  }

  useEffect(() => {
    let cancelled = false;
    void syncUltimateKenoConfigFromServer().then(() => {
      if (cancelled) return;
      show(getUltimateKenoConfig());
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const betLevels = parseBetLevels(betText);
  const profile = getProfile(profileOf(config));

  async function save() {
    if (!betLevels || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      await saveUltimateKenoConfigToServer({ ...config, betLevels });
      setMessage({ text: "Saved to the server. Players get it the next time the game loads." });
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
        title={`${ultimateKenoMeta.name} RTP`}
        gameSlugs={[ultimateKenoMeta.slug]}
        description="Pick the RTP and the bets per card. Saved to the server: every player's game loads it each time it opens."
      />
      <div className="space-y-3">
        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="flex flex-wrap items-end gap-5">
            <label className="block text-xs text-slate-500">
              Target RTP
              <select
                value={config.targetRtpPercent}
                onChange={(e) => {
                  setMessage(null);
                  setConfig({ ...config, targetRtpPercent: Number(e.target.value) });
                }}
                className="mt-1 block w-28 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              >
                {RTP_CHOICES.map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-[260px] flex-1 text-xs text-slate-500">
              Bets per card in $ (comma separated, steps of 0.10)
              <input
                type="text"
                value={betText}
                onChange={(e) => {
                  setMessage(null);
                  setBetText(e.target.value);
                }}
                className={`mt-1 block w-full rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${betLevels ? "border-slate-300" : "border-rose-500"}`}
              />
            </label>
            <label className="block text-xs text-slate-500">
              Show pays for
              <select
                value={level}
                onChange={(e) => setLevel(Number(e.target.value))}
                className="mt-1 block rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
              >
                {LEVELS.map((l) => (
                  <option key={l.level} value={l.level}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-4 admin-scroll overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
            <table className="w-full text-sm">
              <thead className="bg-[#132f58] text-left text-xs font-semibold uppercase tracking-wide text-white sm:text-[13px]">
                <tr>
                  <th className="px-2 py-2">Picks</th>
                  {HITS.map((h) => (
                    <th key={h} className="px-2 py-2 text-center">
                      {h} hits
                    </th>
                  ))}
                  <th className="px-2 py-2">Wins</th>
                  <th className="px-2 py-2">RTP</th>
                </tr>
              </thead>
              <tbody className="bg-white">
                {PICKS.map((picks) => {
                  const stats = cardStats(profile, picks, level);
                  return (
                    <tr key={picks} className="border-t border-slate-200 text-slate-700 even:bg-slate-50">
                      <td className="px-2 py-1.5 font-semibold text-slate-800">{picks}</td>
                      {HITS.map((h) => (
                        <td key={h} className="px-2 py-1.5 text-center">
                          {profile.payTables[level][picks][h] ?? ""}
                        </td>
                      ))}
                      <td className="px-2 py-1.5">{(stats.hitRate * 100).toFixed(1)}%</td>
                      <td className="px-2 py-1.5 font-medium text-emerald-600">{(stats.rtp * 100).toFixed(2)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Pays are x the bet on that card. With all 4 cards in play, a winning card has its next win multiplied (A 2x, B 3x, C 4x, D 5x); its
            pays are lower so that, bonus included, every card returns the same RTP.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => void save()}
            disabled={!betLevels || saving || loading}
            className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
          >
            {saving ? "Saving…" : loading ? "Loading…" : "Save"}
          </button>
          <button
            onClick={() => {
              setMessage(null);
              show(getUltimateKenoDefaultConfig());
            }}
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-sky-400 hover:bg-sky-50"
          >
            Reset to defaults ({DEFAULT_TARGET_RTP_PERCENT}%)
          </button>
          {message && <div className={`text-sm font-medium ${message.error ? "text-rose-600" : "text-emerald-600"}`}>{message.text}</div>}
        </div>
      </div>
    </div>
  );
}
