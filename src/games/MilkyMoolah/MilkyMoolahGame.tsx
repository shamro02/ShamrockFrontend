import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import GameController3rd from "../shared/GameController3rd";
import { GameMenu, MILKY_MOOLAH_MENU_THEME } from "../shared/GameMenu";
import { LoadingScreen } from "../shared/LoadingScreen";
import { GameJackpotBar, jackpotBarHeight } from "../shared/jackpot/JackpotBar";
import { PlayFailed, showPlayNotice } from "../shared/serverPlay";
import { useFreeGamesMusic } from "../shared/sound/useFreeGamesMusic";
import { useGameMusic } from "../shared/sound/useGameMusic";
import { getMeters, spinRequest, takeBonus } from "./api";
import { startMilkyMoolah, type Controls, type MilkyMoolahClient } from "./client/game";
import { InfoScreen } from "./InfoScreen";
import { BET_LEVELS } from "./math";
import { milkyMoolahMeta } from "./meta";

const BG_MUSIC_URL = "/Sound/mfcc-gambling-lottery-casino-gambling-music-120447.mp3";
/** Treasure Run's own track; the one above comes back after it. */
const TREASURE_RUN_MUSIC_URL = "/Sound/vibehorn-disco-funk-507218.mp3";
const DEFAULT_BET = 1.5;
/** Treasure Run's prize couldn't be asked for (no connection): tried again after this long. */
const SETTLE_RETRY_MS = 3000;

/**
 * The game (client/, ported from a project of its own) fills the screen between the jackpot bar and the
 * site's shared control bar. This wraps it with those, the loading screen, the menu, the sound and the
 * balance.
 */
export function MilkyMoolahGame() {
  const { user, setBalance } = useAuth();
  const balance = user?.balance ?? 0;
  const balanceRef = useRef(balance);
  balanceRef.current = balance;

  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<MilkyMoolahClient | null>(null);
  /** A round is on screen: the balance shown follows it then, not the (already paid) one. */
  const playingRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  const [showMenu, setShowMenu] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  /** What the control bar shows, as the game reports it. */
  const [controls, setControls] = useState<Controls>({ bet: DEFAULT_BET, balance, win: 0, spinning: false, auto: false, turbo: false, covered: false, freeSpins: false, treasureRun: false });
  const barRef = useRef<HTMLDivElement>(null);
  const [barHeight, setBarHeight] = useState(0);
  useGameMusic(controls.treasureRun ? TREASURE_RUN_MUSIC_URL : BG_MUSIC_URL, !showLoadingScreen);
  useFreeGamesMusic(controls.freeSpins);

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

    const start = async () => {
      const meters = await getMeters();
      return startMilkyMoolah(host, {
        initialBet: DEFAULT_BET,
        balance: balanceRef.current,
        meters,
        topInset: jackpotBarHeight(1000) / 1000,
        signal: stop.signal,
        onControls: setControls,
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
        settleBonus: async (bonusId, picks) => {
          for (;;) {
            try {
              const taken = await takeBonus(bonusId, picks);
              if (stop.signal.aborted) setBalance(taken.balance);
              else paidBalance = taken.balance;
              return taken;
            } catch (err) {
              if (stop.signal.aborted) return null; // paid when the game is opened again
              if (err instanceof PlayFailed) {
                showPlayNotice(err.message);
                return null;
              }
              await new Promise((resolve) => window.setTimeout(resolve, SETTLE_RETRY_MS));
            }
          }
        },
        onError: (err) => showPlayNotice(err instanceof Error ? err.message : "Spin failed. Please try again."),
        onRound: (playing) => {
          playingRef.current = playing;
          if (playing) setShowMenu(false);
          else showPaid();
        },
      });
    };

    void start()
      .then((game) => {
        if (!game || stop.signal.aborted) return;
        gameRef.current = game;
        game.setBottomInset(barRef.current?.offsetHeight ?? 0);
        game.setBalance(balanceRef.current);
        setReady(true);
      })
      .catch((err) => {
        if (stop.signal.aborted) return;
        console.error("Milky Moolah: failed to initialize", err);
        setInitError("Failed to load the game. Please check your connection and try again.");
      });

    return () => {
      stop.abort(); // destroys the game, even one still loading
      gameRef.current = null;
      playingRef.current = false;
      showPaid();
      setReady(false);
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
      <div className="absolute inset-0 select-none overflow-hidden" style={{ background: "#5a3214" }}>
        <div ref={hostRef} className="absolute inset-0 overflow-hidden" />
        <GameJackpotBar gameId={milkyMoolahMeta.slug} show="slot" busy={controls.spinning} />

        {/* The shared control bar; hidden while the Free Spins screens or Treasure Run cover the game. */}
        <div ref={barRef} className="absolute inset-x-0 bottom-0 z-40" style={{ visibility: controls.covered ? "hidden" : undefined }}>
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
            theme={MILKY_MOOLAH_MENU_THEME}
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
        <LoadingScreen title={milkyMoolahMeta.name} ready={ready} error={initError} onRetry={retryInit} onDone={() => setShowLoadingScreen(false)} />
      )}
    </>
  );
}
