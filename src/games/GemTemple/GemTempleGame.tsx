import { useCallback, useEffect, useRef, useState } from "react";
import { Application } from "pixi.js";
import { budgetResolution, gameRendererOptions } from "../shared/pixi/appOptions";
import { trackGameTextures } from "../shared/pixi/textureCleanup";
import { warmGameTextures } from "../shared/pixi/warmTextures";
import { useAuth } from "../../context/AuthContext";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import { GameMenu, type GameMenuTheme } from "../shared/GameMenu";
import GameController3rd from "../shared/GameController3rd";
import { GameJackpotBar } from "../shared/jackpot/JackpotBar";
import { PlayFailed, showPlayNotice } from "../shared/serverPlay";
import * as sound from "../shared/sound/soundEngine";
import { useGameMusic } from "../shared/sound/useGameMusic";
import { BET_LEVELS, EXTRA_BET_X } from "./math";
import { GEM_TEMPLE_GAME_ID, spinCost, spinRequest, syncGemTempleRtpConfigFromServer, type SpinPart } from "./api";
import { CANVAS_HEIGHT, CANVAS_WIDTH, EX_PLATE, NUDGE_TARGET, GemTempleScene, TITLE_BEAM } from "./pixi/GemTempleScene";
import { reelValueImageUrl } from "./pixi/symbols";
import { InfoScreen } from "./InfoScreen";
import { BigWinScreen, winTier, type WinTier } from "./BigWinScreen";

/** Wide 1280x720 design space like Zeus vs Hades, CSS-scaled to the screen; the shared control bar
 * sits along the bottom. */
const CONTROLLER_HEIGHT = Math.round((CANVAS_WIDTH * 147) / 1878);
const CONTROLLER_TOP = CANVAS_HEIGHT - CONTROLLER_HEIGHT;
const MAX_BACKING_PIXELS = 1_000_000;
const BG_MUSIC_URL = "/Sound/gemTemple.mp3";
/** Autoplay: pause between spins, longer after a win so it can be seen. */
const AUTO_PAUSE_MS = 500;
const AUTO_WIN_PAUSE_MS = 1600;
/** Between the win lighting up and the multiplier flying to it; between Nudge Spins. */
const MULT_FLY_DELAY_MS = 380;
const NUDGE_GAP_MS = 850;
const NUDGE_TOTAL_MS = 2200;
const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
const gridPay = (p: SpinPart) => p.wins.reduce((s, w) => s + w.pay, 0);

const MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(90,58,20,0.97), rgba(36,22,10,0.98))",
  panelBorder: "rgba(255,212,90,0.85)",
  faceBorder: "rgba(255,236,170,0.9)",
  iconShadow: "rgba(40,20,0,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #c8e0ff 0%, #3d7bff 30%, #1d3f9e 65%, #0a1a4a 100%)",
    info: "radial-gradient(circle at 50% 28%, #c8fff2 0%, #11b89b 30%, #077a66 65%, #03362d 100%)",
  },
};

const GOLD_TEXT: React.CSSProperties = {
  background: "linear-gradient(180deg, #fff6c8 0%, #ffd45a 40%, #d18a12 75%, #8a5200 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  fontFamily: "Georgia, 'Times New Roman', serif",
};

const money = (n: number) => `$${n.toFixed(2)}`;

export function GemTempleGame() {
  const { user, setBalance } = useAuth();
  const balanceRef = useRef(0);
  balanceRef.current = user?.balance ?? 0;
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<GemTempleScene | null>(null);
  const appRef = useRef<Application | null>(null);
  const spinLockRef = useRef(false);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });
  const fitScaleRef = useRef(fitScale);
  fitScaleRef.current = fitScale;

  const [ready, setReady] = useState(false);
  const [rtpReady, setRtpReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  useGameMusic(BG_MUSIC_URL, !showLoadingScreen);

  const [betIndex, setBetIndex] = useState(2);
  const [extraBet, setExtraBet] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The last spin's total win (with its Nudge Spins), once it's all shown. */
  const [lastWin, setLastWin] = useState<number | null>(null);
  /** Nudge Spins: how many are left of how many, and what the round has won so far. */
  const [nudge, setNudge] = useState<{ left: number; of: number; won: number } | null>(null);
  const [nudgeTotal, setNudgeTotal] = useState<number | null>(null);
  const [bigWin, setBigWin] = useState<{ id: number; tier: WinTier; amount: number; cost: number } | null>(null);
  const [roundWin, setRoundWin] = useState(0);
  const [showInfo, setShowInfo] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [muted, setMuted] = useState(sound.isMuted());

  const bet = BET_LEVELS[betIndex];
  const cost = spinCost(bet, extraBet);
  const extraBetRef = useRef(extraBet);
  extraBetRef.current = extraBet;

  // Extra Bet changes the multiplier reel (a light runs down it when it comes on)
  const firstExtra = useRef(true);
  useEffect(() => {
    if (firstExtra.current) {
      firstExtra.current = false;
      return;
    }
    sceneRef.current?.setExtraBet(extraBet, true);
    if (extraBet) sound.playBurst();
  }, [extraBet]);

  // the admin-saved RTP config, before the loading screen ends (the server plays with it; this copy is
  // for the info screen and stays in step)
  useEffect(() => {
    let cancelled = false;
    void syncGemTempleRtpConfigFromServer().finally(() => !cancelled && setRtpReady(true));
    return () => {
      cancelled = true;
    };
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
        resolution: budgetResolution(fitScaleRef.current, CANVAS_WIDTH, CANVAS_HEIGHT, MAX_BACKING_PIXELS),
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
          const scene = await GemTempleScene.create(app);
          if (cancelled) {
            scene.destroy();
            return;
          }
          sceneRef.current = scene;
          scene.setExtraBet(extraBetRef.current, false);
          void warmGameTextures(app).finally(() => !cancelled && setReady(true));
        } catch (err) {
          app.canvas.remove();
          app.destroy(true, { children: true });
          appRef.current = null;
          throw err;
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Gem Temple: failed to initialize", err);
        setInitError("Failed to load the game. Please check your connection and try again.");
      });
    return () => {
      cancelled = true;
      sound.stopReelSpinLoop();
      sceneRef.current?.destroy();
      sceneRef.current = null;
      appRef.current?.destroy(true, { children: true });
      appRef.current = null;
      releaseTextures();
    };
  }, [initRetryKey]);

  // keep the canvas sharp at its on-screen size, within the GPU memory budget
  useEffect(() => {
    if (!ready) return;
    const id = window.setTimeout(() => {
      const app = appRef.current;
      if (!app) return;
      const resolution = budgetResolution(fitScale, CANVAS_WIDTH, CANVAS_HEIGHT, MAX_BACKING_PIXELS);
      if (Math.abs(resolution - app.renderer.resolution) < 0.02) return;
      app.renderer.resize(CANVAS_WIDTH, CANVAS_HEIGHT, resolution);
      sceneRef.current?.renderNow();
    }, 200);
    return () => window.clearTimeout(id);
  }, [fitScale, ready]);

  /** Lands one spin's reels and shows its win: the lines, then the multiplier flying to the win (or an
   * Ex Nudge flying to the Nudge Spins counter). */
  const playPart = useCallback(async (scene: GemTempleScene, part: SpinPart, betNow: number, wonBefore: number) => {
    const wins = part.wins.length > 0;
    let stopDrum: (() => void) | null = null;
    let wildHits = 0;
    await scene.land(part.board, part.strip, {
      suspense: wins || part.multiplier < 0,
      onReelStop: sound.reelStopSounds(4),
      onWild: () => sound.playSymbolHit(wildHits++),
      onSuspense: () => {
        stopDrum = sound.startDrumRoll(1100);
      },
    });
    (stopDrum as (() => void) | null)?.();
    sound.stopReelSpinLoop();
    const base = Math.round(gridPay(part) * betNow * 100) / 100;
    if (wins) {
      // the win box comes up on the line and counts the lines' win
      scene.showWin(part.wins, part.multiplier);
      sound.playWinChime();
      await scene.countWin(0, base);
      setRoundWin(Math.round((wonBefore + base) * 100) / 100);
    }
    if (part.multiplier > 1 && wins) {
      // the multiplier flies onto the box, which counts on to the multiplied win
      await sleep(MULT_FLY_DELAY_MS);
      await scene.multiplyIntoWinBox();
      sound.playCoinDing();
      await scene.countWin(base, part.win, 800);
      setRoundWin(Math.round((wonBefore + part.win) * 100) / 100);
    }
    if (part.multiplier < 0) {
      sound.playFreeSpinsJingle();
      await scene.nudgeLanded();
      await scene.flyFromReel(NUDGE_TARGET.x, NUDGE_TARGET.y, 0xff5ad1);
    }
  }, []);

  const runSpin = useCallback(async () => {
    sound.resumeAudio();
    const scene = sceneRef.current;
    if (!scene || spinLockRef.current) return;
    if (balanceRef.current < cost - 1e-6) {
      setError("Insufficient balance");
      setAutoplay(false);
      return;
    }
    spinLockRef.current = true;
    setSpinning(true);
    setError(null);
    setLastWin(null);
    setRoundWin(0);
    const balanceBefore = balanceRef.current;
    let resolved = false;
    setBalance(Math.round((balanceBefore - cost) * 100) / 100);
    try {
      scene.startSpin();
      sound.startReelSpinLoop();
      const result = await spinRequest(bet, extraBet);
      resolved = true;
      await playPart(scene, result, bet, 0);
      let won = result.win;
      setRoundWin(won);

      // Ex Nudge: the Nudge Spins play by themselves, the counter going down
      const spins = result.nudgeSpins ?? [];
      if (spins.length > 0) {
        setNudge({ left: spins.length, of: spins.length, won });
        scene.inNudge = true;
        try {
          for (let i = 0; i < spins.length; i++) {
            await sleep(NUDGE_GAP_MS);
            if (sceneRef.current !== scene) return;
            setNudge({ left: spins.length - i - 1, of: spins.length, won });
            scene.startSpin();
            sound.startReelSpinLoop();
            await playPart(scene, spins[i], bet, won);
            won = Math.round((won + spins[i].win) * 100) / 100;
            setRoundWin(won);
            setNudge({ left: spins.length - i - 1, of: spins.length, won });
          }
        } finally {
          scene.inNudge = false;
        }
        await sleep(600);
        setNudge(null);
        if (result.winAmount > 0) {
          setNudgeTotal(result.winAmount);
          sound.playCoinDing();
          await sleep(NUDGE_TOTAL_MS);
          setNudgeTotal(null);
        }
      }

      setLastWin(result.winAmount);
      setRoundWin(result.winAmount);
      setBalance(result.balance);
      const tier = winTier(result.winAmount, cost);
      if (tier) setBigWin({ id: Date.now(), tier, amount: result.winAmount, cost });
      if (result.rewardPaid > 0) showPlayNotice(`Player reward: +$${result.rewardPaid.toFixed(2)}`);
    } catch (err) {
      sound.stopReelSpinLoop();
      if (!resolved) {
        await sceneRef.current?.cancelSpin();
        setBalance((err instanceof PlayFailed ? err.balance : null) ?? balanceBefore);
      }
      setNudge(null);
      setError(err instanceof Error ? err.message : "Spin failed");
      setAutoplay(false);
    } finally {
      spinLockRef.current = false;
      setSpinning(false);
    }
  }, [bet, cost, extraBet, playPart, setBalance]);

  // autoplay: the next spin after a short pause (longer after a win)
  useEffect(() => {
    if (!autoplay || spinning || !ready || showInfo || bigWin) return;
    const delay = lastWin === null ? 0 : lastWin > 0 ? AUTO_WIN_PAUSE_MS : AUTO_PAUSE_MS;
    const id = window.setTimeout(() => void runSpin(), delay);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay, spinning, ready, showInfo, bigWin, runSpin]);

  const retryInit = useCallback(() => {
    setInitError(null);
    setReady(false);
    setInitRetryKey((k) => k + 1);
  }, []);

  const locked = spinning || autoplay;
  const changeBet = (dir: 1 | -1) => setBetIndex((i) => Math.min(Math.max(i + dir, 0), BET_LEVELS.length - 1));

  return (
    <>
      <div className="relative overflow-hidden" style={{ width: CANVAS_WIDTH * fitScale, height: CANVAS_HEIGHT * fitScale }}>
        <div
          ref={gameCardRef}
          className="relative select-none overflow-hidden bg-black"
          style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT, transform: fitScale !== 1 ? `scale(${fitScale})` : undefined, transformOrigin: "top left" }}
        >
          {/* Shared jackpot bar (tap a tier for the Jackpot Record screen). */}
          <GameJackpotBar gameId={GEM_TEMPLE_GAME_ID} show="slot" busy={spinning} />

          <div ref={canvasHostRef} className="absolute left-0 top-0" style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }} />
          {!ready && <div className="absolute inset-0 flex items-center justify-center text-2xl text-amber-200/70">Loading reels...</div>}

          {/* the header beam: the name, or in Nudge Spins how many are left */}
          <div className="pointer-events-none absolute flex items-center justify-center" style={{ left: TITLE_BEAM.x, top: TITLE_BEAM.y, width: TITLE_BEAM.w, height: TITLE_BEAM.h }}>
            {nudge ? (
              <div className="gem-temple-pop flex items-center gap-4">
                <div className="text-[30px] font-black tracking-wider text-[#ffd6f6] drop-shadow-[0_3px_0_rgba(60,0,60,0.9)]">NUDGE SPINS</div>
                <div key={nudge.left} className="gem-temple-pop text-[52px] font-black leading-none drop-shadow-[0_3px_0_rgba(40,15,0,0.95)]" style={GOLD_TEXT}>
                  {nudge.left}
                </div>
                <div className="text-[18px] font-bold leading-tight text-[#ffe9a8] drop-shadow-[0_2px_0_rgba(0,0,0,0.8)]">
                  of {nudge.of}
                  <br />
                  won {money(nudge.won)}
                </div>
              </div>
            ) : (
              <div className="text-[46px] font-black tracking-[0.06em] drop-shadow-[0_3px_0_rgba(40,15,0,0.95)]" style={GOLD_TEXT}>
                GEM TEMPLE
              </div>
            )}
          </div>

          {/* the header plate: Extra Bet (its Ex Nudge mark lights up when it's on) */}
          <button
            disabled={locked}
            onClick={() => {
              sound.resumeAudio();
              setExtraBet((v) => !v);
            }}
            title={`Extra Bet: bet x${EXTRA_BET_X}, no 1x on the multiplier reel, Ex Nudge gives 3, 6 or 8 Nudge Spins`}
            className={`absolute flex items-center justify-center gap-2 rounded-[10px] transition disabled:cursor-default ${extraBet ? "bg-[#ff3b8a]/20 shadow-[0_0_24px_rgba(255,90,209,0.75)_inset]" : "hover:bg-white/5"}`}
            style={{ left: EX_PLATE.x + 6, top: EX_PLATE.y + 6, width: EX_PLATE.w - 12, height: EX_PLATE.h - 12 }}
          >
            <img src={reelValueImageUrl(-3)} alt="" className={`h-[50px] transition ${extraBet ? "drop-shadow-[0_0_10px_rgba(255,120,220,0.9)]" : "opacity-50 grayscale"}`} />
            <div className="flex flex-col items-center">
              <div className={`text-[16px] font-black leading-tight tracking-wide ${extraBet ? "text-[#ffe9a8]" : "text-[#e8c890]/70"}`}>EXTRA BET</div>
              <div className={`mt-1 flex h-[24px] w-[56px] items-center rounded-full border border-[#ffe39a]/70 p-[2px] ${extraBet ? "justify-end bg-amber-400" : "justify-start bg-stone-700"}`}>
                <div className="flex h-[18px] w-[28px] items-center justify-center rounded-full bg-white text-[10px] font-black text-[#5a2a00]">{extraBet ? "ON" : "OFF"}</div>
              </div>
            </div>
          </button>

          {nudgeTotal !== null && (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
              <div className="gem-temple-pop flex flex-col items-center rounded-[28px] border-4 border-[#ffe39a] bg-gradient-to-b from-[#7a1a8c]/95 to-[#2a0636]/95 px-14 py-6 shadow-[0_0_60px_rgba(255,90,209,0.7)]">
                <div className="text-[30px] font-black tracking-wider text-[#ffd6f6]">NUDGE SPINS WIN</div>
                <div className="text-[72px] font-black leading-none" style={GOLD_TEXT}>
                  {money(nudgeTotal)}
                </div>
              </div>
            </div>
          )}

          {bigWin && <BigWinScreen key={bigWin.id} tier={bigWin.tier} amount={bigWin.amount} cost={bigWin.cost} onDone={() => setBigWin(null)} />}

          {error && (
            <div className="absolute left-1/2 top-1/2 z-50 -translate-x-1/2 -translate-y-1/2 rounded-xl bg-red-900/85 px-8 py-4 text-center text-3xl text-red-100">{error}</div>
          )}

          {/* The shared control bar (as Zeus vs Hades): spin, bet −/+, auto, max bet, and the Menu key. */}
          <div className="absolute z-40" style={{ left: 0, top: CONTROLLER_TOP, width: CANVAS_WIDTH }}>
            <GameController3rd
              betAmount={cost}
              credit={user?.balance ?? 0}
              onBetDecrease={() => changeBet(-1)}
              onBetIncrease={() => changeBet(1)}
              betDecreaseDisabled={locked || betIndex <= 0}
              betIncreaseDisabled={locked || betIndex >= BET_LEVELS.length - 1}
              onMaxBet={() => setBetIndex(BET_LEVELS.length - 1)}
              maxBetDisabled={locked || betIndex >= BET_LEVELS.length - 1}
              win={roundWin}
              spinning={spinning}
              spinDisabled={!ready || spinning}
              onSpin={() => void runSpin()}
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
              helpIcon="menu"
              onInfo={() => {
                sound.resumeAudio();
                setShowMenu((v) => !v);
              }}
            />
          </div>

          {showMenu && (
            <GameMenu
              theme={MENU_THEME}
              muted={muted}
              onToggleSound={() => {}}
              onInfo={() => setShowInfo(true)}
              onClose={() => setShowMenu(false)}
              // just above the control bar's Menu key, at its left end
              style={{ left: 18, bottom: CANVAS_HEIGHT - CONTROLLER_TOP + 8 }}
            />
          )}
        </div>
      </div>

      <style>{`@keyframes gemTemplePop{0%{transform:scale(.4);opacity:0}60%{transform:scale(1.15);opacity:1}100%{transform:scale(1)}}.gem-temple-pop{animation:gemTemplePop .38s ease-out both}`}</style>
      {showInfo && <InfoScreen bet={bet} onClose={() => setShowInfo(false)} />}

      {showLoadingScreen && (
        <LoadingScreen title="Gem Temple" ready={ready && rtpReady} error={initError} onRetry={retryInit} onDone={() => setShowLoadingScreen(false)} />
      )}
    </>
  );
}
