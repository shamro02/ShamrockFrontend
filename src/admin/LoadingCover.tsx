/**
 * A see-through cover with a spinner, over a table or chart whose data is still coming (put it in
 * a `relative` box). What was shown before stays visible, faded, underneath.
 */
export function LoadingCover({ show, label = "Loading..." }: { show: boolean; label?: string }) {
  if (!show) return null;
  return (
    <div className="absolute inset-0 z-10 flex items-start justify-center bg-white/60 pt-16 backdrop-blur-[1px]" role="status" aria-live="polite">
      <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 shadow-sm">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-sky-200 border-t-sky-600" />
        {label}
      </div>
    </div>
  );
}
