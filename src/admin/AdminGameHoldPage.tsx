import { useCallback, useEffect, useState } from "react";
import Swal from "sweetalert2";
import { ChevronDown, ChevronRight, Save } from "lucide-react";
import { AdminPageHeader } from "./AdminPageHeader";
import { adminApi, type GameHoldRow, type GameHoldSettingValues } from "./adminApi";
import { formatBalance } from "./format";

/**
 * Game Hold (Super Admin only): per game, play normally or hold. In hold mode each Vendor's hold for
 * the game (its players' bets − wins) is collected at about the min RTP until it reaches the max
 * amount, then paid back at about the max RTP (one spin never more than a small share of the hold)
 * until it's down to the min amount — then collected again, gradually, every spin still random.
 * One setting per game for every Vendor (backEnd models/GameHoldSetting.ts).
 */

type Draft = { enabled: boolean; minAmount: string; maxAmount: string; rtpMin: string; rtpMax: string };

const toDraft = (s: GameHoldSettingValues): Draft => ({
  enabled: s.enabled,
  minAmount: String(s.minAmount),
  maxAmount: String(s.maxAmount),
  rtpMin: String(s.rtpMin),
  rtpMax: String(s.rtpMax),
});

/** What's wrong with a draft, or null. Same rules as the server. */
function problem(d: Draft): string | null {
  if (!d.enabled) return null;
  const [min, max, rMin, rMax] = [d.minAmount, d.maxAmount, d.rtpMin, d.rtpMax].map(Number);
  if (![min, max, rMin, rMax].every(Number.isFinite)) return "Fill in every field.";
  if (min < 0) return "Min amount can't be below 0.";
  if (max <= min) return "Max amount must be higher than min amount.";
  if (rMin < 0 || rMin >= 100) return "Min RTP must be below 100%, or the hold never grows.";
  if (rMax <= 100 || rMax > 300) return "Max RTP must be above 100% (up to 300%), or the hold never comes down.";
  return null;
}

const INPUT = "w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800 disabled:bg-slate-100 disabled:text-slate-400";

export function AdminGameHoldPage() {
  const [rows, setRows] = useState<GameHoldRow[] | null>(null);
  const [capPercent, setCapPercent] = useState(5);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    adminApi
      .listGameHold()
      .then((data) => {
        setRows(data.games);
        setCapPercent(data.paySpinCapPercent);
        setDrafts(Object.fromEntries(data.games.map((g) => [g.gameId, toDraft(g.setting)])));
        setError(null);
      })
      .catch(() => setError("Couldn't load the game hold settings."));
  }, []);
  useEffect(load, [load]);

  const change = (gameId: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [gameId]: { ...d[gameId], ...patch } }));

  const save = async (row: GameHoldRow) => {
    const d = drafts[row.gameId];
    const issue = problem(d);
    if (issue) {
      await Swal.fire({ title: "Can't save", text: issue, icon: "warning" });
      return;
    }
    setSaving(row.gameId);
    try {
      await adminApi.saveGameHold(row.gameId, {
        enabled: d.enabled,
        minAmount: Number(d.minAmount),
        maxAmount: Number(d.maxAmount),
        rtpMin: Number(d.rtpMin),
        rtpMax: Number(d.rtpMax),
      });
      await Swal.fire({ title: "Saved", text: `${row.name}: ${d.enabled ? "hold mode on" : "plays normally"}.`, icon: "success", timer: 1600 });
      load();
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Please try again.";
      await Swal.fire({ title: "Couldn't save", text: msg, icon: "error" });
    } finally {
      setSaving(null);
    }
  };

  return (
    <div>
      <AdminPageHeader
        title="Game Hold"
        description="Per game: play normally, or hold. One setting per game for every vendor — each vendor's own hold follows it."
      />

      <div className="mb-5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
        <p className="font-semibold">How hold mode works</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          <li>
            Each vendor's <b>hold</b> for the game = its players' bets − wins.
          </li>
          <li>
            <b>Collecting:</b> the game plays at about the <b>min RTP</b> (more losses, smaller wins) until the hold reaches the <b>max amount</b>.
          </li>
          <li>
            <b>Paying back:</b> then it plays at about the <b>max RTP</b> (more wins) until the hold is down to the <b>min amount</b> — one spin never
            wins more than {capPercent}% of the max amount or 3× its bet, whichever is bigger (e.g. $50 when the max is $1000), so it's
            spread over many players. Then it collects again.
          </li>
          <li>The RTP slides gradually and every spin is still random: players can win while collecting and lose while paying back.</li>
          <li>
            Keep the <b>max amount much bigger than the bets</b> (at least 100× a normal bet — e.g. $500+ for $5 bets). With a small max
            (like $50 at $5 bets) the whole payback is only a few wins.
          </li>
          <li>
            Min RTP must be <b>below 100%</b> and max RTP <b>above 100%</b> (e.g. 40% and 120%), otherwise the hold can't go up / come down.
          </li>
        </ul>
      </div>

      {error && <p className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
            <tr>
              {["", "Game", "Mode", "Min amount ($)", "Max amount ($)", "Min RTP (%)", "Max RTP (%)", ""].map((h, i) => (
                <th key={i} className="whitespace-nowrap px-3 py-2">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white">
            {rows?.map((row) => {
              const d = drafts[row.gameId];
              if (!d) return null;
              const off = !d.enabled;
              const issue = problem(d);
              const expanded = open === row.gameId;
              return [
                <tr key={row.gameId} className="border-t border-slate-200 even:bg-slate-50">
                  <td className="px-2 py-2 text-slate-400">
                    {row.vendors.length > 0 && (
                      <button type="button" onClick={() => setOpen(expanded ? null : row.gameId)} aria-label="Show vendors">
                        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </button>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-800">{row.name}</td>
                  <td className="px-3 py-2">
                    <div className="flex w-fit gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
                      {[false, true].map((on) => (
                        <button
                          key={String(on)}
                          type="button"
                          onClick={() => change(row.gameId, { enabled: on })}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                            d.enabled === on ? (on ? "bg-amber-500 text-white" : "bg-slate-600 text-white") : "text-slate-500 hover:text-slate-700"
                          }`}
                        >
                          {on ? "Hold" : "Normal"}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <input type="number" min={0} step="0.01" disabled={off} value={d.minAmount} onChange={(e) => change(row.gameId, { minAmount: e.target.value })} className={INPUT} />
                  </td>
                  <td className="px-3 py-2">
                    <input type="number" min={0} step="0.01" disabled={off} value={d.maxAmount} onChange={(e) => change(row.gameId, { maxAmount: e.target.value })} className={INPUT} />
                  </td>
                  <td className="px-3 py-2">
                    <input type="number" min={0} max={99} step="0.1" disabled={off} value={d.rtpMin} onChange={(e) => change(row.gameId, { rtpMin: e.target.value })} className={INPUT} />
                  </td>
                  <td className="px-3 py-2">
                    <input type="number" min={101} max={300} step="0.1" disabled={off} value={d.rtpMax} onChange={(e) => change(row.gameId, { rtpMax: e.target.value })} className={INPUT} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {issue && <span className="mr-2 text-xs text-rose-600">{issue}</span>}
                    <button
                      type="button"
                      disabled={saving === row.gameId}
                      onClick={() => void save(row)}
                      className="inline-flex items-center gap-1 rounded-md bg-indigo-500 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
                    >
                      <Save size={13} /> {saving === row.gameId ? "Saving…" : "Save"}
                    </button>
                  </td>
                </tr>,
                expanded && (
                  <tr key={`${row.gameId}-vendors`} className="bg-slate-50/70">
                    <td />
                    <td colSpan={7} className="px-3 py-2">
                      <div className="flex flex-wrap gap-2">
                        {row.vendors.map((v) => (
                          <span key={v.vendor} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700">
                            <b>{v.vendor}</b>: hold {formatBalance(v.hold)}
                            {row.setting.enabled && (
                              <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${v.phase === "pay" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>
                                {v.phase === "pay" ? "paying back" : "collecting"}
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ),
              ];
            })}
            {!rows && !error && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-slate-500">
                  Loading…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
