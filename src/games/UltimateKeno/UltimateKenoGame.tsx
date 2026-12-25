import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { GameMenu, ULTIMATE_KENO_MENU_THEME } from "../shared/GameMenu";
import { LoadingScreen } from "../shared/LoadingScreen";
import { PlayFailed } from "../shared/serverPlay";
import * as sound from "../shared/sound/soundEngine";
import { destroy, start, type GameController, type HostAudio } from "./client/index.js";
import {
  getUltimateKenoConfig,
  getWaitingBonuses,
  loadTable,
  playUltimateKeno,
  profileOf,
  saveTable,
  syncUltimateKenoConfigFromServer,
  toCents,
} from "./api";
import { ultimateKenoMeta } from "./meta";

const BG_MUSIC_URL = "/Sound/ultimateKeno.mp3";
/** Canvas pixel budget (~12 bytes of GPU memory each): sharp on phones, capped on big screens. */
const MAX_BACKING_PIXELS = 2_600_000;

/** The game's sounds through the site's sound engine, so the player's sound settings apply. */
const audio: HostAudio = {
  get enabled() {
    return !sound.isMuted();
  },
  set enabled(on) {
    sound.setMuted(!on);
  },
  setFiles() {},
  destroy() {},
  play(name) {
    sound.resumeAudio();
    if (name === "ball" || name === "hit") sound.playKenoBall(0, name === "hit");
    else if (name === "tap") sound.playCoinTick(0);
    else if (name === "start") sound.playCoinDing();
    // "win" (a big bonus win): the chime every win gets when its round ends
  },
};

const shownError = (message: string) => Object.assign(new Error(message), { displayMessage: message.toUpperCase() });

/**
 * The game (client/) fills the screen and lays itself out: upright on a phone, wide on a computer. This
 * wraps it with the site's loading screen, menu, sound and balance.
 */
export function UltimateKenoGame() {
  const { user, setBalance } = useAuth();
  const balance = user?.balance ?? 0;
  const balanceRef = useRef(balance);
  balanceRef.current = balance;

  const hostRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<GameController | null>(null);
  /** A round is being played: BALANCE then shows what the round has reached, not the paid balance. */
  const playingRef = useRef(false);

  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [initRetryKey, setInitRetryKey] = useState(0);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  /** The open menu: where the game's menu button is (null = closed). */
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const showBalance = () => {
      playingRef.current = false;
      if (!cancelled) gameRef.current?.setBalance(toCents(balanceRef.current));
    };

    const init = async () => {
      const [bonuses] = await Promise.all([getWaitingBonuses(), syncUltimateKenoConfigFromServer()]);
      const host = hostRef.current;
      if (cancelled || !host) return;
      const config = getUltimateKenoConfig();
      const table = loadTable();
      const dpr = window.devicePixelRatio || 1;
      const game = await start(host, {
        profile: profileOf(config),
        bets: config.betLevels.map(toCents),
        defaultBet: table?.bet,
        initialCards: table?.cards,
        initialMultipliers: bonuses,
        balance: toCents(balanceRef.current),
        formatMoney: (cents) => `$${(cents / 100).toFixed(2)}`,
        maxResolution: Math.min(2, Math.max(1, Math.sqrt(MAX_BACKING_PIXELS / Math.max(1, host.clientWidth * host.clientHeight)))),
        // smooth edges only where the screen's own pixels are big enough to show them
        antialias: dpr < 1.5,
        audio,
        onMenu: (corner) => {
          sound.resumeAudio();
          setMenuAt(corner);
        },
        assetPath: "/symbols/ultimateKeno",
        // only the logo picture: the background is drawn, the sounds are the site's (`audio`)
        assets: { textures: { logo: "logo.webp", background: "" }, sounds: { tap: "", start: "", ball: "", hit: "", win: "" } },
        onPlay: async (request) => {
          if (toCents(balanceRef.current) < request.totalBet) throw shownError("Not enough balance");
          playingRef.current = true;
          saveTable(request);
          try {
            const result = await playUltimateKeno(request);
            setBalance(result.balance);
            return { ...result, balance: toCents(result.balance) };
          } catch (err) {
            if (err instanceof PlayFailed && err.balance !== null) {
              setBalance(err.balance);
              balanceRef.current = err.balance;
            }
            throw shownError(err instanceof Error ? err.message : "The round could not be played");
          }
        },
        onRoundComplete: (result) => {
          if (result.totalWin > 0) sound.playWinChime();
          showBalance();
        },
        onError: showBalance,
      });
      if (cancelled) return;
      gameRef.current = game;
      setReady(true);
    };

    init().catch((err) => {
      if (cancelled) return;
      console.error("Ultimate Keno: failed to initialize", err);
      setInitError("Failed to load the game. Please check your connection and try again.");
    });

    return () => {
      cancelled = true;
      sound.stopBackgroundMusic();
      gameRef.current = null;
      playingRef.current = false;
      setReady(false);
      destroy();
    };
  }, [initRetryKey, setBalance]);

  // the balance changed outside a round (a deposit, a jackpot, the real one read as the game opened)
  useEffect(() => {
    if (ready && !playingRef.current) gameRef.current?.setBalance(toCents(balance));
  }, [balance, ready]);

  // the screen turned or resized: the button moved, so the menu closes
  useEffect(() => {
    const close = () => setMenuAt(null);
    window.addEventListener("resize", close);
    return () => window.removeEventListener("resize", close);
  }, []);

  const retryInit = useCallback(() => {
    setInitError(null);
    setInitRetryKey((k) => k + 1);
  }, []);

  const finishLoading = useCallback(() => {
    setShowLoadingScreen(false);
    sound.startStreamingMusic(BG_MUSIC_URL);
  }, []);

  return (
    <>
      <div className="relative w-screen select-none overflow-hidden" style={{ height: "100dvh", background: "#0f0f2b" }}>
        <div ref={hostRef} className="absolute inset-0" />
        {menuAt && (
          <GameMenu
            theme={ULTIMATE_KENO_MENU_THEME}
            muted={false}
            onToggleSound={() => {}}
            onInfo={() => gameRef.current?.openInfo()}
            onClose={() => setMenuAt(null)}
            // just above the menu button
            style={{ left: menuAt.x, bottom: `calc(100% - ${menuAt.y - 8}px)` }}
            scale={0.65}
          />
        )}
      </div>

      {showLoadingScreen && (
        <LoadingScreen title={ultimateKenoMeta.name} ready={ready} error={initError} onRetry={retryInit} onDone={finishLoading} />
      )}
    </>
  );
}
