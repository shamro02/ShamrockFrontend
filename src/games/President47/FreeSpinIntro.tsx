import { useEffect, useRef, useState, type CSSProperties } from "react";
import gsap from "gsap";
import { symbolUrl } from "./pixi/symbols";
import { useCardFanfare } from "../shared/sound/useCardFanfare";

const ZOOM_IN_S = 0.45;
const ZOOM_OUT_S = 0.35;

/** What started the round: how many Trumps / Jokers counted (0 if that kind didn't trigger) and
 * the free games awarded in total. */
export interface FreeGamesTrigger {
  trumps: number;
  jokers: number;
  games: number;
}

const GOLD_TEXT: CSSProperties = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 80%, #a85a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  filter: "drop-shadow(0 4px 0 #5a1a00) drop-shadow(0 10px 18px rgba(0,0,0,0.7))",
};

/** "Free games won" banner. Stays up until the player taps it or presses SPIN. */
export function FreeSpinIntro({
  trigger,
  onDismiss,
  startRequested = false,
  frameStyle,
}: {
  trigger: FreeGamesTrigger;
  onDismiss: () => void;
  startRequested?: boolean;
  frameStyle?: CSSProperties;
}) {
  useCardFanfare("start");
  const [dismissing, setDismissing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!panelRef.current) return;
    gsap.fromTo(panelRef.current, { scale: 0.4, opacity: 0 }, { scale: 1, opacity: 1, duration: ZOOM_IN_S, ease: "back.out(1.6)" });
  }, []);

  useEffect(() => {
    if (startRequested) setDismissing(true);
  }, [startRequested]);

  useEffect(() => {
    if (!dismissing) return;
    if (!panelRef.current) {
      onDismiss();
      return;
    }
    gsap.to(panelRef.current, { scale: 0.4, opacity: 0, duration: ZOOM_OUT_S, ease: "power2.in", onComplete: onDismiss });
  }, [dismissing, onDismiss]);

  const symbols = [
    ...Array.from({ length: Math.min(trigger.jokers, 5) }, () => "JOKER" as const),
    ...Array.from({ length: Math.min(trigger.trumps, 5) }, () => "TRUMP" as const),
  ];

  return (
    <div
      className={`absolute z-30 flex cursor-pointer items-center justify-center bg-black/75 transition-opacity duration-300 ${
        dismissing ? "opacity-0" : "opacity-100"
      }`}
      style={frameStyle ?? { inset: 0 }}
      onClick={() => setDismissing(true)}
      role="button"
      tabIndex={0}
      aria-label="Start free games"
    >
      <div
        ref={panelRef}
        className="relative flex flex-col items-center rounded-[36px] border-[6px] border-[#ffd23f] px-24 pb-12 pt-10"
        style={{
          background: "radial-gradient(ellipse at 50% 0%, #c81d4a 0%, #7a0f2e 45%, #2a0414 100%)",
          boxShadow: "0 0 0 4px #7a3d00, 0 0 60px rgba(255,210,63,0.55), inset 0 0 40px rgba(0,0,0,0.5)",
        }}
      >
        <div className="text-[44px] font-black italic tracking-wider text-white" style={{ textShadow: "0 3px 0 #1d3a8a, 0 6px 14px rgba(0,0,0,0.7)" }}>
          CONGRATULATIONS!
        </div>
        <div className="my-6 flex items-center gap-4">
          {symbols.map((s, i) => (
            <img
              key={i}
              src={symbolUrl(s)}
              alt=""
              className="h-[120px] w-[140px] rounded-lg object-contain"
              style={{ animation: `p47Bob 1.1s ease-in-out ${i * 0.12}s infinite`, filter: "drop-shadow(0 6px 10px rgba(0,0,0,0.6))" }}
            />
          ))}
        </div>
        <div className="text-[130px] font-black leading-none" style={GOLD_TEXT}>
          {trigger.games}
        </div>
        <div className="mt-1 text-[64px] font-black italic leading-none" style={GOLD_TEXT}>
          FREE GAMES
        </div>
        <div className="mt-8 animate-pulse text-[26px] font-bold text-white/85">Tap or press SPIN to start</div>
        <style>{`@keyframes p47Bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-12px); } }`}</style>
      </div>
    </div>
  );
}
