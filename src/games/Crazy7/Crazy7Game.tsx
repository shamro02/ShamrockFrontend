import { useCallback, useEffect, useRef, useState } from "react";
import { Application } from "pixi.js";
import gsap from "gsap";
import { fitResolution, gameRendererOptions } from "../shared/pixi/appOptions";
import { trackGameTextures } from "../shared/pixi/textureCleanup";
import { useAuth } from "../../context/AuthContext";
import {
  Crazy7Scene,
  GRID_WIDTH,
  GRID_HEIGHT,
  CELL_WIDTH,
  CELL_HEIGHT,
  COLUMN_GAP,
  REEL_COUNT,
  ROW_COUNT,
  PaylinePattern,
} from "./pixi/Crazy7Scene";
import { symbolUrl } from "./pixi/symbols";
import {
  getCrazy7Config,
  spinRequest,
  logSpinResult,
  syncCrazy7RtpConfigFromServer,
  PAYLINES,
  CRAZY7_GAME_ID,
  Grid,
} from "./api";
import { InfoScreen } from "./InfoScreen";
import { FreeSpinIntro, type FreeGamesTrigger } from "./FreeSpinIntro";
import { FreeSpinOutro } from "./FreeSpinOutro";
import * as sound from "../shared/sound/soundEngine";
import { watchPlayerReward } from "../shared/playerReward";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import GameController3rd from "../shared/GameController3rd";
import { GameMenu, CRAZY7_MENU_THEME } from "../shared/GameMenu";
import { GameJackpotBar } from "../shared/jackpot/JackpotBar";
import { useGameMusic } from "../shared/sound/useGameMusic";
import { useFreeGamesMusic } from "../shared/sound/useFreeGamesMusic";

/** This game's background music (public/Sound — each game its own track where there are enough). */
const BG_MUSIC_URL = "/Sound/atlasaudio-game-game-music-576637.mp3";
import { waitWinReveal } from "../shared/winReveal";
import { useCollectRoundWin } from "../shared/useCollectRoundWin";
import { warmGameTextures } from "../shared/pixi/warmTextures";

/** Design space: a near-16:9 card (so it fills a widescreen display with no side bands), with the
 * frame art (frame.webp, 1821x864, at its own pixel size) attached to the top and the casino background
 * filling the rest. Every overlay below is positioned in these units, measured off the art, and
 * the whole card is then CSS-scaled to fit the viewport (see useFitScale). */
export const CANVAS_WIDTH = 1970;
const FRAME_WIDTH = 1821;
const FRAME_HEIGHT = 864;
/** Top-left of the frame art in the card. */
const FRAME_X = Math.round((CANVAS_WIDTH - FRAME_WIDTH) / 2);
const FRAME_Y = 0;

const BG_SRC = "/symbols/crazy7/bg.webp";
/** forground.webp with its reel window / outside made transparent. */
const FRAME_SRC = "/symbols/crazy7/frame.webp";

/** The frame's transparent reel window. */
const WINDOW = { left: FRAME_X + 343, top: FRAME_Y + 112, width: 1136, height: 553 };
/** Top-left of the reel canvas, centred in the window. */
const GRID_LEFT = WINDOW.left + Math.round((WINDOW.width - GRID_WIDTH) / 2);
const GRID_TOP = WINDOW.top + Math.round((WINDOW.height - GRID_HEIGHT) / 2);

/** Free games status strip, between the frame and the control bar. */
const STATUS_TOP = FRAME_Y + 770;
const STATUS_HEIGHT = 58;
/** The control bar (keeps its own 1878×147 shape, scaled to CONTROLLER_WIDTH). */
/** Exactly as wide as the frame art, so its ends meet the frame's outer silver edges. */
const CONTROLLER_LEFT = FRAME_X;
const CONTROLLER_WIDTH = FRAME_WIDTH;
const CONTROLLER_HEIGHT = Math.round((CONTROLLER_WIDTH * 147) / 1878);
const CONTROLLER_TOP = STATUS_TOP + STATUS_HEIGHT - 4;
const CARD_HEIGHT = CONTROLLER_TOP + CONTROLLER_HEIGHT;

/** GPU-memory cap on the reel canvas's backing resolution. */
const MAX_RESOLUTION = 1.4;

const DEFAULT_BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
const AUTOPLAY_GAP_MS = 700;
const FREE_SPIN_GAP_MS = 700;

/** One colour per line (index = line number - 1) — the win overlay on the reels and the ring
 * lit around that line's badge. */
const LINE_COLORS = [
  "#ffd23f", "#ff4d4d", "#4da6ff", "#3ee07a", "#ff7a1a", "#d64dff", "#20d6d6", "#ff4da6", "#a3e635", "#f59e0b",
  "#60a5fa", "#f472b6", "#34d399", "#fb7185", "#c084fc", "#facc15", "#38bdf8", "#fb923c", "#4ade80", "#e879f9",
  "#fde047", "#f87171", "#93c5fd", "#86efac", "#fdba74", "#f0abfc", "#67e8f9", "#f9a8d4", "#bef264", "#fcd34d",
];

const DISPLAY_FONT = "Arial Black, Arial, Helvetica, sans-serif";

/** Good Luck flight to the free games counter (seconds). */
const BONUS_FLIGHT_UP_S = 0.35;
const BONUS_FLIGHT_TO_COUNTER_S = 0.6;

function triggerKinds(grid: Grid, awarded: number): FreeGamesTrigger {
  const bonuses = grid.flat().filter((s) => s === "BONUS").length;
  const sevens = grid.flat().filter((s) => s === "SEVEN").length;
  return { bonuses: bonuses >= 3 ? bonuses : 0, sevens: sevens >= 3 ? sevens : 0, games: awarded };
}

export function Crazy7Game() {
  const { user, setBalance } = useAuth();
  const balanceRef = useRef(0);
  balanceRef.current = user?.balance ?? 0;
  const spinLockRef = useRef(false);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<Crazy7Scene | null>(null);
  const appRef = useRef<Application | null>(null);
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });
  const fitScaleRef = useRef(fitScale);
  fitScaleRef.current = fitScale;
  /** Fixed overlay the flying Bonuses are mounted into (viewport coordinates). */
  const flightLayerRef = useRef<HTMLDivElement | null>(null);
  /** The free games counter every flying Bonus lands on. */
  const counterRef = useRef<HTMLSpanElement | null>(null);

  const [ready, setReady] = useState(false);
  const [betLevels, setBetLevels] = useState<number[]>(DEFAULT_BET_LEVELS);
  const [betIndex, setBetIndex] = useState(0);
  const [spinning, setSpinning] = useState(false);
  /** Reels currently scrolling — their row dividers are hidden so the moving symbols aren't crossed by static lines. */
  const [reelsSpinning, setReelsSpinning] = useState<boolean[]>(() => Array(REEL_COUNT).fill(false));
  const [winAmount, setWinAmount] = useState(0);
  const { collecting, collectingRef, collect } = useCollectRoundWin(setWinAmount, setBalance, balanceRef);
  const [error, setError] = useState<string | null>(null);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  // the game's own background music (free games switch it for the shared free games track)
  useGameMusic(BG_MUSIC_URL, !showLoadingScreen);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [autoplay, setAutoplay] = useState(false);
  const [fast, setFast] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  /** The control bar's Menu key opens Home / Sound / Info. */
  const [showMenu, setShowMenu] = useState(false);
  const [muted, setMuted] = useState(() => sound.isMuted());
  /** The winning line on show right now (its frame badge lights up), or null. */
  const [activeLine, setActiveLine] = useState<number | null>(null);
  /** True while the winning lines are being shown — the next free / auto spin waits for it. */
  const [linesPlaying, setLinesPlaying] = useState(false);

  const [freeSpins, setFreeSpins] = useState<{
    remaining: number;
    total: number;
    played: number;
    lockedBetIndex: number;
  } | null>(null);
  const [freeSpinAward, setFreeSpinAward] = useState<FreeGamesTrigger | null>(null);
  const [freeSpinStartRequested, setFreeSpinStartRequested] = useState(false);
  /** Running total of the current round (the triggering spin's win included) — shown in the WIN
   * box and credited to the balance only when the round's result is tapped away. */
  const roundWinRef = useRef(0);
  const triggerWinRef = useRef(0);
  const [freeSpinsSummary, setFreeSpinsSummary] = useState<{
    roundWin: number;
    triggerWin: number;
    gamesPlayed: number;
    total: number;
  } | null>(null);
  /** Floating "+N" over the counter while Bonuses add free games. */
  const [plusBadge, setPlusBadge] = useState<{ id: number; amount: number } | null>(null);

  const bet = betLevels[betIndex] ?? betLevels[0];
  const inFreeSpins = freeSpins !== null;
  // free games / free spins: the shared free games music plays instead of the game's own
  useFreeGamesMusic(inFreeSpins);

  const [rtpReady, setRtpReady] = useState(false);
  // Player Rewards: know about a waiting reward before the next spin.
  useEffect(() => watchPlayerReward(), []);
  useEffect(() => {
    let cancelled = false;
    void syncCrazy7RtpConfigFromServer().then(() => {
      if (!cancelled) setRtpReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!rtpReady) return;
    getCrazy7Config()
      .then((c) => setBetLevels(c.betLevels))
      .catch(() => {
        /* default bet levels stay */
      });
  }, [rtpReady]);

  useEffect(() => {
    let cancelled = false;
    const app = new Application();
    const releaseTextures = trackGameTextures();

    app
      .init({
        width: GRID_WIDTH,
        height: GRID_HEIGHT,
        ...gameRendererOptions(2),
        resolution: Math.min(fitResolution(fitScaleRef.current, 2), MAX_RESOLUTION),
        autoDensity: true,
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
          const scene = await Crazy7Scene.create(app);
          if (cancelled) {
            scene.destroy();
            return;
          }
          sceneRef.current = scene;
          // Registers the payline patterns/colours (buildWinGroups traces lines with them).
          scene.setAllPaylinesVisible(false, PAYLINES as PaylinePattern[], LINE_COLORS);
          // every image the game loaded goes to the graphics card now, under the loading screen — the
          // first spin no longer stutters drawing them for the first time
          void warmGameTextures(appRef.current).finally(() => setReady(true));
        } catch (err) {
          app.canvas.remove();
          app.destroy(true, { children: true });
          appRef.current = null;
          throw err;
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Lucky Fruit: failed to initialize", err);
        setInitError("Failed to load the game. Please check your connection and try again.");
      });

    return () => {
      cancelled = true;
      sound.stopReelSpinLoop();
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

  const stopWinCycle = useCallback(() => {
    setActiveLine(null);
    setLinesPlaying(false);
    sceneRef.current?.clearWinHighlights();
  }, []);

  /** Flies each landed Bonus from its cell to the free games counter, adding +N per Bonus as it
   * lands (purely visual — the round's real length was decided when it started). */
  const playBonusFlights = useCallback((positions: [number, number][], perBonus: number): Promise<void> => {
    const layer = flightLayerRef.current;
    const canvasEl = canvasHostRef.current;
    const counterEl = counterRef.current;
    if (positions.length === 0 || perBonus <= 0) return Promise.resolve();
    const bump = () => {
      setFreeSpins((prev) => (prev ? { ...prev, remaining: prev.remaining + perBonus, total: prev.total + perBonus } : prev));
      setPlusBadge({ id: Date.now() + Math.random(), amount: perBonus });
      if (counterRef.current) gsap.fromTo(counterRef.current, { scale: 1.6 }, { scale: 1, duration: 0.4, ease: "elastic.out(1, 0.6)" });
    };
    if (!layer || !canvasEl || !counterEl) {
      positions.forEach(bump);
      return Promise.resolve();
    }
    const canvasRect = canvasEl.getBoundingClientRect();
    const counterRect = counterEl.getBoundingClientRect();
    const size = Math.max(40, (CELL_HEIGHT * canvasRect.height) / GRID_HEIGHT);
    const flights = positions.map(
      ([reel, row], i) =>
        new Promise<void>((resolve) => {
          const fx = (reel * (CELL_WIDTH + COLUMN_GAP) + CELL_WIDTH / 2) / GRID_WIDTH;
          const fy = (row * CELL_HEIGHT + CELL_HEIGHT / 2) / GRID_HEIGHT;
          const startX = canvasRect.left + fx * canvasRect.width;
          const startY = canvasRect.top + fy * canvasRect.height;
          const destX = counterRect.left + counterRect.width / 2;
          const destY = counterRect.top + counterRect.height / 2;
          const img = document.createElement("img");
          img.src = symbolUrl("BONUS");
          img.alt = "";
          Object.assign(img.style, {
            position: "fixed",
            width: `${size}px`,
            height: `${size}px`,
            left: `${startX - (size) / 2}px`,
            top: `${startY - size / 2}px`,
            pointerEvents: "none",
            zIndex: "9999",
            filter: "drop-shadow(0 0 18px rgba(255,215,64,0.9))",
          });
          layer.appendChild(img);
          gsap
            .timeline({
              delay: i * 0.25,
              onComplete: () => {
                img.remove();
                bump();
                resolve();
              },
            })
            .to(img, { scale: 1.35, duration: BONUS_FLIGHT_UP_S, ease: "back.out(1.7)" })
            .to(img, {
              left: destX - (size) / 2,
              top: destY - size / 2,
              scale: 0.25,
              opacity: 0.4,
              duration: BONUS_FLIGHT_TO_COUNTER_S,
              ease: "power2.in",
            });
        })
    );
    return Promise.all(flights).then(() => undefined);
  }, []);

  useEffect(() => {
    if (!plusBadge) return;
    const id = window.setTimeout(() => setPlusBadge(null), 1200);
    return () => window.clearTimeout(id);
  }, [plusBadge]);

  const runSpin = useCallback(
    async (isFreeSpin: boolean) => {
      if (!sceneRef.current || spinning || spinLockRef.current || collectingRef.current) return;
      if (!isFreeSpin && (!user || user.balance < bet)) {
        setError("Insufficient balance");
        setAutoplay(false);
        return;
      }

      setError(null);
      setSpinning(true);
      sound.resumeAudio();
      spinLockRef.current = true;
      const spinBet = isFreeSpin ? betLevels[freeSpins?.lockedBetIndex ?? betIndex] : bet;
      const balanceBefore = balanceRef.current;
      let spinResolved = false;
      if (!isFreeSpin) setBalance(Math.round((balanceBefore - spinBet) * 100) / 100);
      // During free spins the WIN box stays empty — the round's wins add up in its counter;
      // the total reaches the WIN box when the round's end card is closed (useCollectRoundWin).
      setWinAmount(0);
      stopWinCycle();

      try {
        const result = await spinRequest(spinBet, isFreeSpin, balanceBefore);
        spinResolved = true;
        sound.startReelSpinLoop();
        const playReelStop = sound.reelStopSounds(REEL_COUNT);
        setReelsSpinning(Array(REEL_COUNT).fill(true));
        await sceneRef.current.spin(result.grid, fast, (index) => {
          playReelStop();
          setReelsSpinning((prev) => prev.map((s, i) => (i === index ? false : s)));
        });
        sound.stopReelSpinLoop();
        if (result.freeSpinsAwarded || result.extraFreeSpins > 0) sound.playWinHorn(); // free spins symbols landed (winHorn.mp3)
        else if (result.winAmount > 0) sound.playWinChime();

        let balanceAfter = result.balance;
        if (isFreeSpin) {
          roundWinRef.current = Math.round((roundWinRef.current + result.winAmount) * 100) / 100;
          balanceAfter = Math.round((balanceRef.current + roundWinRef.current) * 100) / 100;
        } else {
          setWinAmount(result.winAmount);
          // A spin that starts free games holds its own win — credited with the round's total.
          if (!result.freeSpinsAwarded) setBalance(result.balance);
        }

        logSpinResult({
          betAmount: isFreeSpin ? 0 : spinBet,
          winAmount: result.winAmount,
          reelSymbols: result.grid,
          balanceAfter,
          rewardId: result.rewardId,
        }).catch(() => {});

        if (result.evaluation.winningPositions.length > 0) {
          // Fire frames on every winning symbol (they keep burning), then each winning line shown once.
          const groups = sceneRef.current.buildWinGroups(result.evaluation.lineWins, result.evaluation.scatter.positions, LINE_COLORS);
          setLinesPlaying(true);
          void sceneRef.current.playLineShow(groups, setActiveLine).then(() => setLinesPlaying(false));
        }

        if (isFreeSpin) {
          setFreeSpins((prev) => (prev ? { ...prev, remaining: prev.remaining - 1, played: prev.played + 1 } : prev));
          if (result.extraFreeSpins > 0) {
            await playBonusFlights(result.evaluation.scatter.bonusPositions, result.extraFreeSpins / result.evaluation.scatter.bonusCount);
          }
          // The round's own count is the truth (the flights above only animate it).
          setFreeSpins((prev) =>
            prev ? { ...prev, remaining: result.freeSpinsRemaining, total: prev.played + result.freeSpinsRemaining } : prev
          );
          if (result.freeSpinRoundResult) {
            const r = result.freeSpinRoundResult;
            // Let the player see the last spin's pattern first — the summary comes after a pause.
            await waitWinReveal();
            setFreeSpinsSummary({
              roundWin: roundWinRef.current,
              triggerWin: triggerWinRef.current,
              gamesPlayed: r.gamesPlayed,
              total: r.gamesPlayed,
            });
            setFreeSpins(null);
            setAutoplay(false);
          }
        } else if (result.freeSpinsAwarded) {
          roundWinRef.current = result.winAmount;
          triggerWinRef.current = result.winAmount;
          // Let the player see the trigger pattern first — the free-spins card comes after a pause.
          await waitWinReveal();
          setFreeSpinAward(triggerKinds(result.grid, result.freeSpinsAwarded));
          setFreeSpins({ remaining: result.freeSpinsAwarded, total: result.freeSpinsAwarded, played: 0, lockedBetIndex: betIndex });
        }
      } catch (err) {
        if (!spinResolved && !isFreeSpin) setBalance(balanceBefore);
        setError(err instanceof Error ? err.message : "Spin failed");
        if (isFreeSpin) {
          setFreeSpins(null);
          const won = roundWinRef.current;
          setFreeSpinsSummary((prev) => prev ?? { roundWin: won, triggerWin: 0, gamesPlayed: 0, total: 0 });
        }
        setAutoplay(false);
      } finally {
        sound.stopReelSpinLoop();
        spinLockRef.current = false;
        setReelsSpinning(Array(REEL_COUNT).fill(false));
        setSpinning(false);
      }
    },
    [bet, betIndex, betLevels, freeSpins, spinning, user, setBalance, fast, stopWinCycle, playBonusFlights]
  );

  const startManualSpin = useCallback(() => {
    if (freeSpinAward !== null) {
      setFreeSpinStartRequested(true);
      return;
    }
    if (!sceneRef.current || spinning || freeSpins || freeSpinsSummary) return;
    void runSpin(false);
  }, [freeSpinAward, freeSpins, freeSpinsSummary, runSpin, spinning]);

  /** Closes the round's result and only now adds the round's total to the balance. */
  const collectRoundWin = useCallback(() => {
    const total = roundWinRef.current;
    roundWinRef.current = 0;
    setFreeSpinsSummary(null);
    collect(total);
  }, [collect, setBalance]);

  useEffect(() => {
    if (!autoplay || spinning || collecting || linesPlaying || !ready || freeSpins || freeSpinsSummary || showInfo) return;
    const id = window.setTimeout(() => void runSpin(false), AUTOPLAY_GAP_MS);
    return () => window.clearTimeout(id);
  }, [autoplay, spinning, collecting, linesPlaying, ready, freeSpins, freeSpinsSummary, showInfo, runSpin]);

  useEffect(() => {
    if (!freeSpins || freeSpins.remaining <= 0 || spinning || linesPlaying || !ready || freeSpinAward !== null || showInfo) return;
    const id = window.setTimeout(() => void runSpin(true), FREE_SPIN_GAP_MS);
    return () => window.clearTimeout(id);
  }, [freeSpins, spinning, linesPlaying, ready, freeSpinAward, showInfo, runSpin]);

  useEffect(() => {
    if (!ready) return;
    const id = window.setTimeout(() => {
      const app = appRef.current;
      if (!app) return;
      const resolution = Math.min(fitResolution(fitScale, 2), MAX_RESOLUTION);
      if (Math.abs(resolution - app.renderer.resolution) < 0.02) return;
      app.renderer.resize(GRID_WIDTH, GRID_HEIGHT, resolution);
    }, 200);
    return () => window.clearTimeout(id);
  }, [fitScale, ready]);

  const betLocked = spinning || autoplay || inFreeSpins;
  const changeBet = (direction: 1 | -1) => {
    if (betLocked) return;
    setBetIndex((i) => Math.min(Math.max(i + direction, 0), betLevels.length - 1));
  };
  const atMaxBet = betIndex === betLevels.length - 1;

  const scaledWidth = CANVAS_WIDTH * fitScale;
  const scaledHeight = CARD_HEIGHT * fitScale;
  const spinDisabled =
    !ready || spinning || freeSpinsSummary !== null || freeSpinStartRequested || (inFreeSpins && freeSpinAward === null) || collecting;
  const shownBet = inFreeSpins && freeSpins ? betLevels[freeSpins.lockedBetIndex] ?? bet : bet;

  return (
    <>
      {/* Full-screen casino background behind the (transparent) game card — fills the whole width
          of the screen, cropping rather than stretching. */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden bg-[#0a0a3a]">
        <img src={BG_SRC} alt="" draggable={false} className="block h-full w-full select-none object-cover" />
      </div>

      <div className="relative overflow-hidden" style={{ width: scaledWidth, height: scaledHeight }}>
        <div
          ref={gameCardRef}
          className="relative overflow-hidden"
          style={{
            width: CANVAS_WIDTH,
            height: CARD_HEIGHT,
            transform: fitScale !== 1 ? `scale(${fitScale})` : undefined,
            transformOrigin: "top left",
          }}
        >
          <GameJackpotBar gameId={CRAZY7_GAME_ID} show="slot" busy={spinning} wideNotch />

          <ReelBackdrop inFreeSpins={inFreeSpins} reelsSpinning={reelsSpinning} />

          {/* Reels */}
          <div className="absolute" style={{ left: GRID_LEFT, top: GRID_TOP, width: GRID_WIDTH, height: GRID_HEIGHT }}>
            <div ref={canvasHostRef} style={{ width: GRID_WIDTH, height: GRID_HEIGHT }} />
            {!ready && <div className="absolute inset-0 flex items-center justify-center text-3xl text-white/60">Loading reels...</div>}
          </div>

          {/* Frame art over the reels — its window is transparent. */}
          <img
            src={FRAME_SRC}
            alt=""
            draggable={false}
            className="pointer-events-none absolute select-none"
            style={{ left: FRAME_X, top: FRAME_Y, width: FRAME_WIDTH, height: FRAME_HEIGHT }}
          />

          {/* The game's name, top centre over the frame (in the jackpot bar's notch). */}
          <LuckyFruitTitle />

          {/* The winning line on show. */}
          {activeLine !== null && <ActiveLineTag lineNumber={activeLine} />}


          {/* Status strip — free games counter during a round, the line count otherwise. */}
          <div
            className="absolute left-1/2 z-20 flex -translate-x-1/2 items-center justify-center gap-8 whitespace-nowrap rounded-full border-[3px] px-10 text-[28px] text-white"
            style={{
              top: STATUS_TOP,
              height: STATUS_HEIGHT,
              fontFamily: DISPLAY_FONT,
              borderColor: inFreeSpins ? "#ffd23f" : "rgba(255,210,63,0.55)",
              background: inFreeSpins
                ? "linear-gradient(180deg, #1e3a8a 0%, #172554 100%)"
                : "linear-gradient(180deg, rgba(20,40,120,0.92) 0%, rgba(8,14,60,0.92) 100%)",
              boxShadow: inFreeSpins ? "0 0 22px rgba(255,210,63,0.6)" : "0 4px 12px rgba(0,0,0,0.5)",
            }}
          >
            {inFreeSpins && freeSpins ? (
              <>
                <span className="relative">
                  FREE GAMES{" "}
                  <span ref={counterRef} className="inline-block text-[#ffd23f]">
                    {freeSpins.played} / {freeSpins.total}
                  </span>
                  {plusBadge && (
                    <span
                      key={plusBadge.id}
                      className="absolute -top-10 right-0 text-[34px] text-lime-300"
                      style={{ animation: "c7Plus 1.2s ease-out forwards", textShadow: "0 2px 6px rgba(0,0,0,0.8)" }}
                    >
                      +{plusBadge.amount}
                    </span>
                  )}
                </span>
                <span>
                  WIN <span className="text-lime-300">{roundWinRef.current.toFixed(2)}</span>
                </span>
              </>
            ) : (
              <span>
                {PAYLINES.length} LINES · <span className="text-[#ffd23f]">3 GOOD LUCK</span> OR <span className="text-[#ffd23f]">3 SEVENS</span> = FREE GAMES
              </span>
            )}
            <style>{`@keyframes c7Plus { 0% { opacity: 0; transform: translateY(10px) scale(.6); } 25% { opacity: 1; transform: translateY(0) scale(1.15); } 100% { opacity: 0; transform: translateY(-26px) scale(1); } }`}</style>
          </div>

          {error && (
            <div className="absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-yellow-300 bg-[#0b1550]/90 px-10 py-5 text-center text-4xl text-white">
              {error}
            </div>
          )}

          {freeSpinAward !== null && (
            <FreeSpinIntro
              trigger={freeSpinAward}
              startRequested={freeSpinStartRequested}
              frameStyle={{ left: 0, top: 0, width: "100%", height: CONTROLLER_TOP }}
              onDismiss={() => {
                setFreeSpinAward(null);
                setFreeSpinStartRequested(false);
              }}
            />
          )}

          <div className="absolute z-40" style={{ left: CONTROLLER_LEFT, top: CONTROLLER_TOP, width: CONTROLLER_WIDTH }}>
            <GameController3rd
              betAmount={shownBet}
              credit={user?.balance ?? 0}
              onBetDecrease={() => changeBet(-1)}
              onBetIncrease={() => changeBet(1)}
              betDecreaseDisabled={betLocked || betIndex === 0}
              betIncreaseDisabled={betLocked || atMaxBet}
              turbo={fast}
              onToggleTurbo={() => setFast((v) => !v)}
              win={winAmount}
              spinning={spinning}
              spinDisabled={spinDisabled}
              onSpin={startManualSpin}
              auto={autoplay}
              onToggleAuto={() => {
                sound.resumeAudio();
                if (!inFreeSpins) setAutoplay((v) => !v);
              }}
              autoDisabled={inFreeSpins}
              muted={muted}
              onToggleMute={() => {
                sound.resumeAudio();
                setMuted(sound.toggleMuted());
              }}
              // Same as the other games: the Menu key opens Home / Sound / Info (no Home button at the top).
              helpIcon="menu"
              onInfo={() => {
                sound.resumeAudio();
                setShowMenu((v) => !v);
              }}
            />
          </div>

          {showMenu && (
            <GameMenu
              theme={CRAZY7_MENU_THEME}
              muted={muted}
              onToggleSound={() => {}}
              onInfo={() => setShowInfo(true)}
              onClose={() => setShowMenu(false)}
              // Just above the Menu key at the bar's left end, in design pixels.
              style={{ left: CONTROLLER_LEFT + 10, bottom: Math.round(CONTROLLER_HEIGHT * 0.83) }}
            />
          )}
        </div>
      </div>

      <div ref={flightLayerRef} style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 9998 }} />

      {showInfo && <InfoScreen bet={shownBet} lineColors={LINE_COLORS} onClose={() => setShowInfo(false)} />}

      {freeSpinsSummary && (
        <FreeSpinOutro
          roundWin={freeSpinsSummary.roundWin}
          triggerWin={freeSpinsSummary.triggerWin}
          gamesPlayed={freeSpinsSummary.gamesPlayed}
          onDismiss={collectRoundWin}
        />
      )}

      {showLoadingScreen && (
        <LoadingScreen
          title="Lucky Fruit"
          ready={ready && rtpReady}
          error={initError}
          onRetry={retryInit}
          onDone={() => setShowLoadingScreen(false)}
        />
      )}
    </>
  );
}

/** The winning line on show, as a number over the top of the reel window. */
/** Where the title sits: centred on the card, over the frame's top band. Tune by eye. */
const TITLE_TOP = 4;
const TITLE_HEIGHT = 110;
/** The title's letter size (px). */
const TITLE_FONT_SIZE = 74;

/**
 * "LUCKY FRUIT" in the frame's neon style: LUCKY in hot pink, FRUIT in gold, each on a thick dark
 * outline with a magenta/cyan glow and a light shine sweeping across now and then. Sized to fill the
 * jackpot bar's (wide) notch.
 */
function LuckyFruitTitle() {
  const word = (text: string, fill: string) => (
    <span className="relative inline-block">
      {/* the outline: the same word behind, stroked thick and dark */}
      <span
        aria-hidden
        className="absolute inset-0"
        style={{ WebkitTextStroke: "12px #2a0640", color: "#2a0640", filter: "drop-shadow(0 5px 0 #12001f)" }}
      >
        {text}
      </span>
      {/* the face: gradient fill with a moving shine streak */}
      <span
        className="relative"
        style={{
          backgroundImage: `linear-gradient(105deg, transparent 40%, rgba(255,255,255,0.95) 50%, transparent 60%), ${fill}`,
          backgroundSize: "300% 100%, 100% 100%",
          backgroundRepeat: "no-repeat",
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          color: "transparent",
          animation: "lfShine 3.6s ease-in-out infinite",
        }}
      >
        {text}
      </span>
    </span>
  );
  return (
    <div
      className="pointer-events-none absolute z-10 flex items-center justify-center"
      style={{ left: 0, width: CANVAS_WIDTH, top: TITLE_TOP, height: TITLE_HEIGHT }}
    >
      <style>{`
        @keyframes lfShine { 0%, 55% { background-position: 150% 0, 0 0; } 100% { background-position: -50% 0, 0 0; } }
        @keyframes lfGlow { 0%, 100% { filter: drop-shadow(0 0 10px rgba(255,60,210,0.85)) drop-shadow(0 0 22px rgba(60,200,255,0.55)); }
                            50% { filter: drop-shadow(0 0 16px rgba(255,60,210,1)) drop-shadow(0 0 34px rgba(60,200,255,0.8)); } }
      `}</style>
      <div
        className="flex items-baseline gap-4 whitespace-nowrap leading-none"
        style={{ fontFamily: DISPLAY_FONT, fontSize: TITLE_FONT_SIZE, fontWeight: 900, letterSpacing: 2, transform: "skewX(-6deg)", animation: "lfGlow 2.4s ease-in-out infinite" }}
      >
        {word("LUCKY", "linear-gradient(180deg, #ffe1f6 0%, #ff7ad9 40%, #e01fb0 75%, #8a0a73 100%)")}
        {word("FRUIT", "linear-gradient(180deg, #fffbd0 0%, #ffe04a 40%, #ffa20a 75%, #b85a00 100%)")}
      </div>
    </div>
  );
}

function ActiveLineTag({ lineNumber }: { lineNumber: number }) {
  return (
    <div
      className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-full border-[3px] border-white px-6 py-1 text-[30px] font-black text-white"
      style={{
        top: WINDOW.top - 52,
        fontFamily: DISPLAY_FONT,
        background: LINE_COLORS[(lineNumber - 1) % LINE_COLORS.length],
        boxShadow: `0 0 18px 4px ${LINE_COLORS[(lineNumber - 1) % LINE_COLORS.length]}`,
        textShadow: "0 2px 3px rgba(0,0,0,0.8)",
      }}
    >
      LINE {lineNumber}
    </div>
  );
}

/** Colours of the reel backdrop: [normal, free games]. */
const STRIP_COLORS = {
  normal: {
    /** Gap between strips: a dark slate groove, darker at its edges. */
    groove: "linear-gradient(90deg, #2b333d 0%, #56616e 50%, #2b333d 100%)",
    /** A silver drum — dim top and bottom edges, a bright band through the middle row. */
    drum: "linear-gradient(180deg, #8f9bae 0%, #d6dce6 9%, #f6f8fb 28%, #ffffff 50%, #f6f8fb 72%, #d6dce6 91%, #8f9bae 100%)",
    /** Side shading over the drum, so each strip reads as a separate round reel. */
    sides: "linear-gradient(90deg, rgba(40,52,70,0.38) 0%, rgba(40,52,70,0) 9%, rgba(40,52,70,0) 91%, rgba(40,52,70,0.38) 100%)",
    /** Row divider: a dark groove line over a white highlight (engraved). */
    divider: "linear-gradient(180deg, rgba(255,255,255,0) 0%, rgba(110,124,145,0.75) 30%, rgba(110,124,145,0.75) 50%, rgba(255,255,255,0.95) 50%, rgba(255,255,255,0) 100%)",
    edge: "rgba(20,26,34,0.55)",
  },
  free: {
    groove: "linear-gradient(90deg, #12052a 0%, #2c0f57 50%, #12052a 100%)",
    drum: "linear-gradient(180deg, #2a0b55 0%, #4b1a8a 12%, #7b35c4 35%, #8b3fd1 50%, #7b35c4 65%, #4b1a8a 88%, #2a0b55 100%)",
    sides: "linear-gradient(90deg, rgba(10,0,30,0.45) 0%, rgba(10,0,30,0) 9%, rgba(10,0,30,0) 91%, rgba(10,0,30,0.45) 100%)",
    divider: "linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(20,4,45,0.8) 30%, rgba(20,4,45,0.8) 50%, rgba(200,160,255,0.55) 50%, rgba(0,0,0,0) 100%)",
    edge: "rgba(5,0,15,0.7)",
  },
};
/** Height (design px) of a row divider, centred on the row boundary. */
const ROW_DIVIDER_HEIGHT = 6;

/**
 * Static reel backdrop behind the (transparent) reel canvas: a dark groove filling the window, one
 * silver drum strip per reel lined up with the canvas columns (so COLUMN_GAP shows as a dark column
 * separator), and an engraved line between every pair of rows. A reel's row lines are hidden while
 * it spins (so the scrolling symbols pass cleanly) and fade back in when it lands.
 */
function ReelBackdrop({ inFreeSpins, reelsSpinning }: { inFreeSpins: boolean; reelsSpinning: boolean[] }) {
  const c = inFreeSpins ? STRIP_COLORS.free : STRIP_COLORS.normal;
  return (
    <div
      className="pointer-events-none absolute overflow-hidden"
      style={{ left: WINDOW.left, top: WINDOW.top, width: WINDOW.width, height: WINDOW.height, background: c.groove }}
    >
      {Array.from({ length: REEL_COUNT }, (_, reel) => (
        <div
          key={reel}
          className="absolute transition-[background] duration-500"
          style={{
            left: GRID_LEFT - WINDOW.left + reel * (CELL_WIDTH + COLUMN_GAP),
            top: 0,
            width: CELL_WIDTH,
            height: WINDOW.height,
            background: `${c.sides}, ${c.drum}`,
            boxShadow: `inset 1px 0 0 ${c.edge}, inset -1px 0 0 ${c.edge}`,
          }}
        >
          {Array.from({ length: ROW_COUNT - 1 }, (_, i) => (
            <div
              key={i}
              className="absolute inset-x-0"
              style={{
                opacity: reelsSpinning[reel] ? 0 : 1,
                transition: reelsSpinning[reel] ? "opacity 80ms linear" : "opacity 220ms ease-out",
                top: GRID_TOP - WINDOW.top + (i + 1) * CELL_HEIGHT - ROW_DIVIDER_HEIGHT / 2,
                height: ROW_DIVIDER_HEIGHT,
                background: c.divider,
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
