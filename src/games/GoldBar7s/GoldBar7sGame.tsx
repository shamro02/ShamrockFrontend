import { useCallback, useEffect, useRef, useState } from "react";
import { Application } from "pixi.js";
import { fitResolution, gameRendererOptions } from "../shared/pixi/appOptions";
import { trackGameTextures } from "../shared/pixi/textureCleanup";
import { useAuth } from "../../context/AuthContext";
import { GoldBar7sScene, GRID_WIDTH, GRID_HEIGHT, type PaylinePattern } from "./pixi/GoldBar7sScene";
import {
  getGoldBar7sConfig,
  spinRequest,
  logSpinResult,
  syncGoldBar7sRtpConfigFromServer,
  PAYLINES,
  GOLD_BAR_7S_GAME_ID,
  BRICK_TRIGGER_COUNT,
  getGoldBar7sRtpConfig,
  type BonusStart,
} from "./api";
import { InfoScreen } from "./InfoScreen";
import { symbolUrl } from "./pixi/symbols";
import { BrickBonusIntro } from "./BrickBonusIntro";
import { BonusOutro } from "./BonusOutro";
import * as sound from "../shared/sound/soundEngine";
import { watchPlayerReward } from "../shared/playerReward";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import GameController3rd from "../shared/GameController3rd";
import { GameMenu, GOLD_BAR_7S_MENU_THEME } from "../shared/GameMenu";
import { GameJackpotBar } from "../shared/jackpot/JackpotBar";
import { waitWinReveal } from "../shared/winReveal";
import { useCollectRoundWin } from "../shared/useCollectRoundWin";
import { useFreeGamesMusic } from "../shared/sound/useFreeGamesMusic";
import { useGameMusic } from "../shared/sound/useGameMusic";
import { warmGameTextures } from "../shared/pixi/warmTextures";

/** This game's background music (public/Sound — each game its own track where there are enough). */
const BG_MUSIC_URL = "/Sound/echobrainz-casino-96-bitrates.mp3";

/** Design space: the frame art (frame.webp, 1832x859) at its own pixel size near the top, the
 * control bar under it; the whole card is CSS-scaled to fit the viewport (see useFitScale). */
export const CANVAS_WIDTH = 1970;
const FRAME_WIDTH = 1832;
const FRAME_HEIGHT = 859;
const FRAME_X = Math.round((CANVAS_WIDTH - FRAME_WIDTH) / 2);
const FRAME_Y = 0;

const BG_SRC = "/symbols/luckGoldBrick/bg.webp";
const FRAME_SRC = "/symbols/luckGoldBrick/frame.webp";

/** The frame's five silver drums (x 262-1566, y 292-677 in the art) — the reels sit on top. */
const WINDOW = { left: FRAME_X + 262, top: FRAME_Y + 292, width: 1304, height: 385 };
const GRID_LEFT = WINDOW.left + Math.round((WINDOW.width - GRID_WIDTH) / 2);
const GRID_TOP = WINDOW.top + Math.round((WINDOW.height - GRID_HEIGHT) / 2);
/** The red header panel inside the frame — the game's status display. */
const PANEL = { left: FRAME_X + 250, top: FRAME_Y + 48, width: 1332, height: 212 };

const CONTROLLER_WIDTH = 1760;
const CONTROLLER_LEFT = Math.round((CANVAS_WIDTH - CONTROLLER_WIDTH) / 2);
const CONTROLLER_HEIGHT = Math.round((CONTROLLER_WIDTH * 147) / 1878);
const CONTROLLER_TOP = FRAME_Y + FRAME_HEIGHT + 6;
const CARD_HEIGHT = CONTROLLER_TOP + CONTROLLER_HEIGHT;

const MAX_RESOLUTION = 1.4;
const DEFAULT_BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10];
const AUTOPLAY_GAP_MS = 700;
const FREE_SPIN_GAP_MS = 800;
const DISPLAY_FONT = "Arial Black, Arial, Helvetica, sans-serif";

const cents = (x: number) => Math.round(x * 100) / 100;

interface FreeSpinsState {
  remaining: number;
  total: number;
  played: number;
  lockedBetIndex: number;
  /** Brick Value in x of the bet. */
  brickValue: number;
}

export function GoldBar7sGame() {
  const { user, setBalance } = useAuth();
  const balanceRef = useRef(0);
  balanceRef.current = user?.balance ?? 0;
  const spinLockRef = useRef(false);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<GoldBar7sScene | null>(null);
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
  const [showMenu, setShowMenu] = useState(false);
  const [muted, setMuted] = useState(() => sound.isMuted());
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [linesPlaying, setLinesPlaying] = useState(false);

  const [freeSpins, setFreeSpins] = useState<FreeSpinsState | null>(null);
  const [bonusStart, setBonusStart] = useState<{ start: BonusStart; bet: number } | null>(null);
  const [bonusStartRequested, setBonusStartRequested] = useState(false);
  const roundWinRef = useRef(0);
  const triggerWinRef = useRef(0);
  const [summary, setSummary] = useState<{ roundWin: number; triggerWin: number; spinsPlayed: number; consolation: number } | null>(null);
  /** Short banner over the reels during free spins ("+5 FREE SPINS", "BRICKS PAY 12.00"). */
  const [banner, setBanner] = useState<{ id: number; text: string } | null>(null);

  const bet = betLevels[betIndex] ?? betLevels[0];
  const inFreeSpins = freeSpins !== null;
  // free games / free spins: the shared free games music plays instead of the game's own
  useFreeGamesMusic(inFreeSpins);

  const [rtpReady, setRtpReady] = useState(false);
  useEffect(() => watchPlayerReward(), []);
  useEffect(() => {
    let cancelled = false;
    void syncGoldBar7sRtpConfigFromServer().then(() => {
      if (!cancelled) setRtpReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Collect rounds per trigger brick count (index = bricks - 5) — the table under the title. */
  const [collectRounds, setCollectRounds] = useState<number[]>(() => getGoldBar7sRtpConfig().brick.collectRounds);

  useEffect(() => {
    if (!rtpReady) return;
    setCollectRounds(getGoldBar7sRtpConfig().brick.collectRounds);
    getGoldBar7sConfig()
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
          const scene = await GoldBar7sScene.create(app);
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
        console.error("Lucky Gold Bricks: failed to initialize", err);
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

  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(() => setBanner(null), 1600);
    return () => window.clearTimeout(id);
  }, [banner]);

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
      if (!isFreeSpin) setBalance(cents(balanceBefore - spinBet));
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
        if (result.bonusStart || (result.freeSpin && result.freeSpin.addedSpins > 0)) sound.playFreeSpinsJingle();
        else if (result.winAmount > 0) sound.playWinChime();

        let balanceAfter = result.balance;
        if (isFreeSpin) {
          roundWinRef.current = cents(roundWinRef.current + result.winAmount);
          balanceAfter = cents(balanceRef.current + roundWinRef.current);
        } else {
          setWinAmount(result.winAmount);
          // A spin that starts the bonus holds its own win — credited with the round's total.
          if (!result.bonusStart) setBalance(result.balance);
        }

        logSpinResult({
          betAmount: isFreeSpin ? 0 : spinBet,
          winAmount: result.winAmount,
          grid: result.grid,
          balanceAfter,
          rewardId: result.rewardId,
        }).catch(() => {});

        // Bricks light up when they pay (free spins) or trigger the bonus.
        const litBricks = isFreeSpin || result.bonusStart ? result.brickPositions : [];
        const lines = result.lineWins.map((w) => ({ lineNumber: w.lineNumber, positions: w.positions }));
        if (lines.length > 0 || litBricks.length > 0) {
          sceneRef.current.showWin(lines, litBricks);
          setLinesPlaying(true);
          void sceneRef.current.playLineShow(lines, setActiveLine).then(() => setLinesPlaying(false));
        }

        if (isFreeSpin && result.freeSpin) {
          const fs = result.freeSpin;
          if (fs.addedSpins > 0) {
            setBanner({ id: Date.now(), text: `+${fs.addedSpins} FREE SPINS · BRICK VALUE ${(fs.brickValueAfter * spinBet).toFixed(2)}` });
          } else if (fs.brickWin > 0) {
            setBanner({ id: Date.now(), text: `GOLD BRICKS PAY ${fs.brickWin.toFixed(2)}` });
          }
          setFreeSpins((prev) =>
            prev
              ? {
                  ...prev,
                  played: prev.played + 1,
                  remaining: result.freeSpinsRemaining,
                  total: prev.played + 1 + result.freeSpinsRemaining,
                  brickValue: fs.brickValueAfter,
                }
              : prev
          );
          if (result.roundResult) {
            const r = result.roundResult;
            // Let the player see the last spin's pattern first — the summary comes after a pause.
            await waitWinReveal();
            setSummary({ roundWin: roundWinRef.current, triggerWin: triggerWinRef.current, spinsPlayed: r.spinsPlayed, consolation: r.consolation });
            setFreeSpins(null);
            setAutoplay(false);
          }
        } else if (result.bonusStart) {
          roundWinRef.current = result.winAmount;
          triggerWinRef.current = result.winAmount;
          // Let the player see the trigger pattern first — the bonus card comes after a pause.
          await waitWinReveal();
          setBonusStart({ start: result.bonusStart, bet: spinBet });
          setFreeSpins({
            remaining: result.bonusStart.freeSpins,
            total: result.bonusStart.freeSpins,
            played: 0,
            lockedBetIndex: betIndex,
            brickValue: result.bonusStart.startValue,
          });
        }
      } catch (err) {
        if (!spinResolved && !isFreeSpin) setBalance(balanceBefore);
        setError(err instanceof Error ? err.message : "Spin failed");
        if (isFreeSpin) {
          setFreeSpins(null);
          const won = roundWinRef.current;
          setSummary((prev) => prev ?? { roundWin: won, triggerWin: 0, spinsPlayed: 0, consolation: 0 });
        }
        setAutoplay(false);
      } finally {
        sound.stopReelSpinLoop();
        spinLockRef.current = false;
        setSpinning(false);
      }
    },
    [bet, betIndex, betLevels, freeSpins, spinning, user, setBalance, fast, stopWinCycle]
  );

  const startManualSpin = useCallback(() => {
    if (bonusStart !== null) {
      setBonusStartRequested(true);
      return;
    }
    if (!sceneRef.current || spinning || freeSpins || summary) return;
    void runSpin(false);
  }, [bonusStart, freeSpins, summary, runSpin, spinning]);

  /** Closes the bonus result and only now adds its total to the balance. */
  const collectRoundWin = useCallback(() => {
    const total = roundWinRef.current;
    roundWinRef.current = 0;
    setSummary(null);
    collect(total);
  }, [collect, setBalance]);

  useEffect(() => {
    if (!autoplay || spinning || collecting || linesPlaying || !ready || freeSpins || summary || showInfo) return;
    const id = window.setTimeout(() => void runSpin(false), AUTOPLAY_GAP_MS);
    return () => window.clearTimeout(id);
  }, [autoplay, spinning, collecting, linesPlaying, ready, freeSpins, summary, showInfo, runSpin]);

  useEffect(() => {
    if (!freeSpins || freeSpins.remaining <= 0 || spinning || linesPlaying || !ready || bonusStart !== null || showInfo) return;
    const id = window.setTimeout(() => void runSpin(true), FREE_SPIN_GAP_MS);
    return () => window.clearTimeout(id);
  }, [freeSpins, spinning, linesPlaying, ready, bonusStart, showInfo, runSpin]);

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

  const scaledWidth = CANVAS_WIDTH * fitScale;
  const scaledHeight = CARD_HEIGHT * fitScale;
  const spinDisabled = !ready || spinning || summary !== null || bonusStartRequested || (inFreeSpins && bonusStart === null) || collecting;
  const shownBet = inFreeSpins && freeSpins ? betLevels[freeSpins.lockedBetIndex] ?? bet : bet;

  return (
    <>
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden bg-[#2a0302]">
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
          <GameJackpotBar gameId={GOLD_BAR_7S_GAME_ID} show="slot" busy={spinning} />

          {/* Frame art: its silver drums are the reel background; the reels draw on top. */}
          <img
            src={FRAME_SRC}
            alt=""
            draggable={false}
            className="pointer-events-none absolute select-none"
            style={{ left: FRAME_X, top: FRAME_Y, width: FRAME_WIDTH, height: FRAME_HEIGHT }}
          />

          {/* Free spins tint over the drums. */}
          <div
            className="pointer-events-none absolute transition-opacity duration-500"
            style={{
              left: WINDOW.left,
              top: WINDOW.top,
              width: WINDOW.width,
              height: WINDOW.height,
              opacity: inFreeSpins ? 1 : 0,
              background: "linear-gradient(180deg, rgba(255,196,40,0.28) 0%, rgba(255,230,140,0.12) 50%, rgba(255,196,40,0.28) 100%)",
            }}
          />

          <div className="absolute" style={{ left: GRID_LEFT, top: GRID_TOP, width: GRID_WIDTH, height: GRID_HEIGHT }}>
            <div ref={canvasHostRef} style={{ width: GRID_WIDTH, height: GRID_HEIGHT }} />
            {!ready && <div className="absolute inset-0 flex items-center justify-center text-3xl text-slate-500">Loading reels...</div>}
          </div>

          <StatusPanel inFreeSpins={inFreeSpins} freeSpins={freeSpins} bet={shownBet} roundWin={roundWinRef.current} activeLine={activeLine} collectRounds={collectRounds} />

          {banner && (
            <div
              key={banner.id}
              className="pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border-4 border-[#ffd23f] px-10 py-3 text-[44px] font-black text-[#fff3b0]"
              style={{
                top: WINDOW.top + WINDOW.height / 2,
                fontFamily: DISPLAY_FONT,
                background: "linear-gradient(180deg, rgba(160,20,10,0.95), rgba(70,5,2,0.95))",
                boxShadow: "0 0 40px rgba(255,210,63,0.7)",
                textShadow: "0 3px 0 #5a1a00",
                animation: "gb7Banner 1.6s ease-out forwards",
              }}
            >
              {banner.text}
            </div>
          )}
          <style>{`@keyframes gb7Banner { 0% { opacity: 0; transform: translate(-50%,-50%) scale(.5); } 15% { opacity: 1; transform: translate(-50%,-50%) scale(1.08); } 25% { transform: translate(-50%,-50%) scale(1); } 80% { opacity: 1; } 100% { opacity: 0; } }`}</style>

          {error && (
            <div className="absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-yellow-300 bg-[#3a0604]/90 px-10 py-5 text-center text-4xl text-white">
              {error}
            </div>
          )}

          {bonusStart !== null && (
            <BrickBonusIntro
              start={bonusStart.start}
              bet={bonusStart.bet}
              startRequested={bonusStartRequested}
              frameStyle={{ left: 0, top: 0, width: "100%", height: CONTROLLER_TOP }}
              onDismiss={() => {
                setBonusStart(null);
                setBonusStartRequested(false);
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
              betIncreaseDisabled={betLocked || betIndex === betLevels.length - 1}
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
              helpIcon="menu"
              onInfo={() => {
                sound.resumeAudio();
                setShowMenu((v) => !v);
              }}
            />
          </div>

          {showMenu && (
            <GameMenu
              theme={GOLD_BAR_7S_MENU_THEME}
              muted={muted}
              onToggleSound={() => {}}
              onInfo={() => setShowInfo(true)}
              onClose={() => setShowMenu(false)}
              style={{ left: CONTROLLER_LEFT + 10, bottom: Math.round(CONTROLLER_HEIGHT * 0.83) }}
            />
          )}
        </div>
      </div>

      {showInfo && <InfoScreen bet={shownBet} onClose={() => setShowInfo(false)} />}

      {summary && (
        <BonusOutro
          roundWin={summary.roundWin}
          triggerWin={summary.triggerWin}
          spinsPlayed={summary.spinsPlayed}
          consolation={summary.consolation}
          onDismiss={collectRoundWin}
        />
      )}

      {showLoadingScreen && (
        <LoadingScreen title="Lucky Gold Bricks" ready={ready && rtpReady} error={initError} onRetry={retryInit} onDone={() => setShowLoadingScreen(false)} />
      )}
    </>
  );
}

const GOLD_TEXT = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 80%, #a85a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  filter: "drop-shadow(0 4px 0 #4a0a00) drop-shadow(0 8px 14px rgba(0,0,0,0.6))",
} as const;

/** The frame's red header panel. Base game: the title (or the winning line on show) over the Gold
 * Brick table — how many collect rounds each trigger count gives. Bonus: free spins, Brick Value and
 * the round's win. */
function StatusPanel({
  inFreeSpins,
  freeSpins,
  bet,
  roundWin,
  activeLine,
  collectRounds,
}: {
  inFreeSpins: boolean;
  freeSpins: FreeSpinsState | null;
  bet: number;
  roundWin: number;
  activeLine: number | null;
  collectRounds: number[];
}) {
  return (
    <div
      className="pointer-events-none absolute z-10 flex flex-col items-center justify-center text-white"
      style={{ left: PANEL.left, top: PANEL.top, width: PANEL.width, height: PANEL.height, fontFamily: DISPLAY_FONT }}
    >
      {inFreeSpins && freeSpins ? (
        <div className="flex w-full items-center justify-around px-10">
          <PanelStat label="FREE SPINS" value={`${freeSpins.played} / ${freeSpins.total}`} />
          <PanelStat label="BRICK VALUE" value={(freeSpins.brickValue * bet).toFixed(2)} big />
          <PanelStat label="BONUS WIN" value={roundWin.toFixed(2)} />
        </div>
      ) : (
        <>
          <div className="flex h-[66px] items-center text-[60px] font-black italic leading-none tracking-wide" style={GOLD_TEXT}>
            {activeLine !== null ? `LINE ${activeLine}` : "Lucky Gold Bricks"}
          </div>
          <BrickTable collectRounds={collectRounds} />
        </>
      )}
    </div>
  );
}

function PanelStat({ label, value, big = false }: { label: string; value: string; big?: boolean }) {
  return (
    <div className="flex flex-col items-center">
      <div className="text-[30px] font-bold text-[#ffe9a8]" style={{ textShadow: "0 2px 4px rgba(0,0,0,0.8)" }}>
        {label}
      </div>
      <div className={`${big ? "text-[92px]" : "text-[64px]"} font-black leading-none tabular-nums`} style={GOLD_TEXT}>
        {value}
      </div>
    </div>
  );
}

/** Trigger bricks → collect rounds, highest first, in two rows of three. */
function BrickTable({ collectRounds }: { collectRounds: number[] }) {
  const rows = collectRounds
    .map((rounds, i) => ({ bricks: i + BRICK_TRIGGER_COUNT, rounds }))
    .reverse();
  return (
    <div className="mt-2 grid w-full grid-cols-3 gap-x-4 gap-y-2 px-8">
      {rows.map(({ bricks, rounds }) => (
        <div
          key={bricks}
          className="flex h-[56px] items-center gap-3 rounded-xl border border-[#ffd23f]/35 px-4"
          style={{ background: "linear-gradient(180deg, rgba(40,4,2,0.75) 0%, rgba(80,10,4,0.75) 100%)", boxShadow: "inset 0 2px 6px rgba(0,0,0,0.5)" }}
        >
          <img src={symbolUrl("BRICK")} alt="" draggable={false} className="h-[40px] w-[60px] flex-none object-contain" />
          <span className="w-[78px] flex-none text-[34px] font-black italic leading-none" style={GOLD_TEXT}>
            ×{bricks}
          </span>
          <span className="flex-1 text-right text-[24px] font-bold text-white" style={{ textShadow: "0 2px 3px rgba(0,0,0,0.8)" }}>
            {rounds} {rounds === 1 ? "ROUND" : "ROUNDS"}
          </span>
        </div>
      ))}
    </div>
  );
}
