import { useEffect, useRef, useState } from "react";
import type { FeatureKind } from "./engine";
import { UI, symbolUrl } from "./symbols";
import { DISPLAY_FONT, GOLD_TEXT } from "./Overlays";
import * as sound from "../shared/sound/soundEngine";

/** The doors sliding shut, then the logo landing on them. */
const CLOSE_MS = 750;
const LOGO_MS = 450;
/** The logo alone on the shut doors, before the choices appear. */
const LOGO_HOLD_MS = 500;
/** The picked choice stays lit this long before the doors open. */
const PICKED_MS = 550;
const OPEN_MS = 900;

/**
 * Bonus Choice, over the whole game: the two door halves slide shut over the red coins, the logo
 * lands in the middle, the player picks (it waits for the click, no timer) Free Spins or Fortune (the "vault" feature), and the doors
 * open on the bonus. `onChoose` runs while the doors are still shut, so the game changes behind them;
 * `onOpened` once they're out of the way.
 */
export function BonusDoors({
  freeSpins,
  fortuneSpins,
  redTotal,
  forced,
  onChoose,
  onOpened,
}: {
  freeSpins: number;
  fortuneSpins: number;
  redTotal: number;
  forced: FeatureKind | null;
  onChoose: (kind: FeatureKind) => void;
  onOpened: () => void;
}) {
  const [stage, setStage] = useState<"closing" | "choose" | "picked" | "opening">("closing");
  const [chosen, setChosen] = useState<FeatureKind | null>(null);
  const cb = useRef({ onChoose, onOpened });
  cb.current = { onChoose, onOpened };

  useEffect(() => {
    const ids = [
      window.setTimeout(() => sound.playDrumBeat(), CLOSE_MS * 0.8),
      window.setTimeout(() => sound.playCoinDing(), CLOSE_MS + LOGO_MS * 0.7),
      window.setTimeout(() => setStage("choose"), CLOSE_MS + LOGO_MS + LOGO_HOLD_MS),
    ];
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, []);

  useEffect(() => {
    if (stage === "picked" && chosen) {
      const id = window.setTimeout(() => {
        cb.current.onChoose(chosen);
        sound.playCardFanfare("start");
        setStage("opening");
      }, PICKED_MS);
      return () => window.clearTimeout(id);
    }
    if (stage === "opening") {
      const id = window.setTimeout(() => cb.current.onOpened(), OPEN_MS);
      return () => window.clearTimeout(id);
    }
  }, [stage, chosen]);

  const choose = (kind: FeatureKind) => {
    if (stage !== "choose") return;
    sound.resumeAudio();
    sound.playWinChime();
    setChosen(kind);
    setStage("picked");
  };

  const opening = stage === "opening";
  const showChoices = stage === "choose" || stage === "picked";
  const options: { kind: FeatureKind; title: string; face: string; coins: string[]; lines: string[] }[] = [
    {
      kind: "free",
      title: `${freeSpins} FREE SPINS`,
      face: "linear-gradient(180deg, #2f7cf0 0%, #123c9c 60%, #081f5c 100%)",
      coins: [symbolUrl("GOLD"), symbolUrl("GOLD"), symbolUrl("GOLD")],
      lines: ["Gold coin points add up", "Gold coins add spins", "Full Board Bonus chance"],
    },
    {
      kind: "vault",
      title: "FORTUNE",
      face: "linear-gradient(180deg, #1fa85c 0%, #0b6336 60%, #04301a 100%)",
      coins: [symbolUrl("RED"), symbolUrl("GREEN"), symbolUrl("GOLD")],
      lines: [`${fortuneSpins} spins`, "Every coin sticks", "Gold & green collect"],
    },
  ];

  return (
    <div className="absolute inset-0 z-50 overflow-hidden" style={{ fontFamily: DISPLAY_FONT }}>
      <style>{KEYFRAMES}</style>
      {(["left", "right"] as const).map((side) => (
        <div
          key={side}
          className="absolute top-0 h-full w-1/2"
          style={{
            [side]: 0,
            animation: opening ? `flOpen-${side} ${OPEN_MS}ms cubic-bezier(0.6, 0, 0.5, 1) both` : `flClose-${side} ${CLOSE_MS}ms both`,
            willChange: "transform",
          }}
        >
          <img
            src={UI.doorLeaf}
            alt=""
            draggable={false}
            className="block h-full w-full select-none"
            style={{ transform: side === "right" ? "scaleX(-1)" : undefined }}
          />
          {/* the dark seam where the halves meet */}
          <div
            className="absolute inset-y-0 w-[16px]"
            style={{ [side === "left" ? "right" : "left"]: 0, background: `linear-gradient(to ${side}, rgba(40,0,0,0.9), rgba(40,0,0,0))` }}
          />
        </div>
      ))}

      <img
        src={UI.doorLogo}
        alt=""
        draggable={false}
        className="pointer-events-none absolute left-1/2 top-1/2 h-[560px] w-[560px] select-none"
        style={{
          margin: "-280px 0 0 -280px",
          filter: "drop-shadow(0 16px 18px rgba(50,0,0,0.75))",
          animation: opening ? "flLogoOut 350ms ease-in both" : `flLogoIn ${LOGO_MS}ms cubic-bezier(0.3, 0, 0.4, 1) ${CLOSE_MS}ms both`,
        }}
      />

      <div
        className="absolute inset-0 transition-opacity duration-300"
        style={{ opacity: showChoices ? 1 : 0, pointerEvents: stage === "choose" ? undefined : "none", visibility: stage === "closing" ? "hidden" : undefined }}
      >
        <div className="absolute inset-x-0 top-[170px] flex flex-col items-center">
          <div className="rounded-[36px] px-9 py-8" style={{ background: "radial-gradient(ellipse at center, rgba(60,0,0,0.85) 0%, rgba(60,0,0,0.6) 100%)", boxShadow: "0 0 0 5px #ffd23f, 0 12px 24px rgba(40,0,0,0.6)" }}>
            <div className="whitespace-nowrap text-[68px] font-black italic leading-none" style={GOLD_TEXT}>
              CHOOSE YOUR BONUS
            </div>
            <div className="mt-6 flex items-center justify-center gap-4 text-[40px] font-black text-white" style={{ textShadow: "0 3px 0 #3a0000" }}>
              <img src={symbolUrl("RED")} alt="" className="h-[64px] w-[64px]" />
              RED COINS PAY <span style={GOLD_TEXT}>{redTotal.toFixed(2)}</span>
            </div>
          </div>
        </div>

        <div className="absolute inset-x-0 top-[1300px] flex flex-col items-center">
          <div className="flex gap-8">
            {options.map((o) => {
              const off = forced !== null && forced !== o.kind;
              return (
                <button
                  key={o.kind}
                  type="button"
                  disabled={off || stage !== "choose"}
                  onClick={() => choose(o.kind)}
                  className="flex h-[440px] w-[490px] flex-col items-center justify-center rounded-[40px] border-[8px] border-[#ffd23f] transition-[transform,filter] duration-200 enabled:hover:scale-[1.04] enabled:active:scale-95 disabled:cursor-default"
                  style={{
                    background: o.face,
                    boxShadow: "0 0 0 4px #5a2a00, 0 16px 30px rgba(40,0,0,0.7), inset 0 6px 10px rgba(255,255,255,0.35)",
                    filter: off || (chosen && chosen !== o.kind) ? "brightness(0.4)" : undefined,
                    transform: chosen === o.kind ? "scale(1.06)" : undefined,
                  }}
                >
                  <div className="flex -space-x-5">
                    {o.coins.map((src, i) => (
                      <img key={i} src={src} alt="" draggable={false} className="h-[130px] w-[130px] select-none" />
                    ))}
                  </div>
                  <div className="mt-4 whitespace-nowrap text-[50px] font-black leading-none" style={GOLD_TEXT}>
                    {o.title}
                  </div>
                  <ul className="mt-6 space-y-1 text-center text-[26px] font-bold leading-snug text-[#fff3c8]" style={{ textShadow: "0 2px 3px rgba(0,0,0,0.8)" }}>
                    {o.lines.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </button>
              );
            })}
          </div>
          <div className="mt-9 rounded-full bg-[#3a0000]/80 px-8 py-2 text-[28px] font-bold text-white">
            {chosen ? "Good luck!" : forced ? "Tap to start" : "Tap one to choose"}
          </div>
        </div>
      </div>
    </div>
  );
}

// Closing: speeds up, hits the middle, gives a little, settles.
const KEYFRAMES = `
  @keyframes flClose-left { 0% { transform: translateX(-102%); animation-timing-function: cubic-bezier(.5,0,.9,.6) } 78% { transform: translateX(0) } 88% { transform: translateX(-2.5%) } 100% { transform: translateX(0) } }
  @keyframes flClose-right { 0% { transform: translateX(102%); animation-timing-function: cubic-bezier(.5,0,.9,.6) } 78% { transform: translateX(0) } 88% { transform: translateX(2.5%) } 100% { transform: translateX(0) } }
  @keyframes flOpen-left { from { transform: translateX(0) } to { transform: translateX(-102%) } }
  @keyframes flOpen-right { from { transform: translateX(0) } to { transform: translateX(102%) } }
  @keyframes flLogoIn { 0% { opacity: 0; transform: scale(2.4) } 60% { opacity: 1; transform: scale(0.93) } 100% { opacity: 1; transform: scale(1) } }
  @keyframes flLogoOut { from { opacity: 1; transform: scale(1) } to { opacity: 0; transform: scale(1.35) } }
`;
