import { type ReactNode, useEffect, useRef, useState } from "react";
import { JackpotInfo, JackpotRecordsTab } from "./jackpotApi";
import { SlotJackpot } from "./SlotJackpot";
import type { JackpotCardTheme } from "./JackpotWinCard";
import { JackpotTierGroup } from "./JackpotTicker";
import { JackpotRecords } from "./JackpotRecords";
import { useJackpot } from "./useJackpot";

/** The bar and the Jackpot Record screen are laid out at this size, then scaled to each game. */
const BASE_WIDTH = 1672;
/** The bar's height at BASE_WIDTH (its pills, padding and shadow). */
const BAR_HEIGHT = 72;

/** How tall the jackpot bar is in a game card `cardWidth` design px wide — anything at the top of
 * the game (its Home button) goes below this, so it never sits on the bar. */
export function jackpotBarHeight(cardWidth: number): number {
  return Math.ceil((cardWidth / BASE_WIDTH) * BAR_HEIGHT);
}
const BASE_HEIGHT = 941;

interface JackpotBarProps {
  info: JackpotInfo | null;
  /** Lets a game pause autoplay while the Jackpot Record screen is open. */
  onRecordsOpenChange?: (open: boolean) => void;
  /** Widens the see-through notch to the full room between the tier groups, for a game whose art
   * has a wider title under the bar (Buffalo 777's "FREE 10 GAMES", the 777 FRUITS logo). */
  wideNotch?: boolean;
}

/** Clip paths for the blue bar: the notch's top corners, then its bottom corners. */
const NOTCH_CLIP = "polygon(0 0, 38% 0, 35.5% 100%, 64.5% 100%, 62% 0, 100% 0, 100% 100%, 0 100%)";
/** As wide as the bar can open without cutting into the tier groups (each ~554px of the 1672). */
const WIDE_NOTCH_CLIP = "polygon(0 0, 35.1% 0, 34.6% 100%, 65.4% 100%, 64.9% 0, 100% 0, 100% 100%, 0 100%)";

/**
 * The shared jackpot bar across the top of every pool game — Jackpot + Major on the left, a
 * see-through gap in the middle for the game's logo, Minor + Mini on the right, on a blue bar with
 * a sloped notch. Tapping a tier opens the Jackpot Record screen on that tier's tab.
 *
 * Drop it anywhere inside the game's scaled card (the `relative` element sized to the game's
 * design width/height): it measures that card and scales itself to fit, so it works whatever the
 * game's design size is.
 */
export function JackpotBar({ info, onRecordsOpenChange, wideNotch = false }: JackpotBarProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: BASE_WIDTH, height: BASE_HEIGHT });
  const [recordsTab, setRecordsTab] = useState<JackpotRecordsTab | null>(null);

  // offsetWidth/Height are the card's design size — unaffected by the CSS scale on the card.
  useEffect(() => {
    const node = boxRef.current;
    if (!node) return;
    const measure = () => setBox({ width: node.offsetWidth || BASE_WIDTH, height: node.offsetHeight || BASE_HEIGHT });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [info?.inPool]);

  const recordsOpen = recordsTab !== null;
  useEffect(() => {
    onRecordsOpenChange?.(recordsOpen);
  }, [recordsOpen, onRecordsOpenChange]);

  if (!info?.inPool) return null;

  const barScale = box.width / BASE_WIDTH;
  const recordsScale = Math.min(box.width / BASE_WIDTH, box.height / BASE_HEIGHT);
  const left = info.tiers.filter((t) => t.key === "jackpot" || t.key === "major");
  const right = info.tiers.filter((t) => t.key === "minor" || t.key === "mini");

  return (
    // No z-index here on purpose: that would trap the Record screen below the game's own z-10
    // controls. The bar and the screen each carry their own z-index instead.
    <div ref={boxRef} className="pointer-events-none absolute inset-0">
      {/* Jackpot bar — edge to edge across the top of the game. */}
      <div
        className="absolute left-0 top-0 z-[9] flex items-center py-2"
        style={{
          width: BASE_WIDTH,
          paddingLeft: 20,
          paddingRight: 20,
          transform: `scale(${barScale})`,
          transformOrigin: "top left",
        }}
      >
        {/* Blue background (#1163D6 base) with a sloped, see-through notch in the middle for the
         * logo. The shadow sits on a wrapper because clip-path would cut off a shadow on the same
         * element. */}
        <div className="absolute inset-0" style={{ filter: "drop-shadow(0 3px 4px rgba(0,0,0,0.5))" }}>
          <div
            className="absolute inset-0"
            style={{
              background: "linear-gradient(180deg, #7cc4ff 0%, #2f86ea 12%, #1163D6 45%, #0b4fb0 80%, #083a85 100%)",
              clipPath: wideNotch ? WIDE_NOTCH_CLIP : NOTCH_CLIP,
            }}
          />
        </div>

        {/* Jackpot + Major */}
        <div className="relative flex-shrink-0">
          <JackpotTierGroup tiers={left} onTierClick={setRecordsTab} />
        </div>

        {/* Empty, transparent space so the game logo shows through */}
        <div className="flex-1" />

        {/* Minor + Mini */}
        <div className="relative flex-shrink-0">
          <JackpotTierGroup tiers={right} onTierClick={setRecordsTab} />
        </div>
      </div>

      {/* Jackpot Record screen, scaled to fit the game and centred, letterboxed in its own navy. */}
      {recordsTab && (
        <div className="pointer-events-auto absolute inset-0 z-[60] bg-[#030a1f]">
          <div
            className="absolute"
            style={{
              left: (box.width - BASE_WIDTH * recordsScale) / 2,
              top: (box.height - BASE_HEIGHT * recordsScale) / 2,
              width: BASE_WIDTH,
              height: BASE_HEIGHT,
              transform: `scale(${recordsScale})`,
              transformOrigin: "top left",
            }}
          >
            <JackpotRecords tiers={info.tiers} initialTab={recordsTab} onClose={() => setRecordsTab(null)} />
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Every slot game with the jackpot bar: runs the jackpot stream itself and renders the bar (a tier
 * whose hit is locked shows "in progress"); its players can be picked as winners. One line per game:
 * `<GameJackpotBar gameId="..." show="slot" busy={spinning} />`.
 *
 * How the win shows:
 *  - "slot": a slot game — when the jackpot picks this player, the congratulations card shows without
 *    a spin (after the spin playing, if any, has shown its result), and stays until clicked: that pays
 *    it into the balance. The game passes `busy` while a spin plays (SlotJackpot).
 *  - "simple" (default): just the bar.
 */
export function GameJackpotBar({
  gameId,
  onRecordsOpenChange,
  show = "simple",
  busy = false,
  theme,
  wideNotch = false,
  renderBar,
}: {
  gameId: string;
  onRecordsOpenChange?: (open: boolean) => void;
  show?: "simple" | "slot";
  busy?: boolean;
  theme?: JackpotCardTheme;
  /** See JackpotBar's wideNotch — for a game whose logo is wider than the normal notch. */
  wideNotch?: boolean;
  /** Draws the tiers in the game's own art instead of the bar (`info` is null until connected). */
  renderBar?: (info: JackpotInfo | null) => ReactNode;
}) {
  // only a slot game delivers a jackpot (shows its card); the others just show the bar
  const { info, pending, takePending, claim } = useJackpot(gameId, { canDeliver: show === "slot" });

  return (
    <>
      {renderBar ? renderBar(info) : <JackpotBar info={info} onRecordsOpenChange={onRecordsOpenChange} wideNotch={wideNotch} />}
      {show === "slot" && <SlotJackpot gameId={gameId} busy={busy} pending={pending} takePending={takePending} claim={claim} theme={theme} />}
    </>
  );
}
