import { useEffect, useRef, useState, useCallback } from "react";
import { Link } from "react-router-dom";
import { Application } from "pixi.js";
import { useAuth } from "../../context/AuthContext";
import { SlotMachineScene, CANVAS_WIDTH, CANVAS_HEIGHT } from "./pixi/SlotMachineScene";
import { getShamrockConfig, spinRequest, logSpinResult, ShamrockConfigResponse, WinTierName, WinRuleId } from "./api";
import { WinCelebration } from "../shared/WinCelebration";
import { FreeSpinCelebration } from "./FreeSpinCelebration";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import * as sound from "../shared/sound/soundEngine";
import { GAME_EXIT_PATH } from "../shared/gameExit";
import GameController2 from "../shared/GameController2";

const DEFAULT_BET_LEVELS = [0.1, 0.25, 0.5, 1, 2, 5, 10];
const DEFAULT_MAX_TOTAL_FREE_SPINS = 29;
const BG_MUSIC_URL = "/Sound/alex-morgan-video-game-pixel-chiptune-music-583271.mp3";
/** How long the "Free spins complete — won …" message stays up after a bonus round ends. */
const FREE_SPINS_DONE_MS = 2000;

const WIN_RULE_LABELS: Record<WinRuleId, string> = {
  WILD_JACKPOT: "3× Shamrock Spin (wild)",
  GREEN_SEVEN: "3× Green 7",
  ORANGE_SEVEN: "3× Orange 7",
  YELLOW_SEVEN: "3× Yellow 7",
  TRIPLE_BAR: "3× BAR BAR BAR",
  ANY_SEVENS: "Any 3 Sevens",
  ANY_BARS: "Any 3 BARs",
  SINGLE_BAR: "3× BAR",
  TWO_WILDS: "2 Wilds + Any",
  ONE_WILD: "1 Wild + Any + Any",
};

export function ShamrockSpinGame() {
  const { user, setBalance } = useAuth();
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SlotMachineScene | null>(null);
  const appRef = useRef<Application | null>(null);
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  // Above 900px viewport width this is always 1 (desktop, unaffected). Below that
  // (phones/tablets) it shrinks the whole fixed-design-size card to fit, same
  // technique used by the celebration overlays.
  const fitScale = useFitScale([gameCardRef], { fillViewport: true });

  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<ShamrockConfigResponse | null>(null);
  const [betLevels, setBetLevels] = useState<number[]>(DEFAULT_BET_LEVELS);
  const [betIndex, setBetIndex] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winAmount, setWinAmount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showPaytable, setShowPaytable] = useState(false);
  const [autoplay, setAutoplay] = useState(false);
  const [celebration, setCelebration] = useState<{ tier: WinTierName; winAmount: number } | null>(null);
  const [freeSpinCelebration, setFreeSpinCelebration] = useState<{ count: number } | null>(null);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  // Set when Pixi/WebGL init or asset loading fails — see the init effect below. Distinct
  // from `error` above, which is for in-game spin failures after the game has already loaded.
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [muted, setMuted] = useState(false);
  const pendingCelebrationRef = useRef<{ tier: WinTierName; winAmount: number } | null>(null);

  const [freeSpinsRemaining, setFreeSpinsRemaining] = useState(0);
  const [freeSpinsTotalAwarded, setFreeSpinsTotalAwarded] = useState(0);
  const [freeSpinsWinnings, setFreeSpinsWinnings] = useState(0);
  const lockedBetRef = useRef(0);
  const winGlowActiveRef = useRef(false);

  const betAmount = betLevels[betIndex] ?? betLevels[0];
  const inFreeSpins = freeSpinsRemaining > 0;
  const maxTotalFreeSpins = config?.maxTotalFreeSpins ?? DEFAULT_MAX_TOTAL_FREE_SPINS;

  useEffect(() => {
    getShamrockConfig()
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
          const scene = await SlotMachineScene.create(app);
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
        console.error("Shamrock Spin: failed to initialize", err);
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

  const runSpin = useCallback(
    async (freeSpin: boolean) => {
      sound.resumeAudio();
      if (!sceneRef.current || spinning) return;
      const stake = freeSpin ? lockedBetRef.current : betAmount;
      if (!freeSpin && (!user || user.balance < stake)) {
        setError("Insufficient balance");
        setAutoplay(false);
        return;
      }

      setError(null);
      setSpinning(true);
      if (!freeSpin) setWinAmount(0);

      // Clear a previous spin's win glow right away — never block the next spin starting.
      if (winGlowActiveRef.current) {
        sceneRef.current?.setWinGlow(false);
        winGlowActiveRef.current = false;
      }
      if (!sceneRef.current) return;

      try {
        const result = await spinRequest(stake, freeSpin, user?.balance ?? 0);
        sound.startReelSpinLoop();
        await sceneRef.current.spin(result.reels, () => sound.playReelStop());
        sound.stopReelSpinLoop();
        setWinAmount(result.winAmount);
        setBalance(result.balance);

        // Fire-and-forget — purely for the admin dashboard's record-keeping, gameplay never
        // waits on or depends on this succeeding.
        logSpinResult({
          betAmount: freeSpin ? 0 : stake,
          winAmount: result.winAmount,
          reelSymbols: result.reels,
          balanceAfter: result.balance,
          tier: result.tier,
        }).catch(() => {});

        if (freeSpin) setFreeSpinsWinnings((w) => w + result.winAmount);

        if (result.winAmount > 0) {
          sceneRef.current.setWinGlow(true);
          winGlowActiveRef.current = true;
        }

        if (result.freeSpinsAwarded > 0) {
          sound.playFreeSpinsJingle();
          if (!freeSpin) lockedBetRef.current = betAmount;
          setFreeSpinsTotalAwarded((total) => {
            const room = Math.max(maxTotalFreeSpins - total, 0);
            const addable = Math.min(result.freeSpinsAwarded, room);
            setFreeSpinsRemaining((r) => r + addable);
            return total + addable;
          });
          setFreeSpinCelebration({ count: result.freeSpinsAwarded });
        }

        if (result.tier) {
          sound.playCelebration(result.tier);
          // If a free-spin celebration is about to show for this same spin, queue the
          // win celebration to appear after it's dismissed instead of stacking both overlays.
          if (result.freeSpinsAwarded > 0) {
            pendingCelebrationRef.current = { tier: result.tier, winAmount: result.winAmount };
          } else {
            setCelebration({ tier: result.tier, winAmount: result.winAmount });
          }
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
        if (freeSpin) setFreeSpinsRemaining((r) => Math.max(r - 1, 0));
      }
    },
    [betAmount, spinning, user, setBalance, maxTotalFreeSpins]
  );

  // Auto-continue while free spins remain. Held off while the free-spin
  // celebration banner is showing so the bonus round doesn't start spinning
  // underneath it.
  useEffect(() => {
    if (!inFreeSpins || spinning || !ready || freeSpinCelebration) return;
    const id = window.setTimeout(() => runSpin(true), 900);
    return () => window.clearTimeout(id);
  }, [inFreeSpins, spinning, ready, freeSpinCelebration, runSpin]);

  // Green reel-background overlay for the whole free-spin bonus round — on the instant free
  // spins are awarded (freeSpinsRemaining becomes > 0), off when the round ends.
  useEffect(() => {
    sceneRef.current?.setFreeSpinOverlay(inFreeSpins);
  }, [inFreeSpins]);

  // When the bonus round ends: capture its winnings for the "Free spins complete" message, reset
  // the round's tallies right away, and show the message for exactly FREE_SPINS_DONE_MS. The timer
  // is its own — starting the next spin (or autoplay) no longer cancels/extends it, which is what
  // used to keep the message up for a whole extra spin plus 3s.
  const [freeSpinsDoneWon, setFreeSpinsDoneWon] = useState<number | null>(null);
  const prevInFreeSpins = useRef(inFreeSpins);
  const freeSpinsDoneTimer = useRef<number>();
  useEffect(() => {
    const ended = prevInFreeSpins.current && !inFreeSpins;
    prevInFreeSpins.current = inFreeSpins;
    if (!ended) return;
    setFreeSpinsDoneWon(freeSpinsWinnings);
    setFreeSpinsTotalAwarded(0);
    setFreeSpinsWinnings(0);
    window.clearTimeout(freeSpinsDoneTimer.current);
    freeSpinsDoneTimer.current = window.setTimeout(() => setFreeSpinsDoneWon(null), FREE_SPINS_DONE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires on the round ending only
  }, [inFreeSpins]);
  useEffect(() => () => window.clearTimeout(freeSpinsDoneTimer.current), []);

  useEffect(() => {
    if (!autoplay || spinning || !ready || inFreeSpins) return;
    const id = window.setTimeout(() => {
      runSpin(false);
    }, 700);
    return () => window.clearTimeout(id);
  }, [autoplay, spinning, ready, inFreeSpins, runSpin]);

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
      <div className="absolute top-0 z-10 w-full flex items-center justify-between px-3 py-2">
        <Link
          to={GAME_EXIT_PATH}
          className="flex bg-white h-12 w-12 items-center justify-center rounded-full border-2 border-black text-black font-bold hover:bg-white"
          aria-label="Home"
        >
          <HomeIcon size={30} />
        </Link>
        <div className="flex items-center gap-2 rounded-full bg-black/30 px-3 py-1.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-yellow-400 text-xl font-bold text-cabinet-green">
            $
          </span>
          <span className="font-semibold text-xl text-cabinet-gold">{(user?.balance ?? 0).toFixed(2)}</span>
        </div>
      </div>

      <div className="relative mt-1 overflow-hidden rounded-lg">
        <div
          ref={canvasHostRef}
          className="mx-auto"
          style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT }}
        />
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center bg-cabinet-green text-cabinet-gold/70">
            Loading reels...
          </div>
        )}
        {inFreeSpins && (
          <div className="absolute left-1/2 top-10 -translate-x-1/2 rounded-full bg-black/90 px-10 py-5 text-5xl font-bold text-amber-300 shadow z-10">
            FREE SPINS: {freeSpinsRemaining} left (of {freeSpinsTotalAwarded})
          </div>
        )}
      </div>

      {error && <div className="absolute left-1/2 top-1/2 -translate-x-1/2 mx-3 mt-2 rounded bg-red-900/60 px-10 py-5 text-5xl text-center text-red-100">{error}</div>}

      {/* Free-spins result plaque — shown for FREE_SPINS_DONE_MS after a bonus round. Static by
          design: no animation, transition, glow or blur (only a solid text offset for legibility). */}
      {!inFreeSpins && freeSpinsDoneWon !== null && (
        <div className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-[28px] bg-[linear-gradient(180deg,#fff2a8_0%,#f5c33b_35%,#a86a06_70%,#ffe07a_100%)] p-[6px]">
          <div className="min-w-[620px] rounded-[22px] bg-[linear-gradient(180deg,#118a42_0%,#0a5f2d_55%,#053a1b_100%)] px-16 py-9 text-center shadow-[inset_0_0_0_2px_rgba(255,226,130,0.55)]">
            <div className="text-4xl font-black uppercase tracking-[0.14em] text-[#ffe27a] [text-shadow:0_3px_0_#3a2600]">
              Free Spins Complete
            </div>
            <div className="my-5 flex items-center justify-center gap-5" aria-hidden>
              <span className="h-[3px] w-28 rounded-full bg-[#f5c33b]" />
              <span className="text-4xl leading-none text-[#ffe27a]">☘</span>
              <span className="h-[3px] w-28 rounded-full bg-[#f5c33b]" />
            </div>
            <div className="text-2xl font-bold uppercase tracking-[0.35em] text-[#c9f5d6]">You Won</div>
            <div className="mt-3 text-8xl font-black tabular-nums leading-none text-white [text-shadow:0_5px_0_#053a1b]">
              {freeSpinsDoneWon.toFixed(2)}
            </div>
          </div>
        </div>
      )}

      {/* Old footer — commented out per request; GameController2 below is the active control bar
          for ShamrockSpin. To switch back: restore this block, the four helpers it uses at the
          bottom of this file (ctrlButtonClass, ChevronIcon, SoundIcon, AutoplayIcon), and remove the
          GameController2 import + block.
      <div className="absolute bottom-0 flex w-full items-center justify-between gap-2 bg-gradient-to-b from-cabinet-green-light to-cabinet-green px-3 py-2.5">
        <div className="flex gap-2 items-center">
          <button
            onClick={() => setShowPaytable((v) => !v)}
            className={ctrlButtonClass()}
            aria-label="Paytable"
          >
            <span className="text-xl font-black text-black">?</span>
          </button>

          <button
            onClick={() => {
              sound.resumeAudio();
              setMuted(sound.toggleMuted());
            }}
            className={ctrlButtonClass(muted)}
            aria-label={muted ? "Unmute" : "Mute"}
          >
            <SoundIcon muted={muted} />
          </button>
        </div>

        <div className="flex gap-3 items-center">

          <button
            onClick={() => changeBet(-1)}
            disabled={betIndex === 0 || inFreeSpins}
            className={ctrlButtonClass()}
            aria-label="Decrease bet"
          >
            <ChevronIcon direction="left" />
          </button>

          <div className="flex min-w-[92px] flex-col items-center justify-center rounded-lg border border-black/40 bg-gradient-to-b from-[#0c2a18] to-[#051309] px-4 py-1.5 shadow-inner">
            <div className="text-md font-bold uppercase tracking-wide text-amber-400">Total Bet</div>
            <div className="text-3xl font-bold text-lime-300">
              {(inFreeSpins ? lockedBetRef.current : betAmount).toFixed(2)}
            </div>
          </div>

          <button
            onClick={() => changeBet(1)}
            disabled={betIndex === betLevels.length - 1 || inFreeSpins}
            className={ctrlButtonClass()}
            aria-label="Increase bet"
          >
            <ChevronIcon direction="right" />
          </button>

        </div>

        <div className="flex min-w-[510px] flex-col items-center justify-center rounded-full border-2 border-white/70 bg-gradient-to-b from-red-600 via-red-800 to-red-950 px-5 py-1.5 shadow-[inset_0_2px_3px_rgba(255,255,255,0.3),0_2px_4px_rgba(0,0,0,0.4)]">
          <div className="text-md font-bold uppercase tracking-wide text-amber-300">Win</div>
          <div className="text-3xl font-bold text-amber-400">{winAmount.toFixed(2)}</div>
        </div>

        <div className="flex gap-5 items-center">
          <button
            onClick={() => {
              sound.resumeAudio();
              setAutoplay((v) => !v);
            }}
            disabled={inFreeSpins}
            className={ctrlButtonClass(autoplay)}
            aria-label="Autoplay"
          >
            <AutoplayIcon  />
          </button>

          <button
            onClick={() => runSpin(false)}
            disabled={!ready || spinning || inFreeSpins}
            className="rounded-2xl border-2 border-black/50 bg-gradient-to-b from-green-300 via-green-500 to-green-700 px-8 py-3.5 text-2xl font-black italic tracking-wide text-white shadow-[inset_0_2px_4px_rgba(255,255,255,0.5),0_3px_6px_rgba(0,0,0,0.5)] disabled:opacity-50 w-[130px]"
          >
            {spinning || inFreeSpins ? "..." : "SPIN"}
          </button>
        </div>
      </div>
      */}
      <div className="absolute bottom-0 w-full">
        <GameController2
          credit={user?.balance ?? 0}
          betAmount={inFreeSpins ? lockedBetRef.current : betAmount}
          onBetDecrease={() => changeBet(-1)}
          onBetIncrease={() => changeBet(1)}
          betDecreaseDisabled={betIndex === 0 || inFreeSpins}
          betIncreaseDisabled={betIndex === betLevels.length - 1 || inFreeSpins}
          win={winAmount}
          // the free-spin bonus round runs on its own, so the bar shows STOP / busy for all of it
          spinning={spinning || inFreeSpins}
          spinDisabled={!ready || spinning || inFreeSpins}
          onSpin={() => runSpin(false)}
          // ShamrockSpin's reels can't be cut short once a spin starts
          allowQuickStop={false}
          auto={autoplay}
          onToggleAuto={() => {
            sound.resumeAudio();
            setAutoplay((v) => !v);
          }}
          autoDisabled={inFreeSpins}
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

    {showPaytable && config && <PaytableModal config={config} onClose={() => setShowPaytable(false)} />}

    {celebration && (
      <WinCelebration
        tier={celebration.tier}
        winAmount={celebration.winAmount}
        onDismiss={() => setCelebration(null)}
      />
    )}

    {freeSpinCelebration && (
      <FreeSpinCelebration
        count={freeSpinCelebration.count}
        onDismiss={() => {
          setFreeSpinCelebration(null);
          if (pendingCelebrationRef.current) {
            setCelebration(pendingCelebrationRef.current);
            pendingCelebrationRef.current = null;
          }
        }}
      />
    )}

    {showLoadingScreen && (
      <LoadingScreen
        title="Shamrock Spin"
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

function PaytableModal({ config, onClose }: { config: ShamrockConfigResponse; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="button"
      tabIndex={0}
    >
      <div
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-cabinet-gold/40 bg-gradient-to-b from-cabinet-green-light to-cabinet-green p-4 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="text-lg font-bold text-cabinet-gold">Paytable (× total bet)</div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/30 text-lg text-white/80 hover:bg-black/50"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-white/50">
              <th className="text-left font-normal">Combo</th>
              <th className="text-right font-normal">Base</th>
              <th className="text-right font-normal">Free spins</th>
            </tr>
          </thead>
          <tbody>
            {config.winRules.map((rule) => (
              <tr key={rule.id}>
                <td className="py-1">{WIN_RULE_LABELS[rule.id]}</td>
                <td className="py-1 text-right font-semibold">x{rule.basePayout}</td>
                <td className="py-1 text-right font-semibold text-amber-300">x{rule.freeSpinPayout}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 border-t border-white/20 pt-3 text-xs text-white/70">
          Shamrock Spin symbols are wild, substituting for Sevens and BARs. Numbered Shamrock Spin symbols also
          award free spins equal to the numbers shown (max 9 to start, 29 total).
        </div>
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

/** The cream, beveled, rounded-square button style shared by ?/-/+/autoplay. */
/* Old-footer helpers — only the commented-out footer above used these; restore them with it.
function ctrlButtonClass(active = false): string {
  return `flex h-12 w-12 items-center justify-center rounded-xl border-2 border-black/80 bg-gradient-to-b ${
    active ? "from-amber-200 to-amber-400" : "from-white to-neutral-200"
  } shadow-[inset_0_1px_2px_rgba(255,255,255,0.8),0_2px_3px_rgba(0,0,0,0.4)] hover:brightness-95 disabled:opacity-40`;
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  const points = direction === "left" ? "15,4 6,12 15,20" : "9,4 18,12 9,20";
  return (
    <svg width="16" height="16" viewBox="0 0 24 24">
      <polygon points={points} fill="black" />
    </svg>
  );
}

function SoundIcon({ muted }: { muted: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2">
      <path d="M4 9v6h4l5 4V5L8 9H4Z" strokeLinecap="round" strokeLinejoin="round" fill="black" />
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

function AutoplayIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2.2">
      <path d="M17 2 21 6 17 10" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 12v-2a4 4 0 0 1 4-4h14" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7 22 3 18 7 14" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M21 12v2a4 4 0 0 1-4 4H3" strokeLinecap="round" strokeLinejoin="round" />
      <text x="12" y="16" fontSize="9" fontWeight="900" fill="black" textAnchor="middle" stroke="none">
        A
      </text>
    </svg>
  );
}
*/
