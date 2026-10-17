import { useEffect, useRef, useState, useCallback, lazy, Suspense } from "react";
import { Application } from "pixi.js";
import { gameRendererOptions } from "../shared/pixi/appOptions";
import { trackGameTextures } from "../shared/pixi/textureCleanup";
import { useAuth } from "../../context/AuthContext";
import { FiveXRewindScene, CANVAS_WIDTH, CANVAS_HEIGHT } from "./pixi/FiveXRewindScene";
import { getFiveXRewindConfig, spinRequest, logSpinResult, FiveXRewindConfigResponse, syncFiveXRtpConfigFromServer } from "./api";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import * as sound from "../shared/sound/soundEngine";
// import SlotControlBar from "../shared/SlotControlBar"; // footer swapped for GameController3rd below
import { GameHomeButton } from "../shared/GameHomeButton";

// Control bar, loaded on demand (code-split into its own chunk) — see the <Suspense> footer below.
const GameController3rd = lazy(() => import("../shared/GameController3rd"));
import { GameJackpotBar } from "../shared/jackpot/JackpotBar";
// import { CelebrationGifOverlay } from "./CelebrationGifOverlay";

const DEFAULT_BET_LEVELS = [0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 15, 20, 25, 30];
const WIN_GLOW_MIN_DISPLAY_MS = 2000;
// Canvas resolution / antialiasing come from the shared gameRendererOptions() (capped, no MSAA) —
// the 1920×1080 canvas at 2x with MSAA kept phones busy and delayed every touch by 1–2s.
/** Pixi redraw cap while the reels are idle; lifted to the display's full rate while a spin runs. */
const IDLE_MAX_FPS = 30;
const BG_MUSIC_URL = "/Sound/mfcc-lottery-casino-pause-intro-background-music-120443.mp3";
// Background loop as hardware-decoded video (bg.gif was 24.5 MB and decoded every frame on the
// CPU — on phones that delayed touch handling). Same frames; bg.gif kept on disk.
const BG_VIDEO_URL = "/symbols/5xRewind/bg.mp4";
const BG_POSTER_URL = "/symbols/5xRewind/bg-poster.jpg";
// const CELEBRATION_GIF_URL = "/symbols/5xRewind/celebration.gif";

export function FiveXRewindGame() {
  const { user, setBalance } = useAuth();
  // Latest balance (runSpin reads it instead of a possibly stale closure) + an in-flight lock so
  // a second spin can never start on top of one already running.
  const balanceRef = useRef(0);
  balanceRef.current = user?.balance ?? 0;
  const spinLockRef = useRef(false);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<FiveXRewindScene | null>(null);
  const appRef = useRef<Application | null>(null);
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });

  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<FiveXRewindConfigResponse | null>(null);
  const [betLevels, setBetLevels] = useState<number[]>(DEFAULT_BET_LEVELS);
  const [betIndex, setBetIndex] = useState(1);
  const [spinning, setSpinning] = useState(false);
  const [winAmount, setWinAmount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showPaytable, setShowPaytable] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  // Set when Pixi/WebGL init or asset loading fails — see the init effect below. Distinct
  // from `error` above, which is for in-game spin failures after the game has already loaded.
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [muted, setMuted] = useState(false);
  const [turbo, setTurbo] = useState(false);
  // const [celebrationGifActive, setCelebrationGifActive] = useState(false);
  const winGlowActiveRef = useRef(false);
  const winGlowStartRef = useRef(0);

  const betAmount = betLevels[betIndex] ?? betLevels[0];

  /** True once the admin-saved RTP config has been fetched from the server into localStorage (see
   * shared/serverRtpConfig.ts) — the loading screen waits for it, so the very first spin uses it. */
  const [rtpReady, setRtpReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void syncFiveXRtpConfigFromServer().then(() => {
      if (!cancelled) setRtpReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Reads the (now server-synced) config — runs once the sync above is done.
  useEffect(() => {
    if (!rtpReady) return;
    getFiveXRewindConfig()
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
        backgroundAlpha: 0,
      })
      .then(async () => {
        if (cancelled || !canvasHostRef.current) {
          app.destroy(true, { children: true });
          return;
        }
        appRef.current = app;
        app.ticker.maxFPS = IDLE_MAX_FPS; // full speed only while spinning — see the effect below
        canvasHostRef.current.appendChild(app.canvas);
        try {
          const scene = await FiveXRewindScene.create(app);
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
        console.error("5x Rewind: failed to initialize", err);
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

  // Full frame rate while a spin is in flight; back to the idle cap once it settles. 0 = uncapped.
  useEffect(() => {
    const app = appRef.current;
    if (app) app.ticker.maxFPS = spinning ? 0 : IDLE_MAX_FPS;
  }, [spinning, ready]);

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
    // setCelebrationGifActive(false);

    // A new spin clears the previous win glow right away, so a SPIN press never waits.
    // (Autoplay still holds the glow for WIN_GLOW_MIN_DISPLAY_MS — see its effect below.)
    if (winGlowActiveRef.current) {
      sceneRef.current?.setWinGlow(false);
      winGlowActiveRef.current = false;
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
      sound.startReelSpinLoop();
      await sceneRef.current.spin(result.reels, () => sound.playReelStop(), turbo);
      sound.stopReelSpinLoop();
      setWinAmount(result.winAmount);
      setBalance(result.balance);

      // Fire-and-forget — purely for the admin dashboard's record-keeping, gameplay never
      // waits on or depends on this succeeding.
      logSpinResult({
        betAmount,
        winAmount: result.winAmount,
        reelSymbols: result.reels.map((s) => [s]),
        balanceAfter: result.balance,
      }).catch(() => {});

      if (result.winAmount > 0) {
        sceneRef.current.setWinGlow(true);
        winGlowActiveRef.current = true;
        winGlowStartRef.current = Date.now();
        // setCelebrationGifActive(true);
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

  // First autoplay spin fires the instant AUTO is switched on; later ones pause 700ms and
  // also let a win glow show for its full WIN_GLOW_MIN_DISPLAY_MS.
  const autoFirstSpinRef = useRef(true);
  useEffect(() => {
    if (!autoplay) autoFirstSpinRef.current = true;
  }, [autoplay]);
  useEffect(() => {
    if (!autoplay || spinning || !ready) return;
    const glowRemaining = winGlowActiveRef.current ? WIN_GLOW_MIN_DISPLAY_MS - (Date.now() - winGlowStartRef.current) : 0;
    const delay = autoFirstSpinRef.current ? 0 : Math.max(700, glowRemaining);
    const id = window.setTimeout(() => {
      autoFirstSpinRef.current = false;
      runSpin();
    }, delay);
    return () => window.clearTimeout(id);
  }, [autoplay, spinning, ready, runSpin]);

  const changeBet = (direction: 1 | -1) => {
    setBetIndex((i) => Math.min(Math.max(i + direction, 0), betLevels.length - 1));
  };

  const scaledWidth = CANVAS_WIDTH * fitScale;
  const scaledHeight = CANVAS_HEIGHT * fitScale;

  return (
    <>
    <div className="relative overflow-hidden" style={{ width: scaledWidth, height: scaledHeight }}>
    <div
      ref={gameCardRef}
      className="relative flex flex-col overflow-hidden rounded-2xl bg-black shadow-2xl"
      style={{
        width: CANVAS_WIDTH,
        transform: fitScale !== 1 ? `scale(${fitScale})` : undefined,
        transformOrigin: "top left",
      }}
    >
      {/* Shared jackpot bar (tap a tier for the Jackpot Record screen). */}
      <GameJackpotBar gameId="5x-rewind" />

      <video
        src={BG_VIDEO_URL}
        poster={BG_POSTER_URL}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        disablePictureInPicture
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }}
      />

      {/* <CelebrationGifOverlay
        active={celebrationGifActive}
        src={CELEBRATION_GIF_URL}
        onDone={() => setCelebrationGifActive(false)}
      /> */}

      <div className="absolute top-0 z-10 w-full flex items-center justify-start px-3 py-2">
        <GameHomeButton size={81} />
      </div>

      <div className="relative mt-1 overflow-hidden rounded-lg">
        <div ref={canvasHostRef} className="mx-auto" style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }} />
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center text-amber-300/70">Loading reels...</div>
        )}
      </div>

      {error && (
        <div className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 mx-3 mt-2 rounded bg-red-900/60 px-10 py-5 text-5xl text-center text-red-100">
          {error}
        </div>
      )}

      <div className="absolute bottom-0 z-10 w-full">
        {/* SlotControlBar — commented out; GameController3rd below is the active footer for
            FiveXRewind. To switch back: restore this block and its import.
        <SlotControlBar
          credit={user?.balance ?? 0}
          betLabel={betAmount.toFixed(2)}
          onBetDecrease={() => changeBet(-1)}
          onBetIncrease={() => changeBet(1)}
          betDecreaseDisabled={betIndex === 0}
          betIncreaseDisabled={betIndex === betLevels.length - 1}
          win={winAmount}
          spinning={spinning}
          spinDisabled={!ready || spinning}
          onSpin={() => runSpin()}
          turbo={turbo}
          onToggleTurbo={() => setTurbo((v) => !v)}
          auto={autoplay}
          onToggleAuto={() => {
            sound.resumeAudio();
            setAutoplay((v) => !v);
          }}
          muted={muted}
          onToggleMute={() => {
            sound.resumeAudio();
            setMuted(sound.toggleMuted());
          }}
          onInfo={() => setShowPaytable((v) => !v)}
        />
        */}
        {/* placeholder of the bar's exact size while its chunk loads, so the layout doesn't jump */}
        <Suspense fallback={<div className="aspect-[1878/147] w-full bg-[#410117]" />}>
          <GameController3rd
            betAmount={betAmount}
            credit={user?.balance ?? 0}
            onBetDecrease={() => changeBet(-1)}
            onBetIncrease={() => changeBet(1)}
            betDecreaseDisabled={betIndex === 0}
            betIncreaseDisabled={betIndex === betLevels.length - 1}
            turbo={turbo}
            onToggleTurbo={() => setTurbo((v) => !v)}
            win={winAmount}
            spinning={spinning}
            spinDisabled={!ready || spinning}
            onSpin={() => runSpin()}
            auto={autoplay}
            onToggleAuto={() => {
              sound.resumeAudio();
              setAutoplay((v) => !v);
            }}
            onInfo={() => setShowPaytable((v) => !v)}
            muted={muted}
            onToggleMute={() => {
              sound.resumeAudio();
              setMuted(sound.toggleMuted());
            }}
          />
        </Suspense>
      </div>
    </div>
    </div>

    {showPaytable && config && <PaytableModal config={config} onClose={() => setShowPaytable(false)} />}


    {showLoadingScreen && (
      <LoadingScreen
        title="5x Rewind"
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

function PaytableModal({ config, onClose }: { config: FiveXRewindConfigResponse; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="button"
      tabIndex={0}
    >
      <div
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-amber-400/40 bg-gradient-to-b from-amber-950 to-black p-4 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="text-lg font-bold text-amber-400">How to win</div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/30 text-lg text-white/80 hover:bg-black/50"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <p className="text-sm text-white/90">
          One line, straight across the middle of all 3 reels. Multiplier coins (2X/3X/4X/5X) substitute for a
          matching symbol and stack their values together — landing 2 or 3 coins on their own still pays out, using
          just their stacked value.
        </p>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-xs text-white/50">
              <th className="text-left font-normal">Combo</th>
              <th className="text-right font-normal">Pays</th>
            </tr>
          </thead>
          <tbody>
            {config.paytable.map((row) => (
              <tr key={row.label}>
                <td className="py-1">{row.label}</td>
                <td className="py-1 text-right font-semibold text-lime-300">{row.payout > 0 ? `x${row.payout}` : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

