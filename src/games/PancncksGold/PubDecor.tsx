import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

/**
 * Pancnck's Gold's look-only extras: the living pub behind the cabinet, the shine across the wooden
 * frame, the coin fountain into the WIN box and the leprechaun host. None of them touch the game's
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
  @keyframes pubTwinkle { 0%,100% { filter: brightness(1) } 50% { filter: brightness(1.8) } }
  @keyframes pubShine { 0% { background-position: 160% 0 } 22%, 100% { background-position: -60% 0 } }
  @keyframes pubCoin {
    0% { transform: translate(0,0) scale(.5) rotate(0deg); opacity: 0 }
    8% { opacity: 1 }
    35% { transform: translate(var(--mx), var(--my)) scale(1.1) rotate(180deg) }
    100% { transform: translate(var(--tx), var(--ty)) scale(.55) rotate(540deg); opacity: 1 }
  }
  @keyframes lepBob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
  @keyframes lepBlink { 0%, 92%, 100% { transform: scaleY(1) } 95% { transform: scaleY(.1) } }
  @keyframes lepCheer { 0% { transform: translateY(0) } 30% { transform: translateY(-46px) } 55% { transform: translateY(0) } 70% { transform: translateY(-20px) } 100% { transform: translateY(0) } }
  @keyframes lepDance { 0%,100% { transform: rotate(-9deg) translateY(0) } 25% { transform: rotate(0deg) translateY(-26px) } 50% { transform: rotate(9deg) translateY(0) } 75% { transform: rotate(0deg) translateY(-26px) } }
  @keyframes lepTip { 0%,100% { transform: rotate(0deg) translate(0,0) } 30%, 70% { transform: rotate(-24deg) translate(-6px,-26px) } }
  @keyframes lepArms { 0%,100% { transform: rotate(0deg) } 50% { transform: rotate(-150deg) } }
`;

/** One <style> for every keyframe these pieces use — render it once in the game. */
export function PubKeyframes() {
  return <style>{PUB_KEYFRAMES}</style>;
}

/** Behind the cabinet (inside the fixed page background): a flickering fireplace glow at the
 * bottom corners, two warm lantern lights drifting slowly, and fireflies wandering about. */
export function AnimatedPubBackground() {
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
}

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

export type LeprechaunMood = "idle" | "cheer" | "dance" | "tip";

/** The leprechaun host — a placeholder drawn in code until real character art is supplied. Bobs and
 * blinks at rest; cheers (jumps, arms up) on a win, dances on a big win, tips his hat at WILDs. */
export function Leprechaun({ mood, style }: { mood: LeprechaunMood; style: CSSProperties }) {
  const body =
    mood === "cheer" ? "lepCheer 0.9s ease-out" : mood === "dance" ? "lepDance 0.7s ease-in-out infinite" : "lepBob 2.4s ease-in-out infinite";
  const armsUp = mood === "cheer" || mood === "dance";
  return (
    <div aria-hidden className="pointer-events-none absolute" style={style}>
      <div style={{ width: "100%", height: "100%", transformOrigin: "50% 100%", animation: body }}>
        <svg viewBox="0 0 120 200" width="100%" height="100%" style={{ overflow: "visible", filter: "drop-shadow(0 6px 6px rgba(0,0,0,0.55))" }}>
          {/* boots + legs */}
          <rect x="40" y="160" width="14" height="26" rx="5" fill="#14532d" />
          <rect x="66" y="160" width="14" height="26" rx="5" fill="#14532d" />
          <ellipse cx="44" cy="190" rx="15" ry="8" fill="#2a1608" />
          <ellipse cx="76" cy="190" rx="15" ry="8" fill="#2a1608" />
          {/* arms (raised on a win) */}
          {[
            { x: 30, dir: 1 },
            { x: 90, dir: -1 },
          ].map((a) => (
            <g
              key={a.x}
              style={{
                transformOrigin: `${a.x}px 112px`,
                transform: armsUp ? `rotate(${a.dir * -150}deg)` : "rotate(0deg)",
                transition: "transform 0.25s ease-out",
              }}
            >
              <rect x={a.x - 6} y="110" width="12" height="40" rx="6" fill="#15803d" />
              <circle cx={a.x} cy="152" r="8" fill="#f6c9a0" />
            </g>
          ))}
          {/* coat */}
          <path d="M32 112 Q60 98 88 112 L92 166 Q60 174 28 166 Z" fill="#16a34a" stroke="#14532d" strokeWidth="2" />
          <rect x="30" y="148" width="60" height="9" fill="#2a1608" />
          <rect x="54" y="146" width="12" height="13" rx="2" fill="#facc15" stroke="#a16207" strokeWidth="2" />
          <circle cx="60" cy="124" r="3.2" fill="#facc15" />
          <circle cx="60" cy="136" r="3.2" fill="#facc15" />
          {/* head + beard */}
          <circle cx="60" cy="78" r="26" fill="#f6c9a0" />
          <path d="M34 82 Q60 132 86 82 Q80 104 60 108 Q40 104 34 82 Z" fill="#ea580c" />
          <circle cx="40" cy="86" r="5" fill="#fca5a5" opacity="0.7" />
          <circle cx="80" cy="86" r="5" fill="#fca5a5" opacity="0.7" />
          {/* eyes (blink) */}
          <g style={{ transformOrigin: "60px 74px", animation: "lepBlink 4s infinite" }}>
            <ellipse cx="50" cy="74" rx="4" ry="5" fill="#1f2937" />
            <ellipse cx="70" cy="74" rx="4" ry="5" fill="#1f2937" />
          </g>
          <path d={mood === "idle" || mood === "tip" ? "M50 92 Q60 99 70 92" : "M48 90 Q60 104 72 90 Z"} fill={mood === "idle" || mood === "tip" ? "none" : "#7f1d1d"} stroke="#7f1d1d" strokeWidth="3" strokeLinecap="round" />
          {/* hat (tips at a WILD) */}
          <g style={{ transformOrigin: "60px 56px", animation: mood === "tip" ? "lepTip 1.1s ease-in-out" : undefined }}>
            <ellipse cx="60" cy="56" rx="38" ry="8" fill="#14532d" />
            <path d="M38 56 L44 14 Q60 8 76 14 L82 56 Z" fill="#16a34a" stroke="#14532d" strokeWidth="2" />
            <rect x="40" y="42" width="40" height="9" fill="#2a1608" />
            <rect x="53" y="40" width="14" height="13" rx="2" fill="none" stroke="#facc15" strokeWidth="3" />
            {/* a little clover on the hat */}
            <g transform="translate(70 28)">
              <circle cx="-3" cy="-3" r="3.4" fill="#4ade80" />
              <circle cx="3" cy="-3" r="3.4" fill="#4ade80" />
              <circle cx="0" cy="2" r="3.4" fill="#4ade80" />
            </g>
          </g>
        </svg>
      </div>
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
