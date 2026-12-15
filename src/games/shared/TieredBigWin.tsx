import { useEffect, useMemo, useRef, useState } from "react";
import * as sound from "./sound/soundEngine";

/** Win (in x of the bet) that earns each tier — a win below BIG gets no celebration. */
export const BIG_WIN_X = 10;
const MEGA_WIN_X = 25;
const EPIC_WIN_X = 50;

export type BigWinTier = "BIG WIN" | "MEGA WIN" | "EPIC WIN";

/** The celebration tier for a win, or null when it's below BIG_WIN_X × the bet. */
export function bigWinTier(win: number, bet: number): BigWinTier | null {
  if (bet <= 0) return null;
  const x = win / bet;
  if (x >= EPIC_WIN_X) return "EPIC WIN";
  if (x >= MEGA_WIN_X) return "MEGA WIN";
  if (x >= BIG_WIN_X) return "BIG WIN";
  return null;
}

const TIERS: Record<BigWinTier, { countUpMs: number; holdMs: number; drops: number; fanfare: "BIG WIN" | "MEGA WIN" | "JACKPOT" }> = {
  "BIG WIN": { countUpMs: 1800, holdMs: 1600, drops: 26, fanfare: "BIG WIN" },
  "MEGA WIN": { countUpMs: 2600, holdMs: 2000, drops: 40, fanfare: "MEGA WIN" },
  "EPIC WIN": { countUpMs: 3400, holdMs: 2600, drops: 56, fanfare: "JACKPOT" },
};

const GOLD_TEXT = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 80%, #a85a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  filter: "drop-shadow(0 6px 0 #4a0a00) drop-shadow(0 12px 24px rgba(0,0,0,0.7))",
} as const;

/** A game's look for the celebration. */
export interface BigWinTheme {
  /** Images that rain down with the gold coins (one in three drops), e.g. the game's symbol art. */
  dropImages: string[];
  /** The amount plate's background and the backdrop's tint (rgb, no alpha). */
  plate: string;
  tint: string;
  /** Text shadow colour under the amount. */
  amountShadow: string;
}

/**
 * Tiered big win (BIG / MEGA / EPIC): the tier title slams in, the amount counts up to the cent with
 * coin ticks, and gold coins plus the game's own art rain down. Tap to skip; it closes by itself
 * after the count-up plus a hold. Render it inside the game card (absolute, covers it). Display
 * only — the win is already decided by the time it shows.
 */
export function TieredBigWin({
  tier,
  amount,
  theme,
  onDone,
  fallPx = 1200,
}: {
  tier: BigWinTier;
  amount: number;
  theme: BigWinTheme;
  onDone: () => void;
  /** How far the coins fall, in the game's design px — more for a game taller than 1080. */
  fallPx?: number;
}) {
  const cfg = TIERS[tier];
  const [shown, setShown] = useState(0);
  const [closing, setClosing] = useState(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const drops = useMemo(
    () =>
      Array.from({ length: cfg.drops }, (_, i) => ({
        id: i,
        image: i % 3 === 0 && theme.dropImages.length > 0 ? theme.dropImages[i % theme.dropImages.length] : null,
        left: Math.random() * 100,
        delay: Math.random() * 1.6,
        duration: 1.6 + Math.random() * 1.4,
        size: 0.7 + Math.random() * 0.6,
        spin: (Math.random() < 0.5 ? -1 : 1) * (180 + Math.random() * 360),
      })),
    [cfg.drops, theme.dropImages]
  );

  // Count-up with a coin tick every ~110ms, then the fanfare's closing ding.
  useEffect(() => {
    sound.playCelebration(cfg.fanfare);
    let raf = 0;
    let lastTick = 0;
    let ticks = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(Math.max((now - start) / cfg.countUpMs, 0), 1);
      setShown(Math.round(amount * (1 - Math.pow(1 - t, 3)) * 100) / 100);
      if (now - lastTick > 110 && t < 1) {
        lastTick = now;
        sound.playCoinTick(ticks++);
      }
      if (t < 1) raf = requestAnimationFrame(step);
      else sound.playCoinDing();
    };
    raf = requestAnimationFrame(step);
    const close = window.setTimeout(() => setClosing(true), cfg.countUpMs + cfg.holdMs);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(close);
    };
  }, [amount, cfg]);

  useEffect(() => {
    if (!closing) return;
    const id = window.setTimeout(() => onDoneRef.current(), 350);
    return () => window.clearTimeout(id);
  }, [closing]);

  const skip = () => {
    setShown(amount);
    setClosing(true);
  };

  return (
    <div
      className="absolute inset-0 z-50 flex cursor-pointer flex-col items-center justify-center overflow-hidden"
      style={{
        background: `radial-gradient(ellipse at center, rgba(${theme.tint},0.55) 0%, rgba(10,4,0,0.85) 70%)`,
        opacity: closing ? 0 : 1,
        transition: "opacity 0.35s ease-out",
        animation: "gbwFade 0.25s ease-out",
      }}
      onClick={skip}
      role="button"
      aria-label={`${tier} ${amount.toFixed(2)} — tap to continue`}
    >
      <style>{`
        @keyframes gbwFade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes gbwSlam { 0% { transform: scale(3); opacity: 0 } 55% { transform: scale(0.92); opacity: 1 } 75% { transform: scale(1.06) } 100% { transform: scale(1) } }
        @keyframes gbwRays { from { transform: translate(-50%,-50%) rotate(0deg) } to { transform: translate(-50%,-50%) rotate(360deg) } }
        @keyframes gbwDrop { from { transform: translateY(-160px) rotate(0deg) } to { transform: translateY(${fallPx}px) rotate(var(--spin)) } }
        @keyframes gbwPulse { 0%,100% { transform: scale(1) } 50% { transform: scale(1.04) } }
      `}</style>

      {/* Turning light rays behind the title. */}
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 h-[1500px] w-[1500px]"
        style={{
          background: "repeating-conic-gradient(from 0deg, rgba(255,210,63,0.22) 0deg 9deg, rgba(255,210,63,0) 9deg 22deg)",
          maskImage: "radial-gradient(circle, black 15%, transparent 62%)",
          WebkitMaskImage: "radial-gradient(circle, black 15%, transparent 62%)",
          animation: "gbwRays 14s linear infinite",
        }}
      />

      {/* Gold bricks and coins raining down. */}
      {drops.map((d) => (
        <div
          key={d.id}
          className="pointer-events-none absolute top-0"
          style={{
            left: `${d.left}%`,
            animation: `gbwDrop ${d.duration}s linear ${d.delay}s infinite`,
            ["--spin" as string]: `${d.spin}deg`,
          }}
        >
          {d.image ? (
            <img src={d.image} alt="" draggable={false} style={{ width: 110 * d.size, height: 90 * d.size, objectFit: "contain" }} />
          ) : (
            <div
              className="rounded-full"
              style={{
                width: 56 * d.size,
                height: 56 * d.size,
                background: "radial-gradient(circle at 35% 30%, #fff7c2 0%, #ffd23f 35%, #d18a00 75%, #8a5200 100%)",
                border: "3px solid #b8730a",
                boxShadow: "0 4px 8px rgba(0,0,0,0.5)",
              }}
            />
          )}
        </div>
      ))}

      <div className="relative flex flex-col items-center" style={{ fontFamily: "Arial Black, Arial, Helvetica, sans-serif" }}>
        <div className="text-[150px] font-black italic leading-none tracking-wide" style={{ ...GOLD_TEXT, animation: "gbwSlam 0.6s cubic-bezier(.2,.8,.3,1.2) both" }}>
          {tier}
        </div>
        <div
          className="mt-6 rounded-[28px] border-4 border-[#ffd23f] px-14 py-4 text-[110px] font-black leading-none tabular-nums text-[#fff3b0]"
          style={{
            background: theme.plate,
            boxShadow: "0 0 60px rgba(255,210,63,0.75), inset 0 3px 8px rgba(255,255,255,0.25)",
            textShadow: `0 5px 0 ${theme.amountShadow}`,
            animation: "gbwPulse 0.9s ease-in-out infinite",
          }}
        >
          {shown.toFixed(2)}
        </div>
        <div className="mt-6 text-[30px] font-bold text-white/70">tap to continue</div>
      </div>
    </div>
  );
}
