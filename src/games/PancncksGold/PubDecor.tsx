import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

/**
 * Pancnck's Gold's look-only extras: the living pub behind the cabinet, the shine across the wooden
 * frame and the coin fountain into the WIN box. None of them touch the game's
 * result — they only react to it.
 */

const PUB_KEYFRAMES = `
  @keyframes pubFire { 0%,100% { opacity: .55 } 20% { opacity: .8 } 40% { opacity: .5 } 55% { opacity: .9 } 75% { opacity: .62 } }
  @keyframes pubLantern { 0% { transform: translate(0,0) } 50% { transform: translate(60px,-30px) } 100% { transform: translate(0,0) } }
  @keyframes pubFirefly {
    0% { transform: translate(0,0); opacity: 0 } 10% { opacity: 1 }
    50% { transform: translate(var(--fx), var(--fy)); opacity: .9 }
    90% { opacity: 1 } 100% { transform: translate(0,0); opacity: 0 }
  }
  @keyframes pubCharBob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
  @keyframes pubTwinkle { 0%,100% { filter: brightness(1) } 50% { filter: brightness(1.8) } }
  @keyframes pubShine { 0% { background-position: 160% 0 } 22%, 100% { background-position: -60% 0 } }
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

/** Behind the cabinet (inside the fixed page background): a flickering fireplace glow at the
 * bottom corners, two warm lantern lights drifting slowly, and fireflies wandering about. */
export const AnimatedPubBackground = memo(function AnimatedPubBackground() {
  const flies = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        top: 10 + Math.random() * 80,
        size: 4 + Math.random() * 5,
        dur: 7 + Math.random() * 8,
        delay: -Math.random() * 12,
        fx: `${(Math.random() - 0.5) * 220}px`,
        fy: `${(Math.random() - 0.5) * 160}px`,
      })),
    []
  );
  // memo: the game re-renders on every spin, this doesn't
  return (
    <div className="absolute inset-0">
      {/* fireplace glow, both bottom corners */}
      {["left", "right"].map((side) => (
        <div
          key={side}
          className="absolute bottom-0 h-[70%] w-[55%]"
          style={{
            [side]: 0,
            background: `radial-gradient(ellipse at ${side === "left" ? "0%" : "100%"} 100%, rgba(255,140,30,0.55) 0%, rgba(255,90,10,0.25) 35%, rgba(255,60,0,0) 70%)`,
            mixBlendMode: "screen",
            animation: `pubFire ${side === "left" ? 1.7 : 2.1}s ease-in-out infinite`,
          }}
        />
      ))}
      {/* drifting lantern lights */}
      {[
        { left: "12%", top: "8%", dur: 14 },
        { left: "70%", top: "4%", dur: 18 },
      ].map((l, i) => (
        <div
          key={i}
          className="absolute h-[520px] w-[520px] rounded-full"
          style={{
            left: l.left,
            top: l.top,
            background: "radial-gradient(circle, rgba(255,214,120,0.35) 0%, rgba(255,190,80,0.12) 40%, rgba(255,190,80,0) 70%)",
            mixBlendMode: "screen",
            animation: `pubLantern ${l.dur}s ease-in-out infinite`,
          }}
        />
      ))}
      {/* fireflies */}
      {flies.map((f) => (
        <span
          key={f.id}
          className="absolute rounded-full"
          style={
            {
              left: `${f.left}%`,
              top: `${f.top}%`,
              width: f.size,
              height: f.size,
              background: "radial-gradient(circle, #fffbd0 0%, #d9ff6a 45%, rgba(200,255,80,0) 75%)",
              boxShadow: "0 0 10px 3px rgba(210,255,110,0.55)",
              "--fx": f.fx,
              "--fy": f.fy,
              animation: `pubFirefly ${f.dur}s ease-in-out ${f.delay}s infinite`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
});

/** A gold shine that sweeps across the wooden frame every few seconds — masked to the frame art so
 * only the wood catches the light. Give it the same box as the frame. */
export function FrameShine({ src, style }: { src: string; style: CSSProperties }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute"
      style={{
        ...style,
        backgroundImage: "linear-gradient(105deg, rgba(255,240,180,0) 42%, rgba(255,240,180,0.55) 50%, rgba(255,240,180,0) 58%)",
        backgroundSize: "260% 100%",
        backgroundRepeat: "no-repeat",
        mixBlendMode: "screen",
        maskImage: `url("${src}")`,
        WebkitMaskImage: `url("${src}")`,
        maskSize: "100% 100%",
        WebkitMaskSize: "100% 100%",
        animation: "pubShine 7s ease-in-out 1.5s infinite",
      }}
    />
  );
}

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
