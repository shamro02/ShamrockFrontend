import { useEffect, useRef, useState, type ReactNode } from "react";
import { Menu, Minus, Plus, Volume2, VolumeX, Zap } from "lucide-react";
import { SoundSettingsPopup, isSilent, useSoundSettings } from "../shared/SoundSettings";
import { useBalanceCountUp, useCountUp } from "../shared/useCountUp";
import { DISPLAY_FONT, GOLD_TEXT } from "./Overlays";

/**
 * The keys under the frame of the upright (1080x1920) layout: a big SPIN key with − and + beside it
 * and TURBO, AUTO, menu and sound in the corners. The shared GameController3rd is a wide bar whose
 * keys would be a few millimetres tall on an upright phone. BALANCE / WIN / BET are in the frame
 * (the readouts below, placed by the game).
 * Laid out in the card's design px, CONTROLS_WIDTH x CONTROLS_HEIGHT.
 */
export const CONTROLS_WIDTH = 1080;
export const CONTROLS_HEIGHT = 355;

/** Holding SPIN this long starts autoplay (same as the other games' control bar). */
const HOLD_FOR_AUTO_MS = 1000;

const SPIN_SIZE = 310;
const KEY_SIZE = 140;
const SPIN_AT = { x: 540, y: 178 };
const KEY_X = { left: 100, minus: 298, plus: 782, right: 980 };
const KEY_Y = { top: 83, middle: 178, bottom: 273 };

const GREEN_FACE = "linear-gradient(180deg, #23a868 0%, #0f6a42 50%, #063522 100%)";
const GOLD_FACE = "linear-gradient(180deg, #fff3b0 0%, #ffc21a 50%, #c27a00 100%)";

export interface PortraitControlsProps {
  onBetDecrease: () => void;
  onBetIncrease: () => void;
  betDecreaseDisabled: boolean;
  betIncreaseDisabled: boolean;
  turbo: boolean;
  onToggleTurbo: () => void;
  auto: boolean;
  onToggleAuto: () => void;
  autoDisabled: boolean;
  spinDisabled: boolean;
  onSpin: () => void;
  onMenu: () => void;
}

export function PortraitControls(p: PortraitControlsProps) {
  const [soundOpen, setSoundOpen] = useState(false);
  const silent = isSilent(useSoundSettings());

  const holdTimer = useRef(0);
  /** The press already turned autoplay on: its release isn't a spin too. */
  const heldRef = useRef(false);
  const latest = useRef(p);
  latest.current = p;
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);

  const startHold = () => {
    heldRef.current = false;
    window.clearTimeout(holdTimer.current);
    if (p.auto || p.autoDisabled || p.spinDisabled) return;
    holdTimer.current = window.setTimeout(() => {
      const now = latest.current;
      if (now.auto || now.autoDisabled || now.spinDisabled) return;
      heldRef.current = true;
      now.onToggleAuto();
    }, HOLD_FOR_AUTO_MS);
  };
  const endHold = () => window.clearTimeout(holdTimer.current);
  const pressSpin = () => {
    endHold();
    if (heldRef.current) {
      heldRef.current = false;
      return;
    }
    if (p.auto) p.onToggleAuto();
    else if (!p.spinDisabled) p.onSpin();
  };

  const spinOff = p.spinDisabled && !p.auto;

  return (
    <div className="relative select-none" style={{ width: CONTROLS_WIDTH, height: CONTROLS_HEIGHT, fontFamily: DISPLAY_FONT }}>
      <RoundKey label="Lower bet" x={KEY_X.minus} y={KEY_Y.middle} disabled={p.betDecreaseDisabled} onPress={p.onBetDecrease}>
        <Minus size={78} strokeWidth={4} />
      </RoundKey>
      <RoundKey label="Raise bet" x={KEY_X.plus} y={KEY_Y.middle} disabled={p.betIncreaseDisabled} onPress={p.onBetIncrease}>
        <Plus size={78} strokeWidth={4} />
      </RoundKey>
      <RoundKey label="Turbo" x={KEY_X.left} y={KEY_Y.top} on={p.turbo} onPress={p.onToggleTurbo}>
        <Zap size={58} strokeWidth={2.6} fill="currentColor" />
        <span className="text-[22px] font-black leading-none">TURBO</span>
      </RoundKey>
      <RoundKey label="Menu" x={KEY_X.left} y={KEY_Y.bottom} onPress={p.onMenu}>
        <Menu size={74} strokeWidth={3.2} />
      </RoundKey>
      <RoundKey label="Autoplay" x={KEY_X.right} y={KEY_Y.top} on={p.auto} disabled={p.autoDisabled} onPress={p.onToggleAuto}>
        <span className="text-[36px] font-black leading-none">AUTO</span>
        <span className="mt-2 text-[22px] font-black leading-none">{p.auto ? "ON" : "OFF"}</span>
      </RoundKey>
      <RoundKey label="Sound settings" x={KEY_X.right} y={KEY_Y.bottom} onPress={() => setSoundOpen(true)}>
        {silent ? <VolumeX size={72} strokeWidth={2.8} /> : <Volume2 size={72} strokeWidth={2.8} />}
      </RoundKey>

      <button
        type="button"
        aria-label={p.auto ? "Stop autoplay" : "Spin"}
        aria-disabled={spinOff || undefined}
        onPointerDown={(e) => {
          if (e.button === 0) startHold();
        }}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        onPointerCancel={endHold}
        onContextMenu={(e) => e.preventDefault()}
        onClick={pressSpin}
        className={`absolute flex touch-manipulation flex-col items-center justify-center rounded-full outline-none transition-[transform,filter] duration-100 focus-visible:ring-8 focus-visible:ring-white ${
          spinOff ? "cursor-default brightness-[0.55]" : "active:scale-95"
        }`}
        style={{
          left: SPIN_AT.x - SPIN_SIZE / 2,
          top: SPIN_AT.y - SPIN_SIZE / 2,
          width: SPIN_SIZE,
          height: SPIN_SIZE,
          background: p.auto ? "radial-gradient(circle at 50% 28%, #ff8a6a 0%, #d8202a 45%, #6a0610 100%)" : "radial-gradient(circle at 50% 28%, #8dffb4 0%, #17a45a 45%, #04402a 100%)",
          border: "14px solid #ffd23f",
          boxShadow: "0 0 0 5px #5a2a00, 0 14px 26px rgba(0,0,0,0.6), inset 0 -16px 24px rgba(0,0,0,0.4), inset 0 8px 10px rgba(255,255,255,0.45)",
          WebkitTouchCallout: "none",
          WebkitTapHighlightColor: "transparent",
        }}
      >
        <span className="text-[78px] font-black leading-none text-white" style={{ textShadow: "0 5px 0 rgba(0,0,0,0.5)" }}>
          {p.auto ? "STOP" : "SPIN"}
        </span>
        <span className="mt-3 text-[22px] font-black leading-none text-[#fff3b0]" style={{ textShadow: "0 2px 0 rgba(0,0,0,0.6)" }}>
          {p.auto ? "AUTOPLAY" : "HOLD FOR AUTO"}
        </span>
      </button>

      {soundOpen && <SoundSettingsPopup onClose={() => setSoundOpen(false)} />}
    </div>
  );
}

function RoundKey({
  label,
  x,
  y,
  on = false,
  disabled = false,
  onPress,
  children,
}: {
  label: string;
  x: number;
  y: number;
  on?: boolean;
  disabled?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onPress}
      className="absolute flex touch-manipulation flex-col items-center justify-center rounded-full outline-none transition-[transform,filter] duration-100 focus-visible:ring-8 focus-visible:ring-white enabled:active:scale-90 disabled:brightness-50"
      style={{
        left: x - KEY_SIZE / 2,
        top: y - KEY_SIZE / 2,
        width: KEY_SIZE,
        height: KEY_SIZE,
        color: on ? "#3a1a00" : "#ffe9a8",
        background: on ? GOLD_FACE : GREEN_FACE,
        border: "6px solid #ffd23f",
        boxShadow: "0 8px 16px rgba(0,0,0,0.5), inset 0 -8px 12px rgba(0,0,0,0.3), inset 0 4px 5px rgba(255,255,255,0.35)",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      {children}
    </button>
  );
}

// The counting readouts are their own components, so a count re-renders only its box.
export function BalanceReadout({ value }: { value: number }) {
  return <Readout label="BALANCE" value={useBalanceCountUp(value).toFixed(2)} />;
}

export function WinReadout({ value, label = "WIN" }: { value: number; label?: string }) {
  return <Readout label={label} value={useCountUp(value).toFixed(2)} gold />;
}

/** A label over a value, filling one of the frame's boxes. */
export function Readout({ label, value, gold = false }: { label: string; value: string; gold?: boolean }) {
  // long balances shrink instead of spilling out of the box
  const size = Math.min(50, Math.floor(250 / (value.length * 0.64)));
  return (
    <div className="flex h-full w-full flex-col items-center justify-center" style={{ fontFamily: DISPLAY_FONT }}>
      <div className="whitespace-nowrap text-[24px] font-black leading-none text-[#ffe9a8]" style={{ textShadow: "0 2px 3px rgba(0,0,0,0.8)" }}>
        {label}
      </div>
      <div className="mt-2 font-black leading-none tabular-nums text-white" style={gold ? { ...GOLD_TEXT, fontSize: size } : { fontSize: size }}>
        {value}
      </div>
    </div>
  );
}
