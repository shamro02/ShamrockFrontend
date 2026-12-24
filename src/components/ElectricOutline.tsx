import { type CSSProperties, useId } from "react";

/**
 * An electric line that follows a picture's own outline (its transparent edges), not a box: used
 * around the logo on the home page's login screen (components/LoginModal `screen`).
 *
 * How: a copy of the picture on top, drawn through an SVG filter that keeps only a thin ring just
 * outside the picture's shape, shakes it with moving noise (the lightning look), colours it and
 * gives it a glow. The picture itself is shown untouched underneath.
 */
interface Props {
  src: string;
  alt: string;
  /** the wrapper (size, animation classes…) */
  className?: string;
  /** the picture shown underneath (its own size / shadow classes) */
  imgClassName?: string;
  color?: string;
  /** 1 = normal */
  speed?: number;
  /** off: just the picture */
  active?: boolean;
  /** seconds before the line starts drawing itself in */
  delay?: number;
  /** seconds the line takes to go once round (from the top, clockwise, back to the top) */
  drawIn?: number;
}

export function ElectricOutline({ src, alt, className = "", imgClassName = "", color = "#7df9ff", speed = 1, active = true, delay = 2, drawIn = 2.5 }: Props) {
  const id = `electric-outline-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const s = Math.max(0.1, speed);
  return (
    <div className={`relative ${className}`.trim()}>
      <img src={src} alt={alt} draggable={false} className={imgClassName} />
      {active && (
        <>
          {/* 40px bigger on every side than the picture, so the glow isn't cut off; it draws the line in
              from the top, clockwise, after `delay` (index.css .electric-outline-sweep) */}
          <div
            className="electric-outline-sweep pointer-events-none absolute -inset-10"
            style={{ "--eo-delay": `${delay}s`, "--eo-draw": `${drawIn}s` } as CSSProperties}
          >
            <img
              src={src}
              alt=""
              aria-hidden
              draggable={false}
              className="absolute left-10 top-10 h-[calc(100%-80px)] w-[calc(100%-80px)] select-none object-contain"
              style={{ filter: `url(#${id})` }}
            />
          </div>
          <svg width="0" height="0" className="absolute" aria-hidden focusable="false">
            <defs>
              <filter id={id} x="-15%" y="-30%" width="130%" height="160%" colorInterpolationFilters="sRGB">
                {/* a thin ring just outside the picture's shape */}
                <feMorphology in="SourceAlpha" operator="dilate" radius="7" result="outer" />
                <feMorphology in="SourceAlpha" operator="dilate" radius="3" result="inner" />
                <feComposite in="outer" in2="inner" operator="out" result="ring" />
                {/* moving noise: the line wavers smoothly and jumps a little, like electricity */}
                <feTurbulence type="turbulence" baseFrequency="0.03" numOctaves="2" seed="1" result="noise">
                  <animate attributeName="baseFrequency" values="0.025;0.04;0.03;0.025" dur={`${3 / s}s`} repeatCount="indefinite" />
                  <animate attributeName="seed" values="1;2;3;4;5;6;7;8;9;10" dur={`${1 / s}s`} calcMode="discrete" repeatCount="indefinite" />
                </feTurbulence>
                <feDisplacementMap in="ring" in2="noise" scale="13" xChannelSelector="R" yChannelSelector="G" result="bolt" />
                {/* colour, a bright core and the glow */}
                <feFlood floodColor={color} result="tint" />
                <feComposite in="tint" in2="bolt" operator="in" result="line" />
                <feFlood floodColor="#ffffff" floodOpacity="0.7" result="white" />
                <feComposite in="white" in2="bolt" operator="in" result="core" />
                <feGaussianBlur in="line" stdDeviation="8" result="glow" />
                <feGaussianBlur in="line" stdDeviation="2.5" result="soft" />
                <feMerge>
                  <feMergeNode in="glow" />
                  <feMergeNode in="glow" />
                  <feMergeNode in="soft" />
                  <feMergeNode in="line" />
                  <feMergeNode in="core" />
                </feMerge>
              </filter>
            </defs>
          </svg>
        </>
      )}
    </div>
  );
}
