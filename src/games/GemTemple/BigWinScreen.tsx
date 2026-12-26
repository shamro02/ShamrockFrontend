import { useEffect, useMemo, useRef, useState } from "react";
import * as sound from "../shared/sound/soundEngine";

/** Wins of at least this many times the spin's cost celebrate. */
const BIG_WIN_X = 10;
const MEGA_WIN_X = 25;

export type WinTier = "BIG" | "MEGA";

/** The celebration a win earns, or null (below BIG_WIN_X x the spin's cost). */
export function winTier(win: number, cost: number): WinTier | null {
  if (cost <= 0) return null;
  const x = win / cost;
  return x >= MEGA_WIN_X ? "MEGA" : x >= BIG_WIN_X ? "BIG" : null;
}

const ART = "/symbols/gemTemple/game/";
const TITLE: Record<WinTier, string> = { BIG: `${ART}bigwin.webp`, MEGA: `${ART}megawin.webp` };
/** How long the amount counts, then how long it stays. */
const COUNT_MS: Record<WinTier, number> = { BIG: 2600, MEGA: 4400 };
const HOLD_MS = 2000;
/** The rays' colour: gold for BIG, purple-gold for MEGA. */
const RAYS: Record<WinTier, string> = { BIG: "255,214,110", MEGA: "214,140,255" };

const GOLD_TEXT: React.CSSProperties = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffe27a 40%, #f0a81a 75%, #b86a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  filter: "drop-shadow(0 4px 0 #4a1800) drop-shadow(0 0 12px rgba(0,0,0,0.6))",
  fontFamily: "'Arial Black', Arial, sans-serif",
};

/**
 * Big Win / Mega Win: a flash, turning rays of light and a glow behind the title (the game's bigWin /
 * megaWin art), sparkles and falling gold coins, and the win counting up on the win card. A Mega Win
 * starts as a Big Win and flashes into MEGA once the count passes the Big amount. Tap: the count
 * jumps to the end; tap again (or wait) to close. Display only — the win is already paid.
 */
export function BigWinScreen({ tier, amount, cost, onDone }: { tier: WinTier; amount: number; cost: number; onDone: () => void }) {
  const [shown, setShown] = useState(0);
  const [phase, setPhase] = useState<WinTier>("BIG");
  const [done, setDone] = useState(false);
  const [closing, setClosing] = useState(false);
  const [flashKey, setFlashKey] = useState(0);
  const skipRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const coins = useMemo(
    () =>
      Array.from({ length: tier === "MEGA" ? 46 : 30 }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        delay: Math.random() * 2.2,
        duration: 1.5 + Math.random() * 1.3,
        size: 26 + Math.random() * 26,
        spin: 0.4 + Math.random() * 0.6,
      })),
    [tier]
  );
  const sparkles = useMemo(
    () =>
      Array.from({ length: 26 }, (_, i) => ({
        id: i,
        left: 18 + Math.random() * 64,
        top: 8 + Math.random() * 70,
        delay: Math.random() * 1.8,
        size: 10 + Math.random() * 18,
      })),
    []
  );

  // count up (ease-out), with coin ticks; a Mega Win turns MEGA as it passes the Big amount
  useEffect(() => {
    sound.playCelebration("BIG WIN");
    const total = COUNT_MS[tier];
    const megaAt = tier === "MEGA" ? Math.min(amount * 0.85, cost * MEGA_WIN_X) : Infinity;
    const start = performance.now();
    let raf = 0;
    let lastTick = 0;
    let ticks = 0;
    let mega = false;
    const step = (now: number) => {
      const t = skipRef.current ? 1 : Math.min(1, Math.max(0, (now - start) / total));
      const value = t < 1 ? amount * (1 - Math.pow(1 - t, 2.2)) : amount;
      setShown(value);
      if (!mega && value >= megaAt) {
        mega = true;
        setPhase("MEGA");
        setFlashKey((k) => k + 1);
        sound.playCelebration("MEGA WIN");
      }
      if (t < 1 && now - lastTick > 110) {
        lastTick = now;
        sound.playCoinTick(ticks++);
      }
      if (t < 1) raf = requestAnimationFrame(step);
      else {
        sound.playCoinDing();
        setDone(true);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [tier, amount, cost]);

  // after the count, it stays a moment, then fades out
  useEffect(() => {
    if (!done) return;
    const hold = window.setTimeout(() => setClosing(true), HOLD_MS);
    return () => window.clearTimeout(hold);
  }, [done]);
  useEffect(() => {
    if (!closing) return;
    const id = window.setTimeout(() => onDoneRef.current(), 350);
    return () => window.clearTimeout(id);
  }, [closing]);

  const rays = RAYS[phase];

  return (
    <div
      className={`absolute inset-0 z-50 cursor-pointer overflow-hidden transition-opacity duration-300 ${closing ? "opacity-0" : "opacity-100"}`}
      onClick={() => (done ? setClosing(true) : (skipRef.current = true))}
    >
      <style>{BIG_WIN_CSS}</style>
      {/* the game darkens behind */}
      <div className="sw-fade absolute inset-0 bg-[rgba(12,5,0,0.62)]" />

      {/* light: turning rays (two layers, opposite ways), a pulsing glow, behind the title */}
      <div className="absolute left-1/2 top-[235px] h-0 w-0">
        <div
          className="sw-rays absolute"
          style={{
            left: -900,
            top: -900,
            width: 1800,
            height: 1800,
            background: `repeating-conic-gradient(from 0deg, rgba(${rays},0.42) 0deg 7deg, rgba(${rays},0) 7deg 18deg)`,
            WebkitMaskImage: "radial-gradient(circle, #000 0%, rgba(0,0,0,0.8) 22%, transparent 58%)",
            maskImage: "radial-gradient(circle, #000 0%, rgba(0,0,0,0.8) 22%, transparent 58%)",
          }}
        />
        <div
          className="sw-rays-back absolute"
          style={{
            left: -700,
            top: -700,
            width: 1400,
            height: 1400,
            background: `repeating-conic-gradient(from 9deg, rgba(255,250,220,0.22) 0deg 4deg, rgba(255,250,220,0) 4deg 24deg)`,
            WebkitMaskImage: "radial-gradient(circle, #000 0%, transparent 55%)",
            maskImage: "radial-gradient(circle, #000 0%, transparent 55%)",
          }}
        />
        <div
          className="sw-glow absolute rounded-full"
          style={{ left: -380, top: -300, width: 760, height: 600, background: `radial-gradient(ellipse, rgba(255,246,200,0.95) 0%, rgba(${rays},0.55) 30%, rgba(${rays},0) 68%)` }}
        />
      </div>

      {/* sparkles twinkling round the title */}
      {sparkles.map((s) => (
        <div
          key={s.id}
          className="sw-sparkle absolute"
          style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size, animationDelay: `${s.delay}s` }}
        />
      ))}

      {/* gold coins falling */}
      {coins.map((c) => (
        <div
          key={c.id}
          className="sw-coin absolute top-0"
          style={{ left: `${c.left}%`, width: c.size, height: c.size, animationDelay: `${c.delay}s`, animationDuration: `${c.duration}s, ${c.spin}s` }}
        />
      ))}

      {/* the title slams in (again as MEGA for a Mega Win) */}
      <div className="absolute left-1/2 top-[235px] -translate-x-1/2 -translate-y-1/2">
        <img key={phase} src={TITLE[phase]} alt={phase === "MEGA" ? "Mega Win" : "Big Win"} className="sw-title block w-[500px] max-w-none" draggable={false} />
      </div>

      {/* the win card, the amount counting on its red bar */}
      <div className="sw-card absolute left-1/2 top-[392px] w-[720px] -translate-x-1/2">
        <img src={`${ART}wincard.webp`} alt="" className="block w-full" draggable={false} />
        <div className="absolute inset-x-[16%] flex items-center justify-center" style={{ top: "51%", height: "34%" }}>
          <div className={`text-[62px] font-black leading-none tabular-nums ${done ? "sw-punch" : ""}`} style={GOLD_TEXT}>
            {shown.toFixed(2)}
          </div>
        </div>
      </div>

      {/* a white flash as it opens, and as it turns MEGA */}
      <div key={`flash${flashKey}`} className="sw-flash pointer-events-none absolute inset-0 bg-white" />
    </div>
  );
}

const BIG_WIN_CSS = `
@keyframes swFade { from { opacity: 0 } to { opacity: 1 } }
.sw-fade { animation: swFade .3s ease-out both }
@keyframes swFlash { 0% { opacity: .9 } 100% { opacity: 0 } }
.sw-flash { animation: swFlash .55s ease-out both }
@keyframes swSpin { to { transform: rotate(360deg) } }
.sw-rays { animation: swSpin 16s linear infinite, swFade .5s ease-out both }
.sw-rays-back { animation: swSpin 24s linear infinite reverse, swFade .7s ease-out both }
@keyframes swGlow { 0%,100% { transform: scale(.92); opacity: .85 } 50% { transform: scale(1.06); opacity: 1 } }
.sw-glow { animation: swGlow 1.4s ease-in-out infinite }
@keyframes swTitle {
  0% { transform: scale(2.4); opacity: 0 }
  45% { transform: scale(.9); opacity: 1 }
  65% { transform: scale(1.07) }
  80% { transform: scale(.98) }
  100% { transform: scale(1) }
}
@keyframes swBreathe { 0%,100% { transform: scale(1) } 50% { transform: scale(1.045) } }
.sw-title { animation: swTitle .6s cubic-bezier(.2,.8,.3,1) both, swBreathe 1.3s ease-in-out .6s infinite; filter: drop-shadow(0 10px 18px rgba(0,0,0,.55)) }
@keyframes swCard { 0% { transform: translate(-50%, 80px) scale(.6); opacity: 0 } 100% { transform: translate(-50%, 0) scale(1); opacity: 1 } }
.sw-card { animation: swCard .45s cubic-bezier(.2,.9,.3,1.2) .25s both }
@keyframes swPunch { 0% { transform: scale(1) } 40% { transform: scale(1.18) } 100% { transform: scale(1) } }
.sw-punch { animation: swPunch .4s ease-out both }
@keyframes swTwinkle { 0%,100% { transform: scale(0) rotate(0deg); opacity: 0 } 50% { transform: scale(1) rotate(45deg); opacity: 1 } }
.sw-sparkle {
  background: radial-gradient(circle, #fff 0%, rgba(255,240,180,.9) 18%, transparent 60%);
  clip-path: polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%);
  animation: swTwinkle 1.6s ease-in-out infinite both;
}
@keyframes swFall { 0% { transform: translateY(-80px); opacity: 0 } 10% { opacity: 1 } 100% { transform: translateY(800px); opacity: 1 } }
@keyframes swFlip { 0%,100% { scale: 1 1 } 50% { scale: .15 1 } }
.sw-coin {
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #fff6c0 0%, #ffd24a 30%, #e09a10 62%, #9a5a00 100%);
  box-shadow: inset 0 0 0 3px rgba(255,236,150,.85), inset 0 0 0 6px rgba(170,95,0,.7), 0 3px 6px rgba(0,0,0,.45);
  animation-name: swFall, swFlip;
  animation-timing-function: cubic-bezier(.4,0,.8,.6), linear;
  animation-iteration-count: infinite, infinite;
  animation-fill-mode: both;
}
`;
