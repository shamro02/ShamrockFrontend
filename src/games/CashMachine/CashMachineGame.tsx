import { useEffect, useRef, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import { Application } from "pixi.js";
import { useAuth } from "../../context/AuthContext";
import { CashMachineScene, CANVAS_WIDTH, CANVAS_HEIGHT } from "./pixi/CashMachineScene";
import { getCashMachineConfig, spinRequest, logSpinResult, CashMachineConfigResponse } from "./api";
import { WinCelebration, WinTierName } from "../shared/WinCelebration";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import * as sound from "../shared/sound/soundEngine";
// import SlotControlBar from "../shared/SlotControlBar"; // footer swapped for GameController below
import GameController from "../shared/GameController";
import { GAME_EXIT_PATH } from "../shared/gameExit";

const DEFAULT_BET_LEVELS = [0.1, 0.5, 0.9, 1, 5, 10];
const WIN_GLOW_MIN_DISPLAY_MS = 2000;
const BG_MUSIC_URL = "/Sound/mondamusic-retro-arcade-game-music-512837.mp3";

/** Mirrors the backend's BET_TIERS mapping (bet -> reels in play) — used purely to dim
 * the not-in-play reels immediately when the bet changes, before the next spin. */
function getActiveReelsForBet(bet: number): number {
  if (bet === 0.1 || bet === 1) return 1;
  if (bet === 0.5 || bet === 5) return 2;
  return 3;
}

export function CashMachineGame() {
  const { user, setBalance } = useAuth();
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<CashMachineScene | null>(null);
  const appRef = useRef<Application | null>(null);
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });

  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<CashMachineConfigResponse | null>(null);
  const [betLevels, setBetLevels] = useState<number[]>(DEFAULT_BET_LEVELS);
  const [betIndex, setBetIndex] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winAmount, setWinAmount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showPaytable, setShowPaytable] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [celebration, setCelebration] = useState<{ tier: WinTierName; winAmount: number } | null>(null);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  // Set when Pixi/WebGL init or asset loading fails — see the init effect below. Distinct
  // from `error` above, which is for in-game spin failures after the game has already loaded.
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [muted, setMuted] = useState(false);
  const winGlowActiveRef = useRef(false);
  const winGlowStartRef = useRef(0);

  const betAmount = betLevels[betIndex] ?? betLevels[0];

  useEffect(() => {
    getCashMachineConfig()
      .then((c) => {
        setConfig(c);
        setBetLevels(c.betLevels);
      })
      .catch(() => {
        /* fall back to default bet levels already set */
      });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const app = new Application();

    app
      .init({
        width: CANVAS_WIDTH,
        height: CANVAS_HEIGHT,
        antialias: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        autoDensity: true,
      })
      .then(async () => {
        if (cancelled || !canvasHostRef.current) {
          app.destroy(true, { children: true });
          return;
        }
        appRef.current = app;
        canvasHostRef.current.appendChild(app.canvas);
        try {
          const scene = await CashMachineScene.create(app);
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
        console.error("Cash Machine: failed to initialize", err);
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
    };
  }, [initRetryKey]);

  const retryInit = useCallback(() => {
    setInitError(null);
    setReady(false);
    setInitRetryKey((k) => k + 1);
  }, []);

  const runSpin = useCallback(async () => {
    sound.resumeAudio();
    if (!sceneRef.current || spinning) return;
    if (!user || user.balance < betAmount) {
      setError("Insufficient balance");
      setAutoplay(false);
      return;
    }

    setError(null);
    setSpinning(true);
    setWinAmount(0);

    // A new spin clears the previous win glow right away, so a SPIN press never waits.
    // (Autoplay still holds the glow for WIN_GLOW_MIN_DISPLAY_MS — see its effect below.)
    if (winGlowActiveRef.current) {
      sceneRef.current?.setWinGlow(false);
      winGlowActiveRef.current = false;
    }
    if (!sceneRef.current) return;

    try {
      const result = await spinRequest(betAmount, user?.balance ?? 0);
      sound.startReelSpinLoop();
      await sceneRef.current.spin(result.symbols, result.activeReels, result.respunIndexes, () => sound.playReelStop());
      sound.stopReelSpinLoop();
      setWinAmount(result.winAmount);
      setBalance(result.balance);

      // Fire-and-forget — purely for the admin dashboard's record-keeping, gameplay never
      // waits on or depends on this succeeding.
      logSpinResult({
        betAmount,
        winAmount: result.winAmount,
        reelSymbols: [result.symbols],
        balanceAfter: result.balance,
        tier: result.tier,
      }).catch(() => {});

      if (result.winAmount > 0) {
        sceneRef.current.setWinGlow(true);
        winGlowActiveRef.current = true;
        winGlowStartRef.current = Date.now();
      }

      if (result.tier) {
        sound.playCelebration(result.tier);
        setCelebration({ tier: result.tier, winAmount: result.winAmount });
      } else if (result.winAmount > 0) {
        sound.playWinChime();
      }
    } catch (err) {
      sound.stopReelSpinLoop();
      const message = err instanceof Error ? err.message : "Spin failed";
      setError(message);
      setAutoplay(false);
    } finally {
      setSpinning(false);
    }
  }, [betAmount, spinning, user, setBalance]);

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

  // Dim the not-in-play reels the instant the bet changes, rather than waiting for the
  // next spin to resolve and only then reflecting the new reel count.
  useEffect(() => {
    if (!ready || !sceneRef.current) return;
    sceneRef.current.setActiveReelsPreview(getActiveReelsForBet(betAmount));
  }, [betAmount, ready]);

  const changeBet = (direction: 1 | -1) => {
    setBetIndex((i) => Math.min(Math.max(i + direction, 0), betLevels.length - 1));
  };

  // MAX BET: jump straight to the highest bet level (GameController shows it in the TURBO slot,
  // since CashMachine has no turbo mode).
  const setMaxBet = () => setBetIndex(betLevels.length - 1);

  const scaledWidth = CANVAS_WIDTH * fitScale;
  const scaledHeight = CANVAS_HEIGHT * fitScale;

  return (
    <>
    <div className="relative overflow-hidden" style={{ width: scaledWidth, height: scaledHeight }}>
    <div
      ref={gameCardRef}
      className="relative flex flex-col overflow-hidden bg-black shadow-2xl"
      style={{
        width: CANVAS_WIDTH,
        transform: fitScale !== 1 ? `scale(${fitScale})` : undefined,
        transformOrigin: "top left",
      }}
    >
      <div className="absolute top-0 z-10 w-full flex items-center justify-between px-3 py-2">
        <Link
          to={GAME_EXIT_PATH}
          className="flex bg-white h-12 w-12 items-center justify-center rounded-full border-2 border-black text-black font-bold hover:bg-white"
          aria-label="Home"
        >
          <HomeIcon size={30} />
        </Link>
      </div>

      <div className="relative mt-1 overflow-hidden rounded-lg">
        <div ref={canvasHostRef} className="mx-auto" style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }} />
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center bg-black text-emerald-400/70">
            Loading reels...
          </div>
        )}
      </div>

      {error && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 mx-3 mt-2 rounded bg-red-900/60 px-10 py-5 text-5xl text-center text-red-100">
          {error}
        </div>
      )}

      <div className="absolute bottom-0 w-full">
        {/* SlotControlBar — commented out per request; GameController below is the active footer
            for CashMachine. To switch back: restore this block and its import.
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
          auto={autoplay}
          onToggleAuto={() => {
            sound.resumeAudio();
            setAutoplay((v) => !v);
          }}
          onMaxBet={setMaxBet}
          maxBetDisabled={betIndex === betLevels.length - 1}
          muted={muted}
          onToggleMute={() => {
            sound.resumeAudio();
            setMuted(sound.toggleMuted());
          }}
          onInfo={() => setShowPaytable((v) => !v)}
        />
        */}
        <GameController
          betAmount={betAmount}
          credit={user?.balance ?? 0}
          onBetDecrease={() => changeBet(-1)}
          onBetIncrease={() => changeBet(1)}
          betDecreaseDisabled={betIndex === 0}
          betIncreaseDisabled={betIndex === betLevels.length - 1}
          win={winAmount}
          spinning={spinning}
          spinDisabled={!ready || spinning}
          onSpin={() => runSpin()}
          allowQuickStop={false}
          onMaxBet={setMaxBet}
          maxBetDisabled={betIndex === betLevels.length - 1}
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
      </div>
    </div>
    </div>

    {showPaytable && config && <PaytableModal onClose={() => setShowPaytable(false)} />}

    {celebration && (
      <WinCelebration
        tier={celebration.tier}
        winAmount={celebration.winAmount}
        onDismiss={() => setCelebration(null)}
      />
    )}

    {showLoadingScreen && (
      <LoadingScreen
        title="Cash Machine"
        ready={ready}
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

function PaytableModal({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="button"
      tabIndex={0}
    >
      <div
        className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl border-2 border-emerald-400/40 bg-gradient-to-b from-neutral-900 to-black p-4 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="text-lg font-bold text-emerald-400">How the Machine Pays</div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/30 text-lg text-white/80 hover:bg-black/50"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        <p className="text-sm text-white/90">
          Cash Machine has no symbols to match — every reel prints a digit, and whatever number the machine spits
          out <span className="font-semibold text-lime-300">is</span> your prize. Read the reels left to right,
          skip the blanks, and that's your win.
        </p>

        <div className="mt-4 text-xs font-bold uppercase tracking-wide text-emerald-400/80">Reels in play</div>
        <p className="mt-1 text-xs text-white/70">Your bet decides how many reels the machine puts to work.</p>
        <div className="mt-2 rounded-lg bg-black/40 p-3 text-sm">
          <div className="flex justify-between border-b border-white/10 py-1">
            <span className="text-white/70">Bet 0.10 / 1</span>
            <span className="text-white/70">1 reel in play</span>
          </div>
          <div className="flex justify-between border-b border-white/10 py-1">
            <span className="text-white/70">Bet 0.50 / 5</span>
            <span className="text-white/70">2 reels in play</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-white/70">Bet 0.90 / 10</span>
            <span className="text-white/70">3 reels in play</span>
          </div>
        </div>
        <p className="mt-2 text-xs text-white/70">
          The lower bet in each pair plays the exact same reels at the exact same odds — just for a smaller slice of
          the prize. Go big to win big.
        </p>

        <div className="mt-4 text-xs font-bold uppercase tracking-wide text-emerald-400/80">Reading a win</div>
        <p className="mt-1 text-xs text-white/70">
          Concatenate what's showing, left to right, blanks skipped — that number, in dollars, is what lands in
          your balance.
        </p>
        <div className="mt-2 rounded-lg bg-black/40 p-3 text-sm">
          <div className="flex justify-between border-b border-white/10 py-1">
            <span className="text-white/70">blank · 2 · 5</span>
            <span className="font-semibold text-lime-300">win 25</span>
          </div>
          <div className="flex justify-between border-b border-white/10 py-1">
            <span className="text-white/70">1 · blank · 10</span>
            <span className="font-semibold text-lime-300">win 110</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-white/70">5 · 5 · 5</span>
            <span className="font-semibold text-lime-300">win 555</span>
          </div>
        </div>

        <div className="mt-4 text-xs font-bold uppercase tracking-wide text-emerald-400/80">The Zero Respin</div>
        <p className="mt-1 text-xs text-white/90">
          Land a <span className="font-semibold text-emerald-300">0</span> anywhere and the machine jolts to life —
          every other blank reel in play gets a bonus respin, cranking in reverse, hunting for real digits before
          your win locks in. It's the reels' way of giving you a second shot at a bigger number, live, on the spot.
        </p>

        <div className="mt-4 text-xs font-bold uppercase tracking-wide text-emerald-400/80">All blanks</div>
        <p className="mt-1 text-xs text-white/70">
          No digits, no 0 — the machine stays quiet and you keep your bet ready for the next pull. Every spin's a
          fresh shot at the jackpot.
        </p>
      </div>
    </div>
  );
}

function HomeIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 11.5 12 4l9 7.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
