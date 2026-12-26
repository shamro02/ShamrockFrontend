import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import GameController3rd from "../shared/GameController3rd";
import { GameMenu, HOT7_MENU_THEME } from "../shared/GameMenu";
import { LoadingScreen } from "../shared/LoadingScreen";
import { GameJackpotBar, jackpotBarHeight } from "../shared/jackpot/JackpotBar";
import { PlayFailed, showPlayNotice } from "../shared/serverPlay";
import { useGameMusic } from "../shared/sound/useGameMusic";
import { spinRequest } from "./api";
import { InfoScreen } from "./InfoScreen";
import { startHot7, type Controls, type Hot7Client } from "./client/game";
import { BET_LEVELS } from "./math";
import { hot7Meta } from "./meta";

const BG_MUSIC_URL = "/Sound/mondamusic-retro-arcade-game-music-512837.mp3";
const DEFAULT_BET = 1;

/**
 * The game (client/, ported from a project of its own) fills the screen between the jackpot bar and the
 * site's shared control bar. This wraps it with those, the loading screen, the menu, the sound and the
 * balance.
 */
export function Hot7Game() {
  const { user, setBalance } = useAuth();
  const balance = user?.balance ?? 0;
  const balanceRef = useRef(balance);
  balanceRef.current = balance;

  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Hot7Client | null>(null);
  /** A round is on screen: the balance shown follows it then, not the (already paid) one. */
  const spinningRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  const [showMenu, setShowMenu] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  /** What the control bar shows, as the game reports it. */
  const [controls, setControls] = useState<Controls>({ bet: DEFAULT_BET, balance, win: 0, spinning: false, auto: false, turbo: false, covered: false });
  const barRef = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(0);
  useGameMusic(BG_MUSIC_URL, !showLoadingScreen);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const stop = new AbortController();
    /** The balance after the round on screen, until it has been shown. */
    let paidBalance: number | null = null;
    const endRound = () => {
      spinningRef.current = false;
      if (paidBalance !== null) setBalance(paidBalance);
      paidBalance = null;
    };

    const start = () =>
      startHot7(host, {
        bets: BET_LEVELS,
        initialBet: DEFAULT_BET,
        balance: balanceRef.current,
        topInset: jackpotBarHeight(1000) / 1000,
        signal: stop.signal,
        onControls: setControls,
        requestSpin: async ({ bet, buy, cost }) => {
          const before = balanceRef.current;
          try {
            const result = await spinRequest(bet, buy, cost);
            // left the game meanwhile: nothing is shown any more, the balance is still right
            if (stop.signal.aborted) setBalance(result.balance);
            else paidBalance = result.balance;
            if (result.rewardPaid > 0) showPlayNotice(`Player reward: +$${result.rewardPaid.toFixed(2)}`);
            return { grid: result.grid, wins: result.wins, lineWin: result.lineWin, trigger: result.trigger, feature: result.feature, totalWin: result.winAmount, balance: result.balance };
          } catch (err) {
            const real = (err instanceof PlayFailed ? err.balance : null) ?? before;
            gameRef.current?.setBalance(real);
            setBalance(real);
            throw err;
          }
        },
        onEvent: (e) => {
          if (e.type === "roundStart") {
            spinningRef.current = true;
            setShowMenu(false);
          } else endRound();
        },
      });

    void start()
      .then((game) => {
        if (!game || stop.signal.aborted) return;
        gameRef.current = game;
        game.setBottomInset(barRef.current?.offsetHeight ?? 0);
        setReady(true);
      })
      .catch((err) => {
        if (stop.signal.aborted) return;
        console.error("Hot 7: failed to initialize", err);
        setInitError("Failed to load the game. Please check your connection and try again.");
      });

    return () => {
      stop.abort(); // destroys the game, even one still loading
      gameRef.current = null;
      endRound();
      setReady(false);
    };
  }, [initRetryKey, setBalance]);

  // the balance changed outside a round (a deposit, a jackpot, the real one read as the game opened)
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
      <div className="absolute inset-0 select-none overflow-hidden" style={{ background: "#1c0503" }}>
        <div ref={hostRef} className="absolute inset-0" />
        <GameJackpotBar gameId={hot7Meta.slug} show="slot" busy={controls.spinning} />

        {/* The shared control bar; hidden while the Fire Reels or the info screen cover the game. */}
        <div ref={barRef} className="absolute inset-x-0 bottom-0 z-40" style={{ visibility: controls.covered ? "hidden" : undefined }}>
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
            onSpin={() => gameRef.current?.spin()}
            onQuickStop={() => gameRef.current?.quickStop()}
            auto={controls.auto}
            onToggleAuto={() => gameRef.current?.toggleAuto()}
            onToggleMute={() => {}}
            helpIcon="menu"
            onInfo={() => setShowMenu((v) => !v)}
          />
        </div>

        {showMenu && (
          <GameMenu
            theme={HOT7_MENU_THEME}
            muted={false}
            onToggleSound={() => {}}
            onInfo={() => setShowInfo(gameRef.current?.openInfo() ?? false)}
            onClose={() => setShowMenu(false)}
            // just above the control bar's Menu key, at its left end
            style={{ left: 8, bottom: barHeight + 8 }}
            scale={0.65}
          />
        )}
      </div>

      {showInfo && (
        <InfoScreen
          bet={controls.bet}
          onClose={() => {
            setShowInfo(false);
            gameRef.current?.closeInfo();
          }}
        />
      )}

      {showLoadingScreen && <LoadingScreen title={hot7Meta.name} ready={ready} error={initError} onRetry={retryInit} onDone={() => setShowLoadingScreen(false)} />}
    </>
  );
}
