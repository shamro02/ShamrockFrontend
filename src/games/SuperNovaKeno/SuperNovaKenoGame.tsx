import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Application } from "pixi.js";
import { fitResolution, gameRendererOptions } from "../shared/pixi/appOptions";
import { fixPointerMappingWhenRotated } from "../shared/pixi/rotatedPointer";
import { useAuth } from "../../context/AuthContext";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import * as sound from "../shared/sound/soundEngine";
import { KenoInfoPopup } from "../shared/KenoInfoPopup";
import { GameMenu, SUPERNOVA_KENO_MENU_THEME } from "../shared/GameMenu";
import {
  DRAWN_COUNT,
  MAX_PICKS,
  POOL_SIZE,
  SUPERNOVA_LAST_BALL_MULTIPLIER,
  syncKenoRtpConfigFromServer,
  type KenoDrawResult,
} from "../shared/keno";
import type { InfoTheme } from "../shared/GameInfoPopup";
import { getSuperNovaKenoSettings, playSuperNovaKeno } from "./api";
import { superNovaKenoMeta } from "./meta";
import { DESIGN } from "./scene/config/layout.js";
import { KenoScene, type CellState, type SceneButton, type SceneHandlers, type SceneView } from "./scene/KenoScene.js";
import { HIT_WIN_MS, TIMING } from "./scene/rules.js";
import { holdTextures, loadFonts, loadTextures } from "./scene/textures.js";
import { setTextResolution } from "./scene/utils/display.js";
import { money } from "./scene/utils/money.js";

const INFO_THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #7a1244 0%, #34051c 50%, #120108 100%)",
  accent: "#ff8a30",
  titleGradient: "linear-gradient(180deg, #fff3b0 0%, #ffd24a 45%, #ff7a12 100%)",
  buttonBackground: "linear-gradient(180deg, #ff7fb0 0%, #e0306e 55%, #8e0f40 100%)",
  buttonEdge: "#5c0728",
};

const BG_MUSIC_URL = "/Sound/new-play.mp3";
/** Matches that go on from HIT WIN to the CONGRATULATIONS animation. */
const CELEBRATE_HITS = 8;
/** Canvas pixel budget (~12 bytes of GPU memory each). The design is small (1100x768), so it's
 * allowed to render above 1x to stay sharp on big screens. */
const MAX_BACKING_PIXELS = 1_700_000;
const UPSCALE = 1.4;

const canvasResolution = (fitScale: number) =>
  Math.min(fitResolution(fitScale, UPSCALE), Math.sqrt(MAX_BACKING_PIXELS / (DESIGN.width * DESIGN.height)));

const MESSAGES = {
  pick: `PICK UP TO ${MAX_PICKS} NUMBERS`,
  goodLuck: "GOOD LUCK!",
  maxSpots: `MAXIMUM ${MAX_PICKS} NUMBERS`,
  noBalance: "NOT ENOUGH BALANCE",
  tryAgain: "TRY AGAIN!",
};

/** `count` random numbers for QUICK PICK (the player's picks, not the draw). */
function randomPicks(count: number): number[] {
  const pool = Array.from({ length: POOL_SIZE }, (_, i) => i + 1);
  return Array.from({ length: count }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function SuperNovaKenoGame() {
  const { user, setBalance } = useAuth();
  const balance = user?.balance ?? 0;

  // One fixed 1100x768 canvas, scaled as a whole to fill the screen — like the other games.
  const gameCardRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<Application | null>(null);
  const sceneRef = useRef<KenoScene | null>(null);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });
  const fitScaleRef = useRef(fitScale);
  fitScaleRef.current = fitScale;

  const [sceneReady, setSceneReady] = useState(false);
  const [configReady, setConfigReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  const [showMenu, setShowMenu] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const [settings, setSettings] = useState(getSuperNovaKenoSettings);
  const { betLevels, paytable } = settings;
  const [betIndex, setBetIndex] = useState(0);
  const bet = betLevels[betIndex] ?? betLevels[0];

  const [picks, setPicks] = useState<number[]>([]);
  /** The last draw: its balls are revealed one by one and stay in the tube until the next one. */
  const [round, setRound] = useState<KenoDrawResult | null>(null);
  const [revealed, setRevealed] = useState(0);
  /** Whether the board marks that draw's matches (cleared once the picks or the bet change). */
  const [showResults, setShowResults] = useState(false);
  /** From PLAY until the round is settled. */
  const [drawing, setDrawing] = useState(false);
  /** What BALANCE shows during a draw: the balance less the bet. The real balance already holds the
   * win, so leaving mid-draw never loses it. null = show the real balance. */
  const [shownBalance, setShownBalance] = useState<number | null>(null);
  const [autoPlay, setAutoPlay] = useState(false);
  const [message, setMessage] = useState(MESSAGES.pick);

  /** Guards PLAY against a second press before React has re-rendered. */
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The admin's saved settings — the loading screen waits for them, so the first draw uses them.
  useEffect(() => {
    let cancelled = false;
    void syncKenoRtpConfigFromServer().then(() => {
      if (cancelled) return;
      setSettings(getSuperNovaKenoSettings());
      setConfigReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // The scene is created once; it calls back through this ref, so it always reaches the latest state.
  const handlersRef = useRef<SceneHandlers | null>(null);

  useEffect(() => {
    let cancelled = false;
    const app = new Application();
    const releaseTextures = holdTextures();

    const init = async () => {
      const [textures] = await Promise.all([loadTextures(), loadFonts()]);
      if (cancelled) return;
      const resolution = canvasResolution(fitScaleRef.current);
      await app.init({
        width: DESIGN.width,
        height: DESIGN.height,
        ...gameRendererOptions(),
        resolution,
        autoDensity: true,
        background: 0x070100,
      });
      if (cancelled || !canvasHostRef.current) {
        app.destroy(true, { children: true });
        return;
      }
      appRef.current = app;
      canvasHostRef.current.appendChild(app.canvas);
      fixPointerMappingWhenRotated(app, DESIGN.width, DESIGN.height);
      setTextResolution(resolution);
      const scene = new KenoScene({
        textures,
        onCell: (n) => handlersRef.current?.onCell(n),
        onButton: (id) => handlersRef.current?.onButton(id),
        onMenu: () => handlersRef.current?.onMenu(),
        onBallLand: (isHit) => handlersRef.current?.onBallLand(isHit),
        onHitWin: () => handlersRef.current?.onHitWin(),
      });
      app.stage.addChild(scene);
      app.ticker.add((ticker) => scene.tick(ticker.deltaMS));
      sceneRef.current = scene;
      setSceneReady(true);
    };

    init().catch((err) => {
      if (cancelled) return;
      console.error("SuperNova Keno: failed to initialize", err);
      setInitError("Failed to load the game. Please check your connection and try again.");
    });

    return () => {
      cancelled = true;
      sound.stopBackgroundMusic();
      sceneRef.current = null;
      setSceneReady(false);
      if (appRef.current === app) {
        appRef.current = null;
        app.destroy(true, { children: true });
      }
      releaseTextures();
    };
  }, [initRetryKey]);

  // Keep the canvas's resolution matched to its on-screen size (debounced, for window drags).
  useEffect(() => {
    if (!sceneReady) return;
    const id = window.setTimeout(() => {
      const app = appRef.current;
      if (!app) return;
      const resolution = canvasResolution(fitScale);
      if (Math.abs(resolution - app.renderer.resolution) < 0.02) return;
      app.renderer.resize(DESIGN.width, DESIGN.height, resolution);
      setTextResolution(resolution);
    }, 200);
    return () => window.clearTimeout(id);
  }, [fitScale, sceneReady]);

  const retryInit = useCallback(() => {
    setInitError(null);
    setInitRetryKey((k) => k + 1);
  }, []);

  // --- what the current state adds up to ------------------------------------------------------

  /** The last ball is a match and the draw pays: the win is multiplied and HIT WIN plays. */
  const hitWin = showResults && round !== null && revealed >= round.drawn.length && round.bonusHit && round.winAmount > 0;
  const celebrate = hitWin && round.matched.length >= CELEBRATE_HITS;
  const nextRoundDelay = Math.max(
    TIMING.autoPlayDelay,
    hitWin ? HIT_WIN_MS + (celebrate ? TIMING.autoPlayWinDelay : 0) : 0
  );

  /** The most `spots` picks can win (all 10 when nothing is picked): every number hit, the last
   * ball among them. */
  const topPrize = (spots: number, atBet: number) =>
    round2(Math.max(0, ...(paytable[spots || MAX_PICKS] ?? [])) * SUPERNOVA_LAST_BALL_MULTIPLIER * atBet);

  // --- input ----------------------------------------------------------------------------------

  /** New picks take the previous draw's marks off the board, so old results never mix with them. */
  function changePicks(next: number[]) {
    setPicks(next);
    setShowResults(false);
    setMessage(next.length ? MESSAGES.goodLuck : MESSAGES.pick);
  }

  function changeBet(index: number) {
    const next = Math.min(Math.max(index, 0), betLevels.length - 1);
    if (next !== betIndex) {
      setBetIndex(next);
      // the result on the board was paid at the old bet
      setShowResults(false);
    }
    setMessage(`BET ${money(betLevels[next])}  -  WIN UP TO ${money(topPrize(picks.length, betLevels[next]))}`);
  }

  function toggleNumber(n: number) {
    if (busyRef.current) return;
    if (picks.includes(n)) changePicks(picks.filter((p) => p !== n));
    else if (picks.length >= MAX_PICKS) setMessage(MESSAGES.maxSpots);
    else changePicks([...picks, n]);
  }

  async function play() {
    if (busyRef.current || !sceneReady || !configReady) return;
    if (picks.length === 0 || balance < bet) {
      setAutoPlay(false);
      setMessage(picks.length === 0 ? MESSAGES.pick : MESSAGES.noBalance);
      return;
    }
    busyRef.current = true;
    setDrawing(true);
    setRound(null);
    setRevealed(0);
    setShowResults(false);
    setShownBalance(round2(balance - bet));
    setMessage(MESSAGES.goodLuck);
    try {
      const result = await playSuperNovaKeno(bet, picks, balance);
      setBalance(result.balance);
      if (!mountedRef.current) return;
      setRound(result);
      setShowResults(true);
    } catch (err) {
      busyRef.current = false;
      if (!mountedRef.current) return;
      setDrawing(false);
      setShownBalance(null);
      setAutoPlay(false);
      setMessage((err instanceof Error ? err.message : "Draw failed").toUpperCase());
    }
  }

  // Reveals the balls one by one, then settles the round once the last one has landed.
  useEffect(() => {
    if (!drawing || !round) return;
    const id =
      revealed < round.drawn.length
        ? window.setTimeout(() => setRevealed((r) => r + 1), TIMING.ballInterval)
        : window.setTimeout(() => {
            busyRef.current = false;
            setDrawing(false);
            setShownBalance(null);
            setMessage(round.winAmount > 0 ? `YOU WIN ${money(round.winAmount)}!` : MESSAGES.tryAgain);
            // a multiplied win has its sound with the HIT WIN animation instead
            if (round.winAmount > 0 && !round.bonusHit) sound.playWinChime();
          }, TIMING.settleDelay);
    return () => window.clearTimeout(id);
  }, [drawing, round, revealed]);

  const playRef = useRef(play);
  playRef.current = play;
  useEffect(() => {
    // auto play waits while the menu or the rules are open
    if (!autoPlay || drawing || showInfo || showMenu) return;
    const id = window.setTimeout(() => void playRef.current(), nextRoundDelay);
    return () => window.clearTimeout(id);
  }, [autoPlay, drawing, showInfo, showMenu, nextRoundDelay]);

  function handleButton(id: SceneButton) {
    sound.resumeAudio();
    if (id === "autoPlay") {
      setAutoPlay((on) => !on);
      return;
    }
    if (busyRef.current) return;
    switch (id) {
      case "betUp":
        return changeBet(betIndex + 1);
      case "betDown":
        return changeBet(betIndex - 1);
      case "max":
        return changeBet(betLevels.length - 1);
      case "erase":
        return changePicks([]);
      case "quickPick":
        // keeps the current number of spots; picks the maximum when the board is empty
        return changePicks(randomPicks(picks.length || MAX_PICKS));
      case "reveal":
        return void play();
    }
  }

  handlersRef.current = {
    onCell: (n) => {
      sound.resumeAudio();
      toggleNumber(n);
    },
    onButton: handleButton,
    onMenu: () => {
      sound.resumeAudio();
      setShowMenu((v) => !v);
    },
    onBallLand: (isHit) => sound.playKenoBall(0, isHit),
    onHitWin: () => sound.playWinChime(),
  };

  // --- view -----------------------------------------------------------------------------------

  const topPrizeNow = topPrize(picks.length, bet);
  const view = useMemo<SceneView>(() => {
    const drawn = round ? round.drawn.slice(0, revealed) : [];
    const pickSet = new Set(picks);
    const hits = showResults ? drawn.filter((n) => pickSet.has(n)) : [];
    const hitSet = new Set(hits);
    const won = round && showResults ? round.winAmount : 0;
    return {
      cells: Array.from({ length: POOL_SIZE }, (_, i): CellState => {
        if (!pickSet.has(i + 1)) return "normal";
        return hitSet.has(i + 1) ? "hit" : "picked";
      }),
      balls: [...drawn].reverse().map((number) => ({ number, hit: hitSet.has(number) })),
      matchedText: hits.join(","),
      // rounded like the win a draw pays; with nothing picked it previews the full 10-number table
      paytable: (paytable[picks.length || MAX_PICKS] ?? [])
        .map((mult, hitCount) => ({ hits: hitCount, pay: round2(mult * bet) }))
        .filter((r) => r.pay > 0)
        .reverse(),
      hitCount: showResults ? hits.length : -1,
      progressive: money(topPrizeNow),
      message,
      entries: money(shownBalance ?? balance),
      gameWin: !drawing && won > 0 ? money(won) : "",
      win: drawing ? 0 : won,
      hitWin: hitWin && round ? round.bonusBall : null,
      prize: won,
      celebrate,
      totalBet: money(bet),
      drawing,
      gridEnabled: !drawing,
      autoPlay,
      buttons: {
        betDown: !drawing && betIndex > 0,
        betUp: !drawing && betIndex < betLevels.length - 1,
        erase: !drawing,
        quickPick: !drawing,
        max: !drawing,
        autoPlay: true,
        reveal: !drawing,
      },
    };
  }, [
    round,
    revealed,
    showResults,
    picks,
    paytable,
    bet,
    topPrizeNow,
    message,
    shownBalance,
    balance,
    drawing,
    hitWin,
    celebrate,
    autoPlay,
    betIndex,
    betLevels.length,
  ]);

  useEffect(() => {
    if (sceneReady) sceneRef.current?.update(view);
  }, [sceneReady, view]);

  const finishLoading = useCallback(() => {
    setShowLoadingScreen(false);
    sound.startStreamingMusic(BG_MUSIC_URL);
  }, []);

  return (
    <>
      <div className="relative overflow-hidden" style={{ width: DESIGN.width * fitScale, height: DESIGN.height * fitScale }}>
        <div
          ref={gameCardRef}
          className="relative select-none overflow-hidden bg-black"
          style={{
            width: DESIGN.width,
            height: DESIGN.height,
            transform: fitScale !== 1 ? `scale(${fitScale})` : undefined,
            transformOrigin: "top left",
          }}
        >
          <div ref={canvasHostRef} style={{ width: DESIGN.width, height: DESIGN.height }} />

          {showMenu && (
            <GameMenu
              theme={SUPERNOVA_KENO_MENU_THEME}
              muted={false}
              onToggleSound={() => {}}
              onInfo={() => setShowInfo(true)}
              onClose={() => setShowMenu(false)}
              // Under the menu tab in the top right corner, in design pixels.
              style={{ right: 8, top: 84 }}
              scale={0.7}
            />
          )}
        </div>
      </div>

      {showInfo && (
        <KenoInfoPopup
          name={superNovaKenoMeta.name}
          theme={INFO_THEME}
          paytable={paytable}
          bet={bet}
          picksCount={picks.length}
          poolSize={POOL_SIZE}
          drawnCount={DRAWN_COUNT}
          maxPicks={MAX_PICKS}
          bonusMultiplier={SUPERNOVA_LAST_BALL_MULTIPLIER}
          controls={[
            ["Play", "Draws the numbers for your picks at the current bet."],
            ["Quick Pick", "Picks a random set of numbers for you."],
            ["Erase", "Removes all your picks."],
            ["− / +", "Lower or raise your bet."],
            ["Max", "Sets the highest bet."],
            ["Auto Play", "Plays game after game with the same picks and bet until you press Stop."],
            ["Menu", "Back to the lobby, sound settings and these rules."],
          ]}
          onClose={() => setShowInfo(false)}
        />
      )}

      {showLoadingScreen && (
        <LoadingScreen
          title={superNovaKenoMeta.name}
          ready={sceneReady && configReady}
          error={initError}
          onRetry={retryInit}
          onDone={finishLoading}
        />
      )}
    </>
  );
}
