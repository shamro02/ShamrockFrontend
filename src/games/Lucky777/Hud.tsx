import type { Controls } from "./client/game";
import type { Placement } from "./client/Stage";

const TITLE_FONT = "'Lilita One', 'Arial Black', Arial, sans-serif";
const SIDE = 11;

/** One word of the logo: dark rim, solid side, light edge, then the glossy face. */
function Word({ text, x, size, face, edge, side }: { text: string; x: number; size: number; face: string; edge: string; side: string }) {
  const at = { x, y: 172, fontSize: size };
  return (
    <g strokeLinejoin="round">
      <text {...at} y={at.y + SIDE} fill="none" stroke="#0a0626" strokeWidth={34}>{text}</text>
      <text {...at} fill="none" stroke="#0a0626" strokeWidth={34}>{text}</text>
      {Array.from({ length: SIDE }, (_, i) => (
        <text key={i} {...at} y={at.y + SIDE - i} fill="none" stroke={side} strokeWidth={20}>{text}</text>
      ))}
      <text {...at} fill="none" stroke={edge} strokeWidth={20}>{text}</text>
      <text {...at} fill={face} stroke="#4a1200" strokeWidth={7} paintOrder="stroke">{text}</text>
    </g>
  );
}

const GOLD = [[0.12, "#fffce0"], [0.42, "#ffe25e"], [0.53, "#ffb813"], [0.56, "#f08a00"], [0.85, "#ffd84a"]] as const;
const RED = [[0.1, "#ffb09a"], [0.36, "#ff4a2e"], [0.53, "#ee1414"], [0.56, "#b80010"], [0.88, "#ff3b22"]] as const;
const EDGE = [[0.1, "#ffffff"], [0.5, "#ffe48a"], [0.9, "#fff6cf"]] as const;

function Fade({ id, stops }: { id: string; stops: readonly (readonly [number, string])[] }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      {stops.map(([offset, color]) => (
        <stop key={offset} offset={offset} stopColor={color} />
      ))}
    </linearGradient>
  );
}

/** What's written on the reel frame: the LUCKY 777 logo on its arch (the Big Win banner takes its place) and
 * the message on its foot. */
export function Hud({ controls: { message, won }, at: { arch, foot, scale, upright }, banner }: { controls: Controls; at: Placement; banner: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" style={{ fontFamily: TITLE_FONT }}>
      <h1
        aria-label="Lucky 777"
        className="absolute transition-opacity duration-150"
        style={{
          left: arch.x,
          top: arch.bottom,
          width: upright ? "min(64%, 460px)" : arch.width * 0.94,
          transform: "translate(-50%, -86%)",
          opacity: banner ? 0 : 1,
          filter: "drop-shadow(0 0 10px rgba(255, 190, 60, 0.55))",
        }}
      >
        <svg viewBox="0 0 948 214" className="block w-full overflow-visible" aria-hidden>
          <defs>
            <Fade id="lucky777-gold" stops={GOLD} />
            <Fade id="lucky777-red" stops={RED} />
            <Fade id="lucky777-edge" stops={EDGE} />
          </defs>
          <Word text="LUCKY" x={28} size={176} face="url(#lucky777-gold)" edge="#fffbe6" side="#a34a00" />
          <Word text="777" x={592} size={218} face="url(#lucky777-red)" edge="url(#lucky777-edge)" side="#b36a00" />
        </svg>
      </h1>
      <p
        aria-live="polite"
        className="absolute inset-x-0 whitespace-nowrap text-center leading-none"
        style={{
          top: foot,
          transform: "translateY(-50%)",
          fontSize: Math.min(26, Math.max(12, scale * 19)),
          color: won ? "#ffd876" : "#cdeef0",
          textShadow: "0 0 3px #02083a, 0 0 3px #02083a, 0 1px 4px #02083a, 0 0 8px #02083a",
        }}
      >
        {message}
      </p>
    </div>
  );
}
