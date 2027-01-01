import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import GameController3rd from "../shared/GameController3rd";
import { GameMenu, LUCKY_777_MENU_THEME } from "../shared/GameMenu";
import { LoadingScreen } from "../shared/LoadingScreen";
import { GameJackpotBar, jackpotBarHeight } from "../shared/jackpot/JackpotBar";
import { PlayFailed, showPlayNotice } from "../shared/serverPlay";
import { useGameMusic } from "../shared/sound/useGameMusic";
import { spinRequest } from "./api";
import { IDLE_TEXT, startLucky777, type Controls, type Lucky777Client } from "./client/game";
import type { Placement } from "./client/Stage";
import { Hud } from "./Hud";
import { InfoScreen } from "./InfoScreen";
import { BET_LEVELS } from "./math";
import { lucky777Meta } from "./meta";

const BG_MUSIC_URL = "/Sound/echobrainz-casino-96-bitrates.mp3";
const DEFAULT_BET = 1;

/**
 * The game (client/, ported from a project of its own) fills the screen between the jackpot bar and the
 * site's shared control bar. This wraps it with those, the loading screen, the menu, the sound and the
 * balance.
 */
export function Lucky777Game() {
  const { user, setBalance } = useAuth();
  const balance = user?.balance ?? 0;
  const balanceRef = useRef(balance);
  balanceRef.current = balance;

  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Lucky777Client | null>(null);
  /** A round is on screen: the balance shown follows it then, not the (already paid) one. */
  const playingRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  const [showMenu, setShowMenu] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  /** What the control bar shows, as the game reports it. */
  const [controls, setControls] = useState<Controls>({ bet: DEFAULT_BET, balance, win: 0, spinning: false, auto: false, turbo: false, message: IDLE_TEXT, won: false });
  /** Where the reel frame is on the screen, for what is written on it. */
  const [place, setPlace] = useState<Placement | null>(null);
  /** The Big Win banner is up. */
  const [banner, setBanner] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(0);
  useGameMusic(BG_MUSIC_URL, !showLoadingScreen);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const stop = new AbortController();
    /** The real balance after what's on screen, until it has been shown. */
    let paidBalance: number | null = null;
    const showPaid = () => {
      if (paidBalance !== null) setBalance(paidBalance);
      paidBalance = null;
    };

    void startLucky777(host, {
      initialBet: DEFAULT_BET,
      balance: balanceRef.current,
      topInset: jackpotBarHeight(1000) / 1000,
      signal: stop.signal,
      onControls: setControls,
      onPlace: setPlace,
      onBanner: (on) => {
        if (!stop.signal.aborted) setBanner(on);
      },
      requestSpin: async (bet) => {
        // the spin before this one (on AUTO) has been shown to its end
        showPaid();
        try {
          const result = await spinRequest(bet);
          // left the game meanwhile: nothing is shown any more, the balance is still right
          if (stop.signal.aborted) setBalance(result.balance);
          else paidBalance = result.balance;
          if (result.rewardPaid > 0) showPlayNotice(`Player reward: +$${result.rewardPaid.toFixed(2)}`);
          return result;
        } catch (err) {
          if (err instanceof PlayFailed && err.balance !== null) paidBalance = err.balance;
          throw err;
        }
      },
      onError: (err) => showPlayNotice(err instanceof Error ? err.message : "Spin failed. Please try again."),
      onRound: (playing) => {
        playingRef.current = playing;
        if (playing) setShowMenu(false);
        else showPaid();
      },
    })
      .then((game) => {
        if (!game || stop.signal.aborted) return;
        gameRef.current = game;
        game.setBottomInset(barRef.current?.offsetHeight ?? 0);
        game.setBalance(balanceRef.current);
        setReady(true);
      })
      .catch((err) => {
        if (stop.signal.aborted) return;
        console.error("Lucky 777: failed to initialize", err);
        setInitError("Failed to load the game. Please check your connection and try again.");
      });

    return () => {
      stop.abort(); // destroys the game, even one still loading
      gameRef.current = null;
      playingRef.current = false;
      showPaid();
      setReady(false);
      setBanner(false);
    };
  }, [initRetryKey, setBalance]);

  // the balance changed outside a round (a deposit, a jackpot, the real one read as the game opened)
  useEffect(() => {
    if (ready && !playingRef.current) gameRef.current?.setBalance(balance);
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

  // the space bar spins, as in the delivered game
  useEffect(() => {
    if (!ready || showLoadingScreen || showInfo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || (e.target as Element).closest?.("button, input, textarea, [role=dialog]")) return;
      e.preventDefault();
      if (playingRef.current) gameRef.current?.quickStop();
      else gameRef.current?.spin();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready, showLoadingScreen, showInfo]);

  const retryInit = useCallback(() => {
    setInitError(null);
    setInitRetryKey((k) => k + 1);
  }, []);

  const betIndex = BET_LEVELS.indexOf(controls.bet);
  const locked = controls.spinning || controls.auto;

  return (
    <>
      {/* fills the page, also when it is turned sideways on a phone (index.css .force-landscape-wrapper) */}
      <div className="absolute inset-0 select-none overflow-hidden" style={{ background: "#070a24" }}>
        <div ref={hostRef} className="absolute inset-0 overflow-hidden" />
        {place && <Hud controls={controls} at={place} banner={banner} />}
        <GameJackpotBar gameId={lucky777Meta.slug} show="slot" busy={controls.spinning} />

        <div ref={barRef} className="absolute inset-x-0 bottom-0 z-40">
          <GameController3rd
            betAmount={controls.bet}
            credit={controls.balance}
            onBetDecrease={() => gameRef.current?.changeBet(-1)}
            onBetIncrease={() => gameRef.current?.changeBet(1)}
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
            theme={LUCKY_777_MENU_THEME}
            muted={false}
            onToggleSound={() => {}}
            onInfo={() => setShowInfo(true)}
            onClose={() => setShowMenu(false)}
            // just above the control bar's Menu key, at its left end
            style={{ left: 8, bottom: barHeight + 8 }}
            scale={0.65}
          />
        )}
      </div>

      {showInfo && <InfoScreen bet={controls.bet} onClose={() => setShowInfo(false)} />}

      {showLoadingScreen && (
        <LoadingScreen title={lucky777Meta.name} ready={ready} error={initError} onRetry={retryInit} onDone={() => setShowLoadingScreen(false)} />
      )}
    </>
  );
}
