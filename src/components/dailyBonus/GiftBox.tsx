import { useId } from "react";

/**
 * One mystery gift box, drawn as SVG (viewBox 100 x 98): a wrapped box with a 3D lid, a gold
 * ribbon both ways, a two-loop bow with tails, gloss, a wrapping-paper pattern and twinkling
 * sparkles. `c1` / `c2` are the paper's light / dark colours. The lid is its own group
 * (.db-lid) so the popup can fling it off when the box opens.
 */
export function GiftBox({ c1, c2, opened, locked }: { c1: string; c2: string; opened: boolean; locked: boolean }) {
  const id = useId().replace(/:/g, "");
  const g = (name: string) => `${name}-${id}`;
  const url = (name: string) => `url(#${g(name)})`;

  return (
    <svg className="db-gift-svg" viewBox="0 0 100 98" aria-hidden>
      <defs>
        <linearGradient id={g("paper")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c1} />
          <stop offset="1" stopColor={c2} />
        </linearGradient>
        <linearGradient id={g("side")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c2} />
          <stop offset="1" stopColor="#000" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient id={g("lid")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="0.35" stopColor={c1} />
          <stop offset="1" stopColor={c2} />
        </linearGradient>
        <linearGradient id={g("gold")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#b8770b" />
          <stop offset="0.3" stopColor="#ffe27a" />
          <stop offset="0.55" stopColor="#fff6c9" />
          <stop offset="0.8" stopColor="#f2b52a" />
          <stop offset="1" stopColor="#a8650a" />
        </linearGradient>
        <linearGradient id={g("goldV")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff3b8" />
          <stop offset="0.5" stopColor="#f5c33b" />
          <stop offset="1" stopColor="#b8770b" />
        </linearGradient>
        <radialGradient id={g("knot")} cx="0.4" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#fffbe0" />
          <stop offset="0.5" stopColor="#f7c948" />
          <stop offset="1" stopColor="#a8650a" />
        </radialGradient>
        <pattern id={g("dots")} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <circle cx="2.5" cy="2.5" r="1.3" fill="#fff" fillOpacity="0.22" />
          <path d="M6.5 6 l0.8 1.6 1.6 0.8 -1.6 0.8 -0.8 1.6 -0.8 -1.6 -1.6 -0.8 1.6 -0.8z" fill="#fff" fillOpacity="0.14" />
        </pattern>
        <clipPath id={g("bodyClip")}>
          <rect x="13" y="42" width="74" height="52" rx="3.5" />
        </clipPath>
      </defs>

      {/* ---- Box body ---- */}
      <g className="db-body-g">
        {/* right-side depth */}
        <path d="M87 44 L92 40 L92 89 L87 94 Z" fill={url("side")} />
        <rect x="13" y="42" width="74" height="52" rx="3.5" fill={url("paper")} />
        <rect x="13" y="42" width="74" height="52" rx="3.5" fill={url("dots")} />
        <g clipPath={url("bodyClip")}>
          {/* shadow the lid casts on the box */}
          <rect x="13" y="42" width="74" height="7" fill="#000" fillOpacity="0.28" />
          {/* bottom shade */}
          <rect x="13" y="84" width="74" height="10" fill="#000" fillOpacity="0.2" />
          {/* left gloss */}
          <rect x="17" y="50" width="5" height="38" rx="2.5" fill="#fff" fillOpacity="0.28" />
          {/* moving shine */}
          <rect className="db-shine-bar" x="0" y="30" width="14" height="70" fill="#fff" fillOpacity="0.35" transform="skewX(-20)" />
        </g>
        {/* vertical ribbon */}
        <rect x="43" y="42" width="14" height="52" fill={url("gold")} />
        <rect x="49" y="42" width="2" height="52" fill="#fff" fillOpacity="0.55" />
        <rect x="43" y="42" width="14" height="5" fill="#000" fillOpacity="0.2" />
      </g>

      {/* ---- Lid + bow (flies off when opened) ---- */}
      <g className="db-lid">
        <path d="M92 31 L96 28 L96 40 L92 44 Z" fill={url("side")} />
        <rect x="7" y="29" width="86" height="15" rx="3.5" fill={url("lid")} />
        <rect x="7" y="29" width="86" height="15" rx="3.5" fill={url("dots")} />
        <rect x="10" y="30.5" width="80" height="2.2" rx="1.1" fill="#fff" fillOpacity="0.45" />
        <rect x="42" y="29" width="16" height="15" fill={url("gold")} />
        <rect x="49" y="29" width="2" height="15" fill="#fff" fillOpacity="0.55" />
        <rect x="7" y="41.5" width="86" height="2.5" rx="1.2" fill="#000" fillOpacity="0.22" />

        {/* bow tails */}
        <path d="M47 28 C 44 34, 38 40, 31 47 L 35 46 L 37 50 C 43 42, 48 35, 51 30 Z" fill={url("goldV")} stroke="#9a5a06" strokeWidth="0.7" />
        <path d="M53 28 C 56 34, 62 40, 69 47 L 65 46 L 63 50 C 57 42, 52 35, 49 30 Z" fill={url("goldV")} stroke="#9a5a06" strokeWidth="0.7" />
        {/* bow loops */}
        <path d="M50 27 C 40 12, 20 10, 22 22 C 23 29, 38 30, 50 27 Z" fill={url("goldV")} stroke="#9a5a06" strokeWidth="0.8" />
        <path d="M50 27 C 60 12, 80 10, 78 22 C 77 29, 62 30, 50 27 Z" fill={url("goldV")} stroke="#9a5a06" strokeWidth="0.8" />
        {/* inner loop shading */}
        <path d="M47 26 C 40 18, 30 17, 29 22 C 29 26, 39 27, 47 26 Z" fill="#8a4f05" fillOpacity="0.45" />
        <path d="M53 26 C 60 18, 70 17, 71 22 C 71 26, 61 27, 53 26 Z" fill="#8a4f05" fillOpacity="0.45" />
        {/* loop highlights */}
        <path d="M27 16 C 31 13, 38 15, 42 19" fill="none" stroke="#fffbe0" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.85" />
        <path d="M73 16 C 69 13, 62 15, 58 19" fill="none" stroke="#fffbe0" strokeWidth="1.6" strokeLinecap="round" strokeOpacity="0.6" />
        {/* knot */}
        <ellipse cx="50" cy="27" rx="6.5" ry="5.5" fill={url("knot")} stroke="#9a5a06" strokeWidth="0.8" />
        <ellipse cx="48" cy="25.3" rx="2.2" ry="1.4" fill="#fff" fillOpacity="0.8" />
      </g>

      {/* ---- Sparkles ---- */}
      {!opened && !locked && (
        <g className="db-sparkles" fill="#fff">
          <path className="db-spark s1" d="M10 18 l1.2 3 3 1.2 -3 1.2 -1.2 3 -1.2 -3 -3 -1.2 3 -1.2z" />
          <path className="db-spark s2" d="M90 14 l1 2.4 2.4 1 -2.4 1 -1 2.4 -1 -2.4 -2.4 -1 2.4 -1z" />
          <path className="db-spark s3" d="M94 66 l0.9 2.2 2.2 0.9 -2.2 0.9 -0.9 2.2 -0.9 -2.2 -2.2 -0.9 2.2 -0.9z" />
          <path className="db-spark s4" d="M6 74 l0.8 2 2 0.8 -2 0.8 -0.8 2 -0.8 -2 -2 -0.8 2 -0.8z" />
        </g>
      )}
    </svg>
  );
}

/** Small gold padlock badge for a box that can't be opened yet. */
export function LockBadge() {
  return (
    <svg className="db-lock-svg" viewBox="0 0 40 46" aria-hidden>
      <defs>
        <linearGradient id="db-lock-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff3b8" />
          <stop offset="0.5" stopColor="#f5c33b" />
          <stop offset="1" stopColor="#a8650a" />
        </linearGradient>
      </defs>
      <path d="M11 20 V13 a9 9 0 0 1 18 0 V20" fill="none" stroke="#cbd5e1" strokeWidth="4.5" strokeLinecap="round" />
      <path d="M11 20 V13 a9 9 0 0 1 18 0 V20" fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="1.2" />
      <rect x="4" y="19" width="32" height="25" rx="5" fill="url(#db-lock-gold)" stroke="#7a4300" strokeWidth="1.5" />
      <rect x="7" y="21.5" width="26" height="3" rx="1.5" fill="#fff" fillOpacity="0.5" />
      <circle cx="20" cy="30" r="3.6" fill="#5a3100" />
      <rect x="18.4" y="31" width="3.2" height="7.5" rx="1.4" fill="#5a3100" />
    </svg>
  );
}
