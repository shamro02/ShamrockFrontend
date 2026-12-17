/** A short message over the game (useServerPlay): money paid apart from the reels, e.g. a reward. */
export function PlayNotice({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div
      role="status"
      className="pointer-events-none fixed left-1/2 top-4 z-[60] max-w-[90vw] -translate-x-1/2 rounded-xl border-2 border-amber-400 bg-black/85 px-5 py-3 text-center text-lg font-bold text-amber-200 shadow-2xl"
    >
      {text}
    </div>
  );
}
