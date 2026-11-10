import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * Slot-machine card frame: a red oval "JACKPOT" sign with a ticking counter, attached to the top of
 * a glowing gold tube frame (closed, rounded corners), and the game's picture (`children`) filling
 * the frame. Used for the game cards on the home page.
 *
 * Drawn on a fixed 360×640 design stage and scaled to whatever box it is placed in (the card's own
 * size — not the screen). Only part of the stage has anything in it (see VISIBLE_*), so the frame
 * fits a 76:149 box and the empty margins around it are trimmed. The counter is decorative: it starts
 * at `start` and creeps up by a random 0–12 every 250ms, like a jackpot display. All frames on a page
 * share one timer. Fonts (Anton, Ultra) are self-hosted — see src/fonts.css.
 */

/** The part of the 360×640 design stage that has anything in it: x 28–332, y 20–616 ("JACKPOT"
 * text at the top … the tube's bottom edge). The frame fits a box of this size (76:149) and the empty
 * margins around it are trimmed, so the frame — and the picture — fill as much of the card as possible
 * and neighbouring cards sit close together. */
const VISIBLE_W = 304;
const VISIBLE_H = 596;
/** moves the stage so the visible area's centre (y 318) lands on the box's centre (320 - 318) */
const VISIBLE_SHIFT_Y = 2;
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

/** The border shows just its gold tube colours. Hovering the card (its link is a Tailwind `group`)
 * turns it simply green with a thin white centre line — static, no glow or pulse (both layers sit on
 * the tube, thinner than it, so nothing spills off the border). */
const GLOW_CSS = `
.sf-glow-pulse, .sf-glow-core { opacity: 0; transition: opacity .2s ease; }
.group:hover .sf-glow-pulse, .group:hover .sf-glow-core { opacity: 1; }`;

/** gold tube layers, outermost first — half the original thickness (24/19/13/6) */
const tube = [
  ["#6a3400", 12],
  ["#c87800", 9.5],
  ["#ffbf1a", 6.5],
  ["#ffe27a", 3],
] as const;
/** the jackpot sign's rim: the same gold layers as the card border (`tube`), thinner — static, no glow */
const rim = [
  ["#6a3400", 7],
  ["#c87800", 5.5],
  ["#ffbf1a", 3.8],
  ["#ffe27a", 1.8],
] as const;

export function SlotFrame({
  start = 46130.2,
  children,
  className = "",
}: {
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
    if (t > 0) setJackpot((v) => v + Math.random() * 12);
  }, [t]);

  // scale the 360×640 stage to the box the frame sits in
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const fit = () => setScale(Math.min(el.clientWidth / VISIBLE_W, el.clientHeight / VISIBLE_H));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={boxRef} className={`relative min-w-0 overflow-hidden ${className}`}>
      {/* absolutely positioned, so the 360×640 design stage never sizes the box — the box sizes it */}
      <div
        className="absolute left-1/2 top-1/2 h-[640px] w-[360px]"
        style={{
          transform: `translate(-50%, -50%) scale(${scale}) translateY(${VISIBLE_SHIFT_Y}px)`,
          visibility: scale ? "visible" : "hidden",
        }}
      >
        {/* the picture fills the frame right up to the tube's centre line (corners following the arch
            on top and the rounded bottom); the tube is drawn OVER its edges, so no gap shows */}
        <div className="absolute left-[35px] top-[162px] h-[444px] w-[290px] overflow-hidden rounded-b-[22px] rounded-t-[26px]">
          {children}
        </div>
        <svg viewBox="0 0 360 640" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          <style>{GLOW_CSS}</style>
          <defs>
            <radialGradient id={id("red")} cy=".35">
              <stop offset="0" stopColor="#ff5a4a" />
              <stop offset=".6" stopColor="#d8101e" />
              <stop offset="1" stopColor="#7a0010" />
            </radialGradient>
            {/* closed tube: the arch on top, sides down, rounded corners and a bottom edge */}
            <path id={id("f")} d="M35,188Q35,162 61,162H299Q325,162 325,188V584Q325,606 303,606H57Q35,606 35,584Z" fill="none" pathLength={1000} />
            <ellipse id={id("o")} cx="180" cy="102" rx="112" ry="40" />
            {/* the bridge's gold, shaded across like a rounded bar */}
            <linearGradient id={id("bridge")} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#8a5208" />
              <stop offset=".3" stopColor="#ffe27a" />
              <stop offset=".55" stopColor="#ffbf1a" />
              <stop offset="1" stopColor="#8a5208" />
            </linearGradient>
          </defs>

          {/* small gold bridge joining the sign to the card across the gap between them — drawn first, so
              the sign's rim overlaps its top and the card's border its bottom */}
          <rect x="163" y="136" width="34" height="24" rx="3" fill="#6a3400" />
          <rect x="166" y="136" width="28" height="24" fill={`url(#${id("bridge")})`} />
          <rect x="171" y="138" width="3" height="20" rx="1.5" fill="#fff6c8" opacity=".55" />

          {/* jackpot sign — a small gap above the card (bottom rim at y ~146, the border's top edge at 156),
              joined by the bridge; drawn BEHIND the card's gold border */}
          <use href={`#${id("o")}`} fill={`url(#${id("red")})`} />
          <g fill="none">
            {rim.map(([c, w]) => (
              <use key={c} href={`#${id("o")}`} stroke={c} strokeWidth={w} />
            ))}
          </g>
          <ellipse cx="180" cy="84" rx="80" ry="12" fill="#fff" opacity=".18" />

          {/* gold tube frame */}
          <g fill="none" strokeLinejoin="round">
            {tube.map(([c, w]) => (
              <use key={c} href={`#${id("f")}`} stroke={c} strokeWidth={w} />
            ))}
            <use href={`#${id("f")}`} stroke="#fffbe0" strokeWidth={1} transform="translate(-1,-1)" />
            {/* hover colours ON the tube only: both layers are thinner than the tube (12), so they never
                spill inside onto the picture or outside the frame */}
            {/* hover only — green border */}
            <use href={`#${id("f")}`} className="sf-glow-pulse" stroke="#16a34a" strokeWidth={11} />
            {/* hover only — thin white centre line */}
            <use href={`#${id("f")}`} className="sf-glow-core" stroke="#ffffff" strokeWidth={2} />
          </g>

        </svg>

        <div
          className="absolute top-[26px] w-full text-center font-['Anton',Impact,sans-serif] text-[42px] font-normal leading-none tracking-[0px] text-[#ffe02a]
          [-webkit-text-stroke:0.5px_#a85a00] [transform:perspective(300px)_rotateX(18deg)]
          [text-shadow:0_1px_#e08a00,0_2px_#b06000,0_3px_#703400,0_5px_6px_#0008]"
        >
          JACKPOT
        </div>
        <div
          className="absolute top-[84px] w-full text-center font-['Ultra',Georgia,serif] text-[27px] font-normal leading-[1.15] text-[#ffe83a]
          [text-shadow:0_1px_#a04a00,0_2px_#6a2000,0_0_8px_#ff9a0066]"
        >
          {jackpot.toFixed(1)}
        </div>
      </div>
    </div>
  );
}
