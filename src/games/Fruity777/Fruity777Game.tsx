import { useEffect, useRef, useState, useCallback, ReactNode, CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Application } from "pixi.js";
import { gameRendererOptions } from "../shared/pixi/appOptions";
import { trackGameTextures } from "../shared/pixi/textureCleanup";
import { useAuth } from "../../context/AuthContext";
import { FruityScene, CANVAS_WIDTH, CANVAS_HEIGHT } from "./pixi/FruityScene";
import { symbolUrl } from "./pixi/symbols";
import { STAR_SWEEP_SECONDS, WIN_GLOW_START_OVERLAP_SECONDS } from "./pixi/Reel";
import {
  getFruity777Config,
  getFruityRtpConfig,
  spinRequest,
  logSpinResult,
  Fruity777ConfigResponse,
  FruitySymbol,
  PayoutRow,
  TierKey,
  WinTierName,
} from "./api";
import { WinCelebration } from "../shared/WinCelebration";
import { FreeGamesIntro, FreeGamesBigWin } from "./FreeGamesOverlays";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import * as sound from "../shared/sound/soundEngine";
import { GAME_EXIT_PATH } from "../shared/gameExit";

const DEFAULT_BET_LEVELS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 20, 25, 30];
// How long a win's slash/glow + sidebar pulse stays visible before the next spin can clear
// it — matches FruityScene.ts's PULSE_TOTAL_SECONDS (3.5s, per user request: "keep it for
// 3-4 sec").
// The fruit's glow/pulse only starts once the star sweep finishes (see Reel.startWinEffect), so
// the sweep's length is added on top — otherwise the next spin would cut the glow short.
const STAR_INTRO_MS = (STAR_SWEEP_SECONDS - WIN_GLOW_START_OVERLAP_SECONDS) * 1000;
const WIN_GLOW_MIN_DISPLAY_MS = 3500 + STAR_INTRO_MS;
const FREE_SPIN_GAP_MS = 900;
const AUTOPLAY_GAP_MS = 700;
// FAST spin mode: the reels themselves spin quicker (see FruityScene.spin) and every pause
// between spins is shortened to match, so autoplay/free spins actually feel faster too.
// On a free-spins trigger, how long the payline bells swing before the FREE SPINS popup
// appears (and the free spins start) — long enough for ~2 swings.
const BONUS_BELL_INTRO_MS = 2000;
const FAST_WIN_GLOW_MIN_DISPLAY_MS = 1200 + STAR_INTRO_MS;
const FAST_FREE_SPIN_GAP_MS = 350;
// After the last free spin lands, pause this long (so its result is seen) before the Big Win.
const FREE_GAMES_SUMMARY_DELAY_MS = 1500;
const FAST_AUTOPLAY_GAP_MS = 250;

const BG_MUSIC_URL = "/Sound/mfcc-gambling-lottery-casino-gambling-music-120447.mp3";


export function Fruity777Game() {
  const { user, setBalance } = useAuth();
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<FruityScene | null>(null);
  const appRef = useRef<Application | null>(null);
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });

  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<Fruity777ConfigResponse | null>(null);
  const [betLevels, setBetLevels] = useState<number[]>(DEFAULT_BET_LEVELS);
  const [betIndex, setBetIndex] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winAmount, setWinAmount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<{ tier: "BIG WIN" | "MEGA WIN" | "JACKPOT"; winAmount: number } | null>(
    null
  );
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  // Set when Pixi/WebGL init or asset loading fails — see the init effect below. Distinct
  // from `error` above, which is for in-game spin failures after the game has already loaded.
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [muted, setMuted] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [fastSpin, setFastSpin] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const winEffectActiveRef = useRef(false);
  const winEffectStartRef = useRef(0);

  const [freeGames, setFreeGames] = useState<{
    remaining: number;
    total: number;
    totalWin: number;
    lockedBetIndex: number;
  } | null>(null);
  // Free spins count while the full-screen FREE GAMES intro is showing (null = not showing).
  const [freeIntro, setFreeIntro] = useState<number | null>(null);
  const [freeGamesSummary, setFreeGamesSummary] = useState<{ totalWin: number; totalSpins: number } | null>(null);

  const betAmount = betLevels[betIndex] ?? betLevels[0];

  useEffect(() => {
    getFruity777Config()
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
    const releaseTextures = trackGameTextures();

    app
      .init({
        width: CANVAS_WIDTH,
        height: CANVAS_HEIGHT,
        ...gameRendererOptions(),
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
          const scene = await FruityScene.create(app);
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
        console.error("777 Fruity: failed to initialize", err);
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

  // Keep the sidebar paytable in sync once config loads, and live as the bet changes — each
  // row shows the actual amount that combo pays at the *current* bet, not a bare multiplier.
  useEffect(() => {
    if (!ready || !config || !sceneRef.current) return;
    sceneRef.current.updatePaytable(config.paytable, betAmount);
  }, [ready, config, betAmount]);

  /** Runs one spin — manual (real bet) or auto-played free spin — and applies the result.
   * Shared by both paths since the server/animation flow is identical; only whether a bet is
   * actually staked (and whether a Bonus trigger starts a new round vs adds to one already
   * running) differs. */
  const runSpin = useCallback(
    async (isFreeSpin: boolean) => {
      if (!sceneRef.current) return;
      setSpinning(true);
      setWinAmount(0);

      if (winEffectActiveRef.current) {
        const minDisplay = fastSpin ? FAST_WIN_GLOW_MIN_DISPLAY_MS : WIN_GLOW_MIN_DISPLAY_MS;
        const remaining = minDisplay - (Date.now() - winEffectStartRef.current);
        if (remaining > 0) await new Promise((r) => window.setTimeout(r, remaining));
        sceneRef.current?.setWinEffect(false);
        winEffectActiveRef.current = false;
      }
      if (!sceneRef.current) return;

      const stakeBet = isFreeSpin ? betLevels[freeGames?.lockedBetIndex ?? betIndex] : betAmount;

      try {
        sceneRef.current.setWinEffect(false);
        sound.startReelSpinLoop();
        const result = await spinRequest(stakeBet, isFreeSpin, user?.balance ?? 0);
        await sceneRef.current.spin(result.reels, () => sound.playReelStop(), fastSpin);
        sound.stopReelSpinLoop();

        setWinAmount(result.winAmount);
        setBalance(result.balance);

        // Fire-and-forget — purely for the admin dashboard's record-keeping, gameplay never
        // waits on or depends on this succeeding.
        logSpinResult({
          betAmount: isFreeSpin ? 0 : stakeBet,
          winAmount: result.winAmount,
          reelSymbols: result.reels,
          balanceAfter: result.balance,
          tier: result.tier,
        }).catch(() => {});

        if (result.winAmount > 0) {
          const winningSymbol = result.lineSymbols[1];
          sceneRef.current.setWinEffect(true, winningSymbol);
          winEffectActiveRef.current = true;
          winEffectStartRef.current = Date.now();
        }

        if (result.tier) {
          sound.playCelebration(result.tier);
          setCelebration({ tier: result.tier, winAmount: result.winAmount });
        } else if (result.winAmount > 0) {
          sound.playWinChime();
        }

        if (isFreeSpin) {
          setFreeGames((prev) => (prev ? { ...prev, remaining: prev.remaining - 1, totalWin: prev.totalWin + result.winAmount } : prev));
        } else if (result.freeSpinsAwarded > 0) {
          sceneRef.current.playBonusTrigger();
          sound.playFreeSpinsJingle();
          await new Promise((r) => window.setTimeout(r, fastSpin ? BONUS_BELL_INTRO_MS / 2 : BONUS_BELL_INTRO_MS));
          if (!sceneRef.current) return;
          setFreeIntro(result.freeSpinsAwarded);
          setFreeGames({
            remaining: result.freeSpinsAwarded,
            total: result.freeSpinsAwarded,
            totalWin: 0,
            lockedBetIndex: betIndex,
          });
        }
      } catch (err) {
        sound.stopReelSpinLoop();
        const message = err instanceof Error ? err.message : "Spin failed";
        setError(message);
        if (isFreeSpin) setFreeGames(null);
        else setAutoplay(false);
      } finally {
        setSpinning(false);
      }
    },
    [betAmount, betIndex, betLevels, freeGames, setBalance, fastSpin]
  );

  const startManualSpin = useCallback(() => {
    sound.resumeAudio();
    if (!sceneRef.current || spinning || freeGames) return;
    if (!user || user.balance < betAmount) {
      setError("Insufficient balance");
      setAutoplay(false);
      return;
    }
    setError(null);
    runSpin(false);
  }, [betAmount, freeGames, runSpin, spinning, user]);

  // Autoplay — repeats a normal paid spin on a short delay until toggled off, balance runs
  // out, or a spin errors (see runSpin's catch block). Never fires during a Bonus round (that
  // has its own auto-continue below), while a celebration overlay is showing, or while the
  // rules screen is open.
  useEffect(() => {
    if (!autoplay || spinning || !ready || freeGames || celebration || showInfo || freeIntro !== null || freeGamesSummary) return;
    const id = window.setTimeout(() => {
      if (!user || user.balance < betAmount) {
        setError("Insufficient balance");
        setAutoplay(false);
        return;
      }
      setError(null);
      runSpin(false);
    }, fastSpin ? FAST_AUTOPLAY_GAP_MS : AUTOPLAY_GAP_MS);
    return () => window.clearTimeout(id);
  }, [autoplay, spinning, ready, freeGames, celebration, showInfo, freeIntro, freeGamesSummary, user, betAmount, runSpin, fastSpin]);

  // Auto-continue the Bonus round until it runs out (no retrigger — see backend engine.ts).
  useEffect(() => {
    if (!freeGames || spinning || !ready || celebration || freeIntro !== null || showInfo) return;
    if (freeGames.remaining <= 0) {
      const id = window.setTimeout(() => {
        sound.playCelebration("BIG WIN");
        setFreeGamesSummary({ totalWin: freeGames.totalWin, totalSpins: freeGames.total });
        setFreeGames(null);
      }, FREE_GAMES_SUMMARY_DELAY_MS);
      return () => window.clearTimeout(id);
    }
    const id = window.setTimeout(() => runSpin(true), fastSpin ? FAST_FREE_SPIN_GAP_MS : FREE_SPIN_GAP_MS);
    return () => window.clearTimeout(id);
  }, [freeGames, spinning, ready, celebration, freeIntro, showInfo, runSpin, fastSpin]);

  /** FREE GAMES intro finished → switch to the free games background; the auto-continue effect
   * above then starts the spins. */
  const closeFreeIntro = useCallback(() => {
    setFreeIntro(null);
    sceneRef.current?.setFreeGameBackground(true);
  }, []);

  /** Big Win summary collected → back to the normal background and base game. */
  const closeFreeGamesSummary = useCallback(() => {
    setFreeGamesSummary(null);
    sceneRef.current?.setWinEffect(false);
    winEffectActiveRef.current = false;
    sceneRef.current?.setFreeGameBackground(false);
  }, []);

  const changeBet = (direction: 1 | -1) => {
    if (freeGames || autoplay) return;
    setBetIndex((i) => Math.min(Math.max(i + direction, 0), betLevels.length - 1));
  };

  const scaledWidth = CANVAS_WIDTH * fitScale;
  const scaledHeight = CANVAS_HEIGHT * fitScale;
  const inFreeGames = freeGames !== null;
  const spinDisabled = !ready || spinning || inFreeGames;

  return (
    <>
      <style>{CONSOLE_CSS}</style>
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
          <div className="absolute top-0 z-10 flex w-full items-center justify-between px-3 py-2">
            <Link
              to={GAME_EXIT_PATH}
              className="flex bg-white h-10 w-10 items-center justify-center rounded-full border-2 border-black text-black font-bold hover:bg-white"
              aria-label="Home"
            >
              <HomeIcon size={26} />
            </Link>
            {inFreeGames && (
              <div className="flex items-center gap-4 rounded-full bg-black/80 border-2 border-amber-400 px-6 py-2 text-amber-300 font-black text-2xl tracking-wide">
                <span>FREE SPINS</span>
                <span className="text-white">
                  {freeGames!.remaining} left (of {freeGames!.total})
                </span>
                <span className="text-lime-300">Win: {freeGames!.totalWin.toFixed(2)}</span>
              </div>
            )}
          </div>

          <div className="relative overflow-hidden">
            <div ref={canvasHostRef} className="mx-auto" style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }} />
            {!ready && (
              <div className="absolute inset-0 flex items-center justify-center bg-indigo-950 text-amber-300/70">
                Loading reels...
              </div>
            )}
          </div>

          {error && (
            <div className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 mx-3 rounded bg-red-900/60 px-10 py-5 text-4xl text-center text-red-100">
              {error}
            </div>
          )}

          {freeIntro !== null && <FreeGamesIntro spins={freeIntro} onDone={closeFreeIntro} />}

          {freeGamesSummary && <FreeGamesBigWin totalWin={freeGamesSummary.totalWin} onClose={closeFreeGamesSummary} />}

          {/* ---------------- 3D control console ---------------- */}
          <div className="f7-console-wrap absolute bottom-0 z-10 w-full px-5">
            <div className="f7-deck">
              <div className="flex h-full items-center gap-5 px-7">
                <div className="flex items-center gap-4">
                  <ConsoleKey tone="blue" size={78} ariaLabel="Game rules and information" onClick={() => setShowInfo(true)}>
                    <span className="text-[44px] font-black italic leading-none text-[#d9d9d9]" style={{ fontFamily: "Georgia, serif", textShadow: "0 2px 2px rgba(0,0,0,.99)" }}>
                      i
                    </span>
                  </ConsoleKey>
                  <ConsoleKey
                    tone="chrome"
                    size={78}
                    on={muted}
                    ariaLabel={muted ? "Unmute" : "Mute"}
                    onClick={() => {
                      sound.resumeAudio();
                      setMuted(sound.toggleMuted());
                    }}
                  >
                    <SoundIcon muted={muted} />
                  </ConsoleKey>
                </div>

                <LcdDisplay label="Credit" value={(user?.balance ?? 0).toFixed(2)} color="#7dd3fc" className="w-[270px]" />

                <div className="flex items-center gap-3">
                  <ConsoleKey tone="chrome" size={66} onClick={() => changeBet(-1)} disabled={betIndex === 0 || inFreeGames || autoplay} ariaLabel="Decrease bet">
                    <MinusPlusIcon plus={false} />
                  </ConsoleKey>
                  <LcdDisplay label="Bet" value={betAmount.toFixed(2)} color="#fcd34d" className="w-[190px]" />
                  <ConsoleKey
                    tone="chrome"
                    size={66}
                    onClick={() => changeBet(1)}
                    disabled={betIndex === betLevels.length - 1 || inFreeGames || autoplay}
                    ariaLabel="Increase bet"
                  >
                    <MinusPlusIcon plus />
                  </ConsoleKey>
                </div>

                <LcdDisplay label="Win" value={winAmount.toFixed(2)} color="#bef264" big className="min-w-[260px] flex-1" />

                <div className="flex items-center gap-4">
                  <ConsoleKey
                    tone="cyan"
                    size={92}
                    on={fastSpin}
                    ariaLabel={fastSpin ? "Fast spin on" : "Fast spin off"}
                    onClick={() => {
                      sound.resumeAudio();
                      setFastSpin((v) => !v);
                    }}
                  >
                    <div className="flex flex-col items-center leading-none text-white" style={{ textShadow: "0 2px 2px rgba(0,0,0,.45)" }}>
                      <BoltIcon />
                      <span className="mt-0.5 text-[17px] font-black tracking-wider">FAST</span>
                    </div>
                  </ConsoleKey>
                  <ConsoleKey
                    tone="violet"
                    size={92}
                    on={autoplay}
                    disabled={inFreeGames}
                    ariaLabel={autoplay ? "Stop autoplay" : "Start autoplay"}
                    onClick={() => {
                      sound.resumeAudio();
                      setAutoplay((v) => !v);
                    }}
                  >
                    <div className="flex flex-col items-center leading-none text-white" style={{ textShadow: "0 2px 2px rgba(0,0,0,.45)" }}>
                      <AutoIcon spinning={autoplay} />
                      <span className="mt-0.5 text-[17px] font-black tracking-wider">{autoplay ? "STOP" : "AUTO"}</span>
                    </div>
                  </ConsoleKey>
                </div>

                <div className="f7-spin-socket">
                  <ConsoleKey tone="spin" size={156} depth={9} disabled={spinDisabled} ariaLabel="Spin" onClick={startManualSpin}>
                    {spinning ? (
                      <span className="f7-spin-icon">
                        <AutoIcon spinning size={70} />
                      </span>
                    ) : (
                      <span className="text-[46px] font-black italic tracking-wide text-white" style={{ textShadow: "0 3px 0 #9a3412, 0 5px 8px rgba(0,0,0,.5)" }}>
                        {inFreeGames ? "FREE" : "SPIN"}
                      </span>
                    )}
                  </ConsoleKey>
                </div>
              </div>
            </div>
            <div className="f7-deck-front" />
          </div>

          {showInfo && (
            <InfoScreen
              paytable={config?.paytable ?? []}
              bet={betAmount}
              freeSpins={config?.freeSpins ?? { min: 3, max: 10 }}
              onClose={() => setShowInfo(false)}
            />
          )}
        </div>
      </div>

      {celebration && (
        <WinCelebration tier={celebration.tier} winAmount={celebration.winAmount} onDismiss={() => setCelebration(null)} />
      )}


      {showLoadingScreen && (
        <LoadingScreen
          title="777 Fruity"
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

// ------------------------------------------------------------------------------------------
// 3D console styling — kept as plain CSS (not Tailwind classes) since the layered bevel /
// ledge / gloss shadows need CSS variables and pseudo-elements.
// ------------------------------------------------------------------------------------------

const CONSOLE_CSS = `
.f7-console-wrap { perspective: 1400px; perspective-origin: 50% 0%; }
.f7-deck {
  position: relative;
  height: 150px;
  border-radius: 34px 34px 10px 10px;
  transform: rotateX(14deg);
  transform-origin: 50% 100%;
  background:
    linear-gradient(180deg, rgba(255,255,255,.10) 0%, rgba(255,255,255,0) 35%),
    repeating-linear-gradient(90deg, rgba(255,255,255,.025) 0 2px, rgba(0,0,0,0) 2px 5px),
    linear-gradient(180deg, #3a2f52 0%, #241b38 45%, #140e22 100%);
  border: 2px solid #0b0713;
  box-shadow:
    0 -14px 40px rgba(0,0,0,.55),
    inset 0 3px 0 rgba(255,214,120,.55),
    inset 0 -10px 18px rgba(0,0,0,.6),
    inset 0 0 0 4px rgba(255,255,255,.03);
}
.f7-deck::before {
  content: ""; position: absolute; left: 22px; right: 22px; top: 7px; height: 2px; border-radius: 2px;
  background: linear-gradient(90deg, transparent, rgba(255,214,120,.8), transparent);
  pointer-events: none;
}
.f7-deck-front {
  height: 16px; margin: 0 6px;
  border-radius: 0 0 14px 14px;
  background: linear-gradient(180deg, #120c1d 0%, #07040c 100%);
  box-shadow: inset 0 2px 0 rgba(255,255,255,.06), 0 6px 10px rgba(0,0,0,.7);
}
.f7-bezel {
  position: relative; flex: none; border-radius: 9999px;
  background: linear-gradient(150deg, #8d8a99 0%, #2a2733 45%, #121018 60%, #5d5a68 100%);
  box-shadow: inset 0 3px 5px rgba(0,0,0,.85), inset 0 -1px 0 rgba(255,255,255,.25), 0 1px 0 rgba(255,255,255,.12);
  transition: box-shadow .2s;
}
.f7-bezel[data-on="true"] {
  box-shadow: inset 0 3px 5px rgba(0,0,0,.85), 0 0 0 2px var(--glow), 0 0 26px 4px var(--glow);
}
.f7-key {
  position: absolute; border-radius: 9999px; display: flex; align-items: center; justify-content: center;
  background: radial-gradient(circle at 50% 28%, var(--hi) 0%, var(--mid) 48%, var(--lo) 100%);
  box-shadow:
    0 var(--depth) 0 var(--ledge),
    0 calc(var(--depth) + 5px) 12px rgba(0,0,0,.7),
    inset 0 3px 2px rgba(255,255,255,.6),
    inset 0 -6px 10px rgba(0,0,0,.35);
  transition: transform .07s ease-out, box-shadow .07s ease-out, filter .15s;
  cursor: pointer;
}
.f7-key::after {
  content: ""; position: absolute; left: 17%; right: 17%; top: 6%; height: 40%; border-radius: 50%;
  background: linear-gradient(180deg, rgba(255,255,255,.7), rgba(255,255,255,0));
  pointer-events: none;
}
.f7-key > * { position: relative; z-index: 1; }
.f7-key:hover:not(:disabled) { filter: brightness(1.08); }
.f7-key:active:not(:disabled) {
  transform: translateY(calc(var(--depth) - 1px));
  box-shadow: 0 1px 0 var(--ledge), 0 3px 6px rgba(0,0,0,.7), inset 0 3px 2px rgba(255,255,255,.5), inset 0 -3px 8px rgba(0,0,0,.4);
}
.f7-key:disabled { filter: grayscale(.7) brightness(.6); cursor: not-allowed; }
.f7-led {
  position: absolute; top: -13px; left: 50%; width: 12px; height: 12px; margin-left: -6px; border-radius: 9999px;
  background: #2a2633; box-shadow: inset 0 1px 2px rgba(0,0,0,.8);
  transition: background .2s, box-shadow .2s;
}
.f7-bezel[data-on="true"] .f7-led { background: var(--led); box-shadow: 0 0 10px 2px var(--led), inset 0 -1px 2px rgba(0,0,0,.3); }
.f7-spin-socket { margin-top: -54px; }
.f7-lcd {
  position: relative; border-radius: 14px; padding: 6px 18px 8px; overflow: hidden;
  background: linear-gradient(180deg, #04050a 0%, #0d1220 100%);
  border: 2px solid #000;
  box-shadow: inset 0 5px 12px rgba(0,0,0,.95), inset 0 -1px 0 rgba(255,255,255,.08), 0 1px 0 rgba(255,255,255,.14), 0 0 0 3px #1c1628;
}
.f7-lcd::after {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(170deg, rgba(255,255,255,.10) 0%, rgba(255,255,255,0) 40%);
}
@keyframes f7-rotate { to { transform: rotate(360deg); } }
.f7-rotating { animation: f7-rotate 1.1s linear infinite; }
.f7-spin-icon { display: flex; }
@keyframes f7-pop { from { opacity: 0; transform: translate(-50%, -48%) scale(.96); } to { opacity: 1; transform: translate(-50%, -50%) scale(1); } }
.f7-info-panel { animation: f7-pop .18s ease-out both; }
`;

type KeyTone = "chrome" | "blue" | "cyan" | "violet" | "spin";

const TONES: Record<KeyTone, { hi: string; mid: string; lo: string; ledge: string; glow: string; led: string }> = {
  chrome: { hi: "#ffffff", mid: "#d9d8e0", lo: "#8b8996", ledge: "#3a3844", glow: "rgba(255,255,255,.55)", led: "#f87171" },
  blue: { hi: "#bfdbfe", mid: "#3b82f6", lo: "#1d3fa8", ledge: "#172554", glow: "rgba(59,130,246,.7)", led: "#60a5fa" },
  cyan: { hi: "#cffafe", mid: "#06b6d4", lo: "#0e6a80", ledge: "#123c4a", glow: "rgba(34,211,238,.8)", led: "#67e8f9" },
  violet: { hi: "#ede9fe", mid: "#8b5cf6", lo: "#5b21b6", ledge: "#2e1065", glow: "rgba(167,139,250,.8)", led: "#c4b5fd" },
  spin: { hi: "#fff1b8", mid: "#f59e0b", lo: "#c2410c", ledge: "#6c2108", glow: "rgba(251,191,36,.8)", led: "#fde68a" },
};

function ConsoleKey({
  tone,
  size,
  depth = 6,
  on,
  disabled = false,
  ariaLabel,
  onClick,
  children,
}: {
  tone: KeyTone;
  size: number;
  depth?: number;
  /** Toggle state — undefined for plain push buttons (no LED shown). */
  on?: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onClick: () => void;
  children: ReactNode;
}) {
  const t = TONES[tone];
  const ring = Math.round(size * 0.075);
  const vars = {
    "--hi": t.hi,
    "--mid": t.mid,
    "--lo": t.lo,
    "--ledge": t.ledge,
    "--glow": t.glow,
    "--led": t.led,
    "--depth": `${depth}px`,
  } as CSSProperties;
  return (
    <div
      className="f7-bezel"
      data-on={on ? "true" : "false"}
      style={{ ...vars, width: size + ring * 2, height: size + ring * 2 + depth }}
    >
      {on !== undefined && <span className="f7-led" />}
      <button
        type="button"
        className="f7-key"
        onClick={onClick}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-pressed={on}
        style={{ left: ring, top: ring, width: size, height: size }}
      >
        {children}
      </button>
    </div>
  );
}

function LcdDisplay({
  label,
  value,
  color,
  big = false,
  className = "",
}: {
  label: string;
  value: string;
  color: string;
  big?: boolean;
  className?: string;
}) {
  return (
    <div className={`f7-lcd flex flex-col items-center leading-tight ${className}`}>
      <span className="text-[15px] font-bold uppercase tracking-[0.25em] text-white/55">{label}</span>
      <span
        className={`${big ? "text-[50px]" : "text-[34px]"} font-black tabular-nums leading-none`}
        style={{ color, }}
      >
        {value}
      </span>
    </div>
  );
}

// ------------------------------------------------------------------------------------------
// Rules / info screen — stepped like Zeus vs Hades' paged info box
// ------------------------------------------------------------------------------------------

const SYMBOL_NAMES: Record<FruitySymbol, string> = {
  APPLE: "Apple",
  LEMON: "Lemon",
  ORANGE: "Orange",
  PEACH: "Peach",
  PINEAPPLE: "Pineapple",
  GRAPE: "Grapes",
  WATERMELON: "Watermelon",
  DRAGON_FRUIT: "Dragon Fruit",
  SEVEN: "Lucky 7",
  BAR: "BAR",
  STAR: "Lucky Star",
  BONUS: "Bonus",
};

const SYMBOL_TIER_KEY: Partial<Record<FruitySymbol, TierKey>> = {
  APPLE: "apple",
  LEMON: "lemon",
  ORANGE: "orange",
  PEACH: "peach",
  PINEAPPLE: "pineapple",
  GRAPE: "grape",
  WATERMELON: "watermelon",
  DRAGON_FRUIT: "dragonFruit",
  SEVEN: "seven",
  BAR: "bar",
  STAR: "star",
};

const FRUITS: FruitySymbol[] = ["APPLE", "LEMON", "ORANGE", "PEACH", "PINEAPPLE", "GRAPE", "WATERMELON", "DRAGON_FRUIT"];
const PREMIUMS: FruitySymbol[] = ["SEVEN", "BAR", "STAR"];

const TIER_BADGE: Record<WinTierName, string> = {
  "BIG WIN": "bg-amber-500/90 text-black",
  "MEGA WIN": "bg-fuchsia-500/90 text-white",
  JACKPOT: "bg-gradient-to-r from-yellow-300 via-amber-400 to-orange-500 text-black",
};

const GOLD_TEXT: CSSProperties = {
  background: "linear-gradient(180deg, #fff7c2 0%, #fcd34d 45%, #d97706 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

function InfoScreen({
  paytable,
  bet,
  freeSpins,
  onClose,
}: {
  paytable: PayoutRow[];
  bet: number;
  freeSpins: { min: number; max: number };
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const spinsLabel = freeSpins.min === freeSpins.max ? `${freeSpins.min}` : `${freeSpins.min}–${freeSpins.max}`;
  const payout = (s: FruitySymbol) => paytable.find((r) => r.symbol === s)?.payout ?? 0;
  const celebrationMap = getFruityRtpConfig().celebrationMap;
  const tierOf = (s: FruitySymbol): WinTierName | null => {
    const key = SYMBOL_TIER_KEY[s];
    return key ? (celebrationMap[key] ?? null) : null;
  };

  const symbolCard = (s: FruitySymbol, large = false) => {
    const tier = tierOf(s);
    return (
      <div
        key={s}
        className="relative flex flex-col items-center rounded-2xl border border-amber-300/25 bg-gradient-to-b from-white/[0.09] to-white/[0.02] px-4 pb-4 pt-3"
        style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,.12), 0 8px 18px rgba(0,0,0,.35)" }}
      >
        {tier && <span className={`absolute right-3 top-3 rounded-full px-3 py-0.5 text-[13px] font-black tracking-wide ${TIER_BADGE[tier]}`}>{tier}</span>}
        <div className="flex items-center">
          {[0, 1, 2].map((i) => (
            <img key={i} src={symbolUrl(s)} alt={i === 0 ? SYMBOL_NAMES[s] : ""} className={`${large ? "h-[110px] w-[110px]" : "h-[78px] w-[78px]"} -mx-1 object-contain drop-shadow-[0_4px_6px_rgba(0,0,0,.6)]`} />
          ))}
        </div>
        <div className="mt-2 text-[24px] font-bold text-white">{SYMBOL_NAMES[s]}</div>
        <div className="mt-1 flex items-baseline gap-3">
          <span className="text-[30px] font-black" style={GOLD_TEXT}>
            {payout(s)}x
          </span>
          <span className="text-[20px] text-white/60">=</span>
          <span className="text-[26px] font-bold text-lime-300 tabular-nums">{(payout(s) * bet).toFixed(2)}</span>
        </div>
      </div>
    );
  };

  const steps: { tab: string; title: string; body: ReactNode }[] = [
    {
      tab: "Fruits",
      title: "FRUIT SYMBOLS",
      body: (
        <>
          <p className="mb-6 text-center text-[22px] text-white/80">
            Land <b className="text-amber-300">3 matching fruits</b> on the payline to win. Each symbol pays the multiplier shown
            <b className="text-amber-300"> × your bet</b>. Amounts below are shown for your current bet of{" "}
            <b className="text-lime-300">{bet.toFixed(2)}</b>.
          </p>
          <div className="grid grid-cols-4 gap-5">{FRUITS.map((s) => symbolCard(s))}</div>
        </>
      ),
    },
    {
      tab: "Premium",
      title: "PREMIUM & SPECIAL SYMBOLS",
      body: (
        <>
          <p className="mb-6 text-center text-[22px] text-white/80">
            The highest paying symbols. Big combinations trigger a <b className="text-amber-300">BIG WIN</b>,{" "}
            <b className="text-fuchsia-300">MEGA WIN</b> or <b className="text-yellow-300">JACKPOT</b> celebration.
          </p>
          <div className="grid grid-cols-3 gap-6">{PREMIUMS.map((s) => symbolCard(s, true))}</div>
          <div className="mt-6 flex items-center gap-6 rounded-2xl border border-amber-300/40 bg-gradient-to-r from-amber-500/15 to-fuchsia-500/10 px-6 py-4">
            <img src={symbolUrl("BONUS")} alt="Bonus" className="h-[96px] w-[96px] object-contain drop-shadow-[0_4px_6px_rgba(0,0,0,.6)]" />
            <div className="text-[22px] text-white/85">
              <div className="text-[28px] font-black" style={GOLD_TEXT}>
                BONUS
              </div>
              3 BONUS symbols on the payline award{" "}
              <b className="text-lime-300">
                {spinsLabel} FREE SPINS
              </b>
              . See the Free Spins page for full details.
            </div>
          </div>
        </>
      ),
    },
    {
      tab: "Payline",
      title: "PAYLINE",
      body: (
        <div className="flex items-start gap-12">
          <div className="flex-none">
            <div className="relative grid grid-cols-3 gap-2 rounded-2xl border-2 border-amber-300/50 bg-black/40 p-3">
              {Array.from({ length: 9 }, (_, k) => {
                const row = Math.floor(k / 3);
                const onLine = row === 1;
                return (
                  <div
                    key={k}
                    className={`flex h-[110px] w-[110px] items-center justify-center rounded-xl ${onLine ? "bg-amber-400/25 ring-2 ring-amber-300" : "bg-white/[0.06]"}`}
                  >
                    <img
                      src={symbolUrl(onLine ? "SEVEN" : (["LEMON", "GRAPE", "APPLE", "PEACH", "ORANGE", "BAR"] as FruitySymbol[])[k % 6])}
                      alt=""
                      className={`h-[84px] w-[84px] object-contain ${onLine ? "" : "opacity-35"}`}
                    />
                  </div>
                );
              })}
              <div className="pointer-events-none absolute left-1 right-1 top-1/2 h-[6px] -translate-y-1/2 rounded-full bg-gradient-to-r from-amber-200 via-red-500 to-amber-200 shadow-[0_0_14px_rgba(251,191,36,.9)]" />
            </div>
            <div className="mt-3 text-center text-[18px] font-bold tracking-widest text-amber-300">1 PAYLINE — MIDDLE ROW</div>
          </div>
          <ul className="list-disc space-y-3 pl-6 text-[22px] leading-[30px] text-white/85">
            <li>This is a classic 3-reel game with a <b className="text-amber-300">single payline</b> across the middle row.</li>
            <li>A win needs <b className="text-amber-300">3 identical symbols</b> on the payline, one on each reel. Symbols above and below the line do not pay.</li>
            <li>Win = symbol multiplier × total bet. Only one win can be paid per spin.</li>
            <li>The paytable on the left of the reels always shows what each combination pays at your current bet.</li>
            <li>
              <b className="text-cyan-300">FAST</b> spins the reels quicker — it does not change the odds or payouts.
            </li>
            <li>
              <b className="text-violet-300">AUTO</b> keeps spinning at the current bet until you press it again, your balance runs out, or a
              Bonus is triggered.
            </li>
          </ul>
        </div>
      ),
    },
    {
      tab: "Free Spins",
      title: "BONUS FREE SPINS",
      body: (
        <div className="flex flex-col items-center">
          <div className="mb-6 flex items-center gap-2 rounded-2xl border-2 border-amber-300/60 bg-amber-400/15 px-6 py-3 shadow-[0_0_24px_rgba(251,191,36,.35)]">
            {[0, 1, 2].map((i) => (
              <img key={i} src={symbolUrl("BONUS")} alt={i === 0 ? "Bonus" : ""} className="h-[110px] w-[110px] object-contain drop-shadow-[0_4px_6px_rgba(0,0,0,.6)]" />
            ))}
            <span className="ml-4 text-[42px] font-black" style={GOLD_TEXT}>
              = {spinsLabel} FREE SPINS
            </span>
          </div>
          <ul className="max-w-[1050px] list-disc space-y-3 pl-6 text-[22px] leading-[30px] text-white/85">
            <li>Land <b className="text-amber-300">3 BONUS symbols</b> on the payline to trigger the feature and win {spinsLabel} free spins.</li>
            <li>Free spins play automatically at the <b className="text-amber-300">same bet</b> that triggered them and cost nothing.</li>
            <li>Free spins use the same paytable as the base game. Every win is credited to your balance straight away.</li>
            <li>The feature cannot be retriggered during free spins.</li>
            <li>Bet changes and AUTO are locked until the round ends; a summary of the total free spins win is shown at the end.</li>
          </ul>
        </div>
      ),
    },
  ];

  const go = useCallback((delta: number) => setStep((p) => Math.min(Math.max(p + delta, 0), steps.length - 1)), [steps.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose]);

  const current = steps[step];
  const isLast = step === steps.length - 1;

  return (
    <div className="absolute inset-0 z-40 bg-black/60" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Game rules"
        onClick={(e) => e.stopPropagation()}
        className="f7-info-panel absolute left-1/2 top-1/2 flex h-[900px] w-[1400px] flex-col rounded-[28px] border-[3px] border-amber-300/70 px-12 pb-8 pt-7 text-white"
        style={{
          background: "radial-gradient(ellipse at 50% 0%, #4c2a7a 0%, #24133d 55%, #120a20 100%)",
          boxShadow: "0 0 0 6px rgba(20,10,35,.9), 0 0 60px rgba(251,191,36,.25), 0 30px 80px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.2)",
          fontFamily: "Arial, sans-serif",
        }}
      >
        <button
          aria-label="Close"
          onClick={onClose}
          className="absolute right-6 top-6 flex h-[56px] w-[56px] items-center justify-center rounded-full border-2 border-amber-300/60 bg-black/40 text-[36px] leading-none text-amber-200 hover:bg-black/60 hover:text-white"
        >
          ×
        </button>

        {/* Stepper */}
        <div className="mx-auto flex items-center">
          {steps.map((s, i) => (
            <div key={s.tab} className="flex items-center">
              {i > 0 && <div className={`mx-3 h-[3px] w-[70px] rounded-full ${i <= step ? "bg-amber-300" : "bg-white/15"}`} />}
              <button onClick={() => setStep(i)} className="flex items-center gap-3" aria-current={i === step ? "step" : undefined}>
                <span
                  className={`flex h-[44px] w-[44px] items-center justify-center rounded-full text-[20px] font-black transition-colors ${
                    i === step
                      ? "bg-gradient-to-b from-yellow-200 to-amber-500 text-black shadow-[0_0_16px_rgba(251,191,36,.7)]"
                      : i < step
                        ? "bg-amber-500/40 text-amber-100"
                        : "bg-white/10 text-white/60"
                  }`}
                >
                  {i + 1}
                </span>
                <span className={`text-[20px] font-bold uppercase tracking-wider ${i === step ? "text-amber-200" : "text-white/50"}`}>{s.tab}</span>
              </button>
            </div>
          ))}
        </div>

        <div className="mt-6 text-center text-[40px] font-black tracking-wide" style={GOLD_TEXT}>
          {current.title}
        </div>
        <div className="mx-auto mb-5 mt-2 h-[2px] w-[420px] bg-gradient-to-r from-transparent via-amber-300/70 to-transparent" />

        <div className="min-h-0 flex-1 overflow-y-auto pr-2">{current.body}</div>

        {/* Footer nav */}
        <div className="mt-5 flex items-center justify-between">
          <button
            onClick={() => go(-1)}
            disabled={step === 0}
            className="rounded-full border-2 border-amber-300/60 bg-black/30 px-8 py-3 text-[22px] font-bold text-amber-100 hover:bg-black/50 disabled:invisible"
          >
            ‹ Back
          </button>
          <span className="text-[18px] tracking-widest text-white/50">
            STEP {step + 1} / {steps.length}
          </span>
          <button
            onClick={() => (isLast ? onClose() : go(1))}
            className="rounded-full bg-gradient-to-b from-yellow-300 via-amber-500 to-orange-600 px-10 py-3 text-[22px] font-black text-white shadow-[0_4px_0_#7c2d12,0_8px_14px_rgba(0,0,0,.5)] active:translate-y-[3px] active:shadow-[0_1px_0_#7c2d12]"
            style={{ textShadow: "0 2px 0 #9a3412" }}
          >
            {isLast ? "Got it!" : "Next ›"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------
// Icons
// ------------------------------------------------------------------------------------------

function HomeIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 11.5 12 4l9 7.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MinusPlusIcon({ plus }: { plus: boolean }) {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" stroke="#1f1b2b" strokeWidth="4" strokeLinecap="round">
      <path d="M5 12h14" />
      {plus && <path d="M12 5v14" />}
    </svg>
  );
}

function BoltIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24">
      <path d="M13.5 2 4.5 13.5h6L9.5 22l10-12.5h-6.2L13.5 2Z" fill="#fff" stroke="#0e4a5a" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

function AutoIcon({ spinning = false, size = 32 }: { spinning?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={spinning ? "f7-rotating" : undefined}>
      <path d="M20 11a8 8 0 0 0-14.3-4.9" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.3 4.9" />
      <path d="M20 20v-4h-4" />
    </svg>
  );
}

function SoundIcon({ muted }: { muted: boolean }) {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#1f1b2b" strokeWidth="2">
      <path d="M4 9v6h4l5 4V5L8 9H4Z" strokeLinecap="round" strokeLinejoin="round" fill="#1f1b2b" />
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
