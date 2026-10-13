import { useEffect, useRef, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import { Application } from "pixi.js";
import { useAuth } from "../../context/AuthContext";
import { Crazy777Scene, CANVAS_WIDTH, CANVAS_HEIGHT } from "./pixi/Crazy777Scene";
import { getCrazy777Config, spinRequest, logSpinResult, Crazy777ConfigResponse, PayoutRow, SpecialPayoutRow } from "./api";
import { WinCelebration } from "../shared/WinCelebration";
import { LoadingScreen } from "../shared/LoadingScreen";
import { SimpleWinPopup } from "./SimpleWinPopup";
import { useFitScale } from "../shared/useFitScale";
import * as sound from "../shared/sound/soundEngine";
// import SlotControlBar from "../shared/SlotControlBar"; // footer swapped for GameController below
import GameController from "../shared/GameController"; // ported from E:\Office Games\game-controller
import { GAME_EXIT_PATH } from "../shared/gameExit";

const DEFAULT_BET_LEVELS = [0.1, 0.25, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20];

const WIN_GLOW_MIN_DISPLAY_MS = 2000;
/** Pixi canvas backing-store density cap (was 2x) — see the Application.init below. */
const MAX_RENDER_RESOLUTION = 1.5;
/** Pixi redraw cap while the reels are idle. Every animation here (reel motion, win-glow
 * pulses, the reel-4 reveal) runs on its own requestAnimationFrame and only *changes* sprites;
 * the ticker does the drawing — so capping it only lowers how often the GPU redraws, never an
 * animation's timing. Lifted to the display's full rate while a spin is in flight. */
const IDLE_MAX_FPS = 30;
const BG_MUSIC_URL = "/Sound/vibehorn-disco-funk-507218.mp3";
// Safety cap for the special-reel bonus reveal (shake ~2s + drop ~0.4s ≈ 2.4s) — if the
// animation ever gets stuck (backgrounded tab throttling rAF, etc.) this guarantees the spin
// flow still continues instead of hanging forever and freezing the SPIN button.
const SPECIAL_REVEAL_TIMEOUT_MS = 3500;

function withTimeout(promise: Promise<void>, ms: number): Promise<void> {
  return Promise.race([promise, new Promise<void>((resolve) => window.setTimeout(resolve, ms))]);
}

const PAYOUT_LABELS: Record<PayoutRow["symbol"], string> = {
  SEVEN_HIGH: "3× 777",
  SEVEN_MID: "3× 77",
  SEVEN_LOW: "3× 7",
  DOUBLE_BAR: "3× Double Bar",
  SINGLE_BAR: "3× Single Bar",
  ANY_SEVEN: "Any 3 Sevens (mixed)",
  ANY_BAR: "Any 3 Bars (mixed)",
  ANY_GLOBAL: "Any mix of 7s & Bars",
};

export function Crazy777Game() {
  const { user, setBalance } = useAuth();
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<Crazy777Scene | null>(null);
  const appRef = useRef<Application | null>(null);
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });

  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<Crazy777ConfigResponse | null>(null);
  const [betLevels, setBetLevels] = useState<number[]>(DEFAULT_BET_LEVELS);
  const [betIndex, setBetIndex] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winAmount, setWinAmount] = useState(0);
  const [simpleWinPopup, setSimpleWinPopup] = useState<{ id: number; amount: number } | null>(null);
  const simpleWinIdRef = useRef(0);
  const winBoxRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPaytable, setShowPaytable] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [celebration, setCelebration] = useState<{ tier: "BIG WIN" | "MEGA WIN" | "JACKPOT"; winAmount: number } | null>(
    null
  );
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  // Set when Pixi/WebGL init or asset loading fails — see the init effect below. Distinct
  // from `error` above, which is for in-game spin failures after the game has already loaded.
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  // Sound on/off — drives GameController's Sound key (starts from the sound engine's saved state).
  const [muted, setMuted] = useState(() => sound.isMuted());
  const [turbo, setTurbo] = useState(false);
  const winGlowActiveRef = useRef(false);
  const winGlowStartRef = useRef(0);

  const [respinsRemaining, setRespinsRemaining] = useState(0);
  const [respinsTotalAwarded, setRespinsTotalAwarded] = useState(0);
  const lockedBetRef = useRef(0);
  const inRespins = respinsRemaining > 0;

  const betAmount = betLevels[betIndex] ?? betLevels[0];

  useEffect(() => {
    getCrazy777Config()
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
        // GPU budget (integrated GPUs sat at 90%+): the scene is image sprites, so MSAA adds cost
        // with no visible gain, and capping the backing-store density at 1.5x (was 2x) cuts the
        // pixels drawn per frame by ~44% on high-DPI screens while staying sharp.
        antialias: false,
        resolution: Math.min(window.devicePixelRatio || 1, MAX_RENDER_RESOLUTION),
        autoDensity: true,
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
          const scene = await Crazy777Scene.create(app);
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
        console.error("Crazy 777: failed to initialize", err);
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

  // Full frame rate while a spin is in flight (incl. respins and the reel-4 half-stop reveal,
  // which all happen inside `spinning`); back to the idle cap once it settles. 0 = uncapped.
  useEffect(() => {
    const app = appRef.current;
    if (app) app.ticker.maxFPS = spinning ? 0 : IDLE_MAX_FPS;
  }, [spinning, ready]);

  const retryInit = useCallback(() => {
    setInitError(null);
    setReady(false);
    setInitRetryKey((k) => k + 1);
  }, []);

  const runSpin = useCallback(
    async (isRespin: boolean) => {
      sound.resumeAudio();
      if (!sceneRef.current || spinning) return;
      const stake = isRespin ? lockedBetRef.current : betAmount;
      if (!isRespin && (!user || user.balance < stake)) {
        setError("Insufficient balance");
        setAutoplay(false);
        return;
      }

      setError(null);
      setSpinning(true);
      if (!isRespin) setWinAmount(0);

      // A new spin clears the previous win glow right away, so a SPIN press never waits.
      // (Autoplay still holds the glow for WIN_GLOW_MIN_DISPLAY_MS — see its effect below.)
      if (winGlowActiveRef.current) {
        sceneRef.current?.setLineWinGlow(false);
        sceneRef.current?.setSpecialGlow(false);
        sceneRef.current?.setPaylineWon(false);
        winGlowActiveRef.current = false;
      }
      if (!sceneRef.current) return;

      try {
        const result = await spinRequest(stake, isRespin, user?.balance ?? 0);
        sound.startReelSpinLoop();
        await sceneRef.current.spin(
          result.reels,
          result.specialReel,
          result.emptyReelIndex,
          result.specialIsHalfStop,
          () => sound.playReelStop(),
          turbo,
          isRespin
        );
        sound.stopReelSpinLoop();
        setBalance(result.balance);

        // Fire-and-forget — purely for the admin dashboard's record-keeping, gameplay never
        // waits on or depends on this succeeding.
        logSpinResult({
          betAmount: isRespin ? 0 : stake,
          winAmount: result.winAmount,
          reelSymbols: [...result.reels, result.specialReel],
          balanceAfter: result.balance,
          tier: result.tier,
        }).catch(() => {});

        // Reels 1-3 never get the backdrop/border treatment, no matter the tier — pulse only,
        // always. The bg-wash + border ("line") celebration is reserved entirely for reel 4.
        const withGlowBackdrop = result.tier !== null;

        if (result.lineWinTierKey) {
          sceneRef.current.setLineWinGlow(true, false);
          sceneRef.current.setPaylineWon(true);
          winGlowActiveRef.current = true;
          winGlowStartRef.current = Date.now();
        }
        // Special reel: only touched when reels 1-3 actually won and this isn't a respin round
        // (it stays frozen/untouched for the whole 5-spin bonus). If it landed as a half-stop
        // (nothing clean on the payline), shake it and let it settle onto its real revealed
        // bonus first, then glow *only reel 4* for that bonus.
        if (result.baseWin > 0 && !isRespin) {
          if (result.specialIsHalfStop) {
            await withTimeout(sceneRef.current.resolveSpecialHalfStop(), SPECIAL_REVEAL_TIMEOUT_MS);
          }
          sceneRef.current.setSpecialGlow(true, withGlowBackdrop);
        }

        if (result.respinsAwarded > 0) {
          sound.playFreeSpinsJingle();
          if (!isRespin) lockedBetRef.current = betAmount;
          setRespinsTotalAwarded((t) => t + result.respinsAwarded);
          setRespinsRemaining((r) => r + result.respinsAwarded);
        }

        if (result.tier) {
          sound.playCelebration(result.tier);
          setCelebration({ tier: result.tier, winAmount: result.winAmount });
          setWinAmount(result.winAmount);
        } else if (result.winAmount > 0) {
          sound.playWinChime();
          // Plain win: the WIN box number is held back until the floating count-up popup
          // finishes dropping into it — SimpleWinPopup's onComplete sets it then.
          simpleWinIdRef.current += 1;
          setSimpleWinPopup({ id: simpleWinIdRef.current, amount: result.winAmount });
        } else {
          setWinAmount(0);
        }
      } catch (err) {
        sound.stopReelSpinLoop();
        const message = err instanceof Error ? err.message : "Spin failed";
        setError(message);
        setAutoplay(false);
      } finally {
        setSpinning(false);
        if (isRespin) setRespinsRemaining((r) => Math.max(r - 1, 0));
      }
    },
    [betAmount, spinning, user, setBalance, turbo]
  );

  // Auto-continue while respins remain. Held off while the win celebration overlay is
  // showing so the bonus round doesn't start spinning underneath it.
  useEffect(() => {
    if (!inRespins || spinning || !ready || celebration) return;
    const id = window.setTimeout(() => runSpin(true), 900);
    return () => window.clearTimeout(id);
  }, [inRespins, spinning, ready, celebration, runSpin]);

  // Reset the respin tally once the bonus round ends.
  useEffect(() => {
    if (!inRespins && respinsTotalAwarded > 0 && !spinning) {
      const id = window.setTimeout(() => setRespinsTotalAwarded(0), 3000);
      return () => window.clearTimeout(id);
    }
  }, [inRespins, respinsTotalAwarded, spinning]);

  // First autoplay spin fires the instant AUTO is switched on; later ones pause 700ms and
  // also let a win glow show for its full WIN_GLOW_MIN_DISPLAY_MS.
  const autoFirstSpinRef = useRef(true);
  useEffect(() => {
    if (!autoplay) autoFirstSpinRef.current = true;
  }, [autoplay]);
  useEffect(() => {
    if (!autoplay || spinning || !ready || inRespins) return;
    const glowRemaining = winGlowActiveRef.current ? WIN_GLOW_MIN_DISPLAY_MS - (Date.now() - winGlowStartRef.current) : 0;
    const delay = autoFirstSpinRef.current ? 0 : Math.max(700, glowRemaining);
    const id = window.setTimeout(() => {
      autoFirstSpinRef.current = false;
      runSpin(false);
    }, delay);
    return () => window.clearTimeout(id);
  }, [autoplay, spinning, ready, inRespins, runSpin]);

  // Keep the ladder's win-value LCD readouts in sync with the current bet.
  useEffect(() => {
    if (!ready || !config || !sceneRef.current) return;
    sceneRef.current.updatePayoutValues(config.paytable, config.specialPaytable, betAmount);
  }, [ready, config, betAmount]);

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
      <div className="absolute top-0 z-10 w-full flex items-center justify-start px-3 py-2">
        <Link
          to={GAME_EXIT_PATH}
          className="flex bg-white h-10 w-10 items-center justify-center rounded-full border-2 border-black text-black font-bold hover:bg-white"
          aria-label="Home"
        >
          <HomeIcon size={26} />
        </Link>
      </div>

      <div className="relative mt-1 overflow-hidden rounded-lg">
        <div ref={canvasHostRef} className="mx-auto" style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }} />
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center bg-red-950 text-amber-300/70">
            Loading reels...
          </div>
        )}
        {inRespins && (
          <div className="absolute left-1/2 top-10 -translate-x-1/2 rounded-full bg-black/90 px-10 py-5 text-4xl font-bold text-amber-300 shadow z-10">
            RESPIN: {respinsRemaining} left (of {respinsTotalAwarded})
          </div>
        )}
      </div>

      {error && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 mx-3 mt-2 rounded bg-red-900/60 px-10 py-5 text-5xl text-center text-red-100">
          {error}
        </div>
      )}

      {simpleWinPopup && (
        <SimpleWinPopup
          key={simpleWinPopup.id}
          winAmount={simpleWinPopup.amount}
          targetRef={winBoxRef}
          onComplete={() => {
            setWinAmount(simpleWinPopup.amount);
            setSimpleWinPopup(null);
          }}
        />
      )}

      <div className="absolute bottom-0 w-full">
        {/* SlotControlBar — commented out per request; GameController below is the active footer
            for Crazy777. To switch back: restore this block, its import, and the `muted` state.
        <SlotControlBar
          credit={user?.balance ?? 0}
          betLabel={(inRespins ? lockedBetRef.current : betAmount).toFixed(2)}
          onBetDecrease={() => changeBet(-1)}
          onBetIncrease={() => changeBet(1)}
          betDecreaseDisabled={betIndex === 0 || inRespins}
          betIncreaseDisabled={betIndex === betLevels.length - 1 || inRespins}
          win={winAmount}
          spinning={spinning}
          spinDisabled={!ready || spinning || inRespins}
          onSpin={() => runSpin(false)}
          turbo={turbo}
          onToggleTurbo={() => setTurbo((v) => !v)}
          auto={autoplay}
          onToggleAuto={() => {
            sound.resumeAudio();
            setAutoplay((v) => !v);
          }}
          autoDisabled={inRespins}
          muted={muted}
          onToggleMute={() => {
            sound.resumeAudio();
            setMuted(sound.toggleMuted());
          }}
          onInfo={() => setShowPaytable((v) => !v)}
        />
        */}
        {/* GameController — ported from E:\Office Games\game-controller. Active footer for Crazy777. */}
        <GameController
          betAmount={inRespins ? lockedBetRef.current : betAmount}
          credit={user?.balance ?? 0}
          onBetDecrease={() => changeBet(-1)}
          onBetIncrease={() => changeBet(1)}
          betDecreaseDisabled={betIndex === 0 || inRespins}
          betIncreaseDisabled={betIndex === betLevels.length - 1 || inRespins}
          win={winAmount}
          spinning={spinning}
          spinDisabled={!ready || spinning || inRespins}
          onSpin={() => runSpin(false)}
          auto={autoplay}
          onToggleAuto={() => {
            sound.resumeAudio();
            setAutoplay((v) => !v);
          }}
          allowQuickStop={false}
          fast={turbo}
          onToggleFast={() => setTurbo((v) => !v)}
          onInfo={() => setShowPaytable((v) => !v)}
          muted={muted}
          onToggleMute={() => {
            sound.resumeAudio();
            setMuted(sound.toggleMuted());
          }}
        />
      </div>
    </div>
    </div>

    {showPaytable && config && <PaytableModal config={config} onClose={() => setShowPaytable(false)} />}

    {celebration && (
      <WinCelebration tier={celebration.tier} winAmount={celebration.winAmount} onDismiss={() => setCelebration(null)} />
    )}

    {showLoadingScreen && (
      <LoadingScreen
        title="Crazy 777"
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

function PaytableModal({ config, onClose }: { config: Crazy777ConfigResponse; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="button"
      tabIndex={0}
    >
      <div
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-amber-400/40 bg-gradient-to-b from-red-950 to-black p-4 text-white shadow-2xl"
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
          Match 3 identical symbols straight across reels 1-2-3 to win. Base Win = Pay × Bet ÷ 2.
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
              <tr key={row.symbol}>
                <td className="py-1">{PAYOUT_LABELS[row.symbol]}</td>
                <td className="py-1 text-right font-semibold text-lime-300">x{row.payout}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 rounded-lg bg-amber-900/40 p-3 text-xs text-amber-200">
          <span className="font-semibold text-amber-300">Reel 4 — the Special Reel:</span> whenever reels 1-2-3
          win, whatever lands on the 4th reel adds a bonus on top.
        </div>
        <table className="mt-2 w-full text-sm">
          <tbody>
            {config.specialPaytable.map((row: SpecialPayoutRow) => (
              <tr key={row.symbol}>
                <td className="py-1 font-semibold text-amber-300">{row.label}</td>
                <td className="py-1 text-right text-white/80">{row.effect}</td>
              </tr>
            ))}
          </tbody>
        </table>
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

