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
  LINE_COUNT,
  MULTIPLIER_VALUE,
  type MultiplierSymbol,
} from "./api";
import { TieredBigWin, bigWinTier, type BigWinTier, type BigWinTheme } from "../shared/TieredBigWin";
import { MarqueeLights } from "../shared/MarqueeLights";
import { AnimatedPubBackground, CoinFountain, FrameShine, PubKeyframes, useCountTo } from "./PubDecor";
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
/** The game's name, cut from its lobby card art (title.webp, 759×116, transparent) — shown top centre
 * on the frame's top wood bar, in the jackpot bar's gap. */
const TITLE_SRC = "/symbols/pancnckGold/title.webp";
const TITLE_ASPECT = 759 / 116;
const TITLE_TOP = 0;
const TITLE_HEIGHT = 80;
const BG_SRC = `${ASSETS}/bg.webp`;
const FRAME_SRC = `${ASSETS}/frame.webp`;

/** The frame's dark reel window (x 176-846, y 85-447 in frame.webp) — the reels draw on top of it,
 * each reel exactly over one of its five columns. */
const GRID_LEFT = FRAME_X + 176 * FRAME_SCALE_X;
const GRID_TOP = FRAME_Y + 85 * FRAME_SCALE_Y + (362 * FRAME_SCALE_Y - GRID_HEIGHT) / 2;

/** The frame's right wooden rail beside the reel window (frame px 846-887), centred on the window's
 * height — where the "30 LINES" box sits (the left rail, frame px 136-176, has the leprechaun). */
const RAIL_RIGHT_CX = FRAME_X + 866.5 * FRAME_SCALE_X;
/** The left rail (frame px 136-176) — gets its own "30 LINES" box when the leprechaun is hidden. */
const RAIL_LEFT_CX = FRAME_X + 156 * FRAME_SCALE_X;
const RAIL_CY = FRAME_Y + ((85 + 447) / 2) * FRAME_SCALE_Y;

/** The reel window itself (frame px x 176-846, y 85-447) — the marquee lights run round it. */
const WINDOW_BOX = {
  left: FRAME_X + 176 * FRAME_SCALE_X - 14,
  top: FRAME_Y + 85 * FRAME_SCALE_Y - 12,
  width: 670 * FRAME_SCALE_X + 28,
  height: 362 * FRAME_SCALE_Y + 24,
};

/** The big win screen in the pub's green and gold, with horseshoes and beers raining down. */
const BIG_WIN_THEME: BigWinTheme = {
  dropImages: [`${ASSETS}/horseShoe.webp`, `${ASSETS}/beer.webp`],
  plate: "linear-gradient(180deg, rgba(22,101,52,0.97), rgba(5,46,22,0.97))",
  tint: "10,60,25",
  amountShadow: "#3a1a00",
};

/** The leprechaun (character.webp, 1024x1536 — the figure itself spans x 170-880, y 11-1524; the
 * rest is soft glow), standing on the reel window's bottom edge over the left rail. Card px (1920x1080
 * design space); the card doesn't clip, so he may stand out past the card's left edge (over the pub
 * background beside it) — only the screen edge cuts him off. */
/** Show the leprechaun character on the left rail? false = hidden (his code and art stay, ready to
 * turn back on), and the left rail shows a second "30 LINES" box in his place. */
const SHOW_CHARACTER = false;
/** How wide the figure is drawn (card px) — raise for a bigger leprechaun (height follows). */
const CHARACTER_FIGURE_WIDTH = 260;
/** His right edge: 4px short of the first reel's symbols (window at frame px 176, symbols inset 24px),
 * so he never covers the reels — a bigger width pushes him further left instead. */
const CHARACTER_FIGURE_RIGHT = FRAME_X + 176 * FRAME_SCALE_X + 24 - 4;
const CHARACTER_FIGURE_LEFT = CHARACTER_FIGURE_RIGHT - CHARACTER_FIGURE_WIDTH;
const CHARACTER_SCALE = CHARACTER_FIGURE_WIDTH / (880 - 170);
const CHARACTER_BOX = {
  left: CHARACTER_FIGURE_LEFT - 170 * CHARACTER_SCALE,
  top: FRAME_Y + 447 * FRAME_SCALE_Y + 4 - 1524 * CHARACTER_SCALE,
  width: 1024 * CHARACTER_SCALE,
  height: 1536 * CHARACTER_SCALE,
};

/** How long the win's coins take to fly into the WIN box (it counts up over the same time). */
const COIN_FLIGHT_MS = 1100;

const MAX_RESOLUTION = 1.4;
const DEFAULT_BET_LEVELS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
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
  const [activeLine, setActiveLine] = useState<{ lineNumber: number; amount: number; multiplier: number; parts: number[] } | null>(null);
  /** The BIG / MEGA / EPIC WIN celebration on show (wins of 10x the bet and up). */
  const [bigWin, setBigWin] = useState<{ id: number; tier: BigWinTier; amount: number } | null>(null);
  /** WILDs that landed this spin — the reel area glows stronger with each one. */
  const [wildsLanded, setWildsLanded] = useState(0);
  /** The coins flying from the reels into the WIN box on a win. */
  const [fountain, setFountain] = useState<{ id: number; to: { x: number; y: number }; count: number } | null>(null);
  /** The WIN box counts up while the coins fly in. */
  const shownWin = useCountTo(winAmount, COIN_FLIGHT_MS);

  /** Centre of the console's WIN readout in card design px (measured — the console lays it out). */
  const winBoxCenter = useCallback((): { x: number; y: number } => {
    const card = gameCardRef.current;
    const lcd = card?.querySelectorAll(".f7-lcd")[2];
    if (!card || !lcd) return { x: CANVAS_WIDTH / 2, y: CARD_HEIGHT - 80 };
    const c = card.getBoundingClientRect();
    const r = lcd.getBoundingClientRect();
    const scale = c.width / CANVAS_WIDTH || 1;
    return { x: (r.left + r.width / 2 - c.left) / scale, y: (r.top + r.height / 2 - c.top) / scale };
  }, []);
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
    setWildsLanded(0);

    try {
      const result = await spinRequest(bet, balanceBefore);
      spinResolved = true;
      setRewardSpins(rewardFreeSpinsState());
      sound.startReelSpinLoop();
      await sceneRef.current.spin(result.landed, fast, sound.reelStopSounds(5));
      sound.stopReelSpinLoop();
      if (!sceneRef.current) return;
      // Every WILD turns into its multiplier before the wins are counted.
      const wilds = result.landed.flat().filter((sym) => sym === "WILD").length;
      setWildsLanded(wilds);
      await sceneRef.current.revealWilds(result.landed, result.grid, fast, () => sound.playBurst());
      if (!sceneRef.current) return;

      setWinAmount(result.winAmount);
      setBalance(result.balance);
      if (result.winAmount > 0) sound.playWinChime();
      const tier = bigWinTier(result.winAmount, rewardFree ? bet : stake);
      if (tier) {
        setBigWin({ id: Date.now(), tier, amount: result.winAmount });
      }
      if (result.winAmount > 0) {
        setFountain({ id: Date.now(), to: winBoxCenter(), count: tier ? 26 : 14 });
      }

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
        // Each line's multiplier symbols, so the banner can show how they add up (2× + 3× = ×5).
        const partsOf = (positions: [number, number][]) =>
          positions.map(([r, row]) => MULTIPLIER_VALUE[result.grid[r][row] as MultiplierSymbol]).filter((v): v is number => v !== undefined);
        const byLine = new Map(
          result.lineWins.map((w, i) => [w.lineNumber, { amount: result.lineWinAmounts[i], multiplier: w.multiplier, parts: partsOf(w.positions) }])
        );
        void sceneRef.current.playLineShow(lines, (n) =>
          setActiveLine(n === null ? null : { lineNumber: n, ...(byLine.get(n) ?? { amount: 0, multiplier: 1, parts: [] }) })
        );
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
  }, [bet, spinning, user, setBalance, fast, winBoxCenter]);

  useEffect(() => {
    if (!fountain) return;
    const id = window.setTimeout(() => setFountain(null), COIN_FLIGHT_MS + 300);
    return () => window.clearTimeout(id);
  }, [fountain]);

  // A Player Reward's free spins play themselves, one after another.
  useEffect(() => {
    if (!rewardSpins || spinning || !ready || showInfo || bigWin) return;
    const id = window.setTimeout(() => void runSpin(), REWARD_SPIN_GAP_MS);
    return () => window.clearTimeout(id);
  }, [rewardSpins, spinning, ready, showInfo, bigWin, runSpin]);

  useEffect(() => {
    if (!autoplay || rewardSpins || spinning || !ready || showInfo || bigWin) return;
    const id = window.setTimeout(() => void runSpin(), AUTOPLAY_GAP_MS);
    return () => window.clearTimeout(id);
  }, [autoplay, rewardSpins, spinning, ready, showInfo, bigWin, runSpin]);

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
        {/* the living pub: fireplace glow, drifting lantern light, fireflies */}
        <AnimatedPubBackground />
      </div>
      <PubKeyframes />

      {/* Shakes once as a big win starts (the animation is only set while the celebration shows).
          Not overflow-hidden (nor the card below): the leprechaun may stand past the card's edge, out
          over the pub background beside it — only the screen's own edge cuts him off. Nothing else
          reaches outside the card (the frame art's margins are transparent; the big win clips itself). */}
      <div
        className="relative"
        style={{ width: scaledWidth, height: scaledHeight, animation: bigWin ? "pgShake 0.55s ease-out" : undefined }}
      >
        <div
          ref={gameCardRef}
          className="relative"
          style={{
            width: CANVAS_WIDTH,
            height: CARD_HEIGHT,
            transform: fitScale !== 1 ? `scale(${fitScale})` : undefined,
            transformOrigin: "top left",
          }}
        >
          <GameJackpotBar gameId={PANCNCKS_GOLD_GAME_ID} show="slot" busy={spinning} wideNotch />
          {/* The game's name (the same lettering as its lobby card), top centre above the reels */}
          <img
            src={TITLE_SRC}
            alt="Pancnck's Gold"
            draggable={false}
            className="pointer-events-none absolute left-1/2 z-[10] -translate-x-1/2 select-none"
            style={{ top: TITLE_TOP, height: TITLE_HEIGHT, width: TITLE_HEIGHT * TITLE_ASPECT, filter: "drop-shadow(0 4px 5px rgba(0,0,0,0.6))" }}
          />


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
          {/* light catching the polished wood now and then (the reels cover the window part) */}
          <FrameShine src={FRAME_SRC} style={{ left: FRAME_X, top: FRAME_Y, width: FRAME_WIDTH, height: FRAME_HEIGHT }} />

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

          {/* The reel area glows gold, stronger with each WILD that landed this spin. */}
          <div
            aria-hidden
            className="pointer-events-none absolute z-[6] rounded-[14px] transition-[box-shadow,opacity] duration-300"
            style={{
              left: GRID_LEFT - 6,
              top: FRAME_Y + 85 * FRAME_SCALE_Y - 4,
              width: GRID_WIDTH + 12,
              height: 362 * FRAME_SCALE_Y + 8,
              opacity: wildsLanded > 0 ? 1 : 0,
              boxShadow: `inset 0 0 ${30 + 25 * Math.min(wildsLanded, 4)}px ${6 + 6 * Math.min(wildsLanded, 4)}px rgba(255,200,40,${0.25 + 0.15 * Math.min(wildsLanded, 4)}), 0 0 ${20 + 15 * Math.min(wildsLanded, 4)}px rgba(255,210,63,${0.3 + 0.12 * Math.min(wildsLanded, 4)})`,
              animation: wildsLanded > 0 ? "pgWildGlow 1.1s ease-in-out infinite" : undefined,
            }}
          />

          {/* Pub atmosphere: chasing marquee lights round the reel window. */}
          <MarqueeLights box={WINDOW_BOX} gap={58} fast={spinning} bulbSize={16} />

          {/* How many lines the game plays — a box on each wooden side rail. */}
          <LinesBox centerX={RAIL_RIGHT_CX} centerY={RAIL_CY} />
          {/* the left rail's box comes back while the leprechaun (who stands there) is hidden */}
          {!SHOW_CHARACTER && <LinesBox centerX={RAIL_LEFT_CX} centerY={RAIL_CY} />}

          {/* The leprechaun host — gently bobbing on the left rail (where the left LINES box used to be). */}
          {SHOW_CHARACTER && (
          <img
            src={`${ASSETS}/character.webp`}
            alt=""
            aria-hidden
            draggable={false}
            className="pointer-events-none absolute z-10 select-none object-contain"
            style={{
              ...CHARACTER_BOX,
              transformOrigin: "50% 100%",
              animation: "pubCharBob 2.6s ease-in-out infinite",
              filter: "drop-shadow(0 6px 6px rgba(0,0,0,0.55))",
            }}
          />
          )}

          {/* The spin's TOTAL win, big and gold in the middle of the reels while the lines are shown —
              the same amount as the WIN box and the big win screen (each line's own share is on the
              rail pill below). Hidden under a big win; tap it to end the line show. */}
          {activeLine && !bigWin && (
            <div
              className="absolute z-10 flex cursor-pointer items-center justify-center"
              style={{ left: GRID_LEFT, top: GRID_TOP, width: GRID_WIDTH, height: GRID_HEIGHT }}
              onClick={() => sceneRef.current?.skipLineShow()}
              role="button"
              aria-label="Skip the win display"
            >
              <div className="text-[150px] font-black leading-none tabular-nums" style={{ ...GOLD_NUMBER, animation: "pgWinPop 420ms ease-out" }}>
                {winAmount.toFixed(2)}
              </div>
            </div>
          )}
          <style>{`
            @keyframes pgWinPop { 0% { opacity: 0; transform: scale(.4); } 60% { opacity: 1; transform: scale(1.12); } 100% { transform: scale(1); } }
            @keyframes pgWildGlow { 0%, 100% { filter: brightness(1) } 50% { filter: brightness(1.5) } }
            @keyframes pgShake {
              0%, 100% { transform: translate(0, 0) }
              15% { transform: translate(-10px, 6px) } 30% { transform: translate(9px, -7px) }
              45% { transform: translate(-7px, -4px) } 60% { transform: translate(6px, 5px) }
              75% { transform: translate(-3px, 2px) } 90% { transform: translate(2px, -1px) }
            }
          `}</style>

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
              {activeLine.multiplier > 1 && (
                <span className="ml-3 text-lime-300">
                  {/* 2+ multipliers: show how they add up (2× + 3× = ×5) */}
                  {activeLine.parts.length > 1 ? `${activeLine.parts.map((p) => `${p}×`).join(" + ")} = ` : ""}×{activeLine.multiplier}
                </span>
              )}
            </div>
          )}

          {error && (
            <div className="absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-yellow-300 bg-[#0d2a15]/90 px-10 py-5 text-center text-4xl text-white">
              {error}
            </div>
          )}

          {bigWin && (
            <TieredBigWin
              // prefixed: the coin fountain below is made in the same millisecond (same Date.now() id) —
              // a duplicate key left the card frozen at 0.00, never counting up or closing
              key={`bigwin-${bigWin.id}`}
              tier={bigWin.tier}
              amount={bigWin.amount}
              theme={BIG_WIN_THEME}
              onDone={() => setBigWin(null)}
            />
          )}

          {/* The win's coins burst out of the reels and fly into the WIN box. */}
          {fountain && (
            <CoinFountain
              key={`fountain-${fountain.id}`}
              from={{ x: GRID_LEFT + GRID_WIDTH / 2, y: GRID_TOP + GRID_HEIGHT / 2 }}
              to={fountain.to}
              count={fountain.count}
              durationMs={COIN_FLIGHT_MS}
            />
          )}

          {rewardSpins && <RewardFreeSpinsBadge left={rewardSpins.left} total={rewardSpins.total} />}

          <SlotConsole
            className="absolute bottom-0 z-10"
            theme={CONSOLE_THEME}
            credit={user?.balance ?? 0}
            bet={bet}
            win={shownWin}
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
            spinDisabled={!ready || spinning || rewardSpins !== null || bigWin !== null}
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

/** "30 LINES" on one of the frame's side rails: a gold-rimmed clover-green box. */
function LinesBox({ centerX, centerY }: { centerX: number; centerY: number }) {
  const width = 88;
  const height = 150;
  return (
    <div
      className="pointer-events-none absolute z-10 flex flex-col items-center justify-center rounded-[18px] border-[3px] border-[#ffd23f]"
      style={{
        left: centerX - width / 2,
        top: centerY - height / 2,
        width,
        height,
        fontFamily: DISPLAY_FONT,
        background: "linear-gradient(180deg, rgba(22,101,52,0.97) 0%, rgba(11,61,36,0.97) 55%, rgba(4,23,13,0.98) 100%)",
        boxShadow: "0 0 18px rgba(255,210,63,0.55), inset 0 2px 4px rgba(255,255,255,0.25), inset 0 -6px 10px rgba(0,0,0,0.45)",
      }}
    >
      <span className="text-[56px] font-black leading-none" style={{ ...GOLD_NUMBER, WebkitTextStroke: "2px #5a2d00" }}>
        {LINE_COUNT}
      </span>
      <span className="mt-2 text-[20px] font-black tracking-wide text-[#fff3b0]" style={{ textShadow: "0 2px 0 #3a1a00" }}>
        LINES
      </span>
    </div>
  );
}
