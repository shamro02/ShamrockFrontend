import { useCallback, useEffect, useRef, useState } from "react";
import { Application } from "pixi.js";
import gsap from "gsap";
import { fitResolution, gameRendererOptions } from "../shared/pixi/appOptions";
import { trackGameTextures } from "../shared/pixi/textureCleanup";
import { useAuth } from "../../context/AuthContext";
import {
  President47Scene,
  GRID_WIDTH,
  GRID_HEIGHT,
  CELL_WIDTH,
  CELL_HEIGHT,
  COLUMN_GAP,
  PaylinePattern,
} from "./pixi/President47Scene";
import { symbolUrl } from "./pixi/symbols";
import {
  getPresident47Config,
  spinRequest,
  logSpinResult,
  syncPresident47RtpConfigFromServer,
  PAYLINES,
  PRESIDENT47_GAME_ID,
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
import { GameMenu, PRESIDENT47_MENU_THEME } from "../shared/GameMenu";
import { GameJackpotBar } from "../shared/jackpot/JackpotBar";
import { waitWinReveal } from "../shared/winReveal";
import { useCollectRoundWin } from "../shared/useCollectRoundWin";
import { useFreeGamesMusic } from "../shared/sound/useFreeGamesMusic";
import { useGameMusic } from "../shared/sound/useGameMusic";
import { warmGameTextures } from "../shared/pixi/warmTextures";

/** This game's background music (public/Sound — each game its own track where there are enough). */
const BG_MUSIC_URL = "/Sound/what-s-next-nick-petrov-main-version-48836-02-22.mp3";

/** Design space: a 16:9 card (so it fills a widescreen display with no side bands), with the
 * frame art (forground.webp, 1673×940, at its own pixel size) centred at the top and the casino
 * background filling the rest. Every overlay below is positioned in these units, measured off the
 * art, and the whole card is then CSS-scaled to fit the viewport (see useFitScale). */
export const CANVAS_WIDTH = 1970;
const FRAME_WIDTH = 1673;
const FRAME_HEIGHT = 940;
/** Left edge of the frame art in the card. */
const FRAME_X = Math.round((CANVAS_WIDTH - FRAME_WIDTH) / 2);

const BG_SRC = "/symbols/president47/bg.webp";
const FRAME_SRC = "/symbols/president47/forground.webp";

/** The frame's transparent reel window. */
const WINDOW = { left: FRAME_X + 193, top: 146, width: 1286, height: 724 };
/** Top-left of the reel canvas, centred in the window. */
const GRID_LEFT = WINDOW.left + Math.round((WINDOW.width - GRID_WIDTH) / 2);
const GRID_TOP = WINDOW.top + Math.round((WINDOW.height - GRID_HEIGHT) / 2);

/** Free games status strip, between the frame and the control bar. */
const STATUS_TOP = 900;
const STATUS_HEIGHT = 58;
/** The control bar (1912×196 design px, scaled to the card's width). */
const CONTROLLER_HEIGHT = Math.round((CANVAS_WIDTH * 147) / 1878);
const CONTROLLER_TOP = STATUS_TOP + STATUS_HEIGHT - 4;
const CARD_HEIGHT = CONTROLLER_TOP + CONTROLLER_HEIGHT;

/** GPU-memory cap on the reel canvas's backing resolution. */
const MAX_RESOLUTION = 1.4;

const DEFAULT_BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
const AUTOPLAY_GAP_MS = 700;
const FREE_SPIN_GAP_MS = 700;

/** The frame's line-number badges, top to bottom (see api.ts PAYLINES for how they line up). */
const LEFT_BADGES = [6, 2, 4, 8, 1, 9, 19, 5, 3, 17];
const RIGHT_BADGES = [12, 14, 18, 16, 10, 11, 20, 7, 15, 13];
const BADGE_LEFT_X = FRAME_X + 88;
const BADGE_RIGHT_X = FRAME_X + 1585;
const BADGE_FIRST_Y = 184;
const BADGE_STEP_Y = 66.4;
const BADGE_SIZE = 66;

/** One colour per line (index = line number - 1) — the win overlay on the reels and the ring
 * lit around that line's badge. */
const LINE_COLORS = [
  "#ffd23f", "#ff4d4d", "#4da6ff", "#3ee07a", "#ff7a1a", "#d64dff", "#20d6d6", "#ff4da6", "#a3e635", "#f59e0b",
  "#60a5fa", "#f472b6", "#34d399", "#fb7185", "#c084fc", "#facc15", "#38bdf8", "#fb923c", "#4ade80", "#e879f9",
];

const DISPLAY_FONT = "Arial Black, Arial, Helvetica, sans-serif";

/** Trump flight to the free games counter (seconds). */
const TRUMP_FLIGHT_UP_S = 0.35;
const TRUMP_FLIGHT_TO_COUNTER_S = 0.6;

function triggerKinds(grid: Grid, awarded: number): FreeGamesTrigger {
  const trumps = grid.flat().filter((s) => s === "TRUMP").length;
  const jokers = grid.flat().filter((s) => s === "JOKER").length;
  return { trumps: trumps >= 3 ? trumps : 0, jokers: jokers >= 3 ? jokers : 0, games: awarded };
}

export function President47Game() {
  const { user, setBalance } = useAuth();
  const balanceRef = useRef(0);
  balanceRef.current = user?.balance ?? 0;
  const spinLockRef = useRef(false);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<President47Scene | null>(null);
  const appRef = useRef<Application | null>(null);
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });
  const fitScaleRef = useRef(fitScale);
  fitScaleRef.current = fitScale;
  /** Fixed overlay the flying Trumps are mounted into (viewport coordinates). */
  const flightLayerRef = useRef<HTMLDivElement | null>(null);
  /** The free games counter every flying Trump lands on. */
  const counterRef = useRef<HTMLSpanElement | null>(null);

  const [ready, setReady] = useState(false);
  const [betLevels, setBetLevels] = useState<number[]>(DEFAULT_BET_LEVELS);
  const [betIndex, setBetIndex] = useState(0);
  const [spinning, setSpinning] = useState(false);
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
  /** Floating "+N" over the counter while Trumps add free games. */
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
    void syncPresident47RtpConfigFromServer().then(() => {
      if (!cancelled) setRtpReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!rtpReady) return;
    getPresident47Config()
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
          const scene = await President47Scene.create(app);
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
        console.error("President 47: failed to initialize", err);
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

  /** Flies each landed Trump from its cell to the free games counter, adding +N per Trump as it
   * lands (purely visual — the round's real length was decided when it started). */
  const playTrumpFlights = useCallback((positions: [number, number][], perTrump: number): Promise<void> => {
    const layer = flightLayerRef.current;
    const canvasEl = canvasHostRef.current;
    const counterEl = counterRef.current;
    if (positions.length === 0 || perTrump <= 0) return Promise.resolve();
    const bump = () => {
      setFreeSpins((prev) => (prev ? { ...prev, remaining: prev.remaining + perTrump, total: prev.total + perTrump } : prev));
      setPlusBadge({ id: Date.now() + Math.random(), amount: perTrump });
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
          img.src = symbolUrl("TRUMP");
          img.alt = "";
          Object.assign(img.style, {
            position: "fixed",
            width: `${size * 1.17}px`,
            height: `${size}px`,
            left: `${startX - (size * 1.17) / 2}px`,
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
            .to(img, { scale: 1.35, duration: TRUMP_FLIGHT_UP_S, ease: "back.out(1.7)" })
            .to(img, {
              left: destX - (size * 1.17) / 2,
              top: destY - size / 2,
              scale: 0.25,
              opacity: 0.4,
              duration: TRUMP_FLIGHT_TO_COUNTER_S,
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
        await sceneRef.current.spin(result.grid, fast, sound.reelStopSounds(5));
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
            await playTrumpFlights(result.evaluation.scatter.trumpPositions, result.extraFreeSpins / result.evaluation.scatter.trumpCount);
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
        setSpinning(false);
      }
    },
    [bet, betIndex, betLevels, freeSpins, spinning, user, setBalance, fast, stopWinCycle, playTrumpFlights]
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
      <div className="relative overflow-hidden" style={{ width: scaledWidth, height: scaledHeight }}>
        <div
          ref={gameCardRef}
          className="relative overflow-hidden bg-[#1a0526] shadow-2xl"
          style={{
            width: CANVAS_WIDTH,
            height: CARD_HEIGHT,
            transform: fitScale !== 1 ? `scale(${fitScale})` : undefined,
            transformOrigin: "top left",
          }}
        >
          {/* Casino background, behind everything. */}
          <img
            src={BG_SRC}
            alt=""
            draggable={false}
            className="pointer-events-none absolute left-0 top-0 h-full w-full select-none object-cover"
          />

          <GameJackpotBar gameId={PRESIDENT47_GAME_ID} show="slot" busy={spinning} />

          {/* Reel panel behind the symbols — deep maroon, brighter in free games. */}
          <div
            className="pointer-events-none absolute transition-[background] duration-500"
            style={{
              left: WINDOW.left,
              top: WINDOW.top,
              width: WINDOW.width,
              height: WINDOW.height,
              background: inFreeSpins
                ? "radial-gradient(ellipse at 50% 45%, #2a3f9e 0%, #1b1f66 55%, #0d0b33 100%)"
                : "radial-gradient(ellipse at 50% 45%, #7a1236 0%, #4d0a26 55%, #2a0414 100%)",
            }}
          />

          {/* Reels */}
          <div className="absolute" style={{ left: GRID_LEFT, top: GRID_TOP, width: GRID_WIDTH, height: GRID_HEIGHT }}>
            <div ref={canvasHostRef} style={{ width: GRID_WIDTH, height: GRID_HEIGHT }} />
            {!ready && <div className="absolute inset-0 flex items-center justify-center text-3xl text-white/60">Loading reels...</div>}
          </div>

          {/* Frame art (pillars, title, line badges) over the reels — its window is transparent. */}
          <img
            src={FRAME_SRC}
            alt=""
            draggable={false}
            className="pointer-events-none absolute top-0 select-none"
            style={{ left: FRAME_X, width: FRAME_WIDTH, height: FRAME_HEIGHT }}
          />

          {/* Lit ring over the active winning line's badge. */}
          {activeLine !== null && <BadgeHighlight lineNumber={activeLine} />}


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
                : "linear-gradient(180deg, rgba(90,10,40,0.92) 0%, rgba(40,4,20,0.92) 100%)",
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
                      style={{ animation: "p45Plus 1.2s ease-out forwards", textShadow: "0 2px 6px rgba(0,0,0,0.8)" }}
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
                {PAYLINES.length} LINES · <span className="text-[#ffd23f]">3 TRUMPS</span> OR <span className="text-[#ffd23f]">3 JOKERS</span> = FREE GAMES
              </span>
            )}
            <style>{`@keyframes p45Plus { 0% { opacity: 0; transform: translateY(10px) scale(.6); } 25% { opacity: 1; transform: translateY(0) scale(1.15); } 100% { opacity: 0; transform: translateY(-26px) scale(1); } }`}</style>
          </div>

          {error && (
            <div className="absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-yellow-300 bg-[#3a0618]/90 px-10 py-5 text-center text-4xl text-white">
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

          <div className="absolute left-0 z-40" style={{ top: CONTROLLER_TOP, width: CANVAS_WIDTH }}>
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
              theme={PRESIDENT47_MENU_THEME}
              muted={muted}
              onToggleSound={() => {}}
              onInfo={() => setShowInfo(true)}
              onClose={() => setShowMenu(false)}
              // Just above the Menu key at the bar's left end, in design pixels.
              style={{ left: 10, bottom: Math.round(CONTROLLER_HEIGHT * 0.83) }}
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
          title="President 47"
          ready={ready && rtpReady}
          error={initError}
          onRetry={retryInit}
          onDone={() => setShowLoadingScreen(false)}
        />
      )}
    </>
  );
}

/** Lit ring over the frame's line-number badge of the line on show. */
function BadgeHighlight({ lineNumber }: { lineNumber: number }) {
  const leftIndex = LEFT_BADGES.indexOf(lineNumber);
  const rightIndex = RIGHT_BADGES.indexOf(lineNumber);
  const index = leftIndex >= 0 ? leftIndex : rightIndex;
  if (index < 0) return null;
  const x = leftIndex >= 0 ? BADGE_LEFT_X : BADGE_RIGHT_X;
  const y = BADGE_FIRST_Y + index * BADGE_STEP_Y;
  // Same yellow as the winning line on the reels.
  const color = "#ffc61a";
  return (
    <div
      className="pointer-events-none absolute z-10 flex items-center justify-center rounded-full text-[30px] font-black text-white"
      style={{
        left: x - BADGE_SIZE / 2,
        top: y - BADGE_SIZE / 2,
        width: BADGE_SIZE,
        height: BADGE_SIZE,
        fontFamily: DISPLAY_FONT,
        background: color,
        border: "4px solid #ffffff",
        boxShadow: `0 0 18px 6px ${color}`,
        textShadow: "0 2px 3px rgba(0,0,0,0.8)",
      }}
    >
      {lineNumber}
    </div>
  );
}
