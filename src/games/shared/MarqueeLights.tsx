import { useEffect, useMemo, useRef } from "react";

/** Slow chase: one bulb in three lit, moving on every `period / 3` seconds. */
const PERIOD_S = 0.9;
/** `fast` plays the chase this many times quicker (spinning / bonus). */
const FAST_RATE = 2;
/** Chase steps in one run of the CSS animation. Each run end fires an `animationiteration` event that
 * React handles, for every bulb — eight steps per run makes that eight times rarer. */
const STEPS_PER_RUN = 8;

/** The 3-phase chase (lit for a third of a step, then dim), repeated STEPS_PER_RUN times in one run. */
const BULB_KEYFRAMES = (() => {
  const parts: string[] = [];
  for (let k = 0; k < STEPS_PER_RUN; k++) {
    const lit = (k / STEPS_PER_RUN) * 100;
    const dim = ((k + 1 / 3) / STEPS_PER_RUN) * 100;
    parts.push(`${lit.toFixed(4)}% { opacity: 1; box-shadow: 0 0 10px 3px rgba(255,214,90,0.9) }`);
    parts.push(`${dim.toFixed(4)}% { opacity: 0.35; box-shadow: none }`);
  }
  parts.push(`100% { opacity: 0.35; box-shadow: none }`);
  return `@keyframes marqueeBulb { ${parts.join(" ")} }`;
})();

/** A row of light bulbs all the way round `box` (design px, inside an absolutely positioned card),
 * chasing: every third bulb lit in turn. `fast` doubles the chase speed (spinning / bonus).
 * The bulbs are built once; `fast` only changes their animations' playback rate (no style change,
 * so switching it on SPIN costs the page nothing). */
export function MarqueeLights({
  box,
  gap,
  fast = false,
  bulbSize = 14,
}: {
  box: { left: number; top: number; width: number; height: number };
  gap: number;
  fast?: boolean;
  bulbSize?: number;
}) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const { left, top, width, height } = box;
  const bulbs = useMemo(() => {
    const spots: { x: number; y: number }[] = [];
    const across = Math.max(2, Math.round(width / gap));
    const down = Math.max(2, Math.round(height / gap));
    for (let i = 0; i < across; i++) spots.push({ x: (width * i) / across, y: 0 });
    for (let i = 0; i < down; i++) spots.push({ x: width, y: (height * i) / down });
    for (let i = 0; i < across; i++) spots.push({ x: width - (width * i) / across, y: height });
    for (let i = 0; i < down; i++) spots.push({ x: 0, y: height - (height * i) / down });
    return spots.map((b, i) => (
      <span
        key={i}
        className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          left: b.x,
          top: b.y,
          width: bulbSize,
          height: bulbSize,
          background: "radial-gradient(circle at 40% 35%, #fffbe0 0%, #ffd23f 45%, #b86e00 100%)",
          animation: `marqueeBulb ${PERIOD_S * STEPS_PER_RUN}s steps(1, end) ${-((i % 3) * PERIOD_S) / 3}s infinite`,
        }}
      />
    ));
  }, [width, height, gap, bulbSize]);

  useEffect(() => {
    const row = rowRef.current;
    if (!row || typeof row.getAnimations !== "function") return;
    const rate = fast ? FAST_RATE : 1;
    row.getAnimations({ subtree: true }).forEach((a) => {
      if (a.playbackRate === rate) return;
      if (typeof a.updatePlaybackRate === "function") a.updatePlaybackRate(rate);
      else a.playbackRate = rate;
    });
  }, [fast, bulbs]);

  return (
    <div ref={rowRef} aria-hidden className="pointer-events-none absolute z-[5]" style={{ left, top, width, height }}>
      <style>{BULB_KEYFRAMES}</style>
      {bulbs}
    </div>
  );
}
