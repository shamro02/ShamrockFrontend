import { useEffect, useRef, useState, useCallback, ReactNode } from "react";
import { Application } from "pixi.js";
import { gameRendererOptions } from "../shared/pixi/appOptions";
import { trackGameTextures } from "../shared/pixi/textureCleanup";
import { useAuth } from "../../context/AuthContext";
import { CrystalCloverScene, CANVAS_WIDTH, CANVAS_HEIGHT } from "./pixi/CrystalCloverScene";
import { getCrystalCloverConfig, spinRequest, logSpinResult, CrystalCloverConfigResponse, syncCrystalCloverRtpConfigFromServer } from "./api";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import { InfoScreen } from "./InfoScreen";
import * as sound from "../shared/sound/soundEngine";
import { GameHomeButton } from "../shared/GameHomeButton";

import { GameJackpotBar } from "../shared/jackpot/JackpotBar";
const DEFAULT_BET_LEVELS = [0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 15, 20, 25, 30];
const WIN_HIGHLIGHT_MIN_DISPLAY_MS = 2000;
const BG_MUSIC_URL = "/Sound/kulakovka-casino-291450.mp3";
const REEL_SPIN_SOUND_URL = "/Sound/freesound_community-spinning-reel-27903.mp3";
const REEL_SPIN_SOUND_TRIM_SECONDS = 0.4;

export function CrystalCloverGame() {
  const { user, setBalance } = useAuth();
  // Latest balance (runSpin reads it instead of a possibly stale closure) + an in-flight lock so
  // a second spin can never start on top of one already running.
  const balanceRef = useRef(0);
  balanceRef.current = user?.balance ?? 0;
  const spinLockRef = useRef(false);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<CrystalCloverScene | null>(null);
  const appRef = useRef<Application | null>(null);
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });

  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<CrystalCloverConfigResponse | null>(null);
  const [betLevels, setBetLevels] = useState<number[]>(DEFAULT_BET_LEVELS);
  const [betIndex, setBetIndex] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winAmount, setWinAmount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  // Set when Pixi/WebGL init or asset loading fails — see the init effect below. Distinct
  // from `error` above, which is for in-game spin failures after the game has already loaded.
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [muted, setMuted] = useState(false);
  const [turbo, setTurbo] = useState(false);
  const winHighlightActiveRef = useRef(false);
  const winHighlightStartRef = useRef(0);
  // The home button and control bar are now genuine stacked rows (not absolute overlays on
  // top of the canvas — frame.png's reel windows fill almost the entire 781px canvas height,
  // leaving no safe margin for an overlay bar to sit in without covering the bottom row of
  // symbols). Since the card's total natural height is no longer just CANVAS_HEIGHT, this
  // measures the real (untransformed) size of `gameCardRef` directly, independent of
  // useFitScale's own internal measurement, so the outer wrapper below can reserve exactly
  // the right amount of post-scale space for all 3 rows together.
  const [naturalSize, setNaturalSize] = useState({ width: CANVAS_WIDTH, height: CANVAS_HEIGHT });

  useEffect(() => {
    const el = gameCardRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      setNaturalSize({ width: el.offsetWidth, height: el.offsetHeight });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const betAmount = betLevels[betIndex] ?? betLevels[0];

  /** True once the admin-saved RTP config has been fetched from the server into localStorage (see
   * shared/serverRtpConfig.ts) — the loading screen waits for it, so the very first spin uses it. */
  const [rtpReady, setRtpReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void syncCrystalCloverRtpConfigFromServer().then(() => {
      if (!cancelled) setRtpReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Reads the (now server-synced) config — runs once the sync above is done.
  useEffect(() => {
    if (!rtpReady) return;
    getCrystalCloverConfig()
      .then((c) => {
        setConfig(c);
        setBetLevels(c.betLevels);
      })
      .catch(() => {
        /* fall back to default bet levels already set */
      });
  }, [rtpReady]);

  useEffect(() => {
    let cancelled = false;
    const app = new Application();
    const releaseTextures = trackGameTextures();

    app
      .init({
        width: CANVAS_WIDTH,
        height: CANVAS_HEIGHT,
        ...gameRendererOptions(),
        autoDensity: true,
        // frame.png's own margins (outside the gold-bordered reel windows) are transparent —
        // without this, Pixi's default opaque black clear color fills them instead of letting
        // the page-level bg.png backdrop (see the fixed <img> below) show through.
        backgroundAlpha: 0,
      })
      .then(async () => {
        if (cancelled || !canvasHostRef.current) {
          app.destroy(true, { children: true });
          return;
        }
        appRef.current = app;
        canvasHostRef.current.appendChild(app.canvas);
        try {
          const scene = await CrystalCloverScene.create(app);
          if (cancelled) {
            scene.destroy();
            return;
          }
          sceneRef.current = scene;
          setReady(true);
        } catch (err) {
          // Scene/asset creation failed after the canvas was already mounted — tear it down
          // fully so a retry starts from a clean slate instead of stacking a second canvas.
          app.canvas.remove();
          app.destroy(true, { children: true });
          appRef.current = null;
          throw err;
        }
      })
      .catch((err) => {
        if (cancelled) return;
        // Previously unhandled — any WebGL context or asset-loading failure here (the most
        // likely cause on memory/WebGL-constrained mobile browsers) just left `ready` false
        // forever with the loading screen spinning and no error, no retry, nothing to act
        // on. Surfacing it is what actually matters here, more than the exact message.
        console.error("7 Crystal Clover: failed to initialize", err);
        setInitError("Failed to load the game. Please check your connection and try again.");
      });

    return () => {
      cancelled = true;
      sound.stopReelSpinLoop();
      sound.stopBackgroundMusic();
      sceneRef.current?.destroy();
      sceneRef.current = null;
      if (appRef.current) {
        appRef.current.destroy(true, { children: true });
        appRef.current = null;
      }
      releaseTextures();
    };
  }, [initRetryKey]);

  const retryInit = useCallback(() => {
    setInitError(null);
    setReady(false);
    setInitRetryKey((k) => k + 1);
  }, []);

  const runSpin = useCallback(async () => {
    sound.resumeAudio();
    if (!sceneRef.current || spinning || spinLockRef.current) return;
    if (!user || user.balance < betAmount) {
      setError("Insufficient balance");
      setAutoplay(false);
      return;
    }

    setError(null);
    setSpinning(true);
    setWinAmount(0);

    // A previous spin's win highlight must stay visible for at least
    // WIN_HIGHLIGHT_MIN_DISPLAY_MS before this new spin clears it, even if the player hits
    // SPIN again immediately.
    if (winHighlightActiveRef.current) {
      const remaining = WIN_HIGHLIGHT_MIN_DISPLAY_MS - (Date.now() - winHighlightStartRef.current);
      if (remaining > 0) await new Promise((r) => window.setTimeout(r, remaining));
      winHighlightActiveRef.current = false;
    }
    if (!sceneRef.current) return;

    // The bet leaves the balance the moment the spin starts; a win is added back once the reels
    // land (result.balance = balanceBefore - bet + win, so a loss leaves it as already deducted).
    spinLockRef.current = true;
    const balanceBefore = balanceRef.current;
    /** Set once the spin result is in — after that a failure must not refund the bet. */
    let spinResolved = false;
    setBalance(Math.round((balanceBefore - betAmount) * 100) / 100);

    try {
      const result = await spinRequest(betAmount, balanceBefore);
      spinResolved = true;
      sound.startReelSpinLoop(REEL_SPIN_SOUND_URL, REEL_SPIN_SOUND_TRIM_SECONDS);
      await sceneRef.current.spin(result.grid, () => sound.playReelStop(), turbo);
      sound.stopReelSpinLoop();
      setWinAmount(result.winAmount);
      setBalance(result.balance);

      // Fire-and-forget — purely for the admin dashboard's record-keeping, gameplay never
      // waits on or depends on this succeeding.
      logSpinResult({
        betAmount,
        winAmount: result.winAmount,
        reelSymbols: result.grid,
        balanceAfter: result.balance,
      }).catch(() => {});

      if (result.evaluation.lineWins.length > 0) {
        sceneRef.current.showWinHighlights(result.evaluation.lineWins);
        winHighlightActiveRef.current = true;
        winHighlightStartRef.current = Date.now();
      }

      if (result.winAmount > 0) sound.playWinChime();
    } catch (err) {
      // The spin request itself failed — give the bet back.
      if (!spinResolved) setBalance(balanceBefore);
      sound.stopReelSpinLoop();
      const message = err instanceof Error ? err.message : "Spin failed";
      setError(message);
      setAutoplay(false);
    } finally {
      spinLockRef.current = false;
      setSpinning(false);
    }
  }, [betAmount, spinning, user, setBalance, turbo]);

  useEffect(() => {
    if (!autoplay || spinning || !ready || showInfo) return;
    const id = window.setTimeout(() => {
      runSpin();
    }, 700);
    return () => window.clearTimeout(id);
  }, [autoplay, spinning, ready, showInfo, runSpin]);

  const changeBet = (direction: 1 | -1) => {
    setBetIndex((i) => Math.min(Math.max(i + direction, 0), betLevels.length - 1));
  };

  const scaledWidth = naturalSize.width * fitScale;
  const scaledHeight = naturalSize.height * fitScale;

  return (
    <>
      {/* True full-viewport backdrop — position:fixed so it covers the whole browser window
       * (escaping GamePage.tsx's flex-centered, bg-black wrapper) regardless of how the scaled
       * card below is sized, and shows through the Pixi canvas's transparent margins (see
       * app.init's backgroundAlpha:0 below) and frame.png's own transparent margins outside
       * its gold-bordered windows, instead of flat black. */}
      <img src="/symbols/crystalClover/bg.png" alt="" className="fixed inset-0 h-full w-full object-cover" />

      <div className="relative overflow-hidden" style={{ width: scaledWidth, height: scaledHeight }}>
        <div
          ref={gameCardRef}
          className="relative flex flex-col overflow-hidden"
          style={{
            width: CANVAS_WIDTH,
            transform: fitScale !== 1 ? `scale(${fitScale})` : undefined,
            transformOrigin: "top left",
          }}
        >

          {/* Shared jackpot bar (tap a tier for the Jackpot Record screen). */}
          <GameJackpotBar gameId="crystal-clover" />

          {/* Row 1: home button */}
          <div className="z-10 w-full flex items-center justify-start px-4 py-3">
            <GameHomeButton size={85} />
          </div>

          {/* Row 2: canvas (reels) */}
          <div className="relative overflow-hidden rounded-lg">
            <div ref={canvasHostRef} className="mx-auto bg-transparent" style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }} />
            {!ready && (
              <div className="absolute inset-0 flex items-center justify-center text-emerald-300/70">
                Loading reels...
              </div>
            )}
            {error && (
              <div className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 mx-3 mt-2 rounded bg-red-900/60 px-10 py-5 text-4xl text-center text-red-100">
                {error}
              </div>
            )}
          </div>

          {/* Row 3: controller — dark glass panel with a glowing gold hairline echoing
           * frame.png's own gold trim, tying the control bar into the rest of the cabinet
           * instead of reading as a generic flat bar bolted on underneath. */}
          <div className="relative z-10 flex w-full items-center justify-between gap-3 border-t-2 border-amber-400/50 bg-black/75 px-5 py-4 shadow-[0_-6px_24px_rgba(0,0,0,0.55)] backdrop-blur-md">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/90 to-transparent" />

            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2 backdrop-blur-sm">
              <div className="flex flex-col gap-1.5">
                <CtrlButton onClick={() => setShowInfo(true)} active={showInfo} ariaLabel="Game rules and information" className="h-9 w-9">
                  <InfoIcon />
                </CtrlButton>
                <CtrlButton
                  onClick={() => {
                    sound.resumeAudio();
                    setMuted(sound.toggleMuted());
                  }}
                  active={muted}
                  ariaLabel={muted ? "Unmute" : "Mute"}
                  className="h-9 w-9"
                >
                  <SoundIcon muted={muted} />
                </CtrlButton>
              </div>
              <div className="flex flex-col leading-tight">
                <span className="text-[11px] font-bold uppercase tracking-widest text-amber-200/70">Credit</span>
                <span className="text-2xl font-bold tabular-nums text-white">{(user?.balance ?? 0).toFixed(2)}</span>
              </div>
            </div>

            <div className="flex items-center gap-1 rounded-2xl border border-white/10 bg-white/[0.04] px-2 py-2 backdrop-blur-sm">
              <CtrlButton onClick={() => changeBet(-1)} disabled={betIndex === 0} ariaLabel="Decrease bet" className="h-9 w-9">
                <TriangleIcon direction="left" />
              </CtrlButton>
              <div className="flex flex-col items-center px-2 leading-tight">
                <span className="text-[11px] font-bold uppercase tracking-widest text-emerald-300/80">Bet</span>
                <span className="text-2xl font-bold tabular-nums text-white">{betAmount.toFixed(2)}</span>
              </div>
              <CtrlButton
                onClick={() => changeBet(1)}
                disabled={betIndex === betLevels.length - 1}
                ariaLabel="Increase bet"
                className="h-9 w-9"
              >
                <TriangleIcon direction="right" />
              </CtrlButton>
            </div>

            <div className="flex min-w-[220px] max-w-sm flex-1 items-center justify-center gap-2 rounded-2xl border border-emerald-400/30 bg-black/60 py-2.5 shadow-[0_0_18px_rgba(16,185,129,0.15),inset_0_2px_6px_rgba(0,0,0,0.6)] backdrop-blur-sm">
              <span className="text-[11px] font-bold uppercase tracking-widest text-white/60">Win</span>
              <span className="text-3xl font-black tabular-nums text-emerald-300 drop-shadow-[0_0_8px_rgba(52,211,153,0.6)]">
                {winAmount.toFixed(2)}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <CtrlButton onClick={() => setTurbo((v) => !v)} active={turbo} ariaLabel="Turbo spin" className="h-[68px] w-[68px]">
                <TurboIcon size={34} />
              </CtrlButton>

              <button
                onClick={() => {
                  sound.resumeAudio();
                  setAutoplay((v) => !v);
                }}
                aria-label="Autoplay"
                className={`relative flex h-[68px] w-[92px] items-center justify-center rounded-2xl border text-lg font-black tracking-wide backdrop-blur-sm transition-all duration-150 ease-out active:translate-y-[2px] ${
                  autoplay
                    ? "border-emerald-300/80 bg-emerald-500/25 text-emerald-100 shadow-[0_0_16px_rgba(52,211,153,0.55),inset_0_1px_1px_rgba(255,255,255,0.15)]"
                    : "border-white/15 bg-white/[0.06] text-white/80 shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)] hover:border-amber-300/40 hover:bg-white/[0.1]"
                }`}
              >
                AUTO
              </button>

              <button
                onClick={() => runSpin()}
                disabled={!ready || spinning}
                className="relative flex h-[76px] w-[210px] items-center justify-center rounded-3xl border-2 border-amber-300/70 bg-gradient-to-b from-lime-300 via-emerald-500 to-green-700 text-4xl font-black italic tracking-wide text-white transition-transform duration-100 ease-out active:translate-y-[3px] disabled:opacity-50 disabled:active:translate-y-0"
                style={{
                  boxShadow:
                    "0 5px 0 #14532d, 0 0 26px rgba(52,211,153,0.45), 0 9px 14px rgba(0,0,0,0.55), inset 0 2px 2px rgba(255,255,255,0.6), inset 0 -5px 8px rgba(0,0,0,0.3)",
                }}
              >
                <span className="pointer-events-none absolute inset-x-[12%] top-[10%] h-[30%] rounded-full bg-white/40" style={{ filter: "blur(3px)" }} />
                {spinning ? "..." : "SPIN"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {showInfo && config && <InfoScreen config={config} bet={betAmount} onClose={() => setShowInfo(false)} />}


      {showLoadingScreen && (
        <LoadingScreen
          title="7 Crystal Clover"
          ready={ready && rtpReady}
          error={initError}
          onRetry={retryInit}
          onDone={() => {
            setShowLoadingScreen(false);
            sound.startBackgroundMusic(BG_MUSIC_URL);
          }}
        />
      )}
    </>
  );
}

function CtrlButton({
  onClick,
  active = false,
  disabled = false,
  ariaLabel,
  className = "",
  children,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  ariaLabel: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      className={`relative flex items-center justify-center rounded-full border backdrop-blur-sm transition-all duration-150 ease-out active:translate-y-[2px] disabled:pointer-events-none disabled:opacity-35 disabled:active:translate-y-0 ${
        active
          ? "border-emerald-300/80 bg-emerald-500/25 text-emerald-200 shadow-[0_0_14px_rgba(52,211,153,0.55),inset_0_1px_1px_rgba(255,255,255,0.15)]"
          : "border-white/15 bg-white/[0.06] text-amber-100/90 shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)] hover:border-amber-300/40 hover:bg-white/[0.1]"
      } ${className}`}
    >
      {children}
    </button>
  );
}

function TriangleIcon({ direction }: { direction: "left" | "right" }) {
  const points = direction === "left" ? "15,4 6,12 15,20" : "9,4 18,12 9,20";
  return (
    <svg width="16" height="16" viewBox="0 0 24 24">
      <polygon points={points} fill="currentColor" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
      <circle cx="12" cy="12" r="9.5" />
      <line x1="12" y1="11" x2="12" y2="16.5" strokeLinecap="round" />
      <circle cx="12" cy="7.3" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function TurboIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" stroke="none">
      <polygon points="13,2 3,14 11,14 9,22 21,9 13,9" />
    </svg>
  );
}

function SoundIcon({ muted }: { muted: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 9v6h4l5 4V5L8 9H4Z" strokeLinecap="round" strokeLinejoin="round" fill="currentColor" />
      {muted ? (
        <path d="M17 9 22 15M22 9l-5 6" strokeLinecap="round" />
      ) : (
        <>
          <path d="M16 8a5 5 0 0 1 0 8" strokeLinecap="round" />
          <path d="M18.5 5.5a9 9 0 0 1 0 13" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}
