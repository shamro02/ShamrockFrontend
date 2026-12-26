import { Suspense, useEffect, useLayoutEffect, useRef } from "react";
import { GameLoadingFallback } from "../games/shared/LoadingScreen";
import { useParams, Navigate } from "react-router-dom";
import { gameIdFromUrlSlug, gamePath, getGameBySlug } from "../games/registry";
import { preloadReelSpinSound, preloadWinHorn, resumeAudio } from "../games/shared/sound/soundEngine";
import { ensureHold } from "../games/shared/houseHold";
import { SERVER_PLAY_GAMES, useServerPlay } from "../games/shared/serverPlay";
import { PlayNotice } from "../games/shared/PlayNotice";
import { useAuth } from "../context/AuthContext";
import { GraphicsRecovery } from "../games/shared/GraphicsRecovery";
import { ConnectionIssueCard } from "../components/ConnectionIssueCard";

export function GamePage() {
  const { slug: urlSlug } = useParams();
  // The address may be an alias of the game's id (see registry.ts's gamePath).
  const slug = urlSlug ? gameIdFromUrlSlug(urlSlug) : undefined;
  const game = slug ? getGameBySlug(slug) : undefined;
  const pageRef = useRef<HTMLDivElement>(null);
  const { user, setBalance } = useAuth();
  const signedIn = !!user;
  // a game whose results the server decides: what was left open is settled as it opens
  const playNotice = useServerPlay(slug && signedIn && SERVER_PLAY_GAMES.has(slug) ? slug : null, setBalance);
  const portrait = game?.portrait === true;

  /* A game played upright: index.css then leaves this page (and popups over it) unrotated on a phone. */
  useLayoutEffect(() => {
    if (!portrait) return;
    document.documentElement.classList.add("portrait-game");
    return () => document.documentElement.classList.remove("portrait-game");
  }, [portrait]);

  /**
   * The game's Game Hold data (shared/houseHold.ts) is fetched as soon as the game opens, while it
   * loads — the first spin used to wait for it (a server round trip plus several database reads),
   * which is what made a game's first spin slow, most of all on the live server. Later spins
   * refresh it in the background. (The game's address is its server id; Tiger Strike has none.)
   */
  useEffect(() => {
    if (!slug || !signedIn || slug === "tiger-strike") return;
    if (!SERVER_PLAY_GAMES.has(slug)) void ensureHold(slug).catch(() => {});
  }, [slug, signedIn]);

  /**
   * Try to unlock audio right away, on the same tick as mount — the tap/click that
   * navigated onto this page is still "sticky" user activation for this document (no full
   * page reload happened, just client-side routing), so this alone is often enough for the
   * background music to actually start playing the instant the loading screen finishes,
   * with no further tap needed. As a fallback for browsers that don't honor that, also
   * unlock on the very first interaction anywhere on the page (not tied to any specific
   * button) — no browser lets audio play with truly zero interaction ever, that's an
   * OS-level restriction no site can bypass, so this is the most permissive path there is.
   *
   * Wrapped in try/catch: resumeAudio() constructs a Web Audio AudioContext, and this call
   * happens at mount (an effect), not inside a click handler — an uncaught exception here is
   * a render-lifecycle error, which (with no error boundary anywhere in this app) would unmount
   * the whole page. Audio failing to unlock should never be able to take the rest of the game
   * down with it.
   */
  useEffect(() => {
    const unlock = () => {
      try {
        resumeAudio();
      } catch {
        /* no audio this session — the game itself is still fully playable */
      }
    };
    unlock();
    // the reels' sound and the free spins / bonus horn (winHorn.mp3), ready before the first spin
    try {
      preloadReelSpinSound();
      preloadWinHorn();
    } catch {
      /* no audio this session */
    }
    document.addEventListener("pointerdown", unlock, { once: true });
    document.addEventListener("keydown", unlock, { once: true });
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, [slug]);

  /* No fullscreen request on purpose: entering fullscreen makes Chrome on Android show its
   * "to exit full screen, drag from the top…" banner on every game open, which players found
   * too intrusive. Landscape presentation on phones/tablets doesn't depend on fullscreen — it's
   * the pure-CSS rotation on ".force-landscape-wrapper" (index.css) + useFitScale. */

  if (!game || !game.component) {
    return <Navigate to="/" replace />;
  }
  // An old address (e.g. /games/president-45) moves to the game's current one.
  if (urlSlug && gamePath(game.slug) !== `/games/${urlSlug}`) {
    return <Navigate to={gamePath(game.slug)} replace />;
  }

  const GameComponent = game.component;

  return (
    <div
      ref={pageRef}
      className="force-landscape-wrapper flex min-h-screen w-full items-center justify-center overflow-hidden bg-black"
      // upright phones: the visible height, so the browser's bars never cover the controls
      style={portrait ? { minHeight: "100dvh" } : undefined}
    >
      <Suspense fallback={<GameLoadingFallback title={game.name} />}>
        <GameComponent />
      </Suspense>
      {/* the phone dropping the game's WebGL context: "Restoring graphics…", then a reload offer */}
      <GraphicsRecovery />
      {/* a bad connection or graphics that couldn't load: "Internet connection issue / Please reload",
          turned with the game on a phone held sideways */}
      <ConnectionIssueCard placement="game" />
      <PlayNotice text={playNotice} />
    </div>
  );
}
