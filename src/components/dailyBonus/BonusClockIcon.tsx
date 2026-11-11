/**
 * The daily bonus icon as a clock: black & white, with the part of the 24h wait that has passed
 * filled back in with colour like a clock hand sweeping round (from 12 o'clock, clockwise). At
 * progress 1 (bonus ready) it's fully coloured. A thin ring around it shows the same progress.
 */
export function BonusClockIcon({ src, progress, className = "" }: { src: string; progress: number; className?: string }) {
  const deg = Math.round(Math.min(Math.max(progress, 0), 1) * 360);
  const ready = deg >= 360;
  const mask = `conic-gradient(#000 0deg ${deg}deg, transparent ${deg}deg 360deg)`;

  return (
    <span className={`relative inline-block ${className}`}>
      {/* black & white base */}
      <img
        src={src}
        alt=""
        className="absolute inset-0 h-full w-full object-contain"
        style={{ filter: ready ? undefined : "grayscale(1) brightness(0.75)" }}
      />
      {/* the colour that has come back so far */}
      {!ready && deg > 0 && (
        <img
          src={src}
          alt=""
          className="absolute inset-0 h-full w-full object-contain"
          style={{ WebkitMaskImage: mask, maskImage: mask }}
        />
      )}
      {/* progress ring + clock hand while waiting */}
      {!ready && (
        <svg viewBox="0 0 40 40" className="pointer-events-none absolute -inset-[12%] h-[124%] w-[124%]" aria-hidden>
          <circle cx="20" cy="20" r="18" fill="none" stroke="rgba(148,163,184,0.35)" strokeWidth="2" />
          <circle
            cx="20"
            cy="20"
            r="18"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="2.4"
            strokeLinecap="round"
            pathLength={360}
            strokeDasharray={`${deg} 360`}
            transform="rotate(-90 20 20)"
            style={{ filter: "drop-shadow(0 0 2px rgba(251,191,36,0.9))" }}
          />
          <line
            x1="20"
            y1="20"
            x2="20"
            y2="5"
            stroke="#fde68a"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeOpacity="0.85"
            transform={`rotate(${deg} 20 20)`}
          />
          <circle cx="20" cy="20" r="1.6" fill="#fde68a" />
        </svg>
      )}
    </span>
  );
}
