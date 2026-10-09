import React, { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * SlotControlBar — the shared 3D key-cap slot-machine control bar (info / mute / CREDIT / BET
 * -/+ / WIN / Turbo / AUTO / SPIN), used across every slot game that wants this look. It's a
 * fully controlled, game-agnostic component: every value and action comes in through props, so
 * it has no idea which game is rendering it. A game's own `XGame.tsx` wires its own real balance,
 * bet levels, spin handler, turbo/autoplay state, etc. into these same props — see
 * `Crazy777Game.tsx`'s usage for a working example of the wiring.
 *
 * Assumes exactly this control set (info/mute/credit/bet/win/turbo/auto/spin). A game that needs
 * something different (an extra readout, no turbo, a free-spins counter, ...) should get a new
 * optional prop added here rather than a one-off fork of this file — ask before forking.
 *
 * Styled entirely with Tailwind utility classes (including arbitrary-value syntax for the
 * gradients/shadows with no named Tailwind equivalent) — no injected stylesheet. The four custom
 * keyframe animations it uses (scb-glow-y, scb-glow-r, scb-pop, scb-win-flash) are registered in
 * tailwind.config.js's theme.extend.keyframes/animation, alongside this app's other custom
 * animations — Tailwind utility classes can only ever reference a keyframe by name, never define
 * one inline. The Google Font is loaded via a <link> tag (see FontLink below) since Tailwind has
 * no utility for pulling in an external stylesheet.
 *
 * Designed at 1280px wide and scales (via ResizeObserver + CSS transform) to fill whatever width
 * its parent gives it, so it renders the same proportions regardless of the host game's own
 * canvas size.
 */
export interface SlotControlBarProps {
  credit: number;
  betLabel: string;
  onBetDecrease: () => void;
  onBetIncrease: () => void;
  betDecreaseDisabled?: boolean;
  betIncreaseDisabled?: boolean;
  win: number;
  spinning: boolean;
  spinDisabled?: boolean;
  onSpin: () => void;
  /** Omit both to hide the turbo key entirely — not every game has a turbo-speed concept. */
  turbo?: boolean;
  onToggleTurbo?: () => void;
  auto: boolean;
  onToggleAuto: () => void;
  autoDisabled?: boolean;
  /** Omit to hide the max-bet key — only some games offer a one-tap "jump to the highest bet". */
  onMaxBet?: () => void;
  maxBetDisabled?: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onInfo: () => void;
}

const DESIGN_W = 1280;
const DESIGN_H = 110;

/** Loads the Roboto Condensed font used by all the bar's labels — the one piece of this component
 * that genuinely can't be a Tailwind class (there's no utility for pulling in a stylesheet). */
function FontLink() {
  return <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto+Condensed:ital,wght@0,400..900;1,400..900&display=swap" />;
}

/* ------------------------------------------------------------------ */
/*  3D key-cap building blocks                                         */
/* ------------------------------------------------------------------ */

type KeyColor = "white" | "yellow" | "spin" | "stop";

/** Edge (the darker strip revealed below the face, i.e. the key's visible "depth") per color. */
const EDGE_BG: Record<KeyColor, string> = {
  white: "bg-[linear-gradient(180deg,#a2a2a8,#6d6d73)]",
  yellow: "bg-[linear-gradient(180deg,#d2a412,#a37a05)]",
  spin: "bg-[linear-gradient(180deg,#d1a800,#997a00)]",
  stop: "bg-[linear-gradient(180deg,#b0102a,#75061a)]",
};

/** Face (the top, clickable surface) background + inset shadow per color. */
const FACE_BG: Record<KeyColor, string> = {
  white: "bg-[linear-gradient(180deg,#ffffff_0%,#f2f2f4_50%,#d4d4da_100%)] shadow-[inset_0_-4px_6px_rgba(0,0,0,.12)]",
  yellow: "bg-[linear-gradient(180deg,#fff9b8_0%,#ffe95e_45%,#ffd21c_100%)] shadow-[inset_0_-4px_6px_rgba(160,100,0,.25)]",
  spin: "bg-[linear-gradient(180deg,#ffe88a_0%,#FFD21A_40%,#FFD21A_100%)] shadow-[inset_0_-5px_8px_rgba(160,120,0,.3)]",
  stop: "bg-[linear-gradient(180deg,#ff8794_0%,#ff3149_40%,#db0f2c_100%)] shadow-[inset_0_-5px_8px_rgba(110,0,20,.35)]",
};

/** Only "spin"/"stop" keys pulse — and only they stay at full color/animation while genuinely
 * disabled (Crazy777's own spin-in-progress state), unlike a plain disabled white/yellow key
 * which dims and freezes. Doing this as a plain JS lookup sidesteps the !important specificity
 * fights the original hand-written CSS needed for the same two exceptions. */
const GLOW_ANIMATION: Partial<Record<KeyColor, string>> = {
  // spin: "animate-scb-glow-y",
  // stop: "animate-scb-glow-r",
};

interface KeyProps {
  color: KeyColor;
  width: number;
  height: number;
  depth?: number;
  radius?: number;
  className?: string;
  ariaLabel: string;
  onClick?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}

function Key({ color, width, height, depth = 6  , radius = 6, className = "", ariaLabel, onClick, disabled, children }: KeyProps) {
  const staysFullColorWhenDisabled = color === "spin" || color === "stop";
  const glow = GLOW_ANIMATION[color] ?? "";

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className={`group relative inline-block flex-none cursor-pointer border-0 bg-transparent p-0 m-0 outline-none [font:inherit] disabled:cursor-default ${className}`}
      style={{ width, height: height + depth, "--depth": `${depth}px`, "--radius": `${radius}px` } as React.CSSProperties}
    >
      {/* socket: the dark base/ledge beneath the key, and the pulsing glow ring */}
      <span
        className={`absolute -left-1 -right-1 -top-1 -bottom-1 rounded-[calc(var(--radius)+6px)] bg-[linear-gradient(180deg,#000000_0%,#000000_45%,#000000_100%)]  group-focus-visible:shadow-[0_0_0_3px_#ffe14d,0_6px_10px_rgba(0,0,0,.75)] ${glow} ${
          staysFullColorWhenDisabled ? "" : "group-disabled:![animation:none]"
        }`}
      />
      {/* edge: the colored strip visible below the face, i.e. the key's "depth" */}
      <span className={`absolute left-0 right-0 top-[var(--depth)] h-[calc(100%-var(--depth))] rounded-[var(--radius)] ${EDGE_BG[color]}`} />
      {/* face: the actual clickable top surface */}
      <span
        className={`absolute left-0 right-0 top-0 flex h-[calc(100%-var(--depth))] items-center justify-center overflow-hidden rounded-[var(--radius)] transition-[transform,filter,background] duration-150 ease-out group-enabled:group-hover:brightness-105 group-enabled:group-active:translate-y-[calc(var(--depth)-2px)] group-enabled:group-active:brightness-[.94] ${FACE_BG[color]} ${
          staysFullColorWhenDisabled ? "" : "group-disabled:brightness-[.6] group-disabled:saturate-[.6]"
        }`}
      >
        {/* gloss highlight — left off the spin/stop key so its face reads as a flat color */}
        {!staysFullColorWhenDisabled && (
          <span className="pointer-events-none absolute left-[8%] right-[8%] top-1 h-[38%] rounded-t-[calc(var(--radius)-4px)] rounded-b-[50%] bg-[linear-gradient(180deg,rgba(255,255,255,.95),rgba(255,255,255,0))]" />
        )}
        <span className="relative">{children}</span>
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Icons                                                              */
/* ------------------------------------------------------------------ */

const BoltIcon = () => (
  <svg viewBox="0 0 24 32" width="26" height="36" aria-hidden>
    <path d="M14 0 L2 18 H11 L8 32 L22 11 H13 L17 0 Z" fill="#111" />
  </svg>
);

const InfoIcon = () => (
  <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
    <circle cx="11" cy="4" r="2.6" fill="#1a1a1a" />
    <path d="M7 8 H13 L10.5 17 H13 L12.5 19 H5 L5.5 17 H7.5 L9.4 10 H6.5 Z" fill="#1a1a1a" />
  </svg>
);

/** Replaces the reference design's generic MenuIcon — this slot is wired to mute/sound instead
 * (Crazy777 has no menu system), same size/position/key styling. */
const SoundIcon = ({ muted }: { muted: boolean }) => (
  <svg viewBox="0 0 24 24" width="20" height="18" aria-hidden>
    <path d="M4 9v6h4l5 4V5L8 9H4Z" fill="#1a1a1a" />
    {muted ? (
      <path d="M17 9 22 15M22 9l-5 6" stroke="#1a1a1a" strokeWidth="2.4" strokeLinecap="round" fill="none" />
    ) : (
      <>
        <path d="M16 8a5 5 0 0 1 0 8" stroke="#1a1a1a" strokeWidth="2.2" strokeLinecap="round" fill="none" />
        <path d="M18.5 5.5a9 9 0 0 1 0 13" stroke="#1a1a1a" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      </>
    )}
  </svg>
);

/* ------------------------------------------------------------------ */
/*  Main component                                                     */
/* ------------------------------------------------------------------ */

export default function SlotControlBar({
  betLabel,
  onBetDecrease,
  onBetIncrease,
  betDecreaseDisabled,
  betIncreaseDisabled,
  win,
  spinning,
  spinDisabled,
  onSpin,
  turbo,
  onToggleTurbo,
  auto,
  onToggleAuto,
  autoDisabled,
  onMaxBet,
  maxBetDisabled,
  muted,
  onToggleMute,
  onInfo,
}: SlotControlBarProps) {
  /* ---------- responsive scaling ---------- */
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / DESIGN_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---------- "pop" bump animation on real value changes ---------- */
  const [winPop, setWinPop] = useState(0);
  const prevWin = useRef(win);
  useEffect(() => {
    if (win !== prevWin.current) {
      prevWin.current = win;
      setWinPop((n) => n + 1);
    }
  }, [win]);

  return (
    <div ref={wrapRef} className="relative w-full select-none overflow-hidden [-webkit-tap-highlight-color:transparent]" style={{ height: DESIGN_H * scale }}>
      <FontLink />
      <div className="absolute left-0 top-0 origin-top-left" style={{ width: DESIGN_W, height: DESIGN_H, transform: `scale(${scale})` }}>
        <div className="absolute inset-0 flex items-center border-t-4 border-[#5C4204] pl-[60px] pr-[30px] box-border [transform:perspective(500px)_rotateX(2deg)]">
          {/* background panel: solid color fading to transparent at the top */}
          <div className="absolute inset-0 z-0 bg-[linear-gradient(to_top,#1E3537_5%,#1E3537_40%,rgba(46,72,123,0)_200%)]" />

          <div className="relative z-[1] flex w-full items-center">
            {/* info + mute */}
            <div className="mr-[50px] mt-1 flex flex-none flex-col gap-[22px]">
              <Key color="white" width={25} height={25} depth={4} radius={6} ariaLabel="Paytable" className="[transform:perspective(200px)]" onClick={onInfo}>
                <InfoIcon />
              </Key>
              <Key
                color="white"
                width={25}
                height={25}
                depth={4}
                radius={6}
                ariaLabel={muted ? "Unmute" : "Mute"}
                className="[transform:perspective(200px)]"
                onClick={onToggleMute}
              >
                <SoundIcon muted={muted} />
              </Key>
            </div>

            {/* credit + bet */}
            <div className="flex w-[285px] flex-none flex-col gap-2">
              {/* <div className="flex gap-[10px] pl-[6px] font-['Roboto_Condensed',sans-serif] text-[23px] font-black italic tracking-[.5px] text-white [text-shadow:0_2px_0_#000,0_0_6px_rgba(0,0,0,.8)]">
                <span className="text-[#8D8D8D]">CREDIT</span>
                <span key={creditPop} className="inline-block animate-scb-pop">
                  {credit.toFixed(2)}
                </span>
              </div> */}
              <div className="flex items-center gap-[26px]">
                <Key
                  color="white"
                  width={55}
                  height={70}
                  depth={5}
                  ariaLabel="Decrease bet"
                  onClick={onBetDecrease}
                  disabled={betDecreaseDisabled}
                  className="[transform:perspective(900px)_rotateX(1deg)]"
                >
                  <span className="font-['Roboto_Condensed',sans-serif] text-[42px] font-medium leading-none text-[#2b2b2b]">−</span>
                </Key>
                <div className="flex items-center gap-2 leading-none">
                  <div>
                  <div className="pb-1">
                  <span className="font-['Roboto_Condensed',sans-serif] text-[20px] font-black italic text-[#ffe100] [text-shadow:0_2px_0_#000] pe-2">BET</span>
                  <span className="font-['Roboto_Condensed',sans-serif] text-[26px] font-black italic text-white [text-shadow:0_2px_0_#000]">{betLabel}</span>
                  </div>
                
                  <div className="pt-1">
                  <span className="font-['Roboto_Condensed',sans-serif] text-[20px] font-black italic text-[#ffe100] [text-shadow:0_2px_0_#000] pe-2">BET</span>
                  <span className="font-['Roboto_Condensed',sans-serif] text-[26px] font-black italic text-white [text-shadow:0_2px_0_#000]">{betLabel}</span>
                  </div>
                  </div>
                </div>
                <Key
                  color="white"
                  width={55}
                  height={70}
                  depth={5}
                  ariaLabel="Increase bet"
                  onClick={onBetIncrease}
                  disabled={betIncreaseDisabled}
                  className="[transform:perspective(900px)_rotateX(1deg)]"
                >
                  <span className="font-['Roboto_Condensed',sans-serif] text-[42px] font-medium leading-none text-[#2b2b2b]">+</span>
                </Key>
              </div>
            </div>

            {/* win display */}
            <div className="mx-6 mr-8 box-border flex h-[70px] min-w-[170px] flex-1 items-center justify-center gap-[22px] overflow-hidden whitespace-nowrap rounded-xl bg-[linear-gradient(180deg,#0F191A_100%,#0F191A_60%,#0F191A_100%)] px-[24px] font-['Roboto_Condensed',sans-serif] text-[46px] italic leading-none text-[#ffe100] shadow-[inset_0_1px_1px_rgba(0,0,0,.35),inset_0_1px_1px_rgba(255,120,60,.15),0_0_0_2px_#0b0604,0_1px_0_3px_rgba(255,255,255,.05)] [text-shadow:0_2px_0_#3a2100] [transform:perspective(500px)_rotateX(5deg)]">
  <span className="text-[24px]">WIN</span>
  <span key={winPop} className={`inline-block ${win > 0 ? "animate-scb-win-hit" : "animate-scb-pop-slow"}`}>
    {win.toFixed(2)}
  </span>
</div>

            {/* max bet / turbo / auto / spin */}
            <div className="ml-auto flex flex-none items-center gap-[35px]">
              {onMaxBet && (
                <Key
                  color="white"
                  width={70}
                  height={65}
                  depth={6}
                  ariaLabel="Max bet"
                  onClick={onMaxBet}
                  disabled={maxBetDisabled}
                  className="[transform:perspective(500px)_rotateX(3  0deg)]"
                >
                  <span className="flex flex-col items-center font-['Roboto_Condensed',sans-serif] text-[14px] font-medium leading-tight tracking-[1px] text-[#2b2b2b]">
                    <span>MAX</span>
                    <span>BET</span>
                  </span>
                </Key>
              )}
              {onToggleTurbo && (
                <Key color={turbo ? "yellow" : "white"} width={70} height={65} depth={5} ariaLabel="Turbo" onClick={onToggleTurbo} className="[transform:perspective(500px)_rotateX(20deg)]">
                  <BoltIcon />
                </Key>
              )}
              <Key
                color={auto ? "yellow" : "white"}
                width={70}
                height={65}
                depth={5}
                ariaLabel="Auto spin"
                onClick={onToggleAuto}
                disabled={autoDisabled}
                className="[transform:perspective(500px)_rotateX(20deg)]"
              >
                <span className="font-['Roboto_Condensed',sans-serif] text-[22px] font-medium tracking-[1px] text-[#2b2b2b]">AUTO</span>
              </Key>
              <Key
                color={spinning ? "stop" : "spin"}
                width={220}
                height={75}
                depth={8}
                radius={15}
                ariaLabel="Spin"
                onClick={onSpin}
                disabled={spinDisabled}
                className="[transform:perspective(1000px)_rotateX(12deg)_skewX(1deg)]"
              >
                <span
                  className={`inline-block font-['Roboto_Condensed',sans-serif] italic text-[50px] font-bold ${spinning ? "text-white" : "text-[#123B2A]"}`}
                >
                  SPIN
                </span>
              </Key>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
