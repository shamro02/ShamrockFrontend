import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

/**
 * Pancnck's Gold's look-only extras: the chasing lights round the reels and the coin fountain into the
 * WIN box. (The fireflies, fire and lantern glows and frame shine are gone: each was its own layer in
 * graphics memory.) None of them touch the game's
 * result — they only react to it.
 */

const PUB_KEYFRAMES = `
  @keyframes pubCharBob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
  @keyframes pubCoin {
    0% { transform: translate(0,0) scale(.5) rotate(0deg); opacity: 0 }
    8% { opacity: 1 }
    35% { transform: translate(var(--mx), var(--my)) scale(1.1) rotate(180deg) }
    100% { transform: translate(var(--tx), var(--ty)) scale(.55) rotate(540deg); opacity: 1 }
  }
`;

/** One <style> for every keyframe these pieces use — render it once in the game. */
export function PubKeyframes() {
  return <style>{PUB_KEYFRAMES}</style>;
}

/** One bulb in three is lit; the lit one moves on this often (twice as fast while spinning). */
const CHASE_STEP_MS = 300;
const LIGHTS_CSS = `
  .pub-bulb { background: radial-gradient(circle at 40% 35%, rgba(255,251,224,.35) 0%, rgba(255,210,63,.35) 45%, rgba(184,110,0,.35) 100%) }
  .pub-lights[data-lit="0"] .pub-bulb-0, .pub-lights[data-lit="1"] .pub-bulb-1, .pub-lights[data-lit="2"] .pub-bulb-2 {
    background: radial-gradient(circle at 40% 35%, #fffbe0 0%, #ffd23f 45%, #b86e00 100%); box-shadow: 0 0 10px 3px rgba(255,214,90,.9)
  }
`;

/** The light bulbs chasing round the reel window (the look of shared/MarqueeLights). A timer switches
 * them instead of a CSS animation per bulb: an animated bulb gets a graphics layer of its own, and so
 * does everything drawn above it — these are all painted together (dimmed by colour, not opacity, for the
 * same reason). */
export const PubLights = memo(function PubLights({
  box,
  gap,
  fast,
  bulbSize,
}: {
  box: { left: number; top: number; width: number; height: number };
  gap: number;
  fast: boolean;
  bulbSize: number;
}) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const { left, top, width, height } = box;
  const bulbs = useMemo(() => {
    const across = Math.max(2, Math.round(width / gap));
    const down = Math.max(2, Math.round(height / gap));
    const spots: { x: number; y: number }[] = [];
    for (let i = 0; i < across; i++) spots.push({ x: (width * i) / across, y: 0 });
    for (let i = 0; i < down; i++) spots.push({ x: width, y: (height * i) / down });
    for (let i = 0; i < across; i++) spots.push({ x: width - (width * i) / across, y: height });
    for (let i = 0; i < down; i++) spots.push({ x: 0, y: height - (height * i) / down });
    return spots.map((b, i) => (
      <span
        key={i}
        className={`pub-bulb pub-bulb-${i % 3} absolute rounded-full`}
        style={{
          left: b.x - bulbSize / 2,
          top: b.y - bulbSize / 2,
          width: bulbSize,
          height: bulbSize,
        }}
      />
    ));
  }, [width, height, gap, bulbSize]);

  useEffect(() => {
    const timer = window.setInterval(
      () => {
        const row = rowRef.current;
        if (row) row.dataset.lit = String((Number(row.dataset.lit) + 1) % 3);
      },
      fast ? CHASE_STEP_MS / 2 : CHASE_STEP_MS
    );
    return () => window.clearInterval(timer);
  }, [fast]);

  return (
    <div ref={rowRef} data-lit="0" aria-hidden className="pub-lights pointer-events-none absolute z-[5]" style={{ left, top, width, height }}>
      <style>{LIGHTS_CSS}</style>
      {bulbs}
    </div>
  );
});

/** A burst of gold coins from `from` that arcs into `to` (design px inside the card). `durationMs`
 * is how long the flight takes — the WIN box counts up over the same time. */
export function CoinFountain({ from, to, count, durationMs }: { from: { x: number; y: number }; to: { x: number; y: number }; count: number; durationMs: number }) {
  const coins = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const spread = (Math.random() - 0.5) * 520;
        return {
          id: i,
          delay: Math.random() * 0.35,
          mx: `${spread}px`,
          my: `${-160 - Math.random() * 200}px`,
          size: 34 + Math.random() * 22,
        };
      }),
    [count]
  );
  const tx = `${to.x - from.x}px`;
  const ty = `${to.y - from.y}px`;
  return (
    <div aria-hidden className="pointer-events-none absolute z-[35]" style={{ left: from.x, top: from.y, width: 0, height: 0 }}>
      {coins.map((c) => (
        <span
          key={c.id}
          className="absolute rounded-full"
          style={
            {
              left: -c.size / 2,
              top: -c.size / 2,
              width: c.size,
              height: c.size,
              background: "radial-gradient(circle at 35% 30%, #fff7c2 0%, #ffd23f 35%, #d18a00 75%, #8a5200 100%)",
              border: "3px solid #b8730a",
              boxShadow: "0 0 10px rgba(255,210,63,0.7)",
              "--mx": c.mx,
              "--my": c.my,
              "--tx": tx,
              "--ty": ty,
              opacity: 0,
              animation: `pubCoin ${durationMs / 1000 - c.delay}s cubic-bezier(.3,.1,.5,1) ${c.delay}s forwards`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** Animates a number from what it last showed to `target` over `ms` (ease-out); a drop snaps. */
export function useCountTo(target: number, ms: number): number {
  const [shown, setShown] = useState(target);
  const shownRef = useRef(target);
  useEffect(() => {
    const from = shownRef.current;
    if (target <= from || ms <= 0) {
      shownRef.current = target;
      setShown(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(Math.max((now - start) / ms, 0), 1);
      const v = Math.round((from + (target - from) * (1 - Math.pow(1 - t, 3))) * 100) / 100;
      shownRef.current = v;
      setShown(v);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return shown;
}
