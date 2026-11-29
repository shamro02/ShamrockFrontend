import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useFitScale } from "../useFitScale";
import * as sound from "../sound/soundEngine";
import { JACKPOT_COIN_URL, type JackpotTierKey } from "./jackpotApi";

const GOLD_TEXT: CSSProperties = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 80%, #a85a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  filter: "drop-shadow(0 4px 0 #5a1a00) drop-shadow(0 10px 18px rgba(0,0,0,0.7))",
};

/** How long the card stays up before collecting by itself. */
const AUTO_COLLECT_MS = 8_000;

/** The fanfare by tier: Mini a big win, Minor / Major a mega win, Jackpot the full one. */
const fanfareOf = (tier: JackpotTierKey) => (tier === "jackpot" ? "JACKPOT" : tier === "mini" ? "BIG WIN" : "MEGA WIN");

/** A game's colours for the card (default: Crazy 7's blue and gold, as its "Free games complete" banner). */
export interface JackpotCardTheme {
  background: string;
  border: string;
  rim: string;
}

const DEFAULT_THEME: JackpotCardTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #2b4fc4 0%, #1b2a7a 45%, #0b0f33 100%)",
  border: "#ffd23f",
  rim: "#7a3d00",
};

/**
 * The jackpot award card (every slot game) — as Crazy 7's "Free games complete" banner (FreeSpinOutro):
 * the tier's coin, "CONGRATULATIONS!", "You won the MINI award" and the amount counting up, over a
 * shower of the tier's coins, with a fanfare. Tap (or wait) to collect: coins tick into the balance
 * and `onCollect` adds the amount.
 */
export function JackpotWinCard({
  tier,
  label,
  amount,
  onCollect,
  theme = DEFAULT_THEME,
  autoCollect = true,
}: {
  tier: JackpotTierKey;
  label: string;
  amount: number;
  onCollect: () => void;
  theme?: JackpotCardTheme;
  /** false: it stays up until the player clicks it. */
  autoCollect?: boolean;
}) {
  const [shown, setShown] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const fitScale = useFitScale([contentRef]);
  const doneRef = useRef(false);

  // fanfare + the amount counting up
  useEffect(() => {
    sound.resumeAudio();
    sound.playCelebration(fanfareOf(tier));
    const start = performance.now();
    let id = 0;
    const step = (now: number) => {
      const t = Math.min((now - start) / 1500, 1);
      setShown(Math.round(amount * (1 - Math.pow(1 - t, 3)) * 100) / 100);
      if (t < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [tier, amount]);

  const collect = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setShown(amount);
    setLeaving(true);
    // coins tick into the balance, then the ding
    for (let i = 0; i < 12; i++) window.setTimeout(() => sound.playCoinTick(i), i * 60);
    window.setTimeout(() => {
      sound.playCoinDing();
      onCollect();
    }, 12 * 60 + 80);
  };

  useEffect(() => {
    if (!autoCollect) return;
    const id = window.setTimeout(collect, AUTO_COLLECT_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const coins = useMemo(
    () =>
      Array.from({ length: 34 }, (_, i) => ({
        key: i,
        left: Math.random() * 100,
        delay: Math.random() * 2,
        duration: 2 + Math.random() * 1.6,
        size: 34 + Math.random() * 40,
        spin: (Math.random() < 0.5 ? -1 : 1) * (180 + Math.random() * 540),
      })),
    []
  );

  // drawn straight on the page (a portal), so it covers the whole screen — inside the game's scaled
  // card a `fixed` layer would only cover the game
  return createPortal(
    <div
      className={`fixed inset-0 z-[100] flex cursor-pointer items-center justify-center overflow-hidden bg-black/75 transition-opacity duration-500 ${
        leaving ? "opacity-0" : "opacity-100"
      }`}
      onClick={collect}
      role="button"
      tabIndex={0}
      aria-label={`${label} award won — tap to collect`}
    >
      <style>{CARD_CSS}</style>

      {/* a shower of the tier's coins */}
      <div className="pointer-events-none absolute inset-0">
        {coins.map((c) => (
          <img
            key={c.key}
            src={JACKPOT_COIN_URL[tier]}
            alt=""
            className="absolute"
            style={{
              left: `${c.left}%`,
              top: -90,
              width: c.size,
              animation: `c7-jp-coin-fall ${c.duration}s linear ${c.delay}s infinite`,
              ["--spin" as string]: `${c.spin}deg`,
            }}
          />
        ))}
      </div>

      <div ref={contentRef} style={fitScale < 1 ? { transform: `scale(${fitScale})` } : undefined}>
        <div
          className="relative flex flex-col items-center rounded-[36px] border-[6px] px-20 pb-10 pt-24"
          style={{
            background: theme.background,
            borderColor: theme.border,
            boxShadow: `0 0 0 4px ${theme.rim}, 0 0 60px rgba(255,210,63,0.55), inset 0 0 40px rgba(0,0,0,0.5)`,
            animation: "c7-jp-card-in 0.6s cubic-bezier(.2,1.4,.4,1) both",
          }}
        >
          {/* the tier's coin, sitting on top of the card */}
          <img
            src={JACKPOT_COIN_URL[tier]}
            alt={label}
            className="absolute left-1/2 top-0 w-[190px] -translate-x-1/2 -translate-y-1/2"
            style={{ filter: "drop-shadow(0 0 24px rgba(255,210,63,0.9))", animation: "c7-jp-coin-glow 0.9s ease-in-out infinite alternate" }}
          />
          <div className="text-[48px] font-black italic tracking-wider text-white" style={{ textShadow: "0 3px 0 #9b1035, 0 6px 14px rgba(0,0,0,0.7)" }}>
            CONGRATULATIONS!
          </div>
          <div className="mt-3 text-[30px] font-bold text-white/85">
            YOU WON THE <span className="text-[#ffe48a]">{label.toUpperCase()}</span> AWARD
          </div>
          <div className="mt-2 text-[120px] font-black leading-none tabular-nums" style={GOLD_TEXT}>
            {shown.toFixed(2)}
          </div>
          <div className="mt-6 animate-pulse text-[22px] font-bold text-white/80">Tap to collect</div>
        </div>
      </div>
    </div>,
    document.body
  );
}

const CARD_CSS = `
@keyframes c7-jp-card-in { from { transform: scale(0.3); opacity: 0 } to { transform: scale(1); opacity: 1 } }
@keyframes c7-jp-coin-glow { from { transform: translate(-50%, -50%) scale(1) } to { transform: translate(-50%, -50%) scale(1.07) } }
@keyframes c7-jp-coin-fall { from { transform: translateY(0) rotate(0deg) } to { transform: translateY(115vh) rotate(var(--spin)) } }
`;
