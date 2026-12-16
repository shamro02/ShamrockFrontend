import { useEffect, useId, useRef } from "react";

/**
 * The login / logout spinner: a long arc turning one way while five short dashes orbit the other way,
 * merging like liquid, in a fixed blue → yellow diagonal gradient. See-through around it.
 * 110px across with a 7px line (CIRCLE_PX, LINE_PX); smaller on very small screens.
 */
const R = 80;
const C = 2 * Math.PI * R; // circumference
const DEG = C / 360; // path length per degree

/** On screen: the circle is 110px across (outer edge) and its line 7px thick. The drawing is 240 units
 * wide with the line's middle at R, so this is how big it's shown, and the line in its units. */
const CIRCLE_PX = 110;
const LINE_PX = 7;
const SCALE = (CIRCLE_PX - LINE_PX) / (2 * R);
const SIZE_PX = 240 * SCALE;
const LINE = LINE_PX / SCALE;
/** the round ends add this much to a stroke's length */
const CAPS = LINE;
const ARC_LEN = 195 * DEG - CAPS; // 195° visible incl. round caps
const DASH_LEN = 37 * DEG - CAPS; // 37° visible incl. round caps
const DASH_STEP = 72 * DEG; // 5 dashes around the ring

const ARC_SPEED = -36; // degrees per second, counter-clockwise
const DASH_SPEED = 117; // clockwise
const ARC_START = 335; // degrees (0 = 3 o'clock, clockwise)
const DASH_START = 216;

// a negative dash offset moves the stroke clockwise
const arcOffset = (t: number) => (-((ARC_START + ARC_SPEED * t) % 360) * DEG).toFixed(3);
const dashOffset = (t: number) => (-((DASH_START + DASH_SPEED * t) % 72) * DEG).toFixed(3);

export function GooeySpinner({ label = "Loading" }: { label?: string }) {
  const arc = useRef<SVGCircleElement>(null);
  const dashes = useRef<SVGCircleElement>(null);
  // ids of its own (two may be on the page for a moment while one fades out)
  const id = useId().replace(/:/g, "");

  useEffect(() => {
    const t0 = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      const t = Math.max(0, now - t0) / 1000;
      arc.current?.setAttribute("stroke-dashoffset", arcOffset(t));
      dashes.current?.setAttribute("stroke-dashoffset", dashOffset(t));
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div role="status" aria-label={label} style={{ width: `min(${SIZE_PX}px, 40vmin)`, height: `min(${SIZE_PX}px, 40vmin)` }}>
      <svg viewBox="0 0 240 240" className="block h-full w-full overflow-visible" aria-hidden>
        <defs>
          {/* fixed diagonal gradient: blue (top-left) → yellow (bottom-right) */}
          <linearGradient id={`${id}-grad`} gradientUnits="userSpaceOnUse" x1="45" y1="45" x2="195" y2="195">
            <stop offset="0" stopColor="#1A5CFF" />
            <stop offset="0.2" stopColor="#20B8D0" />
            <stop offset="0.45" stopColor="#FFC800" />
            <stop offset="1" stopColor="#FFC800" />
          </linearGradient>
          {/* gooey: blur (in step with the line, or a thin line would vanish) + alpha threshold */}
          <filter id={`${id}-goo`} x="-20%" y="-20%" width="140%" height="140%" colorInterpolationFilters="sRGB">
            <feGaussianBlur in="SourceGraphic" stdDeviation={LINE * 0.21} result="blur" />
            <feColorMatrix in="blur" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -8" />
          </filter>
          {/* the shapes are a mask, so the gradient stays still while they turn */}
          <mask id={`${id}-shape`} maskUnits="userSpaceOnUse" x="0" y="0" width="240" height="240">
            <g filter={`url(#${id}-goo)`} fill="none" stroke="#fff" strokeWidth={LINE} strokeLinecap="round">
              <circle ref={arc} cx="120" cy="120" r={R} strokeDasharray={`${ARC_LEN} ${C - ARC_LEN}`} strokeDashoffset={arcOffset(0)} />
              <circle ref={dashes} cx="120" cy="120" r={R} strokeDasharray={`${DASH_LEN} ${DASH_STEP - DASH_LEN}`} strokeDashoffset={dashOffset(0)} />
            </g>
          </mask>
        </defs>
        <rect width="240" height="240" fill={`url(#${id}-grad)`} mask={`url(#${id}-shape)`} />
      </svg>
    </div>
  );
}
