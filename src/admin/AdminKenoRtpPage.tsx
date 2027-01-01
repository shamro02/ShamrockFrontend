import { useEffect, useState } from "react";
import { AdminPageHeader } from "./AdminPageHeader";
import { KENO_RTP_PAGES } from "./kenoPages";
import { VendorRtpScope } from "./VendorRtpScope";
import { kenoVendorScope } from "./kenoVendorScope";
import {
  DEFAULT_KENO_TARGET_RTP_PERCENT,
  KenoGameId,
  KenoGameSettings,
  MAX_PICKS,
  SUPERNOVA_LAST_BALL_MULTIPLIER,
  balanceAllRows,
  balanceRow,
  getKenoDefaultConfig,
  getKenoRtpConfig,
  matchProbability,
  minWinningHits,
  roundPay,
  rowRtpPercent,
  rowTolerancePercent,
  saveKenoGameToServer,
  syncKenoRtpConfigFromServer,
} from "../games/shared/keno";

const PICK_COUNTS = Array.from({ length: MAX_PICKS }, (_, i) => i + 1);
const MATCH_COLUMNS = Array.from({ length: MAX_PICKS + 1 }, (_, i) => i);

function inputClass(invalid = false, width = "w-24"): string {
  return `${width} rounded-lg border bg-white px-2 py-1.5 text-sm tabular-nums text-slate-800 shadow-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 ${
    invalid ? "border-rose-500" : "border-slate-300"
  }`;
}

function parseBetLevels(text: string): number[] | null {
  const parts = text.split(",").map((s) => s.trim()).filter(Boolean);
  const nums = parts.map(Number);
  if (nums.length === 0 || !nums.every((n) => Number.isFinite(n) && n > 0)) return null;
  return [...new Set(nums)].sort((a, b) => a - b);
}

/** Keno RTP is exact (no simulation), so rows are held to ±0.5% like the other exact pages —
 * wider only where whole-number pays can't physically get that close (see
 * rowTolerancePercent). */
function rowOnTarget(s: KenoGameSettings, picks: number): boolean {
  return Math.abs(rowRtpPercent(s, picks) - s.targetRtpPercent) <= rowTolerancePercent(s, picks);
}

function rowsOffTarget(s: KenoGameSettings): number[] {
  return PICK_COUNTS.filter((p) => !rowOnTarget(s, p));
}

/** The bet levels, as the text the input shows. */
const betTextOf = (s: KenoGameSettings) => s.betLevels.join(", ");

/** Pays are whole numbers (e.g. 4x). */
const isWhole = (v: number) => Number.isInteger(v);

/** One Keno game's RTP page, with the "Settings for" Vendor picker on top. */
export function AdminKenoRtpPage({ gameId }: { gameId: KenoGameId }) {
  const [handlers] = useState(() => kenoVendorScope(gameId));
  return (
    <VendorRtpScope gameId="keno" handlers={handlers}>
      <KenoRtpEditor id={gameId} />
    </VendorRtpScope>
  );
}

/**
 * Hexa Keno, Super Keno Balls and SuperNova Keno run fully client-side (draws resolved in the browser by
 * games/shared/keno.ts), so like the other dedicated pages this control lives in localStorage
 * and applies to the next draw. Each game has its own page; they share one
 * saved document, in which a page replaces only its own game.
 *
 * Each pick count (1-10 numbers) is a separate bet the player chooses, so each row of the
 * paytable must pay back the target RTP on its own. RTP is exact here — the odds of every match
 * count are closed-form — so it's shown live per row, and changing the target (or clicking
 * "Balance") scales each row's pays proportionally to land on it.
 */
function KenoRtpEditor({ id }: { id: KenoGameId }) {
  const name = KENO_RTP_PAGES.find((k) => k.id === id)!.name;
  const [s, setSettings] = useState<KenoGameSettings>(() => getKenoRtpConfig()[id]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** True until the server's saved config has been fetched — the page then shows that (the live
   * config every player loads), not just whatever this browser had. */
  const [loadingServer, setLoadingServer] = useState(true);
  useEffect(() => {
    let cancelled = false;
    void syncKenoRtpConfigFromServer().then(() => {
      if (cancelled) return;
      const next = getKenoRtpConfig()[id];
      setSettings(next);
      setBetText(betTextOf(next));
      setLoadingServer(false);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [betText, setBetText] = useState(() => betTextOf(s));
  const [savedOk, setSavedOk] = useState(false);

  const off = rowsOffTarget(s);
  const betLevels = parseBetLevels(betText);
  const allValid =
    s.targetRtpPercent > 0 &&
    betLevels !== null &&
    (s.bonusMultiplier === null || s.bonusMultiplier >= 1) &&
    s.paytable.every((row, picks) =>
      row.every((v, m) => Number.isFinite(v) && v >= 0 && isWhole(v) && (m >= minWinningHits(picks) || v === 0))
    ) &&
    off.length === 0;

  function update(patch: (s: KenoGameSettings) => KenoGameSettings) {
    setSavedOk(false);
    setSettings(patch);
  }

  function setPay(picks: number, matches: number, value: number) {
    update((s) => ({
      ...s,
      paytable: s.paytable.map((row, p) => (p === picks ? row.map((v, m) => (m === matches ? value : v)) : row)),
    }));
  }

  // Changing the target re-balances every row straight away, like the other RTP pages.
  function setTarget(target: number) {
    update((s) => {
      const next = { ...s, targetRtpPercent: target };
      return target > 0 ? { ...next, paytable: balanceAllRows(next) } : next;
    });
  }

  /** Saves to the database (every player's game loads it from there) and to this browser.
   * Only this game: the other Keno games keep what's saved for them. */
  async function save() {
    if (!allValid || saving) return;
    const next = { ...s, betLevels: betLevels! };
    setSettings(next);
    setSaving(true);
    setSaveError(null);
    try {
      await saveKenoGameToServer(id, next);
    } catch (err) {
      setSaveError(err instanceof Error ? `Couldn't save to the server: ${err.message}` : "Couldn't save to the server.");
      return;
    } finally {
      setSaving(false);
    }
    setSavedOk(true);
    window.setTimeout(() => setSavedOk(false), 2000);
  }

  function resetToDefault() {
    const d = getKenoDefaultConfig()[id];
    setSavedOk(false);
    setSettings(d);
    setBetText(betTextOf(d));
  }

  return (
    <div>
      <AdminPageHeader
        compact
        title={`${name} RTP`}
        gameSlugs={[id]}
        description={`Set ${name}'s target RTP, pays${s.bonusMultiplier !== null ? ", bonus" : ""} and bet levels. Saved to the server — every player's game loads it each time it opens.`}
      />

      <div className="space-y-3">
        <div className="rounded-xl border border-slate-300/70 bg-white p-4 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
          <div className="flex flex-wrap items-end gap-5">
            <div>
              <label className="block text-xs text-slate-500">Target RTP %</label>
              <input
                type="number"
                step="1"
                value={s.targetRtpPercent}
                onChange={(e) => setTarget(Number(e.target.value))}
                className={`${inputClass(!(s.targetRtpPercent > 0))} mt-1`}
              />
            </div>
            {s.bonusMultiplier !== null && (
              <div>
                <label className="block text-xs text-slate-500">Bonus ball multiplier (x)</label>
                <input
                  type="number"
                  step="0.5"
                  min={1}
                  value={s.bonusMultiplier}
                  disabled={id === "supernova-keno"}
                  title={id === "supernova-keno" ? `Fixed at ${SUPERNOVA_LAST_BALL_MULTIPLIER}x: the game's art shows "WIN X4"` : undefined}
                  onChange={(e) => update((prev) => ({ ...prev, bonusMultiplier: Number(e.target.value) }))}
                  className={`${inputClass(!(s.bonusMultiplier >= 1))} mt-1 disabled:bg-slate-100 disabled:text-slate-400`}
                />
              </div>
            )}
            <div className="min-w-[260px] flex-1">
              <label className="block text-xs text-slate-500">Bet levels (comma separated)</label>
              <input
                type="text"
                value={betText}
                onChange={(e) => {
                  setSavedOk(false);
                  setBetText(e.target.value);
                }}
                className={`${inputClass(betLevels === null, "w-full")} mt-1`}
              />
            </div>
            <button
              onClick={() => update((prev) => ({ ...prev, paytable: balanceAllRows(prev) }))}
              disabled={!(s.targetRtpPercent > 0)}
              className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
            >
              Balance all rows to target
            </button>
          </div>

          {off.length > 0 ? (
            <p className="mt-3 text-sm text-rose-600">
              {off.length} row{off.length > 1 ? "s" : ""} (picks {off.join(", ")}) not at the target (±0.5%) — click
              "Balance" on the row or "Balance all rows to target".
            </p>
          ) : s.paytable.some((row) => row.some((v) => !isWhole(v))) ? (
            <p className="mt-3 text-sm text-rose-600">
              Some pays have decimals — click "Balance all rows to target" to round them to whole numbers.
            </p>
          ) : (
            <p className="mt-3 text-sm font-medium text-emerald-600">Every pick count pays back the target RTP ✓</p>
          )}

          <div className="mt-4 admin-scroll overflow-x-auto rounded-xl border border-slate-300/70 bg-white shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
            <table className="w-full text-sm">
              <thead className="bg-[#132f58] text-left text-xs font-semibold uppercase tracking-wide text-white sm:text-[13px]">
                <tr>
                  <th className="px-2 py-2">Picks</th>
                  {MATCH_COLUMNS.map((m) => (
                    <th key={m} className="px-1 py-2 text-center">
                      {m} hit{m === 1 ? "" : "s"}
                    </th>
                  ))}
                  <th className="px-2 py-2">RTP</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody className="bg-white">
                {PICK_COUNTS.map((picks) => {
                  const rtp = rowRtpPercent(s, picks);
                  const ok = rowOnTarget(s, picks);
                  return (
                    <tr key={picks} className="border-t border-slate-200 even:bg-slate-50">
                      <td className="px-2 py-1.5 font-semibold text-slate-800">{picks}</td>
                      {MATCH_COLUMNS.map((m) => (
                        <td key={m} className="px-1 py-1.5">
                          {m <= picks ? (
                            <input
                              type="number"
                              step="1"
                              min={0}
                              value={s.paytable[picks][m]}
                              disabled={m < minWinningHits(picks)}
                              title={
                                m < minWinningHits(picks)
                                  ? `${picks} picks needs at least ${minWinningHits(picks)} hits to win`
                                  : `Chance: ${(matchProbability(picks, m) * 100).toPrecision(3)}%`
                              }
                              onChange={(e) => setPay(picks, m, roundPay(Number(e.target.value)))}
                              className={`${inputClass(!(s.paytable[picks][m] >= 0), "w-[72px]")} disabled:bg-slate-100 disabled:text-slate-400`}
                            />
                          ) : null}
                        </td>
                      ))}
                      <td className={`px-2 py-1.5 font-medium ${ok ? "text-emerald-600" : "text-rose-600"}`}>
                        {rtp.toFixed(2)}%
                      </td>
                      <td className="px-2 py-1.5">
                        <button
                          onClick={() =>
                            update((prev) => ({
                              ...prev,
                              paytable: prev.paytable.map((row, p) => (p === picks ? balanceRow(prev, picks) : row)),
                            }))
                          }
                          disabled={ok || !(s.targetRtpPercent > 0)}
                          className="text-xs font-medium text-indigo-600 hover:underline disabled:text-slate-300 disabled:no-underline"
                        >
                          Balance
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Pays are x bet for that many hits, in whole numbers only (e.g. 4). Hover a pay to see how often it hits.
            10 picks needs at least {minWinningHits(10)} hits to win. Balancing scales a row's pays up or down together,
            then fine-tunes them in whole steps to land on the target — rows with very few pays (1–2 picks) can't hit
            it exactly, so they settle on the closest value below it.
            {s.bonusMultiplier !== null &&
              " RTP includes the bonus ball: when it's one of the player's hits, that draw pays the bonus multiplier times the row's pay."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => void save()}
            disabled={!allValid || saving || loadingServer}
            className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-40"
          >
            {saving ? "Saving…" : loadingServer ? "Loading…" : `Save ${name}`}
          </button>
          <button
            onClick={resetToDefault}
            className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:border-sky-400 hover:bg-sky-50"
          >
            Reset to defaults ({DEFAULT_KENO_TARGET_RTP_PERCENT}%)
          </button>
          {!allValid && <span className="text-xs text-slate-500">Save unlocks when every row is on target.</span>}
          {savedOk && (
            <div className="text-sm font-medium text-emerald-600">Saved to the server — players get it the next time the game loads.</div>
          )}
          {saveError && <div className="text-sm font-medium text-rose-600">{saveError}</div>}
        </div>
      </div>
    </div>
  );
}
