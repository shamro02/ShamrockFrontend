import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { isSilent, useSoundSettings } from "./SoundSettings";
import * as sound from "./sound/soundEngine";
import { useBalanceCountUp, useCountUp } from "./useCountUp";
import { GAME_EXIT_PATH } from "./gameExit";
import "./GameController4.css";

/**
 * GameController4 — the gold-framed navy control bar from the "Slot Control Bar" HTML reference:
 * Home · Sound (with Settings stacked under it when given) · − · BET · + · WIN · Autoplay · Spin. Same sizes, colours and
 * Poppins lettering as the reference (styles in GameController4.css, font in src/fonts.css).
 *
 * Fully controlled, same contract style as GameController2: the host game owns the balance, bet
 * levels, spin and autoplay and wires them in through props. The keys themselves:
 *   - Home: back to the lobby, or `onHome` instead (e.g. open the game's menu, which has Home,
 *     sound settings and game info).
 *   - Sound: one-tap mute / unmute of everything (the shared sound settings, so it carries across
 *     games); the icon shows the waves or a cross.
 *   - Settings: `onSettings` — optional; without it the Sound key fills the slot on its own.
 *   - Spin: tap = spin, hold = start autospin, tap while auto = stop auto, tap while spinning =
 *     quick stop (when `allowQuickStop`). Space bar = tap Spin.
 *   - Home, Sound, − and + are locked while the reels spin (− / + for all of autoplay too);
 *     Autoplay too, unless autoplay is on (then it stays tappable to switch it off).
 *
 * Designed on a fixed stage (STAGE_W × STAGE_H, the reference's bar plus its shadow) and scaled
 * with a ResizeObserver + CSS transform to its container's width; the component's height is
 * GC4_STAGE_H × scale (games can size things above the bar with gc4BarHeight()).
 */

export interface GameController4Props {
  /** Player balance — shown as BALANCE beside WIN (counts up when it rises, like WIN). Omit to
   * show WIN alone. */
  credit?: number;
  /** Total bet — shown in BET. */
  betAmount: number;
  onBetDecrease: () => void;
  onBetIncrease: () => void;
  betDecreaseDisabled?: boolean;
  betIncreaseDisabled?: boolean;
  /** Shown in WIN; counts up from the value on display when it rises, snaps when it drops. */
  win: number;
  spinning: boolean;
  /** Blocks *starting* a spin (not loaded yet, mid bonus round, …). Stopping auto still works. */
  spinDisabled?: boolean;
  onSpin: () => void;
  /** Replaces the "Spin" lettering, e.g. "Start" while a free-spin banner waits for the player. */
  spinLabel?: string;
  auto: boolean;
  onToggleAuto: () => void;
  autoDisabled?: boolean;
  /** Tap on Spin while a spin is in flight (not auto). Only used when allowQuickStop is true. */
  onQuickStop?: () => void;
  allowQuickStop?: boolean;
  /** How long Spin must be held to start autospin (ms). */
  holdMs?: number;
  /** Home key. Without it the key goes straight back to the lobby; games can open their menu instead. */
  onHome?: () => void;
  /** Settings (gear) key, stacked under Sound. Without it there's no gear and Sound is full height. */
  onSettings?: () => void;
  /** Space bar = tap Spin. */
  spaceToSpin?: boolean;
  /** Tallest the bar may be, in the container's px (e.g. the room under a game's reels). The
   * keys keep the reference's proportions; the extra width then goes to WIN and the gaps beside
   * it, so the bar still fills the whole width. Without it the bar scales by width alone. */
  maxHeight?: number;
  className?: string;
}

/** The stage: the reference's 1600 × 533 canvas cropped to the bar (x 8–1598, y 156–388). */
export const GC4_STAGE_W = 1590;
export const GC4_STAGE_H = 182; // trimmed: the reference's bar was 212 tall with ~37px empty above the keys and ~53 below
/** The bar's height in a container `width` px wide when it has no maxHeight. */
export const gc4BarHeight = (width: number) => Math.round((GC4_STAGE_H * width) / GC4_STAGE_W);

/** Positions from the reference, moved into the cropped stage. */
const POS = {
  shadow: { left: 6, top: 22, width: 1576, height: 153 },
  bar: { left: 7, top: 7, width: 1575, height: 163 },
  home: { left: 59, top: 32, width: 122, height: 112 },
  sound: { left: 194, top: 25, width: 90, height: 56, borderRadius: 16 },
  settings: { left: 194, top: 87, width: 90, height: 57, borderRadius: 16 },
  minus: { left: 297, top: 31, width: 91, height: 102 },
  bet: { left: 396, top: 28, width: 208, height: 108 },
  plus: { left: 611, top: 31, width: 92, height: 102 },
  // Spin is 97px wider than the reference (380, was 283); Autoplay moves left and WIN gives up that width
  win: { left: 716, top: 28, width: 305, height: 108 },
  auto: { left: 1033, top: 30, width: 98, height: 106 },
  spin: { left: 1145, top: 24, width: 380, height: 122 },
} satisfies Record<string, React.CSSProperties>;

const fmt = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
/** "START" / "start" → "Start", to match the reference's "Spin". */
const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

export default function GameController4({
  credit,
  betAmount,
  onBetDecrease,
  onBetIncrease,
  betDecreaseDisabled,
  betIncreaseDisabled,
  win,
  spinning,
  spinDisabled,
  onSpin,
  spinLabel,
  auto,
  onToggleAuto,
  autoDisabled,
  onQuickStop,
  allowQuickStop = true,
  holdMs = 700,
  onHome,
  onSettings,
  spaceToSpin = true,
  maxHeight,
  className = "",
}: GameController4Props) {
  const navigate = useNavigate();
  const uid = useId().replace(/:/g, "");
  const soundSettings = useSoundSettings();
  const silent = isSilent(soundSettings);

  /* ---------- scaling to the container ---------- */
  const hostRef = useRef<HTMLDivElement>(null);
  const [hostW, setHostW] = useState(GC4_STAGE_W);
  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setHostW(entry.contentRect.width || GC4_STAGE_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Scale by width, unless that would make the bar taller than maxHeight — then the stage gets
  // wider instead (`extra` design px), shared out between WIN (60%) and the gaps either side of it.
  const scale = maxHeight ? Math.min(hostW / GC4_STAGE_W, maxHeight / GC4_STAGE_H) : hostW / GC4_STAGE_W;
  const stageW = Math.max(GC4_STAGE_W, hostW / scale);
  const extra = stageW - GC4_STAGE_W;
  const gap = extra * 0.2;
  const pos = {
    ...POS,
    shadow: { ...POS.shadow, width: POS.shadow.width + extra },
    bar: { ...POS.bar, width: POS.bar.width + extra },
    win: { ...POS.win, left: POS.win.left + gap, width: POS.win.width + extra * 0.6 },
    auto: { ...POS.auto, left: POS.auto.left + extra },
    spin: { ...POS.spin, left: POS.spin.left + extra },
  };

  const busy = spinning || auto;

  /* ---------- WIN count-up (+ BALANCE counting up from its old value, over the same time) ---------- */
  const countMs = Math.min(2700, 750 + win * 90);
  // WIN shows the amount at once (no count-up); only the balance counts.
  const shownWin = useCountUp(win, 0);
  const counting = shownWin < win;
  const shownBalance = useBalanceCountUp(credit ?? 0, countMs);
  const hasBalance = credit !== undefined;

  /* ---------- Sound: one tap mutes / unmutes everything ---------- */
  const toggleSound = () => {
    sound.resumeAudio();
    if (!silent) {
      sound.updateSoundSettings({ masterMuted: true });
      return;
    }
    // Unmute: lift the master mute, and if music and effects are both off too, bring them back.
    const s = soundSettings;
    const patch: Partial<typeof s> = { masterMuted: false };
    if (s.masterVolume === 0) patch.masterVolume = 1;
    if ((s.musicMuted || s.musicVolume === 0) && (s.soundMuted || s.soundVolume === 0)) {
      patch.musicMuted = false;
      patch.soundMuted = false;
      if (s.musicVolume === 0) patch.musicVolume = 1;
      if (s.soundVolume === 0) patch.soundVolume = 1;
    }
    sound.updateSoundSettings(patch);
  };

  /* ---------- Autoplay: the arrows give one turn on each tap ---------- */
  const [autoTurn, setAutoTurn] = useState(0);
  const toggleAuto = () => {
    sound.resumeAudio();
    setAutoTurn((n) => n + 1);
    onToggleAuto();
  };

  /* ---------- Spin gestures: tap / hold-for-autospin / tap-to-stop ---------- */
  const holdTimer = useRef<number>();
  const held = useRef(false);
  const down = useRef(false);
  const latest = useRef({ spinning, auto, spinDisabled, autoDisabled, allowQuickStop, onSpin, onToggleAuto, onQuickStop });
  latest.current = { spinning, auto, spinDisabled, autoDisabled, allowQuickStop, onSpin, onToggleAuto, onQuickStop };

  const cancelHold = () => window.clearTimeout(holdTimer.current);
  /** A tap on Spin (pointer release or Space). */
  const tapSpin = () => {
    const l = latest.current;
    sound.resumeAudio();
    if (l.auto) l.onToggleAuto(); // stop autospin
    else if (l.spinning) {
      if (l.allowQuickStop) l.onQuickStop?.();
    } else if (!l.spinDisabled) l.onSpin();
  };
  // Spin's pressed look, tracked here because preventDefault (below) stops :active.
  const [spinPressed, setSpinPressed] = useState(false);
  const spinPointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    setSpinPressed(true);
    down.current = true;
    held.current = false;
    const l = latest.current;
    if (l.spinning || l.auto || l.spinDisabled || l.autoDisabled) return; // stopping is handled on release
    holdTimer.current = window.setTimeout(() => {
      held.current = true;
      cancelHold();
      sound.resumeAudio();
      latest.current.onToggleAuto(); // start autospin
    }, holdMs);
  };
  const spinPointerUp = () => {
    setSpinPressed(false);
    if (!down.current) return;
    down.current = false;
    if (held.current) {
      held.current = false;
      return;
    }
    cancelHold();
    tapSpin();
  };
  const spinPointerLeave = () => {
    setSpinPressed(false);
    if (down.current && !held.current) cancelHold();
    down.current = false;
  };
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);

  // Space bar = tap Spin (ignored while typing, and on a popup's own controls).
  useEffect(() => {
    if (!spaceToSpin) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (t?.closest('[role="dialog"]')) return;
      e.preventDefault();
      tapSpin();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaceToSpin]);

  // Spin reads "Stop" while a tap would stop something; dims when a tap would do nothing.
  const canStop = auto || (spinning && allowQuickStop);
  const spinText = canStop ? "Stop" : spinLabel ? titleCase(spinLabel) : "Spin";
  const spinDim = !canStop && (spinning || !!spinDisabled);

  const signGrad = `gc4-sign-${uid}`;
  const houseGrad = `gc4-house-${uid}`;

  return (
    <div
      ref={hostRef}
      className={`relative w-full select-none overflow-hidden [touch-action:manipulation] ${className}`}
      style={{ height: GC4_STAGE_H * scale }}
    >
      <div
        className="gc4-stage absolute left-0 top-0 origin-top-left"
        style={{ width: stageW, height: GC4_STAGE_H, transform: `scale(${scale})` }}
      >
        {/* outer bar */}
        <div className="gc4-bar-shadow" style={pos.shadow} />
        <div className="gc4-bar" style={pos.bar}>
          <div className="gc4-bar-inner">
            <div className="gc4-bar-bottom-shade" />
            <div className="gc4-glow-line-top" />
            <div className="gc4-glow-left" />
            <div className="gc4-glow-right" />
            <div className="gc4-glow-line" />
          </div>
        </div>

        {/* Home */}
        <button
          type="button"
          className="gc4-el gc4-home"
          style={pos.home}
          aria-label={onHome ? "Menu" : "Home"}
          aria-haspopup={onHome ? "menu" : undefined}
          title="Home"
          // locked while the reels spin, like − / +
          disabled={spinning}
          onClick={() => (onHome ? onHome() : navigate(GAME_EXIT_PATH))}
        >
          <span className="gc4-face">
            <svg width="58" height="54" viewBox="0 0 58 54" aria-hidden>
              <defs>
                <linearGradient id={houseGrad} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#ffd45a" />
                  <stop offset="1" stopColor="#f4a51b" />
                </linearGradient>
              </defs>
              <path
                d="M29 2 L56 27 L49 27 L49 52 L35 52 L35 36 L23 36 L23 52 L9 52 L9 27 L2 27 Z"
                fill={`url(#${houseGrad})`}
                stroke="#b9750f"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <rect x="40" y="6" width="7" height="13" fill={`url(#${houseGrad})`} stroke="#b9750f" strokeWidth="1.2" />
            </svg>
          </span>
        </button>

        {/* Sound — one-tap mute / unmute; full height (like Home) when there's no Settings key */}
        <button
          type="button"
          className="gc4-el gc4-purple"
          style={onSettings ? pos.sound : { ...pos.sound, top: pos.home.top, height: pos.home.height }}
          aria-label={silent ? "Unmute" : "Mute"}
          aria-pressed={silent}
          title="Sound"
          disabled={spinning}
          onClick={toggleSound}
        >
          <span className="gc4-face" style={{ borderRadius: 12 }}>
            <svg width="44" height="32" viewBox="0 0 44 32" aria-hidden>
              <path d="M3 11 H11 L21 3 V29 L11 21 H3 Z" fill="#fff" />
              {silent ? (
                <g fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round">
                  <path d="M27 10 L39 22" />
                  <path d="M39 10 L27 22" />
                </g>
              ) : (
                <g fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round">
                  <path d="M27 11 Q31 16 27 21" />
                  <path d="M32 6 Q40 16 32 26" />
                </g>
              )}
            </svg>
          </span>
        </button>

        {/* Settings */}
        {onSettings && (
          <button
            type="button"
            className="gc4-el gc4-purple"
            style={pos.settings}
            aria-label="Settings"
            title="Settings"
            onClick={() => {
              sound.resumeAudio();
              onSettings();
            }}
          >
            <span className="gc4-face" style={{ borderRadius: 12 }}>
              <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden>
                <g transform="translate(17 17)" fill="#fff">
                  {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                    <rect key={deg} x="-3.5" y="-16" width="7" height="8" rx="1.5" transform={deg ? `rotate(${deg})` : undefined} />
                  ))}
                  <circle r="11" />
                  <circle r="4.8" fill="#7d1fcb" />
                </g>
              </svg>
            </span>
          </button>
        )}

        {/* − */}
        <button
          type="button"
          className="gc4-el gc4-purple"
          style={pos.minus}
          aria-label="Decrease bet"
          title="Decrease bet"
          disabled={busy || betDecreaseDisabled}
          onClick={onBetDecrease}
        >
          <span className="gc4-face">
            <svg width="44" height="12" viewBox="0 0 44 12" aria-hidden>
              <defs>
                <linearGradient id={signGrad} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#ffd85a" />
                  <stop offset="1" stopColor="#f2a015" />
                </linearGradient>
              </defs>
              <rect x="1" y="1" width="42" height="10" rx="4" fill={`url(#${signGrad})`} stroke="#b9750f" strokeWidth="1" />
            </svg>
          </span>
        </button>

        {/* BET */}
        <div className="gc4-el gc4-panel" style={pos.bet}>
          <div className="gc4-face">
            <div className="gc4-label">BET</div>
            <div className="gc4-value" aria-live="polite">
              {fmt(betAmount)}
            </div>
          </div>
        </div>

        {/* + */}
        <button
          type="button"
          className="gc4-el gc4-purple"
          style={pos.plus}
          aria-label="Increase bet"
          title="Increase bet"
          disabled={busy || betIncreaseDisabled}
          onClick={onBetIncrease}
        >
          <span className="gc4-face">
            <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden>
              {/* its own gradient id, so it never depends on the − key's */}
              <defs>
                <linearGradient id={`${signGrad}-p`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#ffd85a" />
                  <stop offset="1" stopColor="#f2a015" />
                </linearGradient>
              </defs>
              <path
                d="M18 2 H28 V18 H44 V28 H28 V44 H18 V28 H2 V18 H18 Z"
                fill={`url(#${signGrad}-p)`}
                stroke="#b9750f"
                strokeWidth="1"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </button>

        {/* WIN — and BALANCE beside it, split by a thin gold line */}
        <div className={`gc4-el gc4-panel ${counting ? "gc4-counting" : ""}`} style={pos.win}>
          {hasBalance ? (
            <div className="gc4-face gc4-split">
              <div className="gc4-cell gc4-win-cell">
                <div className="gc4-label">WIN</div>
                <div className="gc4-value">{fmt(shownWin)}</div>
              </div>
              <div className="gc4-divider" aria-hidden />
              <div className="gc4-cell">
                <div className="gc4-label">BALANCE</div>
                <div className="gc4-value">{fmt(shownBalance)}</div>
              </div>
            </div>
          ) : (
            <div className="gc4-face">
              <div className="gc4-label">WIN</div>
              <div className="gc4-value">{fmt(shownWin)}</div>
            </div>
          )}
        </div>

        {/* Autoplay */}
        <button
          key={auto ? "on" : `off-${autoTurn}`}
          type="button"
          className={`gc4-el gc4-purple ${auto ? "gc4-on" : autoTurn ? "gc4-turn" : ""}`}
          style={pos.auto}
          aria-label={auto ? "Stop autoplay" : "Autoplay"}
          aria-pressed={auto}
          title="Autoplay"
          // locked while the reels spin — except while autoplay runs, so it can still be switched off
          disabled={(autoDisabled || spinning) && !auto}
          onClick={toggleAuto}
        >
          <span className="gc4-face">
            <svg width="62" height="62" viewBox="0 0 62 62" aria-hidden>
              <g fill="none" stroke={auto ? "#2a1a00" : "#f1ecff"} strokeWidth="7" strokeLinecap="round">
                <path d="M48 22 A20 20 0 0 0 13 21" />
                <path d="M14 40 A20 20 0 0 0 49 41" />
              </g>
              <path d="M55 10 L54 29 L37 22 Z" fill={auto ? "#2a1a00" : "#f1ecff"} stroke={auto ? "#2a1a00" : "#f1ecff"} strokeWidth="2" strokeLinejoin="round" />
              <path d="M7 52 L8 33 L25 40 Z" fill={auto ? "#2a1a00" : "#f1ecff"} stroke={auto ? "#2a1a00" : "#f1ecff"} strokeWidth="2" strokeLinejoin="round" />
            </svg>
          </span>
        </button>

        {/* Spin — tap = spin, hold = autospin, tap while busy = stop */}
        <button
          type="button"
          className={`gc4-el gc4-spin ${spinPressed && !spinDim ? "gc4-pressed" : ""} ${spinDim ? "gc4-dim" : ""}`}
          style={pos.spin}
          aria-label={spinText}
          aria-disabled={spinDim}
          title="Spin (hold for autoplay)"
          onPointerDown={spinPointerDown}
          onPointerUp={spinPointerUp}
          onPointerLeave={spinPointerLeave}
          onPointerCancel={spinPointerLeave}
          onContextMenu={(e) => e.preventDefault()}
          // keyboard Enter on the focused key (Space is handled globally above)
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              tapSpin();
            }
          }}
        >
          <span className="gc4-face">
            <span className="gc4-spin-label">{spinText}</span>
          </span>
        </button>
      </div>
    </div>
  );
}
