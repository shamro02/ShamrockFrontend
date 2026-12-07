import { useEffect, useRef, useState, type CSSProperties } from "react";
import gsap from "gsap";
import { symbolUrl } from "./pixi/symbols";
import type { BonusStart } from "./api";
import { useCardFanfare } from "../shared/sound/useCardFanfare";

const GOLD_TEXT: CSSProperties = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 80%, #a85a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  filter: "drop-shadow(0 4px 0 #5a1a00) drop-shadow(0 10px 18px rgba(0,0,0,0.7))",
};

const STEP_MS = 420;

/**
 * The Brick Bonus intro: the trigger bricks are collected one by one, then each collect round
 * reveals one more brick, all adding up to the Brick Value; then the free spins are announced.
 * A tap while it plays skips to the end; once done, a tap (or SPIN) starts the free spins.
 */
export function BrickBonusIntro({
  start,
  bet,
  startRequested,
  onDismiss,
  frameStyle,
}: {
  start: BonusStart;
  bet: number;
  startRequested: boolean;
  onDismiss: () => void;
  frameStyle?: CSSProperties;
}) {
  useCardFanfare("start");
  const bricks = [...start.triggerValues.map((v) => ({ value: v, draw: false })), ...start.collectDraws.map((v) => ({ value: v, draw: true }))];
  const [shown, setShown] = useState(0);
  const [dismissing, setDismissing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const done = shown >= bricks.length;
  const total = bricks.slice(0, shown).reduce((s, b) => s + b.value, 0);
  const money = (x: number) => (x * bet).toFixed(2);

  useEffect(() => {
    if (panelRef.current) gsap.fromTo(panelRef.current, { scale: 0.4, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.45, ease: "back.out(1.6)" });
  }, []);

  useEffect(() => {
    if (done) return;
    const id = window.setTimeout(() => setShown((n) => n + 1), shown === 0 ? 600 : STEP_MS);
    return () => window.clearTimeout(id);
  }, [shown, done]);

  useEffect(() => {
    if (startRequested) {
      if (done) setDismissing(true);
      else setShown(bricks.length);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startRequested]);

  useEffect(() => {
    if (!dismissing) return;
    if (!panelRef.current) {
      onDismiss();
      return;
    }
    gsap.to(panelRef.current, { scale: 0.4, opacity: 0, duration: 0.35, ease: "power2.in", onComplete: onDismiss });
  }, [dismissing, onDismiss]);

  const collectIndex = Math.max(0, shown - start.triggerValues.length);

  return (
    <div
      className={`absolute z-30 flex cursor-pointer items-center justify-center bg-black/75 transition-opacity duration-300 ${dismissing ? "opacity-0" : "opacity-100"}`}
      style={frameStyle ?? { inset: 0 }}
      onClick={() => (done ? setDismissing(true) : setShown(bricks.length))}
      role="button"
      tabIndex={0}
      aria-label="Start free spins"
    >
      <div
        ref={panelRef}
        className="relative flex min-w-[1100px] flex-col items-center rounded-[36px] border-[6px] border-[#ffd23f] px-20 pb-10 pt-8"
        style={{
          background: "radial-gradient(ellipse at 50% 0%, #c0261c 0%, #7a0f0a 50%, #2a0302 100%)",
          boxShadow: "0 0 0 4px #7a3d00, 0 0 60px rgba(255,210,63,0.55), inset 0 0 40px rgba(0,0,0,0.5)",
        }}
      >
        <div className="text-[52px] font-black italic tracking-wider" style={GOLD_TEXT}>
          GOLD BRICK BONUS
        </div>
        <div className="mt-1 h-[34px] text-[26px] font-bold text-white/85">
          {shown < start.triggerValues.length
            ? "Collecting Gold Bricks…"
            : start.collectDraws.length > 0 && !done
              ? `Collect round ${Math.min(collectIndex + 1, start.collectDraws.length)} / ${start.collectDraws.length}`
              : start.collectDraws.length > 0
                ? `${start.triggerValues.length} bricks + ${start.collectDraws.length} collect round${start.collectDraws.length === 1 ? "" : "s"}`
                : `${start.triggerValues.length} bricks collected`}
        </div>

        <div className="my-6 flex max-w-[1300px] flex-wrap items-center justify-center gap-4">
          {bricks.map((b, i) => (
            <div
              key={i}
              className="relative flex h-[110px] w-[150px] items-center justify-center transition-all duration-300"
              style={{ opacity: i < shown ? 1 : 0.15, transform: i < shown ? "scale(1)" : "scale(0.7)" }}
            >
              <img src={symbolUrl("BRICK")} alt="" className="h-full w-full object-contain" style={{ filter: b.draw ? "drop-shadow(0 0 14px #7cf)" : "drop-shadow(0 0 12px rgba(255,210,63,0.9))" }} />
              <span
                className="absolute bottom-[-8px] rounded-full bg-black/70 px-3 text-[22px] font-black text-[#fff3b0]"
                style={{ textShadow: "0 2px 3px #000" }}
              >
                {i < shown ? money(b.value) : "?"}
              </span>
            </div>
          ))}
        </div>

        <div className="text-[28px] font-bold text-white/80">BRICK VALUE</div>
        <div className="text-[110px] font-black leading-none tabular-nums" style={GOLD_TEXT}>
          {money(total)}
        </div>

        <div className="mt-6 h-[110px] text-center">
          {done && (
            <>
              <div className="text-[54px] font-black italic leading-none" style={GOLD_TEXT}>
                {start.freeSpins} FREE SPINS
              </div>
              <div className="mt-2 text-[24px] font-bold text-white/85">Every Gold Brick that lands pays the Brick Value</div>
            </>
          )}
        </div>
        <div className="mt-4 animate-pulse text-[24px] font-bold text-white/80">{done ? "Tap or press SPIN to start" : "Tap to skip"}</div>
      </div>
    </div>
  );
}
