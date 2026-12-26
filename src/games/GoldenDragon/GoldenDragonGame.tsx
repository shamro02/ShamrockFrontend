import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import GameController3rd from "../shared/GameController3rd";
import { GOLDEN_DRAGON_MENU_THEME, GameMenu } from "../shared/GameMenu";
import { LoadingScreen } from "../shared/LoadingScreen";
import { GameJackpotBar, jackpotBarHeight } from "../shared/jackpot/JackpotBar";
import { fixPointerMappingWhenRotated } from "../shared/pixi/rotatedPointer";
import { PlayFailed, showPlayNotice } from "../shared/serverPlay";
import { useGameMusic } from "../shared/sound/useGameMusic";
import { spinRequest } from "./api";
import { start, type Controls, type GameHandle } from "./client/index";
import { BET_LEVELS } from "./math";
import { goldenDragonMeta } from "./meta";

const BG_MUSIC_URL = "/Sound/alex-morgan-chinese-lunar-new-year-music-548625.mp3";
/** Canvas pixel budget (~12 bytes of GPU memory each): sharp on phones, capped on big screens. */
const MAX_BACKING_PIXELS = 2_600_000;
const DEFAULT_BET = 1;

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * The game (client/, delivered as its own project) fills the screen between the jackpot bar and the site's
 * shared control bar. This wraps it with those, the loading screen, the menu, the sound and the balance.
 */
export function GoldenDragonGame() {
  const { user, setBalance } = useAuth();
  const balance = user?.balance ?? 0;
  const balanceRef = useRef(balance);
  balanceRef.current = balance;

  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<GameHandle | null>(null);
  /** A spin is being played: BALANCE follows the reels then, not the (already paid) balance. */
  const spinningRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  const [showMenu, setShowMenu] = useState(false);
  /** What the control bar shows, as the game reports it. */
  const [controls, setControls] = useState<Controls>({ bet: DEFAULT_BET, balance, win: 0, spinning: false, auto: false, turbo: false, panelOpen: false });
  const barRef = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(0);
  useGameMusic(BG_MUSIC_URL, !showLoadingScreen);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const stop = new AbortController();
    /** The balance after the spin on screen, until it has been shown. */
    let paidBalance: number | null = null;
    const endSpin = () => {
      spinningRef.current = false;
      if (paidBalance !== null) setBalance(paidBalance);
      paidBalance = null;
      if (!stop.signal.aborted) setSpinning(false);
    };

    start(host, {
      assetPath: "/symbols/goldenDragon",
      bets: BET_LEVELS,
      initialBet: DEFAULT_BET,
      balance: balanceRef.current,
      maxPixelRatio: Math.min(2, Math.max(1, Math.sqrt(MAX_BACKING_PIXELS / Math.max(1, host.clientWidth * host.clientHeight)))),
      topInset: jackpotBarHeight(1000) / 1000,
      signal: stop.signal,
      onRenderer: (app) =>
        fixPointerMappingWhenRotated(app, () => ({ width: app.screen.width, height: app.screen.height })),
      onControls: setControls,
      requestSpin: async ({ bet }) => {
        const before = balanceRef.current;
        if (before < bet - 1e-6) throw new Error("Insufficient balance");
        gameRef.current?.setBalance(cents(before - bet));
        try {
          const result = await spinRequest(bet);
          // left the game meanwhile: nothing is shown any more, the balance is still right
          if (stop.signal.aborted) setBalance(result.balance);
          else paidBalance = result.balance;
          if (result.rewardPaid > 0) showPlayNotice(`Player reward: +$${result.rewardPaid.toFixed(2)}`);
          return { grid: result.grid, bet, wins: result.wins, totalWin: result.winAmount, balance: result.balance };
        } catch (err) {
          const real = (err instanceof PlayFailed ? err.balance : null) ?? before;
          gameRef.current?.setBalance(real);
          setBalance(real);
          throw err;
        }
      },
      onEvent: (e) => {
        if (e.type === "spinStart") {
          spinningRef.current = true;
          setSpinning(true);
          setShowMenu(false);
        } else if (e.type === "roundComplete" || e.type === "error") endSpin();
      },
    })
      .then((game) => {
        if (stop.signal.aborted) return;
        gameRef.current = game;
        game.setBottomInset(barRef.current?.offsetHeight ?? 0);
        setReady(true);
      })
      .catch((err) => {
        if (stop.signal.aborted) return;
        console.error("Golden Dragon: failed to initialize", err);
        setInitError("Failed to load the game. Please check your connection and try again.");
      });

    return () => {
      stop.abort(); // destroys the game, even one still loading
      gameRef.current = null;
      endSpin();
      setReady(false);
    };
  }, [initRetryKey, setBalance]);

  // the balance changed outside a spin (a deposit, a jackpot, the real one read as the game opened)
  useEffect(() => {
    if (ready && !spinningRef.current) gameRef.current?.setBalance(balance);
  }, [balance, ready]);

  // the game sits on the control bar, whatever height that has on this screen
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => {
      setBarHeight(bar.offsetHeight);
      gameRef.current?.setBottomInset(bar.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  const retryInit = useCallback(() => {
    setInitError(null);
    setInitRetryKey((k) => k + 1);
  }, []);

  const betIndex = BET_LEVELS.indexOf(controls.bet);
  const locked = controls.spinning || controls.auto;
  const changeBet = (step: 1 | -1) => {
    const next = BET_LEVELS[betIndex + step];
    if (next !== undefined) gameRef.current?.setBet(next);
  };

  return (
    <>
      {/* fills the page, also when it is turned sideways on a phone (index.css .force-landscape-wrapper) */}
      <div className="absolute inset-0 select-none overflow-hidden" style={{ background: "#062348" }}>
        <div ref={hostRef} className="absolute inset-0" />
        <GameJackpotBar gameId={goldenDragonMeta.slug} show="slot" busy={spinning} />

        {/* The shared control bar (as Gem Temple); hidden while the paytable covers the screen. */}
        <div ref={barRef} className="absolute inset-x-0 bottom-0 z-40" style={{ visibility: controls.panelOpen ? "hidden" : undefined }}>
          <GameController3rd
            betAmount={controls.bet}
            credit={controls.balance}
            onBetDecrease={() => changeBet(-1)}
            onBetIncrease={() => changeBet(1)}
            betDecreaseDisabled={locked || betIndex <= 0}
            betIncreaseDisabled={locked || betIndex >= BET_LEVELS.length - 1}
            turbo={controls.turbo}
            onToggleTurbo={() => gameRef.current?.setTurbo(!controls.turbo)}
            win={controls.win}
            spinning={controls.spinning}
            spinDisabled={!ready}
            onSpin={() => void gameRef.current?.spin()}
            onQuickStop={() => gameRef.current?.quickStop()}
            auto={controls.auto}
            onToggleAuto={() => gameRef.current?.toggleAutoPlay()}
            onToggleMute={() => {}}
            helpIcon="menu"
            onInfo={() => setShowMenu((v) => !v)}
          />
        </div>

        {showMenu && (
          <GameMenu
            theme={GOLDEN_DRAGON_MENU_THEME}
            muted={false}
            onToggleSound={() => {}}
            onInfo={() => gameRef.current?.openInfo()}
            onClose={() => setShowMenu(false)}
            // just above the control bar's Menu key, at its left end
            style={{ left: 8, bottom: barHeight + 8 }}
            scale={0.65}
          />
        )}
      </div>

      {showLoadingScreen && (
        <LoadingScreen title={goldenDragonMeta.name} ready={ready} error={initError} onRetry={retryInit} onDone={() => setShowLoadingScreen(false)} />
      )}
    </>
  );
}
