import { useId } from "react";

/** One heart-shaped leaf, its tip at the middle (32, 32), pointing up before it's turned. */
const LEAF = "M32 32 C21 27 15.5 19.5 19 12.5 C22 6.5 29.5 6.8 32 12.6 C34.5 6.8 42 6.5 45 12.5 C48.5 19.5 43 27 32 32 Z";

/** The gold three-leaf shamrock, drawn in SVG (no image file). */
export function ShamrockIcon({ className = "" }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <defs>
        <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff1a8" />
          <stop offset="0.45" stopColor="#f7c948" />
          <stop offset="1" stopColor="#d18f1c" />
        </linearGradient>
        <radialGradient id={`${id}-shine`} cx="0.5" cy="0.3" r="0.55">
          <stop offset="0" stopColor="#fffbe6" stopOpacity="0.85" />
          <stop offset="1" stopColor="#fffbe6" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* the stem */}
      <path d="M32 33 C33 42 35.5 50 41 57" fill="none" stroke={`url(#${id}-gold)`} strokeWidth="4.2" strokeLinecap="round" />
      {/* three leaves: top, left, right */}
      {[0, -112, 112].map((deg) => (
        <g key={deg} transform={`rotate(${deg} 32 32)`}>
          <path d={LEAF} fill={`url(#${id}-gold)`} stroke="#a86a0c" strokeWidth="1.2" strokeLinejoin="round" />
          <path d={LEAF} fill={`url(#${id}-shine)`} />
          {/* the leaf's middle vein */}
          <path d="M32 29.5 L32 15.5" stroke="#b97812" strokeOpacity="0.55" strokeWidth="1.1" strokeLinecap="round" />
        </g>
      ))}
      <circle cx="32" cy="32" r="2.6" fill="#e0a12a" stroke="#a86a0c" strokeWidth="0.8" />
    </svg>
  );
}

/** Gold gradient capitals for the "SHAMROCK SPIN" wordmark. */
const WORDMARK =
  "whitespace-nowrap bg-gradient-to-b from-[#fff3b0] via-[#f5c542] to-[#c8891a] bg-clip-text font-black tracking-[0.04em] text-transparent [filter:drop-shadow(0_1px_1px_rgba(0,0,0,0.55))]";

/**
 * The dashboard's brand: a gold shamrock between two gold lines that fade out, and "SHAMROCK SPIN"
 * under it. `compact` = the shamrock beside the words (the phone / tablet top bar).
 */
export function ShamrockLogo({ compact = false, className = "" }: { compact?: boolean; className?: string }) {
  if (compact) {
    return (
      <span className={`flex min-w-0 items-center gap-1.5 ${className}`}>
        <ShamrockIcon className="h-7 w-7 flex-shrink-0 [filter:drop-shadow(0_0_6px_rgba(247,201,72,0.35))]" />
        <span className={`${WORDMARK} truncate text-[17px] leading-none sm:text-lg`}>SHAMROCK SPIN</span>
      </span>
    );
  }
  return (
    <span className={`flex min-w-0 flex-col items-center ${className}`}>
      <span className="flex w-full items-center gap-2">
        <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#f5c542]/60 to-[#f5c542] shadow-[0_0_4px_rgba(245,197,66,0.6)]" />
        <ShamrockIcon className="h-[30px] w-[30px] flex-shrink-0 [filter:drop-shadow(0_0_6px_rgba(247,201,72,0.4))]" />
        <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#f5c542]/60 to-[#f5c542] shadow-[0_0_4px_rgba(245,197,66,0.6)]" />
      </span>
      <span className={`${WORDMARK} text-[21px] leading-none`}>SHAMROCK SPIN</span>
    </span>
  );
}
