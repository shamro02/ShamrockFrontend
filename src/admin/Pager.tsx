import { Fragment } from "react";

/** Page buttons under a list: "1–10 of 230" and Previous / page numbers / Next. */
export function Pager({
  page,
  pages,
  total,
  pageSize,
  loading,
  onPage,
  noun = "player",
}: {
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  loading: boolean;
  onPage: (page: number) => void;
  /** What the list counts ("player" → "players"). */
  noun?: string;
}) {
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  // first, last, and the pages around the current one; "…" for the gaps
  const shown = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const btn = "min-w-[2rem] rounded-md border px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-slate-500">
        {from}–{to} of {total} {noun}{total === 1 ? "" : "s"}
      </p>
      {pages > 1 && (
        <nav aria-label="Pages" className="flex flex-wrap items-center gap-1">
          <button type="button" disabled={page <= 1 || loading} onClick={() => onPage(page - 1)} className={`${btn} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>
            Previous
          </button>
          {shown.map((n, i) => (
            <Fragment key={n}>
              {i > 0 && n - shown[i - 1] > 1 && <span className="px-1 text-xs text-slate-400">…</span>}
              <button
                type="button"
                disabled={loading}
                aria-current={n === page ? "page" : undefined}
                onClick={() => onPage(n)}
                className={`${btn} ${n === page ? "border-indigo-500 bg-indigo-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
              >
                {n}
              </button>
            </Fragment>
          ))}
          <button type="button" disabled={page >= pages || loading} onClick={() => onPage(page + 1)} className={`${btn} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>
            Next
          </button>
        </nav>
      )}
    </div>
  );
}
