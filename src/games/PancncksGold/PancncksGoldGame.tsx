import { useCallback, useEffect, useRef, useState } from "react";
import { Application } from "pixi.js";
import { fitResolution, gameRendererOptions } from "../shared/pixi/appOptions";
import { trackGameTextures } from "../shared/pixi/textureCleanup";
import { useAuth } from "../../context/AuthContext";
import { PancncksGoldScene, GRID_WIDTH, GRID_HEIGHT, CELL_WIDTH, COLUMN_GAP, type PaylinePattern } from "./pixi/PancncksGoldScene";
import {
  getPancncksGoldConfig,
  spinRequest,
  logSpinResult,
  rewardFreeSpinsState,
  syncPancncksGoldRtpConfigFromServer,
  PAYLINES,
  PANCNCKS_GOLD_GAME_ID,
} from "./api";
import { InfoScreen } from "./InfoScreen";
import * as sound from "../shared/sound/soundEngine";
import { watchPlayerReward } from "../shared/playerReward";
import { RewardFreeSpinsBadge } from "../shared/RewardFreeSpinsBadge";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import { SlotConsole, type SlotConsoleTheme } from "../shared/SlotConsole";
import { GameMenu, PANCNCKS_GOLD_MENU_THEME } from "../shared/GameMenu";
import { GameJackpotBar } from "../shared/jackpot/JackpotBar";
import { useGameMusic } from "../shared/sound/useGameMusic";
import { warmGameTextures } from "../shared/pixi/warmTextures";

/** This game's background music (public/Sound — each game its own track where there are enough). */
const BG_MUSIC_URL = "/Sound/vibehorn-disco-funk-507218.mp3";

/** Design space: a 1920x1080 card, CSS-scaled to fit the viewport (see useFitScale). The wooden
 * frame (frame.webp, 1024x572 — its visible wood is x 136-887, y 54-475, the rest transparent) is
 * stretched to cover the screen above the console: FRAME_SCALE_X across, FRAME_SCALE_Y down (the
 * wood takes the slight stretch; the reels follow it and the symbols keep their shape). */
const CANVAS_WIDTH = 1920;
const CARD_HEIGHT = 1080;
const FRAME_SCALE_X = 2.48;
const FRAME_SCALE_Y = 2.17;
const FRAME_WIDTH = 1024 * FRAME_SCALE_X;
const FRAME_HEIGHT = 572 * FRAME_SCALE_Y;
/** Centres the visible wood (frame px 136-887) across the card. */
const FRAME_X = CANVAS_WIDTH / 2 - ((136 + 887) / 2) * FRAME_SCALE_X;
/** The wood's top edge (frame px 54) just under the card's top; its bottom stops above the console. */
const FRAME_Y = 8 - 54 * FRAME_SCALE_Y;

const ASSETS = "/symbols/pancnckGold";
const BG_SRC = `${ASSETS}/bg.webp`;
const FRAME_SRC = `${ASSETS}/frame.webp`;

/** The frame's dark reel window (x 176-846, y 85-447 in frame.webp) — the reels draw on top of it,
 * each reel exactly over one of its five columns. */
const GRID_LEFT = FRAME_X + 176 * FRAME_SCALE_X;
const GRID_TOP = FRAME_Y + 85 * FRAME_SCALE_Y + (362 * FRAME_SCALE_Y - GRID_HEIGHT) / 2;

const MAX_RESOLUTION = 1.4;
const DEFAULT_BET_LEVELS = [0.05, 0.1, 0.15, 0.2, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10];
const AUTOPLAY_GAP_MS = 700;
const REWARD_SPIN_GAP_MS = 900;
const DISPLAY_FONT = "Arial Black, Arial, Helvetica, sans-serif";

const cents = (x: number) => Math.round(x * 100) / 100;

/** Big gold digits with a dark outline and drop shadow, readable over any symbol. */
const GOLD_NUMBER = {
  fontFamily: DISPLAY_FONT,
  background: "linear-gradient(180deg, #fffbe0 0%, #ffe066 30%, #ffc21a 55%, #d98a00 80%, #a35a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  WebkitTextStroke: "3px #5a2d00",
  filter: "drop-shadow(0 6px 0 #3a1a00) drop-shadow(0 0 22px rgba(255,200,40,0.65))",
} as const;

/** The console in the frame's colours: a dark wood deck with gold trim, a clover-green SPIN. */
const CONSOLE_THEME: SlotConsoleTheme = {
  deck: ["#5a3416", "#3a200c", "#1a0d04"],
  deckEdge: "#0d0602",
  trim: "rgba(252,211,77,.8)",
  deckFront: ["#2a1608", "#0d0602"],
  lcdRing: "#2a1608",
  lcd: { credit: "#fef3c7", bet: "#fcd34d", win: "#bef264" },
  keys: {
    spin: { hi: "#fde68a", mid: "#f59e0b", lo: "#b45309", ledge: "#78350f", glow: "rgba(251,191,36,.55)", led: "#fff7d6" },
  },
};

export function PancncksGoldGame() {
  const { user, setBalance } = useAuth();
  const balanceRef = useRef(0);
  balanceRef.current = user?.balance ?? 0;
  const spinLockRef = useRef(false);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<PancncksGoldScene | null>(null);
  const appRef = useRef<Application | null>(null);
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });
  const fitScaleRef = useRef(fitScale);
  fitScaleRef.current = fitScale;

  const [ready, setReady] = useState(false);
  const [betLevels, setBetLevels] = useState<number[]>(DEFAULT_BET_LEVELS);
  const [betIndex, setBetIndex] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winAmount, setWinAmount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  // the game's own background music (free games switch it for the shared free games track)
  useGameMusic(BG_MUSIC_URL, !showLoadingScreen);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [autoplay, setAutoplay] = useState(false);
  const [fast, setFast] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [muted] = useState(() => sound.isMuted());
  /** The winning line on show and what it paid. */
  const [activeLine, setActiveLine] = useState<{ lineNumber: number; amount: number; multiplier: number } | null>(null);
  /** A Player Reward's free spins still to play (they auto-play, no bet taken). */
  const [rewardSpins, setRewardSpins] = useState<{ left: number; total: number } | null>(null);

  const bet = betLevels[betIndex] ?? betLevels[0];

  const [rtpReady, setRtpReady] = useState(false);
  // Player Rewards: know about a waiting reward before the next spin.
  useEffect(() => watchPlayerReward(), []);
  useEffect(() => {
    let cancelled = false;
    void syncPancncksGoldRtpConfigFromServer().then(() => {
      if (!cancelled) setRtpReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!rtpReady) return;
    getPancncksGoldConfig()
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
          const scene = await PancncksGoldScene.create(app);
          if (cancelled) {
            scene.destroy();
            return;
          }
          scene.setPaylines(PAYLINES as PaylinePattern[]);
          sceneRef.current = scene;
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
        console.error("Pancnck's Gold: failed to initialize", err);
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

  const runSpin = useCallback(async () => {
    if (!sceneRef.current || spinning || spinLockRef.current) return;
    // A Player Reward free spin: no bet taken, played at the bet the reward was claimed at.
    const rewardFree = rewardFreeSpinsState() !== null;
    const stake = rewardFree ? 0 : bet;
    if (!user || user.balance < stake) {
      setError("Insufficient balance");
      setAutoplay(false);
      return;
    }

    setError(null);
    setSpinning(true);
    sound.resumeAudio();
    spinLockRef.current = true;
    const balanceBefore = balanceRef.current;
    let spinResolved = false;
    setBalance(cents(balanceBefore - stake));
    setWinAmount(0);
    setActiveLine(null);

    try {
      const result = await spinRequest(bet, balanceBefore);
      spinResolved = true;
      setRewardSpins(rewardFreeSpinsState());
      sound.startReelSpinLoop();
      await sceneRef.current.spin(result.landed, fast, sound.reelStopSounds(5));
      sound.stopReelSpinLoop();
      if (!sceneRef.current) return;
      // Every WILD turns into its multiplier before the wins are counted.
      await sceneRef.current.revealWilds(result.landed, result.grid, fast, () => sound.playBurst());
      if (!sceneRef.current) return;

      setWinAmount(result.winAmount);
      setBalance(result.balance);
      if (result.winAmount > 0) sound.playWinChime();

      logSpinResult({
        betAmount: stake,
        winAmount: result.winAmount,
        grid: result.grid,
        balanceAfter: result.balance,
        rewardId: result.rewardId,
      }).catch(() => {});

      const lines = result.lineWins.map((w) => ({ lineNumber: w.lineNumber, positions: w.positions }));
      if (lines.length > 0) {
        sceneRef.current.showWin(lines);
        const byLine = new Map(result.lineWins.map((w, i) => [w.lineNumber, { amount: result.lineWinAmounts[i], multiplier: w.multiplier }]));
        void sceneRef.current
          .playLineShow(lines, (n) => setActiveLine(n === null ? null : { lineNumber: n, ...(byLine.get(n) ?? { amount: 0, multiplier: 1 }) }));
      }
    } catch (err) {
      if (!spinResolved) setBalance(balanceBefore);
      setError(err instanceof Error ? err.message : "Spin failed");
      setAutoplay(false);
    } finally {
      sound.stopReelSpinLoop();
      spinLockRef.current = false;
      setSpinning(false);
    }
  }, [bet, spinning, user, setBalance, fast]);

  // A Player Reward's free spins play themselves, one after another.
  useEffect(() => {
    if (!rewardSpins || spinning || !ready || showInfo) return;
    const id = window.setTimeout(() => void runSpin(), REWARD_SPIN_GAP_MS);
    return () => window.clearTimeout(id);
  }, [rewardSpins, spinning, ready, showInfo, runSpin]);

  useEffect(() => {
    if (!autoplay || rewardSpins || spinning || !ready || showInfo) return;
    const id = window.setTimeout(() => void runSpin(), AUTOPLAY_GAP_MS);
    return () => window.clearTimeout(id);
  }, [autoplay, rewardSpins, spinning, ready, showInfo, runSpin]);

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

  const betLocked = spinning || autoplay || rewardSpins !== null;
  const changeBet = (direction: 1 | -1) => {
    if (betLocked) return;
    setBetIndex((i) => Math.min(Math.max(i + direction, 0), betLevels.length - 1));
  };

  const scaledWidth = CANVAS_WIDTH * fitScale;
  const scaledHeight = CARD_HEIGHT * fitScale;

  return (
    <>
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden bg-[#0b2414]">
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
          <GameJackpotBar gameId={PANCNCKS_GOLD_GAME_ID} show="slot" busy={spinning} />


          {/* The wooden frame: its dark window is the reels' background; the reels draw on top. */}
          {/* Drawn as a background (not an <img>): the art, transparent margins included, is wider than
              the card, and img styles (max-width: 100% etc.) would squeeze it out of line with the reels.
              A div is sized exactly as given. */}
          <div
            aria-hidden
            className="pointer-events-none absolute select-none"
            style={{
              left: FRAME_X,
              top: FRAME_Y,
              width: FRAME_WIDTH,
              height: FRAME_HEIGHT,
              backgroundImage: `url("${FRAME_SRC}")`,
              backgroundSize: "100% 100%",
              backgroundRepeat: "no-repeat",
            }}
          />

          {/* Solid navy behind each reel — frame.webp's window has a checkerboard baked into it. */}
          {Array.from({ length: 5 }, (_, i) => (
            <div
              key={i}
              className="pointer-events-none absolute"
              style={{
                left: GRID_LEFT + i * (CELL_WIDTH + COLUMN_GAP),
                top: FRAME_Y + 85 * FRAME_SCALE_Y,
                width: CELL_WIDTH,
                height: 362 * FRAME_SCALE_Y,
                background: "linear-gradient(180deg, #0c1530 0%, #0a1226 50%, #0c1530 100%)",
              }}
            />
          ))}

          <div className="absolute" style={{ left: GRID_LEFT, top: GRID_TOP, width: GRID_WIDTH, height: GRID_HEIGHT }}>
            <div ref={canvasHostRef} style={{ width: GRID_WIDTH, height: GRID_HEIGHT }} />
            {!ready && <div className="absolute inset-0 flex items-center justify-center text-3xl text-white/60">Loading reels...</div>}
          </div>

          {/* The line on show's win, big and gold in the middle of the reels (re-pops for each line). */}
          {activeLine && (
            <div
              key={activeLine.lineNumber}
              className="pointer-events-none absolute z-10 flex items-center justify-center"
              style={{ left: GRID_LEFT, top: GRID_TOP, width: GRID_WIDTH, height: GRID_HEIGHT }}
            >
              <div className="text-[150px] font-black leading-none tabular-nums" style={{ ...GOLD_NUMBER, animation: "pgWinPop 420ms ease-out" }}>
                {activeLine.amount.toFixed(2)}
              </div>
            </div>
          )}
          <style>{`@keyframes pgWinPop { 0% { opacity: 0; transform: scale(.4); } 60% { opacity: 1; transform: scale(1.12); } 100% { transform: scale(1); } }`}</style>

          {/* The winning line on show, on the frame's bottom rail. */}
          {activeLine && (
            <div
              className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border-[3px] border-[#ffd23f] px-8 py-1 text-[30px] font-black text-[#fff3b0]"
              style={{
                top: FRAME_Y + 447 * FRAME_SCALE_Y - 4,
                fontFamily: DISPLAY_FONT,
                background: "linear-gradient(180deg, rgba(22,101,52,0.95), rgba(5,46,22,0.95))",
                boxShadow: "0 0 24px rgba(255,210,63,0.6)",
                textShadow: "0 2px 0 #3a1a00",
              }}
            >
              LINE {activeLine.lineNumber} · {activeLine.amount.toFixed(2)}
              {activeLine.multiplier > 1 && <span className="ml-3 text-lime-300">×{activeLine.multiplier}</span>}
            </div>
          )}

          {error && (
            <div className="absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-yellow-300 bg-[#0d2a15]/90 px-10 py-5 text-center text-4xl text-white">
              {error}
            </div>
          )}

          {rewardSpins && <RewardFreeSpinsBadge left={rewardSpins.left} total={rewardSpins.total} />}

          <SlotConsole
            className="absolute bottom-0 z-10"
            theme={CONSOLE_THEME}
            credit={user?.balance ?? 0}
            bet={bet}
            win={winAmount}
            onBetDecrease={() => changeBet(-1)}
            onBetIncrease={() => changeBet(1)}
            betDecreaseDisabled={betLocked || betIndex === 0}
            betIncreaseDisabled={betLocked || betIndex === betLevels.length - 1}
            fast={{
              on: fast,
              onToggle: () => {
                sound.resumeAudio();
                setFast((v) => !v);
              },
            }}
            auto={{
              on: autoplay,
              disabled: rewardSpins !== null,
              onToggle: () => {
                sound.resumeAudio();
                setAutoplay((v) => !v);
              },
            }}
            spinning={spinning}
            spinDisabled={!ready || spinning || rewardSpins !== null}
            spinLabel={rewardSpins ? "FREE" : "SPIN"}
            onSpin={() => void runSpin()}
            menuOpen={showMenu}
            onToggleMenu={() => {
              sound.resumeAudio();
              setShowMenu((v) => !v);
            }}
          />

          {showMenu && (
            <GameMenu
              theme={PANCNCKS_GOLD_MENU_THEME}
              muted={muted}
              onToggleSound={() => {}}
              onInfo={() => setShowInfo(true)}
              onClose={() => setShowMenu(false)}
              style={{ left: 38, bottom: 166 }}
            />
          )}
        </div>
      </div>

      {showInfo && <InfoScreen bet={bet} onClose={() => setShowInfo(false)} />}

      {showLoadingScreen && (
        <LoadingScreen title="Pancnck's Gold" ready={ready && rtpReady} error={initError} onRetry={retryInit} onDone={() => setShowLoadingScreen(false)} />
      )}
    </>
  );
}
