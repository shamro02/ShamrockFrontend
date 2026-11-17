import { useEffect, useState, type ReactNode } from "react";
import axios from "axios";
import {
  RTP_TABLE_SAVED_EVENT,
  getAdminRtpTables,
  requestTable2Rebuild,
  setAdminRtpTable,
  releaseAdminRtpTable,
  setAdminUseTable2,
  type RtpTable,
} from "../games/shared/serverRtpConfig";
import "./rtpTable2";

/**
 * Table 1 / Table 2 for a game's admin RTP page.
 *
 *  - The tabs pick which table the page below edits and saves (the page itself is the game's usual
 *    RTP page — it loads and saves through shared/serverRtpConfig, which follows the tab).
 *  - The switch picks which table every player's game uses: off = table 1 (standard), on = table 2
 *    (fewer losses, more frequent smaller wins, more free spins — same target RTP).
 *
 * Table 2 starts out built from table 1 (admin/rtpTable2.ts) until it's saved.
 */
export function RtpTableSwitcher({ gameId, children }: { gameId: string; children: ReactNode }) {
  /** This switcher's identity — see releaseAdminRtpTable. */
  const [owner] = useState(() => ({}));
  const [table, setTable] = useState<RtpTable>(1);
  // Every render: the page below always loads / saves the table shown in the tabs.
  setAdminRtpTable(table, owner);
  /** Remounts the page (it reloads its table from the server on mount). */
  const [pageKey, setPageKey] = useState(0);
  const [useAlt, setUseAlt] = useState<boolean | null>(null);
  const [table2Saved, setTable2Saved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  // Leaving the page: the game's own loading goes back to "the table players get".
  useEffect(() => () => releaseAdminRtpTable(owner), [owner]);

  const refresh = () =>
    getAdminRtpTables(gameId)
      .then((t) => {
        setUseAlt(t.useAlt);
        setTable2Saved(Boolean(t.altConfig));
      })
      .catch(() => setUseAlt(false));

  useEffect(() => {
    void refresh();
    const onSaved = () => void refresh();
    window.addEventListener(RTP_TABLE_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(RTP_TABLE_SAVED_EVENT, onSaved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, pageKey]);

  function openTable(next: RtpTable) {
    if (next === table) return;
    setAdminRtpTable(next, owner);
    setTable(next);
    setPageKey((k) => k + 1);
    setMessage(null);
  }

  async function toggle() {
    if (useAlt === null || busy) return;
    const next = !useAlt;
    setBusy(true);
    setMessage(null);
    try {
      await setAdminUseTable2(gameId, next);
      setUseAlt(next);
      setMessage({ text: next ? "Players now get table 2 (from their next game load)." : "Players now get table 1 (from their next game load)." });
    } catch (err) {
      const reason = axios.isAxiosError(err) ? (err.response?.data as { error?: string } | undefined)?.error : undefined;
      setMessage({ text: reason ?? "Couldn't change the table — try again.", error: true });
    } finally {
      setBusy(false);
    }
  }

  function rebuildTable2() {
    requestTable2Rebuild();
    setPageKey((k) => k + 1);
    setMessage({ text: "Table 2 rebuilt from table 1 — press Save below to keep it." });
  }

  const tabClass = (active: boolean) =>
    `rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
      active ? "bg-indigo-600 text-white shadow" : "bg-white text-slate-600 hover:bg-slate-100"
    }`;

  return (
    <div>
      <div className="mb-5 max-w-4xl rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button type="button" className={tabClass(table === 1)} onClick={() => openTable(1)}>
              Table 1 · Standard
            </button>
            <button type="button" className={tabClass(table === 2)} onClick={() => openTable(2)}>
              Table 2 · More wins
            </button>
          </div>

          <label className="flex cursor-pointer select-none items-center gap-3">
            <span className="text-sm font-semibold text-slate-700">Players get:</span>
            <span className={`text-sm font-bold ${useAlt ? "text-slate-400" : "text-indigo-700"}`}>Table 1</span>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(useAlt)}
              disabled={useAlt === null || busy}
              onClick={() => void toggle()}
              className={`relative h-7 w-14 rounded-full transition-colors disabled:opacity-50 ${useAlt ? "bg-emerald-500" : "bg-slate-300"}`}
            >
              <span
                className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${useAlt ? "left-8" : "left-1"}`}
              />
            </button>
            <span className={`text-sm font-bold ${useAlt ? "text-emerald-700" : "text-slate-400"}`}>Table 2</span>
          </label>
        </div>

        <p className="mt-3 text-xs text-slate-600">
          {table === 1 ? (
            <>Editing <b>table 1</b> — the standard odds.</>
          ) : (
            <>
              Editing <b>table 2</b> — same target RTP, fewer losing spins, small wins more often (big wins a bit rarer) and the
              free-spin / bonus trigger more often.{" "}
              {table2Saved ? "Saved on the server." : "Not saved yet — built from table 1; press Save below to keep it."}
            </>
          )}
          {useAlt === false && !table2Saved && table === 1 && " Save table 2 before switching players to it."}
        </p>

        {table === 2 && (
          <button
            type="button"
            onClick={rebuildTable2}
            className="mt-3 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
          >
            Rebuild table 2 from table 1
          </button>
        )}
        {message && <p className={`mt-2 text-sm font-medium ${message.error ? "text-rose-600" : "text-emerald-700"}`}>{message.text}</p>}
      </div>

      <div key={`${table}-${pageKey}`}>{children}</div>
    </div>
  );
}
