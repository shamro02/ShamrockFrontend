import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { SoundSettingsPopup, isSilent, useSoundSettings } from "./SoundSettings";
import { useBalanceCountUp } from "./useCountUp";

/**
 * GameController2 — a React port of the standalone "Slot Controller" HTML reference (gold-railed
 * blue bar, steel-framed keys, purple LINE PLAY / TOTAL PLAY panel, curved WIN / BALANCE frame,
 * rocket TURBO, green SPIN / STOP with hold-for-autospin). Everything is drawn with CSS/SVG — no
 * image assets and no web fonts: all lettering is the reference's built-in vector face (VText,
 * below), so it looks identical offline and on every device.
 *
 * Unlike the reference (a class that owned its own balance/bet/spin flow), this is a fully
 * controlled component, same contract style as GameController / SlotControlBar: the host game
 * owns the real balance, bet levels, spin and autoplay, and wires them in through props. The SPIN
 * key still recognises the reference's gestures itself (tap = spin, hold = start autospin, tap
 * while auto = stop auto, tap while spinning = quick stop) and reports them upward.
 *
 * Dynamic slots so it fits any game:
 *   - LINES key when the game passes `lines` + `onCycleLines`; otherwise that slot shows stacked
 *     Info and Sound keys in the same style.
 *   - Bet panel: LINE PLAY / TOTAL PLAY when `linePlay` is given; otherwise TOTAL BET.
 *   - TURBO (rocket) when `onToggleTurbo` is given; otherwise that slot shows an AUTO key.
 *
 * Colours use a sharper, more saturated take on the reference palette. Its three keyframes
 * (gc2-pulse, gc2-winpop, gc2-flame) live in tailwind.config.js. The idle pulse is an
 * opacity-animated overlay rather than the reference's animated `filter` — same look, but
 * composited on the GPU instead of repainting every frame.
 *
 * Designed on a 1440 × 156 stage and scaled (ResizeObserver + CSS transform) to its container width.
 */

export interface GameController2Props {
  /** Player balance — shown as BALANCE. */
  credit: number;
  /** Total bet — shown as TOTAL PLAY (with lines) or TOTAL BET (flat-bet games). */
  betAmount: number;
  onBetDecrease: () => void;
  onBetIncrease: () => void;
  betDecreaseDisabled?: boolean;
  betIncreaseDisabled?: boolean;
  /** Per-line bet. When given, the panel shows LINE PLAY / TOTAL PLAY; otherwise TOTAL BET. */
  linePlay?: number;
  /** Line count + cycle action. When both are given the LINES key shows; otherwise Info + Sound. */
  lines?: number;
  onCycleLines?: () => void;
  win: number;
  /** True while WIN is a held total that isn't in the balance yet (a free-spin round). No longer
   * needed — BALANCE now only counts up when `credit` itself rises — kept so callers still compile. */
  holdBalance?: boolean;
  spinning: boolean;
  /** Blocks *starting* a spin (not loaded yet, mid bonus round, …). STOP still works. */
  spinDisabled?: boolean;
  onSpin: () => void;
  /** Replaces the idle SPIN lettering (and hides HOLD FOR AUTOSPIN), e.g. "START" while a
   * free-spin banner waits for the player. Letters: S P I N T O A R. */
  spinLabel?: string;
  auto: boolean;
  onToggleAuto: () => void;
  autoDisabled?: boolean;
  /** Tap on SPIN while a spin is in flight (not auto). Only used when allowQuickStop is true. */
  onQuickStop?: () => void;
  allowQuickStop?: boolean;
  /** Turbo state + toggle. Omit onToggleTurbo to show an AUTO key in the TURBO slot instead. */
  turbo?: boolean;
  onToggleTurbo?: () => void;
  /** How long SPIN must be held to start autospin (ms). */
  holdMs?: number;
  onInfo?: () => void;
  /** What the info key shows: "help" (a ?, the default) or "menu" (a ☰ menu icon — for games
   * whose info key opens the shared GameMenu, same as GameController3rd's helpIcon). */
  helpIcon?: "help" | "menu";
  /** Pass to show the Sound key — pressing it opens the shared sound settings popup (see
   * SoundSettings.tsx), and its icon follows those settings. `muted` and the callback itself are no
   * longer used; kept so existing callers still compile. */
  muted?: boolean;
  onToggleMute?: () => void;
  /** Space bar = tap SPIN, like the reference. */
  spaceToSpin?: boolean;
  className?: string;
}

const STAGE_W = 1440;
const STAGE_H = 136; // bar height in design px (was 156) — the component height is STAGE_H × scale

/* ===================================================================== */
/*  VText — the reference's built-in vector lettering (no font files)     */
/*  Two faces: 'c' tall condensed (labels, numbers), 'w' wide heavy       */
/*  slanted (SPIN / STOP). Each text is layered SVG strokes: glow → 3D    */
/*  drop edge → outline → gradient fill → top shine.                      */
/* ===================================================================== */

/* Shared letter skeletons: (w = width between stem centres, r = corner radius). */
const R = 22;
const rb = (x0: number, y0: number, x1: number, y1: number, k: number) => {
  k = Math.min(k, (x1 - x0) / 2, (y1 - y0) / 2);
  return `M${x0},${y0 + k} Q${x0},${y0} ${x0 + k},${y0} L${x1 - k},${y0} Q${x1},${y0} ${x1},${y0 + k} L${x1},${y1 - k} Q${x1},${y1} ${x1 - k},${y1} L${x0 + k},${y1} Q${x0},${y1} ${x0},${y1 - k} Z`;
};
const box = (w: number, k: number) => rb(0, 0, w, 100, k);
const SH: Record<string, (w: number, r: number) => string> = {
  "0": (w, r) => box(w, r),
  O: (w, r) => box(w, r),
  "1": (w) => `M0,16 L${w},2 L${w},100`,
  "2": (w, r) => `M0,${Math.min(r, 30)} Q0,0 ${w / 2},0 Q${w},0 ${w},${Math.min(r, 30)} L${w},34 Q${w},46 ${w - 7},55 L0,93 L0,100 L${w},100`,
  "3": (w, r) =>
    `M0,${Math.min(r, 24)} Q0,0 ${w / 2},0 Q${w},0 ${w},${Math.min(r, 22)} L${w},34 Q${w},47 ${w * 0.55},47 Q${w},47 ${w},60 L${w},${100 - Math.min(r, 24)} Q${w},100 ${w / 2},100 Q0,100 0,${100 - Math.min(r, 24)} M${w * 0.3},47 L${w * 0.55},47`,
  "4": (w) => `M${w * 0.72},0 L0,68 L${w},68 M${w * 0.72},34 L${w * 0.72},100`,
  "5": (w, r) =>
    `M${w},0 L2,0 L0,46 Q${w * 0.2},42 ${w / 2},42 Q${w},42 ${w},${42 + Math.min(r, 24)} L${w},${100 - Math.min(r, 24)} Q${w},100 ${w / 2},100 Q0,100 0,${100 - Math.min(r, 24)}`,
  "6": (w, r) =>
    `M${w},${Math.min(r, 20) * 0.9} Q${w},0 ${w / 2},0 Q0,0 0,${r} L0,${100 - r} Q0,100 ${w / 2},100 Q${w},100 ${w},${100 - r} L${w},${44 + r} Q${w},44 ${w / 2},44 Q0,44 0,${44 + r}`,
  "7": (w) => `M0,0 L${w},0 L${w},8 L${w * 0.32},100`,
  "8": (w, r) => rb(2, 0, w - 2, 47, r) + " " + rb(0, 47, w, 100, r),
  "9": (w, r) =>
    `M0,${100 - Math.min(r, 20) * 0.9} Q0,100 ${w / 2},100 Q${w},100 ${w},${100 - r} L${w},${r} Q${w},0 ${w / 2},0 Q0,0 0,${r} L0,${56 - r} Q0,56 ${w / 2},56 Q${w},56 ${w},${56 - r}`,
  ".": () => `M0,99 L0,100`,
  ":": () => `M0,44 L0,45 M0,99 L0,100`,
  // '?' is an addition in the same style, for the Info key (the reference has no '?').
  "?": (w) => `M0,22 Q0,0 ${w / 2},0 Q${w},0 ${w},22 Q${w},42 ${w / 2},50 L${w / 2},70 M${w / 2},99 L${w / 2},100`,
  A: (w) => `M0,100 L${w * 0.3},0 L${w * 0.7},0 L${w},100 M${w * 0.13},64 L${w * 0.87},64`,
  B: (w, r) =>
    `M0,0 L0,100 L${w - r},100 Q${w},100 ${w},${100 - r} L${w},${48 + r} Q${w},48 ${w - r},48 L0,48 M0,0 L${w - 3 - r},0 Q${w - 3},0 ${w - 3},${r} L${w - 3},${48 - r} Q${w - 3},48 ${w - 3 - r},48`,
  C: (w, r) => `M${w},28 L${w},${r} Q${w},0 ${w - r},0 L${r},0 Q0,0 0,${r} L0,${100 - r} Q0,100 ${r},100 L${w - r},100 Q${w},100 ${w},${100 - r} L${w},72`,
  D: (w, r) => `M0,0 L0,100 L${w - r},100 Q${w},100 ${w},${100 - r} L${w},${r} Q${w},0 ${w - r},0 Z`,
  E: (w) => `M${w},0 L0,0 L0,100 L${w},100 M0,48 L${w * 0.85},48`,
  F: (w) => `M${w},0 L0,0 L0,100 M0,48 L${w * 0.85},48`,
  H: (w) => `M0,0 L0,100 M${w},0 L${w},100 M0,48 L${w},48`,
  I: () => `M0,0 L0,100`,
  L: (w) => `M0,0 L0,100 L${w},100`,
  N: (w) => `M0,100 L0,0 L${w},100 L${w},0`,
  P: (w, r) => `M0,100 L0,0 L${w - r},0 Q${w},0 ${w},${r} L${w},${52 - r} Q${w},52 ${w - r},52 L0,52`,
  R: (w, r) => `M0,100 L0,0 L${w - r},0 Q${w},0 ${w},${r} L${w},${50 - r} Q${w},50 ${w - r},50 L0,50 M${w * 0.55},50 L${w},100`,
  S: (w, r) =>
    `M${w},24 L${w},${r} Q${w},0 ${w - r},0 L${r},0 Q0,0 0,${r} L0,${48 - r} Q0,48 ${r},48 L${w - r},48 Q${w},48 ${w},${48 + r} L${w},${100 - r} Q${w},100 ${w - r},100 L${r},100 Q0,100 0,${100 - r} L0,76`,
  T: (w) => `M0,0 L${w},0 M${w / 2},0 L${w / 2},100`,
  U: (w, r) => `M0,0 L0,${100 - r} Q0,100 ${r},100 L${w - r},100 Q${w},100 ${w},${100 - r} L${w},0`,
  W: (w) => `M0,0 L${w * 0.14},100 L${w / 2},30 L${w * 0.86},100 L${w},0`,
  Y: (w) => `M0,0 L${w / 2},54 L${w},0 M${w / 2},54 L${w / 2},100`,
};
type Glyph = { w: number; d: string };
type Face = { g: Record<string, Glyph>; space: number };
/** Build a face: widths per glyph + its corner-radius rule. */
const mk = (widths: Record<string, number>, rad: (ch: string, w: number) => number, space: number): Face => {
  const g: Record<string, Glyph> = {};
  for (const ch in widths) {
    const w = widths[ch];
    g[ch] = { w, d: SH[ch](w, rad(ch, w)) };
  }
  return { g, space };
};
/** 'h' heavy block (WIN, BALANCE). */
const FACE_H = mk({ A: 31, B: 26, C: 26, D: 26, E: 19, I: 0, L: 19, N: 29, O: 26, W: 46, S: 26, P: 26 }, (ch, w) => ("CO".includes(ch) ? w / 2 : "S".includes(ch) ? 9 : 5), 26);
/** 'c' narrow square (LINE PLAY, TOTAL PLAY, LINES, HOLD FOR AUTOSPIN, TOTAL BET, AUTO, ?). */
const FACE_C = mk(
  { A: 30, B: 26, C: 25, D: 26, E: 22, F: 22, H: 27, I: 0, L: 21, N: 28, O: 26, P: 26, R: 27, S: 26, T: 28, U: 26, W: 44, Y: 30, ":": 0, ".": 0, "?": 26 },
  (ch) => ("OCDUS".includes(ch) ? 7 : 4),
  28
);
/** 'r' tall rounded numbers (money, bet values, the LINES count). */
const FACE_R = mk({ "0": 25, "1": 15, "2": 25, "3": 25, "4": 27, "5": 25, "6": 25, "7": 24, "8": 25, "9": 25, ".": 0, ":": 0 }, (_ch, w) => w / 2, 26);
/** 'w' wide heavy face (SPIN / STOP). */
const GLYPHS_W: Record<string, [number, (w: number) => string]> = {
  S: [104, (w) => `M${w},0 L${R},0 Q0,0 0,${R} L0,${50 - R} Q0,50 ${R},50 L${w - R},50 Q${w},50 ${w},${50 + R} L${w},${100 - R} Q${w},100 ${w - R},100 L0,100`],
  P: [100, (w) => `M0,100 L0,0 L${w - R},0 Q${w},0 ${w},${R} L${w},${58 - R} Q${w},58 ${w - R},58 L0,58`],
  I: [0, () => `M0,0 L0,100`],
  N: [94, (w) => `M0,100 L0,0 L${w - R},0 Q${w},0 ${w},${R} L${w},100`],
  T: [66, (w) => `M0,0 L0,${100 - R} Q0,100 ${R},100 L${w},100 M0,34 L${w},34`],
  O: [106, (w) => box(w, R)],
  // A / R: additions in the same style, for START (the reference has neither).
  A: [100, (w) => `M0,100 L0,${R} Q0,0 ${R},0 L${w - R},0 Q${w},0 ${w},${R} L${w},100 M0,56 L${w},56`],
  R: [100, (w) => `M0,100 L0,0 L${w - R},0 Q${w},0 ${w},${R} L${w},${54 - R} Q${w},54 ${w - R},54 L0,54 M${w * 0.5},54 L${w},100`],
};
const FACE_W: Face = {
  g: Object.fromEntries(Object.entries(GLYPHS_W).map(([k, [w, fn]]) => [k, { w, d: fn(w) }])),
  space: 44,
};
const FACES: Record<"c" | "h" | "r" | "w", Face> = { c: FACE_C, h: FACE_H, r: FACE_R, w: FACE_W };

interface VStyle {
  face?: "c" | "h" | "r" | "w";
  /** cap height in px */
  cap: number;
  /** stroke thickness (glyph units, 100 = cap) */
  s: number;
  /** letter spacing / spacing around a dot */
  ls?: number;
  dotLs?: number;
  /** horizontal stretch, slant (deg) */
  wx?: number;
  skew?: number;
  /** gradient fill stops, top → bottom */
  fill: string[];
  /** outline width + colour */
  o?: number;
  oc?: string;
  /** 3D drop edge depth + colour */
  depth?: number;
  dc?: string;
  /** soft glow behind the letters */
  glow?: { c: string; w: number; b?: number; a?: number };
  /** white shine on the upper half of each stroke */
  shine?: number;
}

/** Text styles matched to the reference. */
const VSTYLES = {
  linesLbl: { face: "c", cap: 18, s: 16, ls: 6, wx: 1.4, fill: ["#e6e4ec", "#d4d7db", "#c6d0d0", "#bbcad2", "#b0cad3", "#d4fbff", "#8ea8bc"], o: 2.5, oc: "#3a3d68" },
  linesVal: { face: "r", cap: 26, s: 17, ls: 4, wx: 1.25, fill: ["#f8ecee", "#fffcc8", "#fffcc7", "#fffcc7", "#fffad6", "#f9eded"] },
  // BET panel: bright cyan label and amount
  playLbl: {
    face: "c",
    cap: 18,
    s: 16,
    ls: 8,
    wx: 1.32,
    fill: ["#e6fdff", "#a8f6ff", "#6fecff", "#3fdcff", "#22c8f5", "#1aaee0"],
    depth: 1,
    dc: "#04122e",
    glow: { c: "#22d8ff", w: 1, b: 1.2, a: 0.35 },
  },
  playVal: {
    face: "r",
    cap: 27,
    s: 14,
    ls: 8,
    dotLs: 7,
    wx: 1.38,
    fill: ["#f0feff", "#b8f8ff", "#7cefff", "#45e0ff", "#25cdf8", "#1ab6e8"],
    glow: { c: "#22d8ff", w: 1, b: 1.2, a: 0.35 },
  },
  // WIN / BALANCE labels: cyan
  bigLbl: {
    face: "h",
    cap: 28,
    s: 21,
    ls: 4,
    wx: 1.42,
    fill: ["#f2feff", "#b6f8ff", "#7ff0ff", "#4ae4ff", "#22d2fa", "#14b8ec", "#109fd8"],
    o: 1.2,
    oc: "#031436",
    glow: { c: "#1fd0ff", w: 1, b: 1.4, a: 0.25 },
  },
  // AUTO key label: white
  autoLbl: { face: "c", cap: 18, s: 16, ls: 6, wx: 1.4, fill: ["#ffffff", "#f4f0ff", "#e4dcff"], o: 2.5, oc: "#2a0a6a" },
  money: {
    face: "r",
    cap: 38,
    s: 15,
    ls: 30,
    dotLs: 10,
    wx: 1.3,
    fill: ["#fffce0", "#fff79e", "#fffa6c", "#fff452", "#fff048", "#ffdc3a", "#f9c02e", "#ec951a", "#e48418", "#f58e1d", "#ff9e22", "#ffb51f", "#ffc830", "#ffd632", "#f7c86b", "#d1982d"],
    o: 1.2,
    oc: "#6a2c0c",
    depth: 1.5,
    dc: "#26062a",
    shine: 0.25,
  },
  // SPIN key: polished silver-chrome lettering on the orange-gold face (SPIN, STOP, START)
  spinLit: {
    face: "w",
    cap: 43,
    s: 37,
    ls: 9,
    skew: 7,
    wx: 1.03,
    fill: ["#ffffff", "#f4f6fa", "#d4dae4", "#9ea8b8", "#7b8698", "#c8d0dc", "#f2f5f9"],
    o: 4.5,
    oc: "#3a2208",
    depth: 4,
    dc: "#241200",
    glow: { c: "#fff3c4", w: 3, b: 3, a: 0.45 },
    shine: 0.35,
  },
  stop: {
    face: "w",
    cap: 43,
    s: 37,
    ls: 9,
    skew: 7,
    wx: 1.03,
    fill: ["#ffffff", "#f2f4f8", "#cfd6e0", "#9aa4b4", "#c4ccd8", "#eef1f6"],
    o: 5,
    oc: "#3a1606",
    depth: 4,
    dc: "#200a00",
    glow: { c: "#ffd27a", w: 5, b: 3.5, a: 0.6 },
  },
  holdLit: { face: "c", cap: 19, s: 18, ls: 5, wx: 1.45, fill: ["#ffffff", "#fff8ea", "#f4e8d4"], o: 3, oc: "#4a2604", depth: 2, dc: "#2a1400" },
} satisfies Record<string, VStyle>;

/**
 * Draws `text` as layered vector strokes. (x, y) is in the parent's px — y is the top of the
 * letters, x is their left / centre / right edge per `align` (same contract as the reference).
 */
function VText({
  text,
  st,
  x,
  y,
  align = "left",
  className = "",
}: {
  text: string;
  st: VStyle;
  x: number;
  y: number;
  align?: "left" | "center" | "right";
  className?: string;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const geo = useMemo(() => {
    const f = FACES[st.face ?? "c"];
    const s = st.s;
    const o = st.o ?? 0;
    const d = st.depth ?? 0;
    const gw = st.glow ? st.glow.w : 0;
    const chars = [...text];
    let cx = 0;
    const paths: { d: string; x: number }[] = [];
    chars.forEach((ch, i) => {
      if (ch === " ") {
        cx += f.space;
        return;
      }
      const g = f.g[ch.toUpperCase()];
      if (!g) return;
      if (i > 0 && chars[i - 1] !== " ") {
        cx += (ch === "." || chars[i - 1] === ".") && st.dotLs != null ? st.dotLs : st.ls ?? 0;
      }
      paths.push({ d: g.d, x: cx + s / 2 });
      cx += g.w + s;
    });
    const tw = cx;
    const tan = st.skew ? Math.tan((st.skew * Math.PI) / 180) : 0;
    const wx = st.wx ?? 1;
    const pad = s / 2 + o + gw + 3;
    const x0 = (-pad - tan * (100 + pad + d)) * wx;
    const x1 = (tw + pad + tan * pad) * wx;
    const y0 = -pad;
    const y1 = 100 + pad + d;
    const k = st.cap / (100 + s);
    const anchor = (align === "center" ? tw / 2 - tan * 50 : align === "right" ? tw - tan * 50 : -tan * 50) * wx;
    return {
      paths,
      s,
      o,
      d,
      gw,
      wx,
      x0,
      x1,
      y0,
      y1,
      k,
      left: x - (anchor - x0) * k,
      top: y - (-s / 2 - y0) * k,
    };
  }, [text, st, x, y, align]);

  const { paths, s, o, d, gw, wx, x0, x1, y0, y1, k, left, top } = geo;
  const ref = `#vp${id}`;
  const fill = st.fill;
  return (
    <svg
      className={`pointer-events-none absolute overflow-visible ${className}`}
      viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`}
      width={(x1 - x0) * k}
      height={(y1 - y0) * k}
      style={{ left, top }}
      aria-hidden
    >
      <defs>
        <linearGradient id={`vg${id}`} gradientUnits="userSpaceOnUse" x1="0" y1={-s / 2} x2="0" y2={100 + s / 2}>
          {fill.map((c, i) => (
            <stop key={i} offset={(i / (fill.length - 1)).toFixed(3)} stopColor={c} />
          ))}
        </linearGradient>
        {st.glow && (
          <filter id={`vf${id}`} x="-30%" y="-60%" width="160%" height="220%">
            <feGaussianBlur stdDeviation={st.glow.b ?? 5} />
          </filter>
        )}
        {st.shine && (
          <clipPath id={`vc${id}`}>
            <rect x={x0} y={-s} width={x1 - x0} height={s * 0.55} />
            <rect x={x0} y={50 - s / 2} width={x1 - x0} height={s * 0.4} />
          </clipPath>
        )}
        <g id={`vp${id}`} fill="none" strokeLinecap="square" strokeLinejoin="miter" strokeMiterlimit={3}>
          {paths.map((p, i) => (
            <path key={i} d={p.d} transform={`translate(${p.x},0)`} />
          ))}
        </g>
      </defs>
      <g transform={`scale(${wx},1)${st.skew ? ` skewX(${-st.skew})` : ""}`}>
        {st.glow && (
          <use href={ref} stroke={st.glow.c} strokeWidth={s + 2 * o + 2 * gw} filter={`url(#vf${id})`} opacity={st.glow.a ?? 0.9} />
        )}
        {d > 0 && <use href={ref} stroke={st.dc ?? st.oc ?? "#000"} strokeWidth={s + 2 * o} transform={`translate(0,${d})`} />}
        {o > 0 && <use href={ref} stroke={st.oc} strokeWidth={s + 2 * o} />}
        <use href={ref} stroke={`url(#vg${id})`} strokeWidth={s} />
        {st.shine && (
          <g clipPath={`url(#vc${id})`}>
            <use href={ref} stroke="#fff" strokeOpacity={st.shine} strokeWidth={s} />
          </g>
        )}
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Win count-up                                                       */
/* ------------------------------------------------------------------ */

/** Animates the WIN count up to `target` whenever it changes, from the value currently shown. */
function useCountUp(target: number, durationMs: number): [number, boolean] {
  const [value, setValue] = useState(target);
  const valueRef = useRef(target);
  const [counting, setCounting] = useState(false);
  const raf = useRef<number>();
  useEffect(() => {
    const set = (v: number) => {
      valueRef.current = v;
      setValue(v);
    };
    // count up from what's shown now (20 → 30 counts 20…30); a drop (new spin's reset to 0) snaps
    const from = valueRef.current;
    if (target <= from) {
      set(target);
      setCounting(false);
      return;
    }
    const start = performance.now();
    setCounting(true);
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / durationMs);
      set(Math.round((from + (target - from) * k) * 100) / 100);
      if (k < 1) raf.current = requestAnimationFrame(step);
      else setCounting(false);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return [value, counting];
}

/* ------------------------------------------------------------------ */
/*  Steel-framed key (`.sc-btn`)                                       */
/* ------------------------------------------------------------------ */

interface SteelKeyProps {
  ariaLabel: string;
  ariaPressed?: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
  disabled?: boolean;
  /** Idle pulse (LINES / SPIN between spins — not on − / +). */
  pulse?: boolean;
  frameClass?: string;
  faceClass: string;
  glossClass?: string;
  onClick?: () => void;
  buttonProps?: React.ButtonHTMLAttributes<HTMLButtonElement>;
  /** Content inside the face (icons). */
  children?: React.ReactNode;
  /** VText layers, positioned in the key's own px (the reference's `.vt-box`es). */
  overlay?: React.ReactNode;
  /** Deeper press: dips 4px (2px more than the default 2px), same 97% shrink and 80ms timing. */
  deepPress?: boolean;
}

function SteelKey({
  ariaLabel,
  ariaPressed,
  left,
  top,
  width,
  height,
  disabled,
  pulse,
  // polished gunmetal-chrome edge round every key
  frameClass = "p-[4px] bg-[linear-gradient(#f2f5fa,#a9b1bf_24%,#4b5262_52%,#c9cfd9_78%,#3e4452)]",
  faceClass,
  glossClass = "",
  onClick,
  buttonProps,
  children,
  overlay,
  deepPress = false,
}: SteelKeyProps) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      disabled={disabled}
      onClick={onClick}
      {...buttonProps}
      className={`absolute box-border cursor-pointer appearance-none rounded-[12px] border-0 shadow-[0_3px_0_#050c2a,0_5px_10px_#0009,inset_0_0_0_1px_#2a2f3a] outline-none [touch-action:manipulation] [-webkit-tap-highlight-color:transparent] transition-[transform,filter] ${
        deepPress
          ? "duration-[80ms] enabled:active:[transform:translateY(1px)_scale(.98)] enabled:active:[filter:brightness(1.08)_saturate(1.45)_contrast(1.15)]"
          : "duration-[80ms] enabled:active:[transform:translateY(2px)_scale(.98)] enabled:active:brightness-[1.2]"
      } disabled:cursor-default disabled:brightness-[.72] disabled:saturate-[.85] ${frameClass}`}
      style={{ left, top, width, height }}
    >
      <span
        className={`relative block h-full w-full overflow-hidden rounded-[9px] shadow-[inset_0_0_0_2px_#0006,inset_0_2px_1px_#fff6] ${faceClass}`}
      >
        {/* glossy top highlight (`.face::before`) */}
        <span
          className={`pointer-events-none absolute left-[6%] right-[6%] top-[4%] h-[30%] [border-radius:8px_8px_40%_40%/8px_8px_100%_100%] bg-[linear-gradient(#ffffff4d,#ffffff00)] ${glossClass}`}
        />
        {children}
        {/* idle pulse: a brightening layer whose opacity animates (GPU-composited) */}
        {pulse && !disabled && (
          <span className="pointer-events-none absolute inset-0 rounded-[9px] bg-white/15 mix-blend-screen animate-gc2-pulse" />
        )}
      </span>
      {overlay && <span className="pointer-events-none absolute left-0 top-0 h-0 w-0">{overlay}</span>}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  SPIN / STOP key (`.sc-spin`) — matched frame-by-frame to the reference */
/* ------------------------------------------------------------------ */

/* Frame: dark outer line → thin bronze rim → dark inner line → face (no gloss).
 * Two looks: lit SPIN (the default — the reference's hover/flash look, held steady) and STOP
 * (reels spinning). No hover effect and no idle flash. */
/* glossy orange-gold (SPIN) and a deeper amber while the reels spin (STOP) */
const SPIN_FACE_LIT =
  "bg-[linear-gradient(#fff1b8_0%,#ffd567_6%,#ffc13a_14%,#f9a91f_26%,#f29516_38%,#e98210_50%,#dc700b_62%,#c95e07_74%,#b04d05_86%,#c36410_94%,#dd8a22_100%)]";
const SPIN_FACE_STOP =
  "bg-[linear-gradient(105deg,#ffffff14,#ffffff00_45%),linear-gradient(#ffc76a_0%,#f6a531_8%,#e98a1c_20%,#d87012_34%,#c25c0b_48%,#a84b07_62%,#8f3d05_76%,#7a3204_88%,#8f420a_100%)]";

/** One stacked look of the SPIN key (face + lettering). Both looks stay mounted and crossfade by
 * opacity — swapping them in/out made SPIN ↔ STOP jump in one frame and rebuilt the glowing
 * lettering each time. (No `will-change` here: the bar sits inside the game's scaled stage, and a
 * promoted layer gets drawn at its unscaled size and stretched — blurry, especially on iPhone.) */
function SpinLayer({ face, shown, children }: { face: string; shown: boolean; children: React.ReactNode }) {
  return (
    <span
      className={`absolute inset-0 transition-opacity duration-[220ms] ease-out ${shown ? "opacity-100" : "opacity-0"}`}
      aria-hidden={!shown}
    >
      <span className={`absolute bottom-[7px] left-[7px] right-[7px] top-[7px] overflow-hidden ${SHAPE_SLANT_WIDE} ${face}`}>
        {/* polished bevel: a crisp light top edge, dark bottom edge, and a glossy upper band */}
        <span className="absolute inset-x-0 top-0 h-[46%] bg-[linear-gradient(#ffffff66,#ffffff1a_70%,#ffffff00)]" />
        <span className="absolute inset-x-0 top-0 h-[2px] bg-[#fffbe8]" />
        <span className="absolute inset-x-0 bottom-0 h-[4px] bg-[#00000050]" />
      </span>
      {children}
    </span>
  );
}

function SpinKey({
  left,
  top,
  stop,
  ending,
  pressed,
  dimmed,
  label,
  buttonProps,
}: {
  left: number;
  top: number;
  /** custom idle lettering in place of SPIN + HOLD FOR AUTOSPIN */
  label?: string;
  /** reels spinning → STOP look */
  stop: boolean;
  /** end-of-spin: STOP dips slightly while it crossfades back into SPIN */
  ending: boolean;
  pressed: boolean;
  /** a spin can't start right now (loading, bonus round, …) */
  dimmed: boolean;
  buttonProps: React.ButtonHTMLAttributes<HTMLButtonElement>;
}) {
  return (
    <button
      type="button"
      aria-label={stop ? "Stop" : label ?? "Spin"}
      {...buttonProps}
      className={`absolute box-border cursor-pointer appearance-none border-0 p-0 ${SHAPE_SLANT_WIDE} outline-none [touch-action:manipulation] [-webkit-tap-highlight-color:transparent] bg-[linear-gradient(#2a1a0a,#1e1206_60%,#140b04)] transition-[filter] duration-200 ease-out ${
        dimmed ? "brightness-[.72] saturate-[.85]" : ""
      }`}
      style={{ left, top, width: 316, height: 106 }}
    >
      {/* polished gold-silver rim with a dark inner line */}
      <span className={`absolute inset-[3px] ${SHAPE_SLANT_WIDE} bg-[linear-gradient(#fffaf0_0%,#f4dca4_14%,#d6a756_34%,#9a6a26_52%,#c99a4e_70%,#f6dfa8_88%,#b98a44_100%)]`}>
        <span className={`absolute inset-[3px] ${SHAPE_SLANT_WIDE} bg-[#3a1c04]`} />
      </span>
      <SpinLayer face={SPIN_FACE_LIT} shown={!stop}>
        {label ? (
          <VText text={label} st={VSTYLES.spinLit} x={159} y={31} align="center" />
        ) : (
          <>
            <VText text="SPIN" st={VSTYLES.spinLit} x={160} y={18} align="center" />
            <VText text="HOLD FOR AUTOSPIN" st={VSTYLES.holdLit} x={159} y={75} align="center" />
          </>
        )}
      </SpinLayer>
      <SpinLayer face={SPIN_FACE_STOP} shown={stop}>
        <VText text="STOP" st={VSTYLES.stop} x={159} y={31} align="center" />
      </SpinLayer>
      {/* press / end-of-spin darkening: a 20% black veil over the face (≈ brightness .8), faded by
          opacity — quick in on press, eased out on release, so it never snaps */}
      <span
        className={`pointer-events-none absolute bottom-[7px] left-[7px] right-[7px] top-[7px] ${SHAPE_SLANT_WIDE} bg-black transition-opacity ease-out ${
          pressed ? "opacity-20 duration-[90ms]" : ending ? "opacity-20 duration-100" : "opacity-0 duration-[220ms]"
        }`}
      />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Icons                                                              */
/* ------------------------------------------------------------------ */

/** Crisp cut-gem facets for the − / + keys (drawn over the face, under the symbol). The face's
 * clip-path (SHAPE_GEM) gives the outline; these are the stone's flat faces in light → dark tones
 * with fine bright edges, so it reads as a sharp cut jewel rather than a soft gradient. */
const GEM_TONES = {
  ruby: { hi: "#ffd6da", light: "#ff6a76", ml: "#ff3248", mid: "#dc0e28", md: "#a8001c", dark: "#6e0012" },
  emerald: { hi: "#dcffe4", light: "#66f287", ml: "#30e05c", mid: "#14b83e", md: "#0a8a2c", dark: "#055c1c" },
} as const;

function GemFacets({ tone }: { tone: keyof typeof GEM_TONES }) {
  const c = GEM_TONES[tone];
  const edge = { fill: "none", stroke: "#ffffff", strokeOpacity: 0.55, strokeWidth: 0.9, vectorEffect: "non-scaling-stroke" as const, strokeLinejoin: "round" as const };
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <polygon points="22,0 78,0 74,5 26,5" fill={c.hi} />
      <polygon points="26,5 74,5 84,27 50,35 16,27" fill={c.light} />
      <polygon points="22,0 26,5 16,27 0,28" fill={c.ml} />
      <polygon points="78,0 100,28 84,27 74,5" fill={c.mid} />
      <polygon points="0,28 16,27 50,35 30,100 14,100" fill={c.mid} />
      <polygon points="50,35 30,100 70,100" fill={c.md} />
      <polygon points="50,35 84,27 100,28 86,100 70,100" fill={c.dark} />
      {/* a bright glint on the table */}
      <polygon points="32,8 46,8 40,20 28,19" fill="#ffffff" opacity=".45" />
      <polyline points="26,5 74,5 84,27 50,35 16,27 26,5" {...edge} />
      <polyline points="16,27 0,28" {...edge} />
      <polyline points="84,27 100,28" {...edge} />
      <polyline points="50,35 30,100" {...edge} />
      <polyline points="50,35 70,100" {...edge} />
    </svg>
  );
}

/* − / +: glowing neon symbols on the gem keys (− pinkish-white on red, + an outlined green cross) */
const MinusIcon = () => (
  <svg viewBox="0 0 40 40" className="h-[40px] w-[40px] [filter:drop-shadow(0_0_3px_#ff4a5a)_drop-shadow(0_0_8px_#ff2a3a)]" aria-hidden>
    <rect x="6" y="17" width="28" height="6" rx="3" fill="#ffe2e6" />
  </svg>
);

const PlusIcon = () => (
  <svg viewBox="0 0 40 40" className="h-[42px] w-[42px] [filter:drop-shadow(0_0_3px_#4dff7a)_drop-shadow(0_0_8px_#22e050)]" aria-hidden>
    <path d="M16 6h8v10h10v8H24v10h-8V24H6v-8h10z" fill="none" stroke="#c8ffd2" strokeWidth="2.6" strokeLinejoin="round" />
  </svg>
);

function RocketIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 64 86" className="h-[62px] w-[46px] [filter:drop-shadow(0_2px_1px_#5a0003)]" aria-hidden>
      <defs>
        <linearGradient id="gc2Rocket" x1="0" x2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".55" stopColor="#fff6dc" />
          <stop offset="1" stopColor="#e3c98e" />
        </linearGradient>
      </defs>
      <path
        d="M25 66 Q32 86 39 66 Z"
        fill="#ffd34a"
        className={on ? "animate-gc2-flame" : ""}
        style={{ transformOrigin: "32px 66px", transformBox: "view-box" }}
      />
      <path d="M32 4 C46 16 48 36 44 58 L20 58 C16 36 18 16 32 4 Z" fill="url(#gc2Rocket)" stroke="#6a0a0a" strokeWidth="2" />
      <path
        d="M20 40 L8 56 L10 64 L21 58 Z M44 40 L56 56 L54 64 L43 58 Z"
        fill="url(#gc2Rocket)"
        stroke="#6a0a0a"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <rect x="25" y="58" width="14" height="8" rx="2" fill="#d8b46a" stroke="#6a0a0a" strokeWidth="2" />
      <circle cx="32" cy="30" r="6" fill="#c81418" stroke="#6a0a0a" strokeWidth="2" />
    </svg>
  );
}

/** Autoplay arrows for the AUTO key (used when the game has no turbo). */
const AutoIcon = () => (
  // glowing cyan arrows + play mark
  <svg viewBox="0 0 48 48" className="h-[42px] w-[42px] [filter:drop-shadow(0_0_3px_#3fe0ff)_drop-shadow(0_1px_1px_#0a1a5a)]" aria-hidden>
    <path d="M9 22 A15 15 0 0 1 36.5 13.5" fill="none" stroke="#7aefff" strokeWidth="4.5" strokeLinecap="round" />
    <path d="M30.5 8.5 L40.5 11.5 L35.5 20.5 Z" fill="#7aefff" />
    <path d="M39 26 A15 15 0 0 1 11.5 34.5" fill="none" stroke="#7aefff" strokeWidth="4.5" strokeLinecap="round" />
    <path d="M17.5 39.5 L7.5 36.5 L12.5 27.5 Z" fill="#7aefff" />
    <path d="M20 17.5 L31 24 L20 30.5 Z" fill="#e8fcff" />
  </svg>
);

const MenuIcon = () => (
  // neon pink bars
  <svg viewBox="0 0 48 48" className="h-[42px] w-[42px] [filter:drop-shadow(0_0_3px_#ff5cf0)_drop-shadow(0_0_8px_#e020d0)]" aria-hidden>
    <rect x="9" y="12" width="30" height="4.5" rx="2.25" fill="#ffd8fb" />
    <rect x="9" y="21.75" width="30" height="4.5" rx="2.25" fill="#ffd8fb" />
    <rect x="9" y="31.5" width="30" height="4.5" rx="2.25" fill="#ffd8fb" />
  </svg>
);

const SoundIcon = ({ muted }: { muted: boolean }) => (
  <svg viewBox="0 0 48 48" className="h-[30px] w-[30px] [filter:drop-shadow(0_2px_1px_#10063a)]" aria-hidden>
    <path d="M6 18 H15 L26 8 V40 L15 30 H6 Z" fill="#fff" stroke="#10063a" strokeWidth="2.5" strokeLinejoin="round" />
    {muted ? (
      <path d="M32 18 L44 30 M44 18 L32 30" stroke="#fff" strokeWidth="5" strokeLinecap="round" fill="none" />
    ) : (
      <>
        <path d="M31 17 Q36 24 31 31" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" />
        <path d="M36 11 Q45 24 36 37" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" />
      </>
    )}
  </svg>
);

/* ------------------------------------------------------------------ */
/*  Bar background (`.sc-bar`) and WIN / BALANCE frame (`.sc-center`) */
/* ------------------------------------------------------------------ */

/* Gunmetal rails top & bottom (with a thin cyan neon line), dark carbon-fibre body. */
const BAR_BACKGROUND = [
  "linear-gradient(to bottom,#07080b 0,#b8c0cc 2px,#6c7484 5px,#2c313b 8px,#22d8ff 9px,#07080b 11px,transparent 11px)",
  "linear-gradient(to top,#07080b 0,#b8c0cc 2px,#6c7484 4px,#2c313b 7px,#22d8ff 8px,#07080b 10px,transparent 10px)",
  "linear-gradient(to bottom,#000a 11px,#0000 32%,#0000 68%,#000a calc(100% - 10px))",
  "repeating-linear-gradient(45deg,#14161a 0 3px,#1d2026 3px 6px)",
  "repeating-linear-gradient(-45deg,#0000 0 3px,#ffffff08 3px 6px)",
  "#15181d",
].join(",");

/* Key shapes (clip-paths) — the same polygon on a key's metal frame and on its face inside it. */
/** ☰: octagon */
const SHAPE_OCT = "[clip-path:polygon(28%_0,72%_0,100%_24%,100%_76%,72%_100%,28%_100%,0_76%,0_24%)]";
/** − / +: a faceted gem, wide on top, narrowing to the bottom */
const SHAPE_GEM = "[clip-path:polygon(22%_0,78%_0,100%_28%,86%_100%,14%_100%,0_28%)]";
/** BET panel: a rectangle with cut corners */
const SHAPE_PANEL = "[clip-path:polygon(6%_0,94%_0,100%_17%,100%_83%,94%_100%,6%_100%,0_83%,0_17%)]";
/** AUTO / SPIN: a slanted parallelogram */
const SHAPE_SLANT = "[clip-path:polygon(15%_0,100%_0,85%_100%,0_100%)]";
const SHAPE_SLANT_WIDE = "[clip-path:polygon(7%_0,100%_0,93%_100%,0_100%)]";

/* ------------------------------------------------------------------ */
/*  Seg7 — glowing seven-segment digits (the BET readout)               */
/* ------------------------------------------------------------------ */

const SEG_ON: Record<string, string> = {
  "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc",
  "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abcdfg",
};

/** Digits drawn as lit segments (with faint unlit ones behind, like a real display). (x, y) in the
 * parent's px: y = top of the digits, x = left / centre / right edge per `align`. */
function Seg7({ text, x, y, cap, align = "right", color = "#5ff2ff" }: { text: string; x: number; y: number; cap: number; align?: "left" | "center" | "right"; color?: string }) {
  const H = cap;
  const W = cap * 0.54;
  const t = cap * 0.13;
  const gap = cap * 0.2;
  const dotW = t * 1.8;
  const hSeg = (x0: number, yc: number) => {
    const x1 = x0 + t * 0.75, x2 = x0 + W - t * 0.75, h = t / 2;
    return `${x1},${yc} ${x1 + h},${yc - h} ${x2 - h},${yc - h} ${x2},${yc} ${x2 - h},${yc + h} ${x1 + h},${yc + h}`;
  };
  const vSeg = (xc: number, y1: number, y2: number) => {
    const h = t / 2;
    return `${xc},${y1} ${xc + h},${y1 + h} ${xc + h},${y2 - h} ${xc},${y2} ${xc - h},${y2 - h} ${xc - h},${y1 + h}`;
  };
  const segs = (x0: number): Record<string, string> => ({
    a: hSeg(x0, t / 2),
    g: hSeg(x0, H / 2),
    d: hSeg(x0, H - t / 2),
    f: vSeg(x0 + t / 2, t * 0.75, H / 2 - t * 0.25),
    e: vSeg(x0 + t / 2, H / 2 + t * 0.25, H - t * 0.75),
    b: vSeg(x0 + W - t / 2, t * 0.75, H / 2 - t * 0.25),
    c: vSeg(x0 + W - t / 2, H / 2 + t * 0.25, H - t * 0.75),
  });
  const parts: React.ReactNode[] = [];
  let cx = t; // a little room for the slant
  [...text].forEach((ch, i) => {
    if (ch === ".") {
      parts.push(<rect key={i} x={cx} y={H - t} width={t} height={t} fill={color} />);
      cx += dotW;
      return;
    }
    const on = SEG_ON[ch];
    if (!on) return;
    const s = segs(cx);
    for (const k of "abcdefg") {
      parts.push(<polygon key={`${i}${k}`} points={s[k]} fill={color} opacity={on.includes(k) ? 1 : 0.08} />);
    }
    cx += W + gap;
  });
  const total = cx - gap + t;
  const left = align === "right" ? x - total : align === "center" ? x - total / 2 : x;
  return (
    <svg
      className="pointer-events-none absolute overflow-visible"
      width={total}
      height={H}
      viewBox={`0 0 ${total} ${H}`}
      style={{ left, top: y, filter: `drop-shadow(0 0 1.2px ${color}) drop-shadow(0 0 4px ${color}66)` }}
      aria-hidden
    >
      <g transform={`skewX(-8) translate(${H * 0.07},0)`}>{parts}</g>
    </svg>
  );
}

function CenterFrame() {
  // Angular frame: rose-gold shell with pointed sides, dark rim, a thin cyan neon line inside, deep
  // purple screen, gold divider between WIN and BALANCE. Drawn on a 468×156 box stretched to fit.
  const SHELL = "M10 0 H458 L468 14 L452 52 L463 78 L452 104 L468 142 L458 156 H10 L0 142 L16 104 L5 78 L16 52 L0 14 Z";
  const RIM = "M16 5 H452 L460 15 L445 52 L456 78 L445 104 L460 141 L452 151 H16 L8 141 L23 104 L12 78 L23 52 L8 15 Z";
  const NEON = "M20 8.5 H448 L455 16 L440.5 52 L451 78 L440.5 104 L455 140 L448 147.5 H20 L13 140 L27.5 104 L17 78 L27.5 52 L13 16 Z";
  const SCREEN = "M23 11 H445 L451 17 L437 52 L447 78 L437 104 L451 139 L445 145 H23 L17 139 L31 104 L21 78 L31 52 L17 17 Z";
  return (
    <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 468 156" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="gc2CpBg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3c1d6e" />
          <stop offset=".3" stopColor="#2a1356" />
          <stop offset=".6" stopColor="#1c0b40" />
          <stop offset="1" stopColor="#0e0526" />
        </linearGradient>
        <linearGradient id="gc2CpGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff0d8" />
          <stop offset=".22" stopColor="#f2c48a" />
          <stop offset=".45" stopColor="#b8763c" />
          <stop offset=".62" stopColor="#f6d49a" />
          <stop offset=".82" stopColor="#c08446" />
          <stop offset="1" stopColor="#ffe6c4" />
        </linearGradient>
        <linearGradient id="gc2CpLine" x1="0" x2="1">
          <stop offset="0" stopColor="#f2c48a" stopOpacity="0" />
          <stop offset=".12" stopColor="#ffd998" />
          <stop offset=".88" stopColor="#ffd998" />
          <stop offset="1" stopColor="#f2c48a" stopOpacity="0" />
        </linearGradient>
        <filter id="gc2CpGlow" x="-5%" y="-10%" width="110%" height="120%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
      </defs>
      <path d={SHELL} fill="url(#gc2CpGold)" />
      <path d={RIM} fill="#1a0a12" />
      <path d={SCREEN} fill="url(#gc2CpBg)" />
      {/* cyan neon line (glow + core) */}
      <path d={NEON} fill="none" stroke="#22d8ff" strokeWidth="2.6" opacity=".7" filter="url(#gc2CpGlow)" />
      <path d={NEON} fill="none" stroke="#9ff4ff" strokeWidth="1" />
      {/* soft top shine */}
      <path d="M30 12 H438 L434 34 H34 Z" fill="#ffffff" opacity=".06" />
      {/* gold divider between WIN and BALANCE */}
      <rect x="40" y="76" width="388" height="2.5" fill="url(#gc2CpLine)" />
      {/* gold accents at the top and bottom middle */}
      <path d="M176 0 H292 L284 7 H184 Z" fill="#ffe6c4" opacity=".9" />
      <path d="M176 156 H292 L284 149 H184 Z" fill="#ffe6c4" opacity=".75" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Main component                                                     */
/* ------------------------------------------------------------------ */

const fmt = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

export default function GameController2({
  credit,
  betAmount,
  onBetDecrease,
  onBetIncrease,
  betDecreaseDisabled,
  betIncreaseDisabled,
  linePlay,
  lines,
  onCycleLines,
  win,
  spinning,
  spinDisabled,
  onSpin,
  spinLabel,
  auto,
  onToggleAuto,
  autoDisabled,
  onQuickStop,
  allowQuickStop = true,
  turbo = false,
  onToggleTurbo,
  holdMs = 700,
  onInfo,
  helpIcon = "help",
  onToggleMute,
  spaceToSpin = true,
  className = "",
}: GameController2Props) {
  const soundSettings = useSoundSettings();
  const [soundOpen, setSoundOpen] = useState(false);
  /* ---------- scaling to container ---------- */
  const hostRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setScale((entry.contentRect.width || STAGE_W) / STAGE_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const busy = spinning || auto;
  // SPIN shows STOP only while the reels actually spin — between autospins it shows SPIN.
  // When a spin ends, STOP dims for ~0.1s before turning back into SPIN (as in the reference).
  const [spinEnding, setSpinEnding] = useState(false);
  const prevSpinning = useRef(spinning);
  useEffect(() => {
    const ended = prevSpinning.current && !spinning;
    prevSpinning.current = spinning;
    if (!ended) return;
    setSpinEnding(true);
    const t = window.setTimeout(() => setSpinEnding(false), 130);
    return () => window.clearTimeout(t);
  }, [spinning]);
  const stopMode = spinning || spinEnding;

  /* ---------- WIN count-up (+ BALANCE counting up from its old value, over the same time) ---------- */
  const countMs = turbo ? 600 : Math.min(2700, 750 + win * 90);
  // WIN shows the amount at once (no count-up, the pop still plays); only the balance counts.
  const [, counting] = useCountUp(win, countMs);
  const shownWin = win;
  const shownBalance = useBalanceCountUp(credit, countMs);

  /* ---------- SPIN gestures: tap / hold-for-autospin / tap-to-stop ---------- */
  const holdTimer = useRef<number>();
  const held = useRef(false);
  const down = useRef(false);
  const latest = useRef({ spinning, auto, spinDisabled, autoDisabled, allowQuickStop, onSpin, onToggleAuto, onQuickStop });
  latest.current = { spinning, auto, spinDisabled, autoDisabled, allowQuickStop, onSpin, onToggleAuto, onQuickStop };

  const cancelHold = () => window.clearTimeout(holdTimer.current);
  /** A tap on SPIN (pointer release or Space). */
  const tapSpin = () => {
    const l = latest.current;
    if (l.auto) l.onToggleAuto(); // stop autospin
    else if (l.spinning) {
      if (l.allowQuickStop) l.onQuickStop?.();
    } else if (!l.spinDisabled) l.onSpin();
  };
  // SPIN's pressed (darkened) look, tracked here because preventDefault (below) stops :active.
  const [spinPressed, setSpinPressed] = useState(false);
  const spinPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    setSpinPressed(true);
    down.current = true;
    held.current = false;
    const l = latest.current;
    if (l.spinning || l.auto || l.spinDisabled || l.autoDisabled) return; // STOP is handled on release
    holdTimer.current = window.setTimeout(() => {
      held.current = true;
      cancelHold();
      latest.current.onToggleAuto(); // start autospin
    }, holdMs);
  };
  const spinPointerUp = () => {
    setSpinPressed(false);
    if (!down.current) return;
    down.current = false;
    if (held.current) {
      held.current = false;
      return;
    }
    cancelHold();
    tapSpin();
  };
  const spinPointerLeave = () => {
    setSpinPressed(false);
    if (down.current && !held.current) cancelHold();
    down.current = false;
  };
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);

  // Space bar = tap SPIN (ignored while typing in a field).
  useEffect(() => {
    if (!spaceToSpin) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      // Space on a popup's control (e.g. the sound settings On/Off switch) presses that control, not SPIN.
      if (t?.closest('[role="dialog"]')) return;
      e.preventDefault();
      tapSpin();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaceToSpin]);

  // key faces (under the gunmetal-chrome edge) — each with its shape (see SHAPE_*)
  /** ☰ / Info / Sound / LINES: magenta, glowing from inside */
  const purpleFace = `bg-[radial-gradient(circle_at_50%_32%,#ff86f2,#d81ec8_45%,#8c0c84_78%,#4a0646)] flex flex-col items-center justify-center`;
  /** −: a faceted ruby (light catches the facets; brighter while pressed) */
  const minusFace = `${SHAPE_GEM} bg-[#c40c24] [button:enabled:active_&]:brightness-125 flex items-center justify-center`;
  /** +: a faceted emerald */
  const plusFace = `${SHAPE_GEM} bg-[#14a83a] [button:enabled:active_&]:brightness-125 flex items-center justify-center`;
  /** AUTO (off) / TURBO (off): glossy purple-blue, slanted */
  const redFace = `${SHAPE_SLANT} bg-[linear-gradient(#9a8cff,#6a46f4_35%,#4220c8_70%,#26107e)]`;
  /** AUTO / TURBO when on: bright gold, so "on" is obvious */
  const goldFace = `${SHAPE_SLANT} bg-[linear-gradient(#ffe27a,#ffb21a_45%,#d06a00)]`;
  /** the metal frames for the shaped keys */
  const KEY_EDGE = "p-[4px] bg-[linear-gradient(#f2f5fa,#a9b1bf_24%,#4b5262_52%,#c9cfd9_78%,#3e4452)]";
  const AUTO_EDGE = "p-[4px] bg-[linear-gradient(#e8ecff,#8a94d8_30%,#3a3e8a_58%,#b4bcf0_82%,#2e2f6a)]";
  const hasLines = lines !== undefined && !!onCycleLines;

  return (
    <div
      ref={hostRef}
      className={`relative w-full select-none overflow-hidden [touch-action:manipulation] ${className}`}
      style={{ height: STAGE_H * scale }}
    >
      <div className="absolute left-0 top-0 origin-top-left" style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }}>
        {/* bar body: gunmetal rails with a cyan neon line, carbon-fibre body, soft gloss */}
        <div className="absolute inset-0" style={{ background: BAR_BACKGROUND }} />
        <div className="pointer-events-none absolute left-0 right-0 top-[11px] h-[34px] bg-[linear-gradient(#ffffff0d,#ffffff00)]" />

        {/* LINES — or Info + Sound stacked in the same slot for games without lines */}
        {hasLines ? (
          <SteelKey
            ariaLabel="Lines"
            left={12}
            top={16}
            width={68}
            height={98}
            disabled={busy}
            pulse={!busy}
            faceClass={purpleFace}
            onClick={onCycleLines}
            overlay={
              <>
                <VText text="LINES" st={VSTYLES.linesLbl} x={33} y={26} align="center" />
                <VText text={String(lines)} st={VSTYLES.linesVal} x={33} y={56} align="center" />
              </>
            }
          />
        ) : (
          <>
            {helpIcon === "menu" ? (
              // Alone in the slot (no Sound key below it) → a full-height key like − / + (the slot
              // runs 16-118); with a Sound key it keeps the top half.
              <SteelKey
                ariaLabel="Menu"
                // an octagon key; alone in the slot it's a big octagon, above a Sound key a small one
                left={onToggleMute ? 12 : 8}
                top={onToggleMute ? 16 : 20}
                width={onToggleMute ? 68 : 78}
                height={onToggleMute ? 46 : 94}
                frameClass={`${KEY_EDGE} ${SHAPE_OCT}`}
                faceClass={`${purpleFace} ${SHAPE_OCT}`}
                onClick={onInfo}
              >
                <MenuIcon />
              </SteelKey>
            ) : (
              <SteelKey
                ariaLabel="Game info"
                left={12}
                top={16}
                width={68}
                height={46}
                faceClass={purpleFace}
                onClick={onInfo}
                overlay={<VText text="?" st={{ ...VSTYLES.linesVal, face: "c", o: 2.5, oc: "#3a3d68" }} x={33} y={10} align="center" />}
              />
            )}
            {onToggleMute && (
              <SteelKey
                ariaLabel="Sound settings"
                left={12}
                top={68}
                width={68}
                height={46}
                faceClass={purpleFace}
                onClick={() => setSoundOpen(true)}
              >
                <SoundIcon muted={isSilent(soundSettings)} />
              </SteelKey>
            )}
            {soundOpen && <SoundSettingsPopup onClose={() => setSoundOpen(false)} />}
          </>
        )}

        {/* − */}
        <SteelKey
          ariaLabel="Decrease bet"
          deepPress
          left={94}
          top={16}
          width={72}
          height={102}
          disabled={busy || betDecreaseDisabled}
          frameClass={`${KEY_EDGE} ${SHAPE_GEM}`}
          faceClass={minusFace}
          onClick={onBetDecrease}
        >
          <GemFacets tone="ruby" />
          <span className="relative">
            <MinusIcon />
          </span>
        </SteelKey>

        {/* LINE PLAY / TOTAL PLAY — or TOTAL BET for flat-bet games */}
        <div
          // dark teal glass panel with cut corners inside a glowing cyan edge; a cyan heartbeat line
          // under the label
          className={`absolute box-border p-[3px] [filter:drop-shadow(0_0_6px_#22d8ff90)] bg-[linear-gradient(#b8faff,#36d8ff_45%,#0f86c0)] ${SHAPE_PANEL}`}
          style={{ left: 172, top: 16, width: 224, height: 102 }}
        >
          <div
            className={`relative box-border h-full w-full shadow-[inset_0_0_16px_#22d8ff40] bg-[linear-gradient(#0f3040,#082230_50%,#04141e)] ${SHAPE_PANEL}`}
          >
            <svg className="absolute left-[8px] right-[8px] top-[36px] h-[24px] w-[calc(100%-16px)]" viewBox="0 0 200 24" preserveAspectRatio="none" aria-hidden>
              <polyline
                points="0,12 30,12 38,12 44,6 50,18 56,4 62,20 68,9 74,15 80,12 96,12 102,8 108,16 114,12 130,12 136,3 142,21 148,7 154,16 160,12 200,12"
                fill="none"
                stroke="#3fe8ff"
                strokeWidth="1.6"
                strokeLinejoin="round"
                style={{ filter: "drop-shadow(0 0 2px #3fe8ff)" }}
              />
            </svg>
          </div>
          {linePlay !== undefined ? (
            <>
              <VText text="LINE  PLAY:" st={VSTYLES.playLbl} x={23} y={19} />
              <VText text="TOTAL PLAY:" st={VSTYLES.playLbl} x={23} y={64} />
              <Seg7 text={fmt(linePlay)} x={196} y={14} cap={24} />
              <Seg7 text={fmt(betAmount)} x={196} y={62} cap={24} />
            </>
          ) : (
            <>
              {/* flat bet: label on the top row, the amount in glowing digital numbers below the line */}
              <VText text="BET:" st={VSTYLES.playLbl} x={23} y={14} />
              <Seg7 text={fmt(betAmount)} x={112} y={60} cap={30} align="center" />
            </>
          )}
        </div>

        {/* + */}
        <SteelKey
          ariaLabel="Increase bet"
          deepPress
          left={402}
          top={16}
          width={74}
          height={102}
          disabled={busy || betIncreaseDisabled}
          frameClass={`${KEY_EDGE} ${SHAPE_GEM}`}
          faceClass={plusFace}
          onClick={onBetIncrease}
        >
          <GemFacets tone="emerald" />
          <span className="relative">
            <PlusIcon />
          </span>
        </SteelKey>

        {/* WIN / BALANCE */}
        <div className="absolute" style={{ left: 486, top: 0, width: 468, height: STAGE_H }}>
          <CenterFrame />
          <VText text="WIN" st={VSTYLES.bigLbl} x={95} y={24} />
          <VText text="BALANCE" st={VSTYLES.bigLbl} x={64} y={83} />
          <VText
            text={fmt(shownWin)}
            st={{ ...VSTYLES.money, cap: 34 }}
            x={305}
            y={22}
            align="center"
            className={counting ? "origin-center animate-gc2-winpop" : ""}
          />
          <VText text={fmt(shownBalance)} st={VSTYLES.money} x={305} y={79} align="center" />
        </div>

        {/* TURBO (rocket) — or AUTO for games without a turbo mode */}
        {onToggleTurbo ? (
          <SteelKey
            ariaLabel="Turbo"
            ariaPressed={turbo}
            left={974}
            top={18}
            width={88}
            height={102}
            frameClass={`${AUTO_EDGE} ${SHAPE_SLANT}`}
            faceClass={`flex items-center justify-center ${turbo ? goldFace : redFace}`}
            onClick={onToggleTurbo}
          >
            <RocketIcon on={turbo} />
          </SteelKey>
        ) : (
          <SteelKey
            ariaLabel={auto ? "Stop autoplay" : "Autoplay"}
            ariaPressed={auto}
            left={974}
            top={18}
            width={88}
            height={102}
            disabled={autoDisabled}
            frameClass={`${AUTO_EDGE} ${SHAPE_SLANT}`}
            faceClass={`flex flex-col items-center pt-[10px] ${auto ? goldFace : redFace}`}
            onClick={onToggleAuto}
            overlay={<VText text="AUTO" st={VSTYLES.autoLbl} x={44} y={70} align="center" />}
          >
            <AutoIcon />
          </SteelKey>
        )}

        {/* SPIN / STOP — tap = spin, hold = autospin, tap while busy = stop */}
        <SpinKey
          left={1088}
          top={16}
          stop={stopMode}
          ending={spinEnding}
          pressed={spinPressed}
          dimmed={!busy && !!spinDisabled}
          label={spinLabel}
          buttonProps={{
            onPointerDown: spinPointerDown,
            onPointerUp: spinPointerUp,
            onPointerLeave: spinPointerLeave,
            onPointerCancel: spinPointerLeave,
            onContextMenu: (e) => e.preventDefault(),
          }}
        />
      </div>
    </div>
  );
}
