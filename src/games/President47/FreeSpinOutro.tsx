import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useFitScale } from "../shared/useFitScale";
import { CountUpAmount } from "../shared/CountUpAmount";
import { useCardFanfare } from "../shared/sound/useCardFanfare";

const GOLD_TEXT: CSSProperties = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 80%, #a85a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  filter: "drop-shadow(0 4px 0 #5a1a00) drop-shadow(0 10px 18px rgba(0,0,0,0.7))",
};

/** "Free games over" banner — the round's total (the triggering spin's own win included). Stays
 * up until tapped; the total is added to the balance then (see the game's collect handler). */
export function FreeSpinOutro({
  roundWin,
  triggerWin = 0,
  gamesPlayed,
  onDismiss,
}: {
  roundWin: number;
  triggerWin?: number;
  gamesPlayed: number;
  onDismiss: () => void;
}) {
  useCardFanfare("total");
  const [dismissing, setDismissing] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const fitScale = useFitScale([contentRef]);

  useEffect(() => {
    if (!dismissing) return;
    const t = window.setTimeout(onDismiss, 300);
    return () => window.clearTimeout(t);
  }, [dismissing, onDismiss]);

  return (
    <div
      className={`fixed inset-0 z-[100] flex cursor-pointer items-center justify-center bg-black/75 transition-opacity duration-300 ${
        dismissing ? "opacity-0" : "opacity-100"
      }`}
      onClick={() => setDismissing(true)}
      role="button"
      tabIndex={0}
    >
      <div ref={contentRef} style={fitScale < 1 ? { transform: `scale(${fitScale})` } : undefined}>
        <div
          className="flex flex-col items-center rounded-[36px] border-[6px] border-[#ffd23f] px-20 pb-10 pt-9"
          style={{
            background: "radial-gradient(ellipse at 50% 0%, #2b4fc4 0%, #1b2a7a 45%, #0b0f33 100%)",
            boxShadow: "0 0 0 4px #7a3d00, 0 0 60px rgba(255,210,63,0.55), inset 0 0 40px rgba(0,0,0,0.5)",
          }}
        >
          <div className="text-[40px] font-black italic tracking-wider text-white" style={{ textShadow: "0 3px 0 #9b1035, 0 6px 14px rgba(0,0,0,0.7)" }}>
            CONGRATULATIONS
          </div>
          <div className="mt-3 text-[56px] font-black italic leading-none tracking-wider" style={GOLD_TEXT}>BIG WIN</div>
          <div className="text-[120px] font-black leading-none" style={GOLD_TEXT}>
            <CountUpAmount value={roundWin} />
          </div>
          {gamesPlayed > 0 && (
            <div className="mt-5 rounded-full border border-[#ffd23f]/60 bg-black/40 px-6 py-2 text-[22px] font-bold text-[#ffe48a]">
              in {gamesPlayed} free game{gamesPlayed === 1 ? "" : "s"}
              {triggerWin > 0 && ` (incl. ${triggerWin.toFixed(2)} from the trigger spin)`}
            </div>
          )}
          <div className="mt-6 animate-pulse text-[22px] font-bold text-white/80">Tap to collect</div>
        </div>
      </div>
    </div>
  );
}
