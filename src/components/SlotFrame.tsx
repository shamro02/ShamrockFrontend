import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * Slot-machine card frame: a jackpot badge (a red plaque with cut corners in a raised gold frame,
 * "JACKPOT" and a ticking counter inside) just above a gold tube frame (closed, rounded corners), and
 * the game's picture (`children`) filling the frame. Used for the game cards on the home page.
 *
 * Drawn on a fixed 360×640 design stage and scaled to whatever box it is placed in (the card's own
 * size — not the screen). Only part of the stage has anything in it (see VISIBLE_*), so the frame
 * fits a 76:149 box and the empty margins around it are trimmed. The counter is decorative: it starts
 * at `start` and creeps up by a random 0–12 every 250ms, like a jackpot display. All frames on a page
 * share one timer. Font (Lilita One) is self-hosted — see src/fonts.css.
 */

/** The part of the 360×640 design stage that has anything in it: x 28–332, y 20–616 ("JACKPOT"
 * text at the top … the tube's bottom edge). The frame fits a box of this size (76:149) and the empty
 * margins around it are trimmed, so the frame — and the picture — fill as much of the card as possible
 * and neighbouring cards sit close together. */
const VISIBLE_W = 304;
const VISIBLE_H = 596;
/** moves the stage so the visible area's centre (y 318) lands on the box's centre (320 - 318) */
const VISIBLE_SHIFT_Y = 2;
/** Without the jackpot sign only the gold tube is left: x 30–330, y 157–611 (its outer edge, +1),
 * so the frame fits a 300:454 box (150:227) with no empty space above it. Centre y 384 → shift -64. */
const TUBE_ONLY_W = 300;
const TUBE_ONLY_H = 454;
const TUBE_ONLY_SHIFT_Y = -64;
const TICK_MS = 250;

/* ---------- one 250ms timer shared by every frame on the page ---------- */
let tick = 0;
let timer: number | undefined;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (timer === undefined) {
    timer = window.setInterval(() => {
      tick += 1;
      listeners.forEach((l) => l());
    }, TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}
const useTick = () => useSyncExternalStore(subscribe, () => tick);


/** The gold border, outermost layer first — used for BOTH the card frame and the jackpot sign's rim,
 * so the two always match (plus the same thin cream shine line, `SHINE`). Total thickness 8 (was 12
 * on the card / 7 on the sign). */
// (crisper: a darker outer edge and a narrower, brighter centre line give the layers more contrast
// against each other, so the frame's edges read sharp)
// Pure, slightly dark gold: solid gold tones with only a soft gold (not cream / pale-yellow) centre line.
const tube = [
  ["#2b1a00", 8],
  ["#8f6a0a", 6.4],
  ["#c9a227", 4.4],
  ["#e2c160", 1.6],
] as const;
/** the thin highlight drawn on top of the gold layers, nudged up-left (a soft gold, so the frame reads
 * as solid dark gold rather than shiny yellow) */
const SHINE = { color: "#ecd27f", width: 0.8 } as const;

/* ---------- the jackpot badge: a wide red plaque with cut corners in a raised gold frame ---------- */
/** the badge's outline on the 360×640 stage: x 42–318, y 50–152 (its bottom just above the card's
 * border at y 158), corners cut by 24 */
const BADGE = { l: 42, t: 50, r: 318, b: 152, cut: 24 };
/** an octagon (a rectangle with its four corners cut off at 45°) */
function cutCornerPath(l: number, t: number, r: number, b: number, c: number): string {
  return `M${l + c},${t}H${r - c}L${r},${t + c}V${b - c}L${r - c},${b}H${l + c}L${l},${b - c}V${t + c}Z`;
}
/** the badge's border runs along this outline — the very same gold border as the card (`tube` +
 * `SHINE`, same thickness), centred on it like the card's */
const BADGE_PATH = cutCornerPath(BADGE.l, BADGE.t, BADGE.r, BADGE.b, BADGE.cut);

export function SlotFrame({
  start = 46130.2,
  showJackpot = true,
  children,
  className = "",
}: {
  /** false: no jackpot sign — the frame is trimmed to the gold tube alone (a 150:227 box) */
  showJackpot?: boolean;
  /** the counter's starting amount */
  start?: number;
  /** what shows in the frame — e.g. the game's picture */
  children?: ReactNode;
  className?: string;
}) {
  const [jackpot, setJackpot] = useState(start);
  const [scale, setScale] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  // unique SVG ids per frame, so several frames on one page don't clash (useId's ":" removed)
  const uid = useId().replace(/:/g, "");
  const id = (name: string) => `sf-${uid}-${name}`;

  // counter creeps up on the shared tick
  const t = useTick();
  useEffect(() => {
    if (t > 0 && showJackpot) setJackpot((v) => v + Math.random() * 12);
  }, [t, showJackpot]);

  // scale the 360×640 stage to the box the frame sits in
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const w = showJackpot ? VISIBLE_W : TUBE_ONLY_W;
    const h = showJackpot ? VISIBLE_H : TUBE_ONLY_H;
    const fit = () => setScale(Math.min(el.clientWidth / w, el.clientHeight / h));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showJackpot]);
  const shiftY = showJackpot ? VISIBLE_SHIFT_Y : TUBE_ONLY_SHIFT_Y;

  return (
    <div ref={boxRef} className={`relative min-w-0 overflow-hidden ${className}`}>
      {/* absolutely positioned, so the 360×640 design stage never sizes the box — the box sizes it */}
      <div
        className="absolute left-1/2 top-1/2 h-[640px] w-[360px]"
        style={{
          transform: `translate(-50%, -50%) scale(${scale}) translateY(${shiftY}px)`,
          visibility: scale ? "visible" : "hidden",
        }}
      >
        {/* the picture fills the frame right up to the tube's centre line (corners following the arch
            on top and the rounded bottom); the tube is drawn OVER its edges, so no gap shows */}
        <div className="absolute left-[35px] top-[162px] h-[444px] w-[290px] overflow-hidden rounded-b-[22px] rounded-t-[26px]">
          {children}
        </div>
        <svg viewBox="0 0 360 640" shapeRendering="geometricPrecision" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          <defs>
            {/* closed tube: the arch on top, sides down, rounded corners and a bottom edge */}
            <path id={id("f")} d="M35,188Q35,162 61,162H299Q325,162 325,188V584Q325,606 303,606H57Q35,606 35,584Z" fill="none" pathLength={1000} />
            {/* pure dark gold: an even, solid gold with only gentle tone changes along the tube */}
            <linearGradient id={id("gold")} x1="35" y1="162" x2="325" y2="606" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#D4AF37" />
              <stop offset=".3" stopColor="#C9A227" />
              <stop offset=".55" stopColor="#B8860B" />
              <stop offset=".8" stopColor="#C9A227" />
              <stop offset="1" stopColor="#A67C00" />
            </linearGradient>
            <linearGradient id={id("goldDeep")} x1="35" y1="162" x2="325" y2="606" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#9A7209" />
              <stop offset=".5" stopColor="#7A5600" />
              <stop offset="1" stopColor="#8F6A0A" />
            </linearGradient>

            {/* ---- jackpot badge ---- */}
            <path id={id("b")} d={BADGE_PATH} />
            <clipPath id={id("bclip")}>
              <path d={BADGE_PATH} />
            </clipPath>
            {/* the red panel: lighter through the middle, deep at the bottom */}
            <linearGradient id={id("bred")} x1="0" y1={BADGE.t} x2="0" y2={BADGE.b} gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#9c0f1c" />
              <stop offset=".35" stopColor="#c51b2c" />
              <stop offset=".62" stopColor="#ad1222" />
              <stop offset="1" stopColor="#5e0510" />
            </linearGradient>
            {/* a soft brighter glow in the middle (stretched wide with the badge) */}
            <radialGradient id={id("bglow")} cx=".5" cy=".48" r=".55">
              <stop offset="0" stopColor="#ff4a4a" stopOpacity=".55" />
              <stop offset="1" stopColor="#ff4a4a" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* jackpot badge — a red plaque with cut corners, sitting just above the card (its border's
              bottom edge at y 156, the card border's top edge at 158) */}
          {showJackpot && (
          <g>
            {/* soft drop shadow under the badge */}
            <use href={`#${id("b")}`} fill="#000" opacity=".4" stroke="#000" strokeWidth={8} strokeLinejoin="round" transform="translate(0,4)" />
            {/* red panel */}
            <use href={`#${id("b")}`} fill={`url(#${id("bred")})`} />
            <g clipPath={`url(#${id("bclip")})`}>
              <rect x={BADGE.l} y={BADGE.t} width={BADGE.r - BADGE.l} height={BADGE.b - BADGE.t} fill={`url(#${id("bglow")})`} />
              {/* inner shadow along the border's inside edge */}
              <use href={`#${id("b")}`} fill="none" stroke="#000" strokeOpacity=".4" strokeWidth={22} strokeLinejoin="round" />
              {/* faint gloss across the top half */}
              <rect x={BADGE.l} y={BADGE.t} width={BADGE.r - BADGE.l} height="34" fill="#fff" opacity=".07" />
            </g>
            {/* its border: the very same gold border as the card below (same layers, same thickness, same shine line) */}
            <g fill="none" strokeLinejoin="round">
              {tube.map(([c, w]) => (
                <use key={c} href={`#${id("b")}`} stroke={c} strokeWidth={w} />
              ))}
              <use href={`#${id("b")}`} stroke={SHINE.color} strokeWidth={SHINE.width} transform="translate(-1,-1)" />
            </g>
          </g>
          )}

          {/* gold tube frame */}
          <g fill="none" strokeLinejoin="round">
            {/* a soft golden inner highlight just inside the tube (the wider stroke shows past its inner edge) */}
            {/* (a tight band just inside the tube — a wide faint one blurred the inner edge) */}
            <use href={`#${id("f")}`} stroke="#D4AF37" strokeOpacity=".45" strokeWidth={9.2} />
            {/* the same layers as before, with the two middle ones in metallic gradients */}
            {tube.map(([c, w], i) => (
              <use key={c} href={`#${id("f")}`} stroke={i === 1 ? `url(#${id("goldDeep")})` : i === 2 ? `url(#${id("gold")})` : c} strokeWidth={w} />
            ))}
            <use href={`#${id("f")}`} stroke={SHINE.color} strokeWidth={SHINE.width} transform="translate(-1,-1)" />
            {/* (the green hover border + white centre line were removed — the frame stays gold on hover) */}
          </g>

        </svg>

        {/* "JACKPOT" and the counter, inside the badge: light gold title, big gold numbers */}
        {showJackpot && (
        <>
        <div
          className="absolute top-[63px] w-full text-center font-['Lilita_One',Impact,sans-serif] text-[25px] font-normal leading-none tracking-[0.5px] text-[#ffe7a3]
          [-webkit-text-stroke:0.6px_#5a1a00] [text-shadow:0_1.5px_0_#5a0a06,0_2px_3px_#0009]"
        >
          JACKPOT
        </div>
        <div
          className="absolute top-[89px] w-full text-center font-['Lilita_One',Impact,sans-serif] text-[42px] font-normal leading-none tracking-[0.5px]
          text-[#ffd84a] [-webkit-text-stroke:1px_#6a2600]
          [text-shadow:0_1px_0_#ffef9a,0_2.5px_0_#7a2a00,0_3px_0_#4a0d00,0_4px_6px_#000a]"
        >
          {jackpot.toFixed(1)}
        </div>
        </>
        )}
      </div>
    </div>
  );
}
