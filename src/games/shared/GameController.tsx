import React, { useEffect, useRef, useState } from "react";

/**
 * GameController — a faithful port of the dark-metallic "slot game controller" bar from the
 * E:\Office Games\game-controller reference project (info / bet stepper / WIN count-up with
 * big-win sparkle rain / FAST toggle / SPIN). Styled entirely with Tailwind utility classes
 * (arbitrary-value syntax for the many gradients/shadows with no named Tailwind equivalent),
 * same convention as `SlotControlBar.tsx` in this folder — no injected stylesheet. The three
 * custom keyframe animations it uses (gc-fast-pulse, gc-win-pop, gc-stop-blink) are registered
 * in tailwind.config.js's theme.extend.keyframes/animation, same place this app's other custom
 * animations live.
 *
 * Two deliberate deviations from the reference, both because this is a real game's control bar
 * rather than a standalone demo:
 *   - The reference bar has no credit/balance display at all (its own demo shows that separately,
 *     outside the bar). This port doesn't invent one either — whatever game uses this still needs
 *     its own place to show the player's balance.
 *   - The reference's LINES box + LINE PLAY/TOTAL PLAY bet panel assumes a lines-based paytable.
 *     Crazy777 (and most games here) just has a single flat bet, so the LINES box is dropped and
 *     the bet panel shows one BET value instead of a line/total split.
 *
 * Fully controlled, like SlotControlBar: every value and action comes in via props. The SPIN
 * button still recognizes the reference's tap / hold / tap-while-busy gestures itself (that's
 * pure UI gesture recognition, not game state), but reports them upward as `onSpin` / `onToggleAuto`
 * / `onQuickStop` rather than managing spinning/auto state internally — the host game owns that,
 * exactly like it owns the real spin duration, win amount, etc. `allowQuickStop` (default true)
 * lets a game disable the mid-spin quick-stop gesture entirely when its spin can't actually be
 * interrupted once started (Crazy777's server-resolved, fixed-duration reel landing can't be).
 *
 * Designed at 1912px wide and scales (via ResizeObserver + CSS transform) to fill whatever width
 * its parent gives it, matching the reference's own 1912px native design width.
 */

export interface GameControllerProps {
  betAmount: number;
  onBetDecrease: () => void;
  onBetIncrease: () => void;
  betDecreaseDisabled?: boolean;
  betIncreaseDisabled?: boolean;
  win: number;
  spinning: boolean;
  spinDisabled?: boolean;
  onSpin: () => void;
  auto: boolean;
  onToggleAuto: () => void;
  /** Called when the player taps SPIN while a spin is genuinely in flight (not auto-armed) —
   * only reachable when `allowQuickStop` is true. */
  onQuickStop?: () => void;
  /** Default true, matching the reference. Set false for a game whose spin can't be interrupted
   * once started — the button then just stays put (not stoppable) while `spinning` is true. */
  allowQuickStop?: boolean;
  fast: boolean;
  onToggleFast: () => void;
  /** Win >= betAmount * this triggers the sparkle "big win" rain. Matches the reference's own
   * default. */
  bigWinMultiplier?: number;
  onInfo?: () => void;
  className?: string;
}

const DESIGN_W = 1912;
const DESIGN_H = 196;
const BAR_TOP = 34;

/** Animates a number from 0 → target whenever `target` or `key` changes — ported verbatim from
 * the reference's useCountUp hook. */
function useCountUp(target: number, durationMs: number, key: number): number {
  const [value, setValue] = useState(target);
  const raf = useRef<number>();

  useEffect(() => {
    if (target <= 0 || durationMs <= 0) {
      setValue(target);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(target * eased);
      if (t < 1) raf.current = requestAnimationFrame(tick);
    };
    setValue(0);
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, durationMs, key]);

  return value;
}

/* ------------------------------------------------------------------ */
/*  Sub-components                                                     */
/* ------------------------------------------------------------------ */

function InfoButton({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      aria-label="Game info"
      onClick={onClick}
      className="group relative h-[124px] w-[64px] rounded-full p-[3px] shadow-[0_4px_8px_rgba(0,0,0,.6)] transition active:scale-95 bg-[linear-gradient(180deg,#1c2a2a,#060b0d)]"
    >
      <span className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-full shadow-[inset_0_-6px_10px_rgba(0,40,10,.55),inset_0_3px_4px_rgba(255,255,255,.35)] bg-[radial-gradient(ellipse_at_35%_18%,#c4f7a8_0%,#86dd72_30%,#4fb355_62%,#1d6b31_100%)]">
        <span className="absolute left-[10px] top-[8px] h-[38px] w-[20px] rounded-full bg-white/25 blur-[2px]" />
        <svg viewBox="0 0 40 90" className="relative h-[74px] w-[34px] group-hover:brightness-110">
          <defs>
            <linearGradient id="gcInfoGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#2ee57a" />
              <stop offset="1" stopColor="#03923f" />
            </linearGradient>
          </defs>
          <ellipse cx="25" cy="13" rx="9" ry="9" fill="url(#gcInfoGrad)" stroke="#04381a" strokeWidth="3.5" />
          <path
            d="M18 30 L33 30 L23 84 L8 84 Z"
            fill="url(#gcInfoGrad)"
            stroke="#063d1c"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path d="M20 34 L27 34 L21 66" stroke="#b9ffcf" strokeWidth="2" fill="none" opacity=".6" strokeLinecap="round" />
          <circle cx="22" cy="10" r="2.5" fill="#d9ffe4" opacity=".8" />
        </svg>
      </span>
    </button>
  );
}

function StepButton({ kind, disabled, onClick }: { kind: "minus" | "plus"; disabled?: boolean; onClick?: () => void }) {
  const symbolClass = disabled
    ? "bg-[#33373d] shadow-[inset_0_2px_2px_rgba(0,0,0,.6),0_1px_0_rgba(255,255,255,.12)]"
    : "bg-[linear-gradient(180deg,#6dff8f,#18c446_60%,#0d8f30)] shadow-[0_0_8px_rgba(36,216,86,.7),0_2px_0_#064f1b]";

  return (
    <button
      type="button"
      aria-label={kind === "minus" ? "Decrease bet" : "Increase bet"}
      disabled={disabled}
      onClick={onClick}
      className="relative h-[126px] w-[72px] rounded-[10px] p-[3px] shadow-[0_4px_8px_rgba(0,0,0,.55)] transition enabled:hover:brightness-110 enabled:active:scale-95 bg-[linear-gradient(180deg,#1b2026,#07090c)]"
    >
      <span
        className={`relative flex h-full w-full items-center justify-center rounded-[8px] shadow-[inset_0_2px_1px_rgba(255,255,255,.25),inset_0_-4px_6px_rgba(0,0,0,.45)] ${
          disabled
            ? "bg-[linear-gradient(180deg,#61666d_0%,#4a4f56_45%,#3a3e44_100%)]"
            : "bg-[linear-gradient(180deg,#5d6b6c_0%,#46585a_45%,#2f4042_100%)]"
        }`}
      >
        <span className={`absolute h-[12px] w-[44px] rounded-[3px] ${symbolClass}`} />
        {kind === "plus" && <span className={`absolute h-[44px] w-[12px] rounded-[3px] ${symbolClass}`} />}
      </span>
    </button>
  );
}

/** The LINE PLAY/TOTAL PLAY panel in the reference — shows Crazy777's single flat bet instead,
 * same chassis/styling, one row. */
function BetPanel({ betAmount }: { betAmount: number }) {
  return (
    <div className="flex h-[124px] w-[274px] flex-col items-center justify-center rounded-[8px] border-[3px] border-[#1c7f6a] shadow-[0_0_0_2px_#05141b,inset_0_0_14px_rgba(0,0,0,.55),0_0_6px_rgba(43,215,167,.25)] bg-[linear-gradient(180deg,#132845_0%,#0c1c34_100%)]">
      <div className="flex w-full flex-1 items-center justify-between pl-[26px] pr-[36px]">
        <span className="font-['Oswald',Arial_Narrow,sans-serif] text-[26px] font-semibold leading-none tracking-tight text-[#9be28c] [text-shadow:0_1px_0_#03150c]">
          BET:
        </span>
        <span className="font-['Oswald',Arial_Narrow,sans-serif] text-[44px] font-semibold leading-none tabular-nums text-[#f4f1d6] [text-shadow:0_2px_0_#000,0_0_4px_rgba(0,0,0,.8)]">
          {betAmount.toFixed(2)}
        </span>
      </div>
    </div>
  );
}

function FastButton({ enabled, onToggle }: { enabled: boolean; onToggle: () => void }) {
  const ring = enabled ? "#ffc23a" : "#ff4fa0";
  return (
    <button
      type="button"
      aria-pressed={enabled}
      aria-label="Fast spin"
      onClick={onToggle}
      className={`relative h-[124px] w-[124px] animate-gc-fast-pulse rounded-full p-[5px] transition active:scale-95 ${
        enabled
          ? "bg-[linear-gradient(180deg,#fff2a0,#ffb21a_60%,#c26a00)]"
          : "bg-[linear-gradient(180deg,#ffd3ea,#ff5ba8_55%,#c4106a)]"
      }`}
      style={{ "--gc-ring": ring } as React.CSSProperties}
    >
      <span className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-full shadow-[inset_0_-8px_14px_rgba(70,0,0,.55),inset_0_4px_6px_rgba(255,255,255,.35)] bg-[radial-gradient(circle_at_50%_30%,#ff6a4a_0%,#f2202a_45%,#b40018_80%,#7a0010_100%)]">
        <span className="absolute top-[6px] h-[34px] w-[70%] rounded-full bg-gradient-to-b from-white/35 to-transparent" />
        <span className="relative -mt-[6px] font-['Oswald',Arial_Narrow,sans-serif] text-[44px] font-bold leading-none tracking-tight text-white [text-shadow:0_3px_0_#6b0010,0_0_2px_#6b0010]">
          FAST
        </span>
        <span className="relative mt-[6px] flex gap-[5px] rounded-full bg-[#5a0010] px-[9px] py-[4px] shadow-[inset_0_2px_3px_rgba(0,0,0,.6)]">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={`h-[9px] w-[9px] rounded-full ${enabled ? "bg-[#fff27a] shadow-[0_0_6px_#ffe94a]" : "bg-[#ffb84a]"}`}
            />
          ))}
        </span>
      </span>
    </button>
  );
}

/** Falling blue/violet glitter rain shown behind the WIN amount on big wins — ported verbatim
 * (canvas drawing isn't expressible as Tailwind classes, it's genuine per-frame JS drawing). */
function Sparkles({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const W = (canvas.width = canvas.offsetWidth * 2);
    const H = (canvas.height = canvas.offsetHeight * 2);

    interface Streak {
      x: number;
      y: number;
      len: number;
      speed: number;
      hue: number;
      alpha: number;
      size: number;
    }
    const make = (): Streak => ({
      x: Math.random() * W,
      y: Math.random() * -H,
      len: 20 + Math.random() * 90,
      speed: 3 + Math.random() * 7,
      hue: 200 + Math.random() * 80,
      alpha: 0.4 + Math.random() * 0.6,
      size: 1 + Math.random() * 3,
    });
    const streaks: Streak[] = Array.from({ length: 340 }, () => {
      const s = make();
      s.y = Math.random() * H;
      return s;
    });

    let raf = 0;
    const draw = () => {
      ctx.fillStyle = "rgba(14,30,110,0.32)";
      ctx.fillRect(0, 0, W, H);
      for (const s of streaks) {
        const g = ctx.createLinearGradient(s.x, s.y - s.len, s.x, s.y);
        g.addColorStop(0, `hsla(${s.hue},100%,70%,0)`);
        g.addColorStop(1, `hsla(${s.hue},100%,75%,${s.alpha})`);
        ctx.strokeStyle = g;
        ctx.lineWidth = s.size * 0.9;
        ctx.shadowColor = `hsla(${s.hue},100%,70%,1)`;
        ctx.shadowBlur = 6;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y - s.len);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();
        ctx.fillStyle = `hsla(${s.hue},100%,${80 + Math.random() * 20}%,${s.alpha})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
        s.y += s.speed;
        if (s.y - s.len > H) Object.assign(s, make(), { y: 0 });
      }
      raf = requestAnimationFrame(draw);
    };
    ctx.fillStyle = "#0e1e6e";
    ctx.fillRect(0, 0, W, H);
    draw();
    return () => cancelAnimationFrame(raf);
  }, [active]);

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none absolute inset-0 h-full w-full transition-opacity duration-500 ${active ? "opacity-100" : "opacity-0"}`}
    />
  );
}

function WinDisplay({ value, bigWin, popKey }: { value: number; bigWin: boolean; popKey: number }) {
  return (
    <div className="relative h-[162px] w-[508px] rounded-full p-[4px] shadow-[0_0_0_3px_#04121a,0_0_14px_rgba(43,215,167,.45),0_6px_12px_rgba(0,0,0,.6)] bg-[linear-gradient(180deg,#45f0c4_0%,#1d9f7f_50%,#2bd7a7_100%)]">
      <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-full shadow-[inset_0_0_0_3px_#071019,inset_0_8px_18px_rgba(0,0,0,.6)] bg-[radial-gradient(ellipse_at_50%_35%,#12304a_0%,#0b1c30_55%,#07121f_100%)]">
        <Sparkles active={bigWin} />
        <span className="pointer-events-none absolute left-[12%] top-[6px] h-[40px] w-[76%] rounded-full bg-gradient-to-b from-white/10 to-transparent" />
        <span
          key={popKey}
          className="relative animate-gc-win-pop font-['Oswald',Arial_Narrow,sans-serif] text-[66px] font-bold leading-[1] tracking-[0.08em] tabular-nums [background:linear-gradient(180deg,#fff6a8_0%,#ffd83a_38%,#f5a300_62%,#c86a00_100%)] [-webkit-background-clip:text] [background-clip:text] text-transparent [-webkit-text-stroke:1.5px_#5a2a00] [filter:drop-shadow(0_2px_0_#2a1400)_drop-shadow(0_0_6px_rgba(255,170,0,.35))]"
        >
          {value.toFixed(2)}
        </span>
        <span className="relative mt-[6px] font-['Oswald',Arial_Narrow,sans-serif] text-[38px] font-bold leading-none tracking-wide [background:linear-gradient(180deg,#fff6a8_0%,#ffd83a_38%,#f5a300_62%,#c86a00_100%)] [-webkit-background-clip:text] [background-clip:text] text-transparent [-webkit-text-stroke:1.5px_#5a2a00] [filter:drop-shadow(0_2px_0_#2a1400)_drop-shadow(0_0_6px_rgba(255,170,0,.35))]">
          WIN
        </span>
      </div>
    </div>
  );
}

type SpinVisual = "ready" | "busy" | "stop";

function SpinButton({
  visual,
  holdMs = 650,
  onSpin,
  onHold,
  onStop,
}: {
  visual: SpinVisual;
  holdMs?: number;
  onSpin: () => void;
  onHold: () => void;
  onStop: () => void;
}) {
  const timer = useRef<number>();
  const held = useRef(false);

  const down = () => {
    held.current = false;
    if (visual !== "ready") return;
    timer.current = window.setTimeout(() => {
      held.current = true;
      onHold();
    }, holdMs);
  };
  const up = () => {
    window.clearTimeout(timer.current);
    if (held.current) return;
    if (visual === "ready") onSpin();
    else onStop();
  };
  const cancel = () => window.clearTimeout(timer.current);

  const busy = visual === "busy";

  return (
    <button
      type="button"
      aria-label={visual === "stop" ? "Stop autospin" : "Spin"}
      onPointerDown={down}
      onPointerUp={up}
      onPointerLeave={cancel}
      onContextMenu={(e) => e.preventDefault()}
      className="relative h-[126px] w-[486px] select-none rounded-full p-[4px] shadow-[0_0_0_2px_#0e5a33,0_6px_12px_rgba(0,0,0,.6)] transition active:scale-[0.98] bg-[linear-gradient(180deg,#0c3a22,#04140b)]"
    >
      <span
        className={`relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-full shadow-[inset_0_0_0_3px_#128a40,inset_0_-10px_16px_rgba(0,60,20,.55),inset_0_6px_6px_rgba(255,255,255,.35)] transition-[filter] duration-300 bg-[linear-gradient(180deg,#7cf08c_0%,#3fd462_22%,#22b844_55%,#14903a_85%,#0f7a31_100%)] ${
          busy ? "saturate-[.85] brightness-90" : ""
        }`}
      >
        <span className="pointer-events-none absolute left-[6%] top-[5px] h-[42%] w-[88%] rounded-full bg-gradient-to-b from-white/35 to-white/0" />

        {visual === "stop" ? (
          <span className="relative animate-gc-stop-blink font-['Audiowide',Oswald,sans-serif] text-[78px] leading-none tracking-[0.04em] [background:linear-gradient(180deg,#fff6a8_0%,#ffd83a_38%,#f5a300_62%,#c86a00_100%)] [-webkit-background-clip:text] [background-clip:text] text-transparent [-webkit-text-stroke:1.5px_#5a2a00] [filter:drop-shadow(0_2px_0_#2a1400)_drop-shadow(0_0_6px_rgba(255,170,0,.35))]">
            STOP
          </span>
        ) : (
          <>
            <span
              className={`relative -mb-[2px] font-['Audiowide',Oswald,sans-serif] text-[70px] leading-[0.95] tracking-[0.04em] ${
                busy
                  ? "text-[#14492a] [text-shadow:0_2px_0_rgba(150,255,170,.35),0_-1px_0_rgba(0,0,0,.4)]"
                  : "text-[#effcd2] [text-shadow:0_4px_0_#0a5a26,0_0_3px_#0a5a26]"
              }`}
            >
              SPIN
            </span>
            <span
              className={`relative font-['Oswald',Arial_Narrow,sans-serif] text-[28px] font-semibold leading-none tracking-[0.03em] ${
                busy ? "text-[#14492a] [text-shadow:0_1px_0_rgba(150,255,170,.3)]" : "text-[#effcd2] [text-shadow:0_2px_0_#0a5a26]"
              }`}
            >
              HOLD FOR AUTOSPIN
            </span>
          </>
        )}
      </span>
    </button>
  );
}

/** Dark metallic bar with a glowing teal top edge and the raised hump behind the WIN display —
 * ported verbatim (an SVG shape isn't expressible as Tailwind classes). */
function BarBackground() {
  const hump =
    `M0 ${BAR_TOP} L716 ${BAR_TOP} C736 ${BAR_TOP} 738 14 768 12 L1144 12 ` +
    `C1174 14 1176 ${BAR_TOP} 1196 ${BAR_TOP} L${DESIGN_W} ${BAR_TOP}`;
  return (
    <svg className="absolute inset-0" width={DESIGN_W} height={DESIGN_H} viewBox={`0 0 ${DESIGN_W} ${DESIGN_H}`} aria-hidden>
      <defs>
        <linearGradient id="gcBarFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#3a4654" />
          <stop offset="0.18" stopColor="#262f3a" />
          <stop offset="0.55" stopColor="#1b212b" />
          <stop offset="1" stopColor="#13262c" />
        </linearGradient>
        <linearGradient id="gcEdge" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#2fb79c" />
          <stop offset="0.5" stopColor="#52f0cc" />
          <stop offset="1" stopColor="#2fb79c" />
        </linearGradient>
        <filter id="gcGlow" x="-5%" y="-200%" width="110%" height="500%">
          <feGaussianBlur stdDeviation="3" />
        </filter>
      </defs>
      <path d={`${hump} L${DESIGN_W} ${DESIGN_H} L0 ${DESIGN_H} Z`} fill="url(#gcBarFill)" />
      <path d={hump} transform="translate(0 6)" stroke="#0b1016" strokeWidth="6" fill="none" opacity=".7" />
      <path d={hump} stroke="#3ce0bd" strokeWidth="6" fill="none" filter="url(#gcGlow)" opacity=".8" />
      <path d={hump} stroke="url(#gcEdge)" strokeWidth="3" fill="none" />
      <path d={hump} transform="translate(0 3)" stroke="#0e3b36" strokeWidth="2" fill="none" />
      <rect x="0" y={DESIGN_H - 14} width={DESIGN_W} height="14" fill="#0f2f33" opacity=".5" />
    </svg>
  );
}

function FontLinks() {
  return (
    <>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&display=swap" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Audiowide&display=swap" />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Main component                                                     */
/* ------------------------------------------------------------------ */

export default function GameController({
  betAmount,
  onBetDecrease,
  onBetIncrease,
  betDecreaseDisabled,
  betIncreaseDisabled,
  win,
  spinning,
  spinDisabled,
  onSpin,
  auto,
  onToggleAuto,
  onQuickStop,
  allowQuickStop = true,
  fast,
  onToggleFast,
  bigWinMultiplier = 10,
  onInfo,
  className = "",
}: GameControllerProps) {
  /* ---------- responsive scaling ---------- */
  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / DESIGN_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /* ---------- win count-up + big-win sparkle, derived from the real `win` prop ---------- */
  const [winKey, setWinKey] = useState(0);
  const [bigWin, setBigWin] = useState(false);
  const prevWin = useRef(win);
  useEffect(() => {
    if (win === prevWin.current) return;
    prevWin.current = win;
    setWinKey((k) => k + 1);
    setBigWin(win > 0 && win >= betAmount * bigWinMultiplier);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win]);

  useEffect(() => {
    if (!bigWin) return;
    const t = window.setTimeout(() => setBigWin(false), 4000);
    return () => window.clearTimeout(t);
  }, [bigWin]);

  const countDuration = fast ? 450 : 1100;
  const shownWin = useCountUp(win, countDuration, winKey);

  const visual: SpinVisual = auto ? "stop" : spinning ? "busy" : "ready";

  return (
    <div ref={wrapRef} className={`relative w-full select-none ${className}`} style={{ height: DESIGN_H * scale }}>
      <FontLinks />
      <div className="absolute left-0 top-0 origin-top-left" style={{ width: DESIGN_W, height: DESIGN_H, transform: `scale(${scale})` }}>
        <BarBackground />

        <div className="absolute" style={{ left: 12, top: BAR_TOP + 24 }}>
          <InfoButton onClick={onInfo} />
        </div>
        <div className="absolute" style={{ left: 106, top: BAR_TOP + 23 }}>
          <StepButton kind="minus" disabled={spinDisabled || betDecreaseDisabled} onClick={onBetDecrease} />
        </div>
        <div className="absolute" style={{ left: 184, top: BAR_TOP + 24 }}>
          <BetPanel betAmount={betAmount} />
        </div>
        <div className="absolute" style={{ left: 462, top: BAR_TOP + 23 }}>
          <StepButton kind="plus" disabled={spinDisabled || betIncreaseDisabled} onClick={onBetIncrease} />
        </div>
        <div className="absolute" style={{ left: 704, top: BAR_TOP - 10 }}>
          <WinDisplay value={shownWin} bigWin={bigWin} popKey={winKey} />
        </div>
        <div className="absolute" style={{ left: 1265, top: BAR_TOP + 24 }}>
          <FastButton enabled={fast} onToggle={onToggleFast} />
        </div>
        <div className="absolute" style={{ left: 1420, top: BAR_TOP + 23 }}>
          <SpinButton
            visual={visual}
            onSpin={onSpin}
            onHold={onToggleAuto}
            onStop={() => {
              if (auto) {
                onToggleAuto();
              } else if (allowQuickStop) {
                onQuickStop?.();
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
