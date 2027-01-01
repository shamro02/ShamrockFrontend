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
import { RefreshCw, Table2 } from "lucide-react";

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
    `relative flex h-9 items-center whitespace-nowrap rounded-full px-3.5 text-[13px] font-bold transition ${
      active ? "-my-px h-[38px] bg-gradient-to-r from-sky-400 via-sky-500 to-indigo-600 text-white shadow-md shadow-indigo-500/30" : "text-slate-700 hover:bg-sky-50"
    }`;

  return (
    <div>
      <div className="mb-3 rounded-xl border border-slate-300/70 bg-white px-3 py-2.5 shadow-[0_6px_20px_rgba(15,23,42,0.08)]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Table2 size={15} />
            </span>
            Editing
          </span>
          <div role="tablist" aria-label="Table" className="flex h-9 items-center rounded-full border border-slate-300 bg-white shadow-sm">
            <button type="button" role="tab" aria-selected={table === 1} className={tabClass(table === 1)} onClick={() => openTable(1)}>
              Table 1 · Standard
            </button>
            <button type="button" role="tab" aria-selected={table === 2} className={tabClass(table === 2)} onClick={() => openTable(2)}>
              Table 2 · More wins
            </button>
          </div>

          {table === 2 && (
            <button
              type="button"
              onClick={rebuildTable2}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-indigo-300 bg-white px-3 text-xs font-semibold text-indigo-700 shadow-sm hover:bg-indigo-50"
            >
              <RefreshCw size={14} />
              Rebuild table 2 from table 1
            </button>
          )}

          <label className="ml-auto flex cursor-pointer select-none items-center gap-2.5 rounded-full border border-slate-200 bg-slate-50 py-1 pl-3 pr-2">
            <span className="text-sm font-semibold text-slate-700">Players get:</span>
            <span className={`text-sm font-bold ${useAlt ? "text-slate-400" : "text-indigo-700"}`}>Table 1</span>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(useAlt)}
              disabled={useAlt === null || busy}
              onClick={() => void toggle()}
              className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-50 ${useAlt ? "bg-emerald-500" : "bg-slate-300"}`}
            >
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${useAlt ? "left-[22px]" : "left-0.5"}`} />
            </button>
            <span className={`text-sm font-bold ${useAlt ? "text-emerald-700" : "text-slate-400"}`}>Table 2</span>
          </label>
        </div>

        <p className="mt-1.5 text-xs text-slate-600">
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
        {message && <p className={`mt-1 text-sm font-medium ${message.error ? "text-rose-600" : "text-emerald-700"}`}>{message.text}</p>}
      </div>

      <div key={`${table}-${pageKey}`}>{children}</div>
    </div>
  );
}
