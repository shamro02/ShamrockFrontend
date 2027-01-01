import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { reportConnectionIssue } from "../../api/connectionWatch";
import { gameIdFromUrlSlug } from "../registry";
import { LOADING_PREVIEWS } from "./loadingPreviews";

const TIPS = [
  "💰 Counting your jackpot...",
  "🎰 Warming up the reels...",
  "🌈 Chasing the pot of gold...",
  "🎩 Rolling out the VIP treatment...",
  "🃏 Shuffling a fresh deck...",
];

interface LoadingScreenProps {
  title: string;
  /** Whether the game is actually ready to play — the fake progress bar won't
   * dismiss the screen before this is true, so the canvas is never revealed early. */
  ready: boolean;
  onDone: () => void;
  /** Set when game initialization (WebGL context creation, asset loading) failed — shows a
   * retry affordance instead of sitting on the progress bar forever. Previously any such
   * failure was a silent, permanent hang: `ready` would just never become true and nothing
   * told the player (or us) anything had gone wrong — this is what showed up as games
   * "stuck on loading" with zero error on screen. */
  error?: string | null;
  onRetry?: () => void;
}

export function LoadingScreen({ title, ready, onDone, error, onRetry }: LoadingScreenProps) {
  const [progress, setProgress] = useState(0);
  const [tipIndex, setTipIndex] = useState(0);
  const readyRef = useRef(ready);
  readyRef.current = ready;

  useEffect(() => {
    // Hold the fake progress bar in place while an error is showing — it also naturally
    // restarts from 0% once `error` clears on retry (this effect re-runs), which doubles as
    // a visible "trying again" cue with no extra state needed.
    if (error) return;

    const start = Date.now();
    const duration = 2200;
    let doneCalled = false;
    let waitId = 0;

    function finishWhenReady() {
      if (doneCalled) return;
      if (readyRef.current) {
        doneCalled = true;
        window.setTimeout(onDone, 250);
      } else {
        waitId = window.setTimeout(finishWhenReady, 100);
      }
    }

    const id = window.setInterval(() => {
      const pct = Math.min(100, Math.round(((Date.now() - start) / duration) * 100));
      setProgress(pct);
      if (pct >= 100) {
        window.clearInterval(id);
        finishWhenReady();
      }
    }, 60);

    return () => {
      window.clearInterval(id);
      window.clearTimeout(waitId);
    };
  }, [onDone, error]);

  // The game's graphics couldn't load: the "Internet connection issue / Please reload" card
  // (api/connectionWatch.ts) goes over this screen — every game reports its load failure here.
  useEffect(() => {
    if (error) reportConnectionIssue(`${title} couldn't load: ${error}`);
  }, [error, title]);

  useEffect(() => {
    const id = window.setInterval(() => setTipIndex((i) => (i + 1) % TIPS.length), 900);
    return () => window.clearInterval(id);
  }, []);

  return <LoadingView title={title} progress={progress} tip={TIPS[tipIndex]} error={error} onRetry={onRetry} />;
}

/** The picture of the loading screen. The home page fetches it ahead of time, once it has finished
 * loading itself (Home2Page), so a game opened from there shows it at once. */
export const LOADING_IMAGE = "/images/loadingPage.webp";

/** A game's own loading picture, shown while that game opens (game id -> picture). Every other
 * game, and every screen on the way out of a game, keeps LOADING_IMAGE. */
export const GAME_LOADING_IMAGES: Record<string, string> = {
  "shamrock-spin": "/symbols/shamrockSpin/loadingImage.webp",
  "crystal-clover": "/symbols/crystalClover/loadingImage.webp",
  "super-keno-balls": "/symbols/superKenoBall/loadingImage.webp",
  "5x-rewind": "/symbols/5xRewind/loadingImage.webp",
  "cash-machine": "/symbols/moneyMachine/loadingImage.webp",
  "vegas-hits": "/symbols/vegasHit/loadingImage.webp",
  "gems-deluxe": "/symbols/gemsDeluxe/loadingImage.webp",
  "zeus-vs-hades": "/symbols/zeusVsHades/loadingImage.webp",
  "fruity-777": "/symbols/fruity777/loadingImage.webp",
  "fortune-luck": "/symbols/fortuneLuck/loadingImage.webp",
  "top-dollar": "/symbols/dollarGame/loadingImage.webp",
  "gold-bar-7s": "/symbols/luckGoldBrick/loadingImage.webp",
  "buffalo-777": "/symbols/buffalo777/loadingImage.webp",
  "pancncks-gold": "/symbols/pancnckGold/loadingImage.webp",
  "supernova-keno": "/symbols/superNovaKeno/loadingImage.webp",
  "life-of-luxury": "/symbols/lifeOfLuxury/loadingImage.webp",
  "president-45": "/symbols/president47/loadingImage.webp",
  "hexa-keno": "/symbols/hexaKeno/loadingImage.webp",
  "rubber-duck": "/symbols/rubberDuck/loadingImage.webp",
  "mega-10x-pay": "/symbols/mega10x/loadingImage.webp",
  "sizzling-7s": "/symbols/sizzling7s/loadingImage.webp",
  "crazy-7": "/symbols/crazy7/loadingImage.webp",
  "crazy-777": "/symbols/carzy777/loadingImage.webp",
  "the-finer-thing": "/symbols/theFinerThing/loadingImage.webp",
  "gem-temple": "/symbols/gemTemple/loadingImage.webp",
  "golden-dragon": "/symbols/goldenDragon/loadingImage.webp",
  "hot-7": "/symbols/hot7/loadingImage.webp",
  "milky-moolah": "/symbols/milkyMoolah/loadingImage.webp",
  "luck-shamrock": "/symbols/luckShamrock/loadingImage.webp",
  "lucky-777": "/symbols/lucky777/loadingImage.webp",
  "ultimate-keno": "/symbols/ultimateKeno/loadingImage.webp",
  "tiger-strike": "/symbols/tigerStrike/loadingImage.webp",
};

/** The picture for the page being opened: the game's own one on its /games/... address, else LOADING_IMAGE. */
function useLoadingImage(): string {
  const { pathname } = useLocation();
  const match = pathname.match(/^\/games\/([^/?#]+)/);
  const gameId = match ? gameIdFromUrlSlug(match[1]) : null;
  return (gameId && GAME_LOADING_IMAGES[gameId]) || LOADING_IMAGE;
}

/** Pictures already downloaded this visit — shown at once, with no fade from the blurred preview. */
const loadedImages = new Set<string>();
const startedImages = new Set<string>();

/** Starts downloading a game's loading picture ahead of time (the lobby calls it the moment a finger
 * or mouse touches the game's card), so it is usually there by the time the loading screen opens. */
export function preloadGameLoadingImage(gameId: string) {
  const src = GAME_LOADING_IMAGES[gameId];
  if (!src || startedImages.has(src)) return;
  startedImages.add(src);
  const img = new Image();
  img.fetchPriority = "high";
  img.onload = () => loadedImages.add(src);
  img.src = src;
}

/** The loading picture: its tiny blurred preview (loadingPreviews.ts, part of the page itself) shows
 * the instant the screen opens, and the full picture fades in over it once downloaded. */
function LoadingPicture({ src }: { src: string }) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(() => (loadedImages.has(src) ? src : null));
  const loaded = loadedSrc === src || loadedImages.has(src);
  const preview = LOADING_PREVIEWS[src];
  const markLoaded = () => {
    loadedImages.add(src);
    setLoadedSrc(src);
  };
  const style = { objectPosition: "center 30%" } as const;
  return (
    <>
      {preview && (
        <img
          src={preview}
          alt=""
          aria-hidden
          className="absolute inset-0 h-full w-full scale-110 object-cover blur-xl"
          style={style}
        />
      )}
      <img
        key={src}
        src={src}
        alt=""
        loading="eager"
        // React 18 only passes the browser's own lowercase spelling through without a warning
        {...{ fetchpriority: "high" }}
        // already in the browser (e.g. downloaded from the lobby): shown at once, no fade
        ref={(el) => {
          if (el && el.complete && el.naturalWidth > 0 && !loaded) markLoaded();
        }}
        onLoad={markLoaded}
        className={`absolute inset-0 h-full w-full object-cover ${
          preview ? `transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}` : ""
        }`}
        style={style}
      />
    </>
  );
}

/** The loading screen's look (your loadingPage.webp + title, tip and bar) — shared by the game's own
 * LoadingScreen and GameLoadingFallback, so the two hand over with no visible change. */
function LoadingView({
  title,
  progress,
  tip,
  error,
  onRetry,
}: {
  title: string;
  progress: number;
  tip: string;
  error?: string | null;
  onRetry?: () => void;
}) {
  const image = useLoadingImage();
  return (
    <div className="loading-screen-root fixed inset-0 z-50 flex flex-col items-center justify-end overflow-hidden bg-slate-950">
      <LoadingPicture src={image} />
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/30 to-slate-950/10" />

      <div className="relative z-10 mb-14 flex w-full max-w-md flex-col items-center gap-3 px-6 text-center">
        <h1 className="text-2xl font-extrabold text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
          Loading {title}
        </h1>

        {error ? (
          <>
            <p className="text-sm font-semibold text-rose-300 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]">{error}</p>
            <button
              onClick={onRetry}
              className="mt-1 rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-orange-500 px-6 py-2 text-sm font-bold text-slate-950 shadow-lg active:scale-95"
            >
              Retry
            </button>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold text-amber-300 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]">
              {tip}
            </p>

            <div className="mt-1 w-full">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/50 ring-1 ring-amber-400/30">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-orange-500 transition-[width] duration-150 ease-linear"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="mt-2 text-center text-xs font-bold tracking-wider text-amber-200">{progress}%</div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Shown before a game's own LoadingScreen can be (its code still downloading, the login or
 * access check still running) — the same loading image, never a black "Loading..." page. The
 * bar waits at 0%, where the game's LoadingScreen then starts. */
export function GameLoadingFallback({ title = "game" }: { title?: string }) {
  const [tipIndex, setTipIndex] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTipIndex((i) => (i + 1) % TIPS.length), 900);
    return () => window.clearInterval(id);
  }, []);
  return <LoadingView title={title} progress={0} tip={TIPS[tipIndex]} />;
}
