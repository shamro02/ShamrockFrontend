import { useId } from "react";

/**
 * One mystery box, drawn as SVG (viewBox 100 x 80) — a gemstone treasure chest: a faceted crystal
 * lid and body in the box's colour, gold trim along every edge, a gold base with little feet, a gold
 * hasp down the front and a black shield badge with a gold "?". `c1` / `c2` are the gem's light /
 * dark colours. The lid is its own group (.db-lid) so the popup can fling it off when the box
 * opens; the shield (.db-medal) hides once it's open or locked.
 */

/* ---------- crystal facets: a fixed pattern of triangles in light and shadow ---------- */
type Tri = { d: string; light: boolean; o: number };

/** A deterministic pseudo-random number in 0..1 (so every box draws the same facets each render). */
function rnd(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Triangles covering the box x0..x1 × y0..y1 on a slightly jittered grid. */
function facetGrid(x0: number, y0: number, x1: number, y1: number, cols: number, rows: number, seed: number): Tri[] {
  const pts: [number, number][][] = [];
  for (let r = 0; r <= rows; r++) {
    const row: [number, number][] = [];
    for (let c = 0; c <= cols; c++) {
      const edgeX = c === 0 || c === cols;
      const edgeY = r === 0 || r === rows;
      const jx = edgeX ? 0 : (rnd(seed + r * 31 + c * 7) - 0.5) * ((x1 - x0) / cols) * 0.7;
      const jy = edgeY ? 0 : (rnd(seed + r * 13 + c * 17 + 5) - 0.5) * ((y1 - y0) / rows) * 0.7;
      row.push([x0 + ((x1 - x0) * c) / cols + jx, y0 + ((y1 - y0) * r) / rows + jy]);
    }
    pts.push(row);
  }
  const tris: Tri[] = [];
  let k = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [a, b, cc, d] = [pts[r][c], pts[r][c + 1], pts[r + 1][c + 1], pts[r + 1][c]];
      const flip = rnd(seed + k * 3) > 0.5;
      const t1 = flip ? [a, b, cc] : [a, b, d];
      const t2 = flip ? [a, cc, d] : [b, cc, d];
      for (const t of [t1, t2]) {
        const v = rnd(seed + 97 + k++ * 11);
        tris.push({
          d: `M${t[0][0].toFixed(2)},${t[0][1].toFixed(2)}L${t[1][0].toFixed(2)},${t[1][1].toFixed(2)}L${t[2][0].toFixed(2)},${t[2][1].toFixed(2)}Z`,
          light: v > 0.5,
          o: v > 0.5 ? 0.08 + (v - 0.5) * 0.55 : 0.06 + (0.5 - v) * 0.5,
        });
      }
    }
  }
  return tris;
}

/* Chest outline (viewBox 100 × 80):
 *   lid   — flat top with angled shoulders, y 8–35
 *   body  — y 35–64, very slightly narrower at the bottom
 *   base  — gold plinth y 63–69 with feet to y 72 */
const LID = "M17,9 H83 L93,21 V35 H7 V21 Z";
const LID_TOP = "M17,9 H83 L88,15 H12 Z"; // the flat top face (lighter)
const BODY = "M8,35 H92 L90.5,64 H9.5 Z";
const LID_FACETS = facetGrid(7, 9, 93, 35, 6, 2, 11);
const BODY_FACETS = facetGrid(8, 35, 92, 64, 7, 3, 47);

export function GiftBox({ c1, c2, opened, locked }: { c1: string; c2: string; opened: boolean; locked: boolean }) {
  const id = useId().replace(/:/g, "");
  const g = (name: string) => `${name}-${id}`;
  const url = (name: string) => `url(#${g(name)})`;

  const facets = (list: Tri[]) =>
    list.map((t, i) => <path key={i} d={t.d} fill={t.light ? "#fff" : "#000"} fillOpacity={t.o} />);

  return (
    <svg className="db-gift-svg" viewBox="-1 -3 105 83" aria-hidden>
      <defs>
        <linearGradient id={g("gem")} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor={c1} />
          <stop offset="0.55" stopColor={c2} />
          <stop offset="1" stopColor={c2} />
        </linearGradient>
        <linearGradient id={g("gemTop")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.85" />
          <stop offset="0.35" stopColor={c1} />
          <stop offset="1" stopColor={c1} />
        </linearGradient>
        <linearGradient id={g("gold")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff2b0" />
          <stop offset="0.3" stopColor="#f6c94a" />
          <stop offset="0.7" stopColor="#c98a1c" />
          <stop offset="1" stopColor="#8a5508" />
        </linearGradient>
        <linearGradient id={g("goldH")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#9a6210" />
          <stop offset="0.3" stopColor="#f7d36a" />
          <stop offset="0.5" stopColor="#fff4c2" />
          <stop offset="0.72" stopColor="#e9b23a" />
          <stop offset="1" stopColor="#8a5508" />
        </linearGradient>
        <radialGradient id={g("glint")} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <clipPath id={g("lidClip")}>
          <path d={LID} />
        </clipPath>
        <clipPath id={g("bodyClip")}>
          <path d={BODY} />
        </clipPath>
        {/* the 3D side faces: the gem's dark colour, shaded darker towards the back */}
        <linearGradient id={g("side")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={c2} />
          <stop offset="1" stopColor="#000" stopOpacity="0.85" />
        </linearGradient>
      </defs>

      {/* soft shadow on the floor under the chest */}
      <ellipse cx="54" cy="74.5" rx="45" ry="3.4" fill="#000" fillOpacity="0.4" />

      {/* ---- Body + base ---- */}
      <g className="db-body-g">
        {/* 3D depth: the body's right side face, receding up and to the right */}
        <path d="M92,35 L100,29 L98.5,58 L90.5,64 Z" fill={url("side")} stroke="#000" strokeOpacity="0.35" strokeWidth="0.5" strokeLinejoin="round" />
        <path d="M94,63 L102,57 V63 L94,69 Z" fill="#8a5508" stroke="#5a3200" strokeWidth="0.4" />
        <path d={BODY} fill={url("gem")} />
        <g clipPath={url("bodyClip")}>
          {facets(BODY_FACETS)}
          {/* shadow under the lid's rim and a darker floor */}
          <rect x="0" y="35" width="100" height="4" fill="#000" fillOpacity="0.35" />
          <rect x="0" y="56" width="100" height="8" fill="#000" fillOpacity="0.22" />
          <rect className="db-shine-bar" x="0" y="20" width="12" height="60" fill="#fff" fillOpacity="0.28" transform="skewX(-20)" />
        </g>
        {/* gold trim: sides + bottom edge of the body */}
        <path d={BODY} fill="none" stroke={url("gold")} strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M10,37 V62" stroke="#fff6c8" strokeOpacity="0.55" strokeWidth="0.7" />
        {/* gold base with feet */}
        <path d="M6,63 H94 V69 H6 Z" fill={url("goldH")} stroke="#6a3f05" strokeWidth="0.6" />
        <path d="M6,63.6 H94" stroke="#fff7d0" strokeOpacity="0.8" strokeWidth="0.7" />
        <path d="M8,69 H18 L16.5,72.5 H9.5 Z M82,69 H92 L90.5,72.5 H83.5 Z" fill={url("gold")} stroke="#6a3f05" strokeWidth="0.5" />
        {/* hasp strap down the front */}
        <rect x="45" y="35" width="10" height="28" fill={url("goldH")} stroke="#6a3f05" strokeWidth="0.5" />
        <rect x="49.4" y="35" width="1.2" height="28" fill="#fff6c8" fillOpacity="0.6" />

        {/* black shield with a gold "?" (hidden once opened / locked) */}
        {!opened && !locked && (
          <g className="db-medal" transform="translate(50 43) scale(1.22) translate(-50 -43)">
            <path
              d="M50,28 L62,32 V43 C62,50.5 56.5,55 50,58 C43.5,55 38,50.5 38,43 V32 Z"
              fill={url("gold")}
              stroke="#6a3f05"
              strokeWidth="0.7"
            />
            <path d="M50,31 L59.3,34.2 V43 C59.3,48.8 55.2,52.4 50,54.9 C44.8,52.4 40.7,48.8 40.7,43 V34.2 Z" fill="#0b0b12" />
            <path d="M50,31 L59.3,34.2 V38 C55,36.8 45,36.8 40.7,38 V34.2 Z" fill="#fff" fillOpacity="0.1" />
            <text
              className="db-medal-q"
              x="50"
              y="48.6"
              textAnchor="middle"
              fontSize="14"
              fontWeight="900"
              fill="#ffd34d"
              stroke="#6a3f05"
              strokeWidth="0.5"
              paintOrder="stroke"
            >
              ?
            </text>
          </g>
        )}
      </g>

      {/* ---- Lid (flies off when opened) ---- */}
      <g className="db-lid">
        {/* 3D depth: the lid's back top edge and its right side face */}
        <path d="M17,9 L25,3 H91 L83,9 Z" fill={c1} stroke="#000" strokeOpacity="0.3" strokeWidth="0.5" strokeLinejoin="round" />
        <path d="M17,9 L25,3 H91 L83,9 Z" fill="#fff" fillOpacity="0.35" />
        <path d="M83,9 L91,3 L101,15 L93,21 Z" fill={url("side")} stroke="#000" strokeOpacity="0.35" strokeWidth="0.5" strokeLinejoin="round" />
        <path d="M93,21 L101,15 V29 L93,35 Z" fill={url("side")} stroke="#000" strokeOpacity="0.35" strokeWidth="0.5" strokeLinejoin="round" />
        <path d="M94.5,32.5 L102.5,26.5 V31 L94.5,37 Z" fill="#8a5508" stroke="#5a3200" strokeWidth="0.4" />
        <path d="M25,3 H91" stroke="#f6c94a" strokeWidth="1.2" strokeLinecap="round" />
        <path d={LID} fill={url("gem")} />
        <g clipPath={url("lidClip")}>
          {facets(LID_FACETS)}
          <path d={LID_TOP} fill={url("gemTop")} fillOpacity="0.55" />
        </g>
        {/* gold trim round the lid, along its shoulders and its lower rim */}
        <path d={LID} fill="none" stroke={url("gold")} strokeWidth="2.6" strokeLinejoin="round" />
        <path d="M12,15 H88" stroke={url("goldH")} strokeWidth="1.3" />
        <path d="M5.5,32.5 H94.5 V37 H5.5 Z" fill={url("goldH")} stroke="#6a3f05" strokeWidth="0.5" />
        <path d="M5.5,33 H94.5" stroke="#fff7d0" strokeOpacity="0.85" strokeWidth="0.6" />
        <path d="M18,9.6 H82" stroke="#fff7d0" strokeOpacity="0.9" strokeWidth="0.7" />
        {/* hasp tab on the lid */}
        <path d="M45,20 H55 V33 H45 Z" fill={url("goldH")} stroke="#6a3f05" strokeWidth="0.5" />
        {/* glint on the top */}
        <circle cx="30" cy="12" r="3.2" fill={url("glint")} opacity="0.9" />
      </g>

      {/* ---- Sparkles ---- */}
      {!opened && !locked && (
        <g className="db-sparkles" fill="#fff">
          <path className="db-spark s1" d="M8 5 l1.2 2.8 2.8 1.2 -2.8 1.2 -1.2 2.8 -1.2 -2.8 -2.8 -1.2 2.8 -1.2z" />
          <path className="db-spark s2" d="M92 3 l1 2.4 2.4 1 -2.4 1 -1 2.4 -1 -2.4 -2.4 -1 2.4 -1z" />
          <path className="db-spark s3" d="M96 50 l0.8 2 2 0.8 -2 0.8 -0.8 2 -0.8 -2 -2 -0.8 2 -0.8z" />
          <path className="db-spark s4" d="M3 55 l0.8 2 2 0.8 -2 0.8 -0.8 2 -0.8 -2 -2 -0.8 2 -0.8z" />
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
