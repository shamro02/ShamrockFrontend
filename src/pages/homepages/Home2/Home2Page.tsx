import { type CSSProperties, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  // LuGift,
  LuLock,
  // LuShoppingCart, — BUY button hidden for now
  // LuBanknote, — REDEEM button hidden for now
} from "react-icons/lu";
import { useHomeAuthActions } from "../shared/useHomeAuthActions";
import { ClickGlow } from "../shared/ClickGlow";
import { SplashScreen } from "../shared/SplashScreen";
import { LOADING_IMAGE, preloadGameLoadingImage } from "../../../games/shared/LoadingScreen";
import { tryDesktopFullscreen } from "../../../components/DesktopFullscreen";
import { IS_NATIVE, USES_ROTATE_SCREEN } from "../../../platform";
import { HOME_IMAGES } from "../shared/images";
import { useHomeBackground } from "../../../api/homeBackgroundApi";
import { GAME_TAGS, gamePath } from "../../../games/registry";
import { useVisibleLobbyGames, type LobbyGameState } from "../../../api/lobbyApi";
import { useFavoriteGames } from "../../../api/favoritesApi";
import { GAME_THUMBNAILS as THUMBNAILS, HOME_CARD_ANIMATIONS, HOME_CARD_IMAGES, HOME_CARD_IMAGE_FIT } from "../../../games/thumbnails";
import { PixiCardArt, preloadCardArt } from "./PixiCardArt";
import { HEADER_PILL_SIZE /* , LevelBadge — hidden for now (see the header) */ } from "./LevelBadge";
import { SoundSettingsPopup } from "../../../games/shared/SoundSettings";
import { useGameMusic } from "../../../games/shared/sound/useGameMusic";
import { resumeAudio } from "../../../games/shared/sound/soundEngine";

/** The lobby's background music: a calm casino-lounge track, looped for as long as the home page is
 * open (streamed — it never holds up the page). Swap the file here to change it. Browsers only allow
 * sound after the visitor's first tap / key press, so it starts then. The gear icon's sound settings
 * (Music / All Sound) control it, the same as in the games. */
const HOME_MUSIC_URL = "/Sound/casino-vip-music-edm-casino-lounge-96-bitrate.mp3";
import { useAnnouncements } from "../../../api/announcementsApi";
import { AnnouncementsModal } from "../../../components/AnnouncementsModal";
import { RulesTab, SweepstakesRulesModal, rulesAgreementLeft } from "../../../components/SweepstakesRulesModal";
import { LeaderboardModal } from "../../../components/LeaderboardModal";
import { SlotFrame } from "../../../components/SlotFrame";
import { LoginModal } from "../../../components/LoginModal";
import { GooeySpinner } from "../../../components/GooeySpinner";
import { usePresence } from "../shared/usePresence";
import { useAuth } from "../../../context/AuthContext";
import { usePlayerBalanceStream } from "../../../api/balanceStream";
import { useLoginModal } from "../../../context/LoginModalContext";
import { DailyBonusModal } from "../../../components/dailyBonus/DailyBonusModal";
import { PlayerProfileModal } from "../../../components/PlayerProfileModal";
// import { WithdrawModal } from "../../../components/WithdrawModal"; — REDEEM popup hidden for now
import { BonusClockIcon } from "../../../components/dailyBonus/BonusClockIcon";
import { formatBonusCountdown, useDailyBonusTimer } from "../../../components/dailyBonus/useDailyBonusTimer";

/* /home2 — "Featured Games" casino lobby: neon header (balance, BUY/DEAL, icon tiles), a
 * single scrolling row of slot-machine game cards (all switched-on games; components/SlotFrame —
 * tap to play), and a footer nav panel. Sizing is mobile-first compact (phones + tablets,
 * including the CSS-rotated portrait view, which still reports the narrow portrait width) with
 * the full desktop sizes from the `xl:` breakpoint up. */

/** Neon card frames, cycled across the row (green, teal, orange, blue, pink). */
const CARD_NEON = [
  "border-emerald-400 shadow-[0_0_18px_rgba(52,211,153,0.55)]",
  "border-teal-300 shadow-[0_0_18px_rgba(94,234,212,0.5)]",
  "border-orange-400 shadow-[0_0_18px_rgba(251,146,60,0.55)]",
  "border-sky-400 shadow-[0_0_18px_rgba(56,189,248,0.55)]",
  "border-fuchsia-400 shadow-[0_0_18px_rgba(232,121,249,0.55)]",
];

/** The games the admin has switched on (same live list as the "/" lobby). Playable ones link to
 * /games/<slug> — ProtectedRoute opens the login popup for signed-out players; "coming soon" ones have no
 * game yet and render as locked cards. */
function toHomeGames(lobbyGames: LobbyGameState[]) {
  return lobbyGames.map(({ game: g, tag }, i) => ({
    slug: g.slug,
    title: g.name,
    category: g.category,
    tag,
    // the animated SVG card art where a game has one, else its regular thumbnail
    image: (HOME_CARD_IMAGES[g.slug] ?? THUMBNAILS[g.slug] ?? g.thumbnailUrl) as string | undefined,
    icon: g.icon,
    gradient: g.thumbnailGradient,
    comingSoon: g.status === "coming-soon",
    neon: CARD_NEON[i % CARD_NEON.length],
  }));
}
type HomeGame = ReturnType<typeof toHomeGames>[number];


const LOGO_URL = "/logo/logo2.webp";

/* The header's bottom border: one continuous glowing cyan line, straight across, dipping in a smooth U
 * around the part of the logo that hangs below the header. Drawn in the logo picture's own coordinates
 * (437 × 208 — the logo box has exactly that shape), so it scales with the logo. y 145 = the header's
 * bottom edge (about 70% down the logo). The dip follows the logo's sloping sides closely and runs flat
 * under the "Spin" plaque (whose bottom is at y 203), a few units clear of the logo's outline; the
 * straight parts run far out to each side (the page's own box clips them at the screen edges). */
// (closer to the logo's sides: it leaves the straight line just outside where the logo crosses it,
// x 66 / 362, and keeps about 7–12 units from the logo's measured outline all the way round)
const CONTOUR_DIP =
  "M40,145 C70,145 78,183 112,187 C140,190 146,210 172,210 H265 C290,210 300,196 325,190 C352,184 360,145 392,145";
const CONTOUR_LINE = `M-4000,145 H40 ${CONTOUR_DIP.slice("M40,145 ".length)} H4437`;

/** The logo's box in the header (the header backdrop is drawn in the same box): centred, 6px clear of
 * the header's top edge (the visible logo, picture rows 3–203, starts 6px down) and the header's bottom
 * edge at picture row 145: height = (header − 6px) × 208/142, top = 6px − 3 rows of that height. */
const LOGO_BOX =
  "absolute left-1/2 top-[calc(6px_-_(100%_-_6px)*0.021127)] h-[calc((100%_-_6px)*1.464789)] -translate-x-1/2 [aspect-ratio:437/208]";

/** the header + the dip under the logo: everything above the cyan line */
// (the same dip as CONTOUR_DIP, run right to left)
const HEADER_SHAPE =
  "M-4000,-600 H4437 V145 H392 C360,145 352,184 325,190 C300,196 290,210 265,210 H172 C146,210 140,190 112,187 C78,183 70,145 40,145 H-4000 Z";

/** The header's whole background as ONE shape (the full header plus the dip under the logo) with ONE
 * see-through fill: the colour runs on without a seam from the header into the dip, and the page's
 * background picture shows through both. Sits behind the header's buttons (z -1 inside the header).
 * The shape reaches far up and out; the page's own box clips it at the screen edges. */
function HeaderBackdrop() {
  return (
    <div aria-hidden className={`pointer-events-none -z-10 ${LOGO_BOX}`}>
      <svg viewBox="0 0 437 208" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        <defs>
          {/* midnight navy, a little lighter toward the bottom, see-through */}
          <linearGradient id="hdr-bg-base" x1="0" y1="-10" x2="0" y2="210" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#020617" stopOpacity="0.8" />
            <stop offset=".55" stopColor="#030b24" stopOpacity="0.72" />
            <stop offset="1" stopColor="#061a4a" stopOpacity="0.66" />
          </linearGradient>
          {/* the light sapphire glow behind the logo, reaching into the dip in the same colour */}
          <radialGradient id="hdr-bg-glow" cx="218.5" cy="115" r="300" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#0a2a66" stopOpacity="0.7" />
            <stop offset=".55" stopColor="#08245c" stopOpacity="0.3" />
            <stop offset="1" stopColor="#08245c" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path d={HEADER_SHAPE} fill="url(#hdr-bg-base)" />
        <path d={HEADER_SHAPE} fill="url(#hdr-bg-glow)" />
      </svg>
    </div>
  );
}

/** The cyan line itself (in the logo's box, over the backdrop). */
function HeaderContour() {
  return (
    <svg
      viewBox="0 0 437 208"
      preserveAspectRatio="none"
      aria-hidden
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
    >
      <defs>
        <filter id="hdr-line-glow" filterUnits="userSpaceOnUse" x="-4100" y="80" width="8700" height="200">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        {/* everything below the line (outside the header): the glow shows only there, never inside */}
        <clipPath id="hdr-glow-outside" clipPathUnits="userSpaceOnUse">
          <path d={`${CONTOUR_LINE} V600 H-4000 Z`} />
        </clipPath>
      </defs>
      {/* the same border as the footer's top (index.css .lobby-footer): a soft blue glow — on the
          line's outer side only — and a 1px blue line, rgb(59 130 246) at 55% */}
      <g clipPath="url(#hdr-glow-outside)">
        <path
          d={CONTOUR_LINE}
          fill="none"
          stroke="rgb(30 120 255)"
          strokeOpacity={0.3}
          strokeWidth={6}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          filter="url(#hdr-line-glow)"
        />
      </g>
      <path
        d={CONTOUR_LINE}
        fill="none"
        stroke="rgb(59 130 246)"
        strokeOpacity={0.55}
        strokeWidth={1}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

const HEADER_ICONS = [
  { src: HOME_IMAGES.bonusReward, alt: "Reward", dot: true, dailyBonus: true },
  // hidden for now — uncomment to bring the "Cash prize" (BONUS) icon back
  // { src: HOME_IMAGES.cashPrize, alt: "Cash prize" },
  // opens the same sound settings popup the games use (works signed out too)
  { src: HOME_IMAGES.settings, alt: "Settings", soundSettings: true },
  // hidden for now — uncomment to bring the Leaderboard (trophy) icon back
  // top 10 players of the player's own vendor (biggest single win)
  // { src: HOME_IMAGES.trophy, alt: "Trophy", leaderboard: true },
  // the player's own vendor's announcements; red badge only while some are unread
  { src: HOME_IMAGES.notification, alt: "Announcements", dot: true, announcements: true },
];

/** Which games the card row shows — picked in the footer. */
type GameTab = "favorites" | "all" | "reels" | "fish" | "other";

/** Footer items. Those with a `tab` choose which games show (the selected one is highlighted);
 * Share and Daily Bonus are actions, not tabs. */
const FOOTER_ITEMS: { label: string; icon: string; tab?: GameTab; gold?: boolean; dailyBonus?: boolean }[] = [
  { label: "Favorites", icon: HOME_IMAGES.fav, tab: "favorites" },
  { label: "All Games", icon: HOME_IMAGES.all, tab: "all" },
  { label: "Reels", icon: HOME_IMAGES.reels, tab: "reels" },
  { label: "Share", icon: HOME_IMAGES.share },
  { label: "Fish", icon: HOME_IMAGES.fish, tab: "fish" },
  { label: "Other", icon: HOME_IMAGES.others, tab: "other" },
  { label: "Daily Bonus", icon: HOME_IMAGES.dailyBonus, gold: true, dailyBonus: true },
];

/** The games a footer tab shows: Reels = slot games, Fish = fishing games, Other = the rest (keno…). */
function gamesForTab(games: HomeGame[], tab: GameTab, favorites: string[]): HomeGame[] {
  switch (tab) {
    case "favorites":
      return games.filter((g) => favorites.includes(g.slug));
    case "reels":
      return games.filter((g) => g.category === "slots");
    case "fish":
      return games.filter((g) => g.category === "fishing");
    case "other":
      return games.filter((g) => g.category !== "slots" && g.category !== "fishing");
    default:
      return games;
  }
}

/** Each card's slot in the row. `cq*` units = the row's inner box (GamesCarousel's scroller is the
 * size container, its side padding outside them). Neighbouring cards are 10% of a card's width apart
 * (5% each side, inside the slot).
 * - Phones / tablets: the card fills the row's full height and the slot follows its width.
 * - Laptops / desktops (lg+): 4.5 slots fill the row from its first card to the screen edge (its
 *   right padding included: 40px at lg, 64px at xl), so the first view shows 4 cards and half of
 *   the 5th, hinting the row scrolls. To show more / fewer, change 4.5. (slot / 22 = 5% of a card.) */
const CARD_SLOT =
  "flex h-full w-[min(calc(100cqh*150/227*1.1),100cqw)] shrink-0 snap-start items-center justify-center px-[calc(100cqh*150/227*0.05)] " +
  "lg:w-[calc((100cqw+40px)/4.5)] lg:px-[calc((100cqw+40px)/4.5/22)] xl:w-[calc((100cqw+64px)/4.5)] xl:px-[calc((100cqw+64px)/4.5/22)]";

/** Card box: as big as its slot allows — the slot's width, or the row's height (keeping the slot
 * frame's 76:149 shape), whichever is smaller — capped at 380px wide. */
// (the height limit uses the same 76:149 shape, so a card is never taller than the row — 82 here
// made cards ~8% too tall on screens where the height limits them, cutting their top and bottom)
// (capped at 380px wide — the frame is drawn in vectors, so it stays sharp above its 304px design size)
// (old: "relative aspect-[76/149] w-[min(100%,calc(100cqh*76/149),380px)] min-w-0" — with the jackpot sign)
// Now the frame is the gold tube alone (SlotFrame showJackpot={false}): a 150:227 shape, no width cap.
const CARD_BOX = "relative aspect-[150/227] w-[min(100%,calc(100cqh*150/227))] min-w-0";

/** Richer thumbnails: a touch brighter, more contrast and colour (works on pictures and the Pixi canvas). */
const ART_TONE = "h-full w-full [filter:brightness(1.06)_contrast(1.1)_saturate(1.2)]";

/** The soft golden glow around a card's gold frame. It sits behind the frame, follows its rounded
 * corners (the tube's outer edge fills the card box: corners ≈ 30 / 26 of its 300 × 454) and brightens
 * on hover. A box-shadow on its own layer: drawn once, unlike a filter over the animated art. */
function CardGlow({ hover = true, pulse = false }: { hover?: boolean; pulse?: boolean }) {
  return (
    <span
      aria-hidden
      // pulse: the game the player just came back from — two soft golden pulses (index.css .card-recent-pulse)
      className={`pointer-events-none absolute inset-[1px] shadow-[0_0_10px_rgba(255,215,0,0.2),0_0_1px_rgba(255,240,163,0.6)] transition-shadow duration-300 ${pulse ? "card-recent-pulse" : ""} ${
        hover
          ? "[@media(hover:hover)_and_(pointer:fine)]:group-hover:shadow-[0_6px_26px_rgba(255,215,0,0.55),0_0_6px_rgba(255,240,163,0.75)]"
          : ""
      }`}
      style={{ borderRadius: "10% 10% 8.7% 8.7% / 6.6% 6.6% 5.7% 5.7%" }}
    />
  );
}

/** Each card's decorative jackpot counter starts at its own amount (stable per game).
 * Not used while the cards' jackpot sign is hidden (see GameCard) — uncomment with it. */
// function jackpotStart(slug: string): number {
//   let h = 0;
//   for (let i = 0; i < slug.length; i++) h = (h * 31 + slug.charCodeAt(i)) >>> 0;
//   return 20000 + (h % 60000) + (h % 10) / 10;
// }

/* ------------------------------------------------------------------ */
/*  Game card                                                          */
/* ------------------------------------------------------------------ */

/** A game in the slot-machine frame (components/SlotFrame): jackpot sign + gold arch, the game's
 * picture in the window. No name / PLAY button — the whole card opens the game. */
function GameCard({
  game,
  favorite,
  order,
  holdAnimation,
  pauseAnimation,
  onToggleFavorite,
  onOpen,
  recent = false,
}: {
  /** the card is being opened (its game is about to start) */
  onOpen?: () => void;
  /** the game the player just came back from: its glow pulses once */
  recent?: boolean;
  game: HomeGame;
  /** its place in the row */
  order: number;
  favorite: boolean;
  /** still picture only, while the lobby is coming in */
  holdAnimation: boolean;
  /** the lobby is hidden behind the login screen / spinner */
  pauseAnimation: boolean;
  onToggleFavorite: () => void;
}) {
  const { user } = useAuth();
  const { openLogin } = useLoginModal();
  // a card with a frame sequence plays it with PixiJS (still picture until it runs)
  const animation = HOME_CARD_ANIMATIONS[game.slug];
  const art = animation && game.image ? (
    <PixiCardArt pack={animation.pack} order={order} frames={animation.frames} fps={animation.fps} fallbackSrc={game.image} alt={game.title} hold={holdAnimation} paused={pauseAnimation} />
  ) : game.image ? (
    <img
      src={game.image}
      alt={game.title}
      draggable={false}
      // the animated card art is heavy (some files are several MB): cards off to the side of the
      // row load only as they scroll into view, and decoding never holds up the page
      loading="lazy"
      decoding="async"
      // a differently shaped picture is shown whole, with matching colour beside it (HOME_CARD_IMAGE_FIT)
      className={`h-full w-full ${HOME_CARD_IMAGE_FIT[game.slug] ? "object-contain" : "object-cover"}`}
      style={HOME_CARD_IMAGE_FIT[game.slug] ? { background: HOME_CARD_IMAGE_FIT[game.slug].background } : undefined}
    />
  ) : (
    <span
      className={`flex h-full w-full items-center justify-center bg-gradient-to-br text-6xl drop-shadow-lg ${
        game.gradient ?? "from-slate-800 to-slate-900"
      }`}
    >
      {game.icon}
    </span>
  );

  const tagStyle = GAME_TAGS.find((t) => t.id === game.tag);
  const badge = tagStyle && !game.comingSoon && (
    <span
      className={`absolute left-1/2 top-[22px] z-10 -translate-x-1/2 rounded-full px-3 py-1 font-title text-[18px] font-extrabold uppercase tracking-wider shadow-md ${tagStyle.className}`}
    >
      {tagStyle.label}
    </span>
  );

  if (game.comingSoon) {
    return (
      <div className={`${CARD_BOX} cursor-not-allowed opacity-90`} aria-label={`${game.title} — coming soon`}>
        <CardGlow hover={false} />
        <SlotFrame showJackpot={false} className="h-full w-full">
          <div className={ART_TONE}>{art}</div>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/55 text-white [container-type:inline-size]">
            <LuLock className="coming-soon-lock h-14 w-14 text-amber-300" />
            {/* white "COMING / SOON", sized to the card's width, with a light streak sweeping across it (index.css .coming-soon-shine) */}
            <span className="coming-soon-shine text-center font-title text-[clamp(18px,17cqw,46px)] font-black uppercase leading-[1.05] tracking-wider">
              Coming
              <br />
              Soon
            </span>
          </div>
        </SlotFrame>
      </div>
    );
  }

  return (
    // the wrapper carries the hover lift, so the card and its ♥ move together; the golden glow
    // around the frame (CardGlow) brightens with a mouse over it
    <div className={`${CARD_BOX} group transition-transform duration-200 hover:-translate-y-1`}>
      <CardGlow pulse={recent} />
      <Link
        to={gamePath(game.slug)}
        aria-label={`Play ${game.title}`}
        draggable={false}
        // the game's loading picture starts downloading the moment the card is touched or pointed at
        onPointerEnter={() => preloadGameLoadingImage(game.slug)}
        onPointerDown={() => preloadGameLoadingImage(game.slug)}
        onFocus={() => preloadGameLoadingImage(game.slug)}
        // signed out: the login popup right here (then the game opens), instead of leaving the lobby
        // (a drag never gets here — the carousel's click guard stops it first)
        onClick={(e) => {
          // remember where this card is, so coming back from the game lands here again
          onOpen?.();
          if (user) return;
          e.preventDefault();
          openLogin(gamePath(game.slug));
        }}
        className="block h-full w-full"
      >
        {/* jackpot sign above the card hidden for now — to bring it back, replace showJackpot={false}
            with start={jackpotStart(game.slug)} */}
        {/* <SlotFrame start={jackpotStart(game.slug)} className="h-full w-full"> */}
        <SlotFrame showJackpot={false} className="h-full w-full">
          <div className={`${ART_TONE} transition-transform duration-300 group-hover:scale-105`}>{art}</div>
          {badge}
        </SlotFrame>
      </Link>
      <FavoriteHeart title={game.title} favorite={favorite} onToggle={onToggleFavorite} />
    </div>
  );
}

/** Favourite ♥ — yellow (#FBC227) when the game is a favourite, empty outline otherwise.
 * Sits on the picture's top-right corner. The card box is the slot frame's visible area (304×596 of
 * its 360×640 stage, picture at x 35–325 / y 162+), so % positions land on the same spot at any size. */
function FavoriteHeart({ title, favorite, onToggle }: { title: string; favorite: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={favorite}
      aria-label={favorite ? `Remove ${title} from favourites` : `Add ${title} to favourites`}
      title={favorite ? "Remove from favourites" : "Add to favourites"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
      // no border — just a light, see-through black circle behind the heart
      className="absolute right-[5%] top-[2.9%] z-10 flex aspect-square w-[13.2%] items-center justify-center rounded-full bg-black/30 transition-transform hover:scale-110 active:scale-90"
    >
      <FaHeartIcon filled={favorite} />
    </button>
  );
}

function FaHeartIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-[58%] w-[58%] drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]" aria-hidden>
      <path
        d="M12 20.6s-7.6-4.6-9.4-9.3C1.4 8 3.3 4.6 6.7 4.4c2.1-.1 3.6 1 5.3 3 1.7-2 3.2-3.1 5.3-3 3.4.2 5.3 3.6 4.1 6.9-1.8 4.7-9.4 9.3-9.4 9.3z"
        fill={filled ? "#FBC227" : "none"}
        stroke={filled ? "#FBC227" : "#ffffff"}
        strokeWidth={2}
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Carousel                                                           */
/* ------------------------------------------------------------------ */

/** Where the row was left (this tab of the browser): the footer tab and the first card on screen —
 * opening a game and coming back (or reloading) shows the row just as it was. A card, not pixels:
 * it lands right whatever the screen size is now. */
const SAVED_ROW_KEY = "home2.row";
interface SavedRow {
  tab: GameTab;
  /** the first card on screen */
  slug: string | null;
  /** the game just opened from the row (set when a card is tapped): coming back, it's in the same
   * place on screen and its glow pulses once — then this is cleared */
  played?: string | null;
}
function readSavedRow(): SavedRow | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(SAVED_ROW_KEY) ?? "null") as SavedRow | null;
    return v && typeof v.tab === "string" ? v : null;
  } catch {
    return null;
  }
}
function saveRow(row: SavedRow): void {
  try {
    sessionStorage.setItem(SAVED_ROW_KEY, JSON.stringify(row));
  } catch {
    /* private mode etc.: just not remembered */
  }
}

/** The game cards in a single horizontally scrolling row. Touch: native swipe. Mouse: drag to
 * scroll (a drag never counts as a click on a card) and wheel / touchpad scrolling while the
 * pointer is over the row (see below). No previous / next buttons. */
function GamesCarousel({
  games,
  favorites,
  onToggleFavorite,
  entering,
  hidden,
  firstOnly,
  empty,
  tab,
}: {
  /** the footer tab it shows (where it was left is remembered per tab) */
  tab: GameTab;
  games: HomeGame[];
  favorites: string[];
  onToggleFavorite: (slug: string) => void;
  /** the lobby is coming in: the cards appear one after another (index.css .lobby-enter), as
   * still pictures until that's over */
  entering: boolean;
  /** the lobby has made way for the login screen / spinner: the animations wait, and carry on after */
  hidden: boolean;
  /** make only the first 6 cards (all the first view shows) for now; the rest join right after,
   * off-screen — making all of them at once would hold up the movement */
  firstOnly: boolean;
  /** shown instead of the row when there are no games to show (e.g. no favourites yet) */
  empty?: ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const drag = useRef({ active: false, startX: 0, startScrollLeft: 0, distance: 0 });

  /* Coming back: the row opens on the card it was left at. `pendingSlug` until it's been put there
   * (the row may not be laid out yet on the first try); the player touching the row first cancels it. */
  const [saved] = useState(() => {
    const row = readSavedRow();
    return row && row.tab === tab ? row : null;
  });
  const startSlug = saved?.slug ?? null;
  /** the game the player just came back from: its glow pulses once the lobby is in */
  const recentSlug = saved?.played ?? null;
  // shown once: forget it, so the next visit (or a reload) doesn't pulse again
  useEffect(() => {
    if (saved?.played) saveRow({ tab, slug: saved.slug });
  }, [saved, tab]);
  const startIndex = Math.max(startSlug ? games.findIndex((g) => g.slug === startSlug) : 0, 0);
  // (kept until the row is put there — the games may still be loading on the first render)
  const pendingSlug = useRef<string | null>(startSlug);
  const cardLeft = (el: HTMLDivElement, card: HTMLElement) =>
    // offsetLeft: unaffected by the cards' coming-in animation (a transform)
    card.offsetLeft - el.offsetLeft - (parseFloat(getComputedStyle(el).scrollPaddingLeft) || 0);
  useLayoutEffect(() => {
    let frame = 0;
    let tries = 0;
    const restore = () => {
      const el = scrollerRef.current;
      const slug = pendingSlug.current;
      if (!el || !slug) return;
      if (games.length === 0) return; // games not loaded yet: this runs again when they are
      const index = games.findIndex((g) => g.slug === slug);
      const card = index >= 0 ? (el.children[index] as HTMLElement | undefined) : undefined;
      if (index < 0) {
        pendingSlug.current = null;
        return;
      }
      if (!card || el.clientWidth === 0) {
        // not laid out yet: try again on the next frames (a second or so at most)
        if (++tries < 60) frame = requestAnimationFrame(restore);
        return;
      }
      el.scrollLeft = cardLeft(el, card); // instant: it should look as if it never moved
      pendingSlug.current = null;
    };
    restore();
    return () => cancelAnimationFrame(frame);
  }, [games, firstOnly]);
  const cancelRestore = () => {
    pendingSlug.current = null;
  };

  /** A card was tapped to open its game: remember the tab, the game, and where its card sits on
   * screen (1st, 2nd, 3rd… from the left), so coming back puts that game in the same place. Saved as
   * the card that should then be first on screen — the restore above does the rest. */
  const rememberPlayed = (index: number) => {
    const el = scrollerRef.current;
    const card = el?.children[index] as HTMLElement | undefined;
    const game = games[index];
    if (!el || !card || !game) return;
    const slotWidth = card.offsetWidth || 1;
    const place = Math.max(0, Math.round((cardLeft(el, card) - el.scrollLeft) / slotWidth));
    const first = games[Math.max(0, index - place)];
    saveRow({ tab, slug: first?.slug ?? null, played: game.slug });
  };

  // remember the first card on screen as the row scrolls (a moment after it stops)
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let timer: number | undefined;
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (pendingSlug.current) return; // still being put back: nothing new to remember
        let best = Infinity;
        let index = 0;
        Array.from(el.children).forEach((child, i) => {
          const d = Math.abs(cardLeft(el, child as HTMLElement) - el.scrollLeft);
          if (d < best) {
            best = d;
            index = i;
          }
        });
        saveRow({ tab, slug: games[index]?.slug ?? null });
      }, 150);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      window.clearTimeout(timer);
    };
  }, [games, tab]);

  /* Mouse wheel + touchpad two-finger scrolling, only while the pointer is over the row.
   * - Vertical wheel / two-finger up-down: turned into horizontal scrolling (down = forward).
   *   Safe to take over: this page is exactly one screen tall, so there's no page scroll to block.
   * - Two-finger left-right (mostly-horizontal deltas): left to the browser's native scrolling.
   * - Ctrl+wheel (browser zoom / touchpad pinch) is never touched.
   * Card snapping is paused while wheeling (it would fight a stream of tiny touchpad deltas);
   * ~150ms after the last wheel event the row glides to the nearest card, then snapping resumes. */
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    let idleTimer: number | undefined;
    let resumeTimer: number | undefined;

    const settleOnNearestCard = () => {
      const padLeft = parseFloat(getComputedStyle(el).scrollPaddingLeft) || 0;
      const rowLeft = el.getBoundingClientRect().left;
      let target = el.scrollLeft;
      let best = Infinity;
      for (const card of Array.from(el.children) as HTMLElement[]) {
        const snapLeft = card.getBoundingClientRect().left - rowLeft + el.scrollLeft - padLeft;
        if (Math.abs(snapLeft - el.scrollLeft) < best) {
          best = Math.abs(snapLeft - el.scrollLeft);
          target = snapLeft;
        }
      }
      el.scrollTo({ left: target, behavior: "smooth" });
      // The row now rests exactly on a snap point, so turning snapping back on can't jump it.
      resumeTimer = window.setTimeout(() => {
        el.style.scrollSnapType = "";
      }, 350);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return;
      pendingSlug.current = null;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // horizontal swipe: native scrolling
      e.preventDefault();
      // deltaMode: 0 = pixels (Chrome/Edge/Safari, touchpads), 1 = lines (Firefox mouse wheel), 2 = pages
      const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? el.clientWidth : 1;
      window.clearTimeout(idleTimer);
      window.clearTimeout(resumeTimer);
      el.style.scrollSnapType = "none";
      el.scrollLeft += e.deltaY * unit;
      idleTimer = window.setTimeout(settleOnNearestCard, 150);
    };

    // Non-passive so preventDefault() works (React's onWheel is passive and can't block it).
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.clearTimeout(idleTimer);
      window.clearTimeout(resumeTimer);
    };
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    cancelRestore();
    if (e.pointerType !== "mouse" || e.button !== 0 || !scrollerRef.current) return;
    drag.current = { active: true, startX: e.clientX, startScrollLeft: scrollerRef.current.scrollLeft, distance: 0 };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!drag.current.active || !el) return;
    const delta = e.clientX - drag.current.startX;
    drag.current.distance = Math.max(drag.current.distance, Math.abs(delta));
    if (drag.current.distance > 5) el.style.scrollSnapType = "none"; // snapping fights a live drag
    el.scrollLeft = drag.current.startScrollLeft - delta;
  };
  const endDrag = () => {
    if (!drag.current.active) return;
    drag.current.active = false;
    if (scrollerRef.current) scrollerRef.current.style.scrollSnapType = ""; // re-snap to the nearest card
  };
  // Swallow the click that ends a drag, so releasing over a card doesn't open the game.
  const onClickCapture = (e: React.MouseEvent) => {
    if (drag.current.distance > 5) {
      e.preventDefault();
      e.stopPropagation();
      drag.current.distance = 0;
    }
  };

  return (
    <div className="relative h-full w-full">
      <div
        ref={scrollerRef}
        data-cards-row
        onPointerDown={onPointerDown}
        onTouchStart={cancelRestore}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={onClickCapture}
        onDragStart={(e) => e.preventDefault()}
        // the size container the cards measure themselves against (4 / 5 across — see CARD_SLOT)
        className="homepages-scrollbar-hide flex h-full cursor-grab select-none [container-type:size] snap-x snap-mandatory flex-nowrap items-center overflow-x-auto scroll-px-10 px-10 py-[5cqh] active:cursor-grabbing xl:scroll-px-16 xl:px-16"
      >
        {/* coming back to a card further on: the cards up to the screen it opens on */}
        {(firstOnly ? games.slice(0, startIndex + 6) : games).map((g, i) => (
          // --i: its turn when the cards come in, counted from the first one on screen (those off to
          // the side come with the last visible one)
          <div key={g.slug} className={`lobby-card ${CARD_SLOT}`} style={{ "--i": Math.min(Math.max(i - startIndex, 0), 5) } as CSSProperties}>
            <GameCard
              game={g}
              order={i}
              holdAnimation={entering}
              pauseAnimation={hidden}
              favorite={favorites.includes(g.slug)}
              onToggleFavorite={() => onToggleFavorite(g.slug)}
              onOpen={() => rememberPlayed(i)}
              // the game just played: a short golden pulse once the cards have come in
              recent={g.slug === recentSlug && !entering}
            />
          </div>
        ))}
      </div>
      {games.length === 0 && empty && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center">{empty}</div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

/** Header avatar for signed-out visitors — a small slot machine (cabinet, three reels, lever). */
function SlotMachineIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="4" width="15" height="17" rx="2.5" />
      <rect x="5.5" y="8" width="10" height="6" rx="1" />
      <path d="M8.83 8v6M12.17 8v6" />
      <path d="M7 17.5h7" />
      <path d="M18 9.5h1.5a1 1 0 0 1 1 1V13" />
      <circle cx="20.5" cy="6.5" r="1.5" />
      <path d="M20.5 8v2" />
    </svg>
  );
}

/** Signed-in avatar: the profile picture if there is one (and it loads), else the first letter of
 * the player's Full Name (or username) in capitals. */
function UserAvatar({ name, src }: { name: string; src?: string | null }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) {
    return <img src={src} alt="" className="h-full w-full rounded-[inherit] object-cover" onError={() => setBroken(true)} />;
  }
  return <>{name.trim().charAt(0).toUpperCase() || "?"}</>;
}

/** How long the header balance takes to count up to a new value. */
const BALANCE_COUNT_MS = 1600;

/** The header balance: counts up (or down) to each new value instead of jumping, glowing while it
 * counts — e.g. after collecting the daily bonus. A "+$x" floats up from it when `gain` is set. */
function CountingBalance({ value, gain }: { value: number; gain: { amount: number; key: number } | null }) {
  // Shown for the first time because of a gain (the balance was hidden): start from the old total.
  const initial = gain && gain.amount > 0 ? value - gain.amount : value;
  const [shown, setShown] = useState(initial);
  const [counting, setCounting] = useState(false);
  const shownRef = useRef(initial);

  useEffect(() => {
    const from = shownRef.current;
    if (from === value) return;
    const start = performance.now();
    let raf = 0;
    setCounting(true);
    const tick = (now: number) => {
      const t = Math.min((now - start) / BALANCE_COUNT_MS, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      const current = from + (value - from) * eased;
      shownRef.current = current;
      setShown(current);
      if (t < 1) raf = requestAnimationFrame(tick);
      else {
        shownRef.current = value;
        setShown(value);
        setCounting(false);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return (
    <span className="relative inline-block">
      <span className={counting ? "db-balance-counting" : ""}>{shown.toFixed(2)}</span>
      {gain && gain.amount > 0 && (
        <span key={gain.key} className="db-balance-plus text-sm lg:text-lg xl:text-2xl">
          +${gain.amount.toFixed(2)}
        </span>
      )}
    </span>
  );
}

export function Home2Page() {
  const { user, requireAuth, goToDashboard, hasDashboard } = useHomeAuthActions();
  const { openLogin, closeLogin, homeLogin } = useLoginModal();
  /** a signed-in player's balance shows straight away; a tap hides it (*****), another shows it
   * again. Signed out it's masked and a tap goes to login. */
  const [showBalance, setShowBalance] = useState(true);
  const signedIn = !!user;
  useEffect(() => {
    // logging in shows it; logging out masks it
    setShowBalance(signedIn);
  }, [signedIn]);
  const { setBalance, logoutWithSpinner, loggingOut, loading: authLoading, authError, retryAuthCheck } = useAuth();
  // the header balance follows changes made outside a spin (Vendor add / redeem, withdrawals…) live
  usePlayerBalanceStream();
  // the sweepstakes rules: a player agrees before playing, and again every 7 days (per device);
  // "No, thanks" signs out. `rulesCheck` re-reads the saved agreement: after "I agree", and when it
  // runs out while the lobby is still open.
  const [rulesCheck, setRulesCheck] = useState(0);
  const rulesLeft = useMemo(
    () => (user && user.role === "user" ? rulesAgreementLeft(user.id) : -1),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user?.id, user?.role, rulesCheck]
  );
  const showRules = rulesLeft === 0;
  // the rules opened from the footer's rules button, just to read
  const [rulesViewOpen, setRulesViewOpen] = useState(false);
  useEffect(() => {
    if (rulesLeft <= 0) return;
    const t = window.setTimeout(() => setRulesCheck((n) => n + 1), rulesLeft + 1000);
    return () => window.clearTimeout(t);
  }, [rulesLeft]);
  // the profile popup (tap your picture in the header)
  const [profileOpen, setProfileOpen] = useState(false);
  // the gear icon's sound settings popup (shared with the games)
  const [soundOpen, setSoundOpen] = useState(false);
  // lobby music, looped; stops when a game opens (the game plays its own) and starts again back here
  useGameMusic(HOME_MUSIC_URL, true);
  // the background picture the Super Admin uploaded (dashboard → Overview), else the built-in one
  const backgroundUrl = useHomeBackground(HOME_IMAGES.backgroundBody);
  // useGameMusic unlocks sound on the first tap; a key press (desktop) does it too
  useEffect(() => {
    window.addEventListener("keydown", resumeAudio, { once: true });
    return () => window.removeEventListener("keydown", resumeAudio);
  }, []);
  // the megaphone: the player's own vendor's announcements (server-scoped), red badge while unread
  const {
    announcements,
    unreadCount: announcementsUnread,
    loaded: announcementsLoaded,
    refresh: refreshAnnouncements,
    markAllRead: markAnnouncementsRead,
    clearAll: clearAnnouncements,
  } = useAnnouncements(user?.id);
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  // the trophy: this vendor's top 10 biggest winners
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const closeLeaderboard = useCallback(() => setLeaderboardOpen(false), []);
  const openAnnouncements = useCallback(() => {
    setAnnouncementsOpen(true);
    // opening = reading them: the badge goes (saved on the server)
    void markAnnouncementsRead();
  }, [markAnnouncementsRead]);
  const closeAnnouncements = useCallback(() => {
    setAnnouncementsOpen(false);
    // refresh so the "NEW" tags are gone next time it opens
    void refreshAnnouncements();
  }, [refreshAnnouncements]);
  useEffect(() => {
    if (!user) setAnnouncementsOpen(false);
  }, [user]);
  const closeSound = useCallback(() => setSoundOpen(false), []);
  const closeProfile = useCallback(() => setProfileOpen(false), []);
  useEffect(() => {
    if (!user) setProfileOpen(false);
  }, [user]);
  // the withdraw / redeem popup (REDEEM in the header) — players only; staff have no withdrawals
  // REDEEM button + popup hidden for everyone for now (uncomment to bring them back)
  // const [withdrawOpen, setWithdrawOpen] = useState(false);
  // const closeWithdraw = useCallback(() => setWithdrawOpen(false), []);
  // useEffect(() => {
  //   if (!user) setWithdrawOpen(false);
  // }, [user]);
  // const showRedeem = !user || user.role === "user";
  const [bonusOpen, setBonusOpen] = useState(false);
  const [bonusGain, setBonusGain] = useState<{ amount: number; key: number } | null>(null);
  // The daily bonus clock: while it's locked the footer button shows the countdown. The header's reward
  // icon and the footer's Daily Bonus open the same popup either way — once today's bonus is collected
  // it says so and counts down to the next one (DailyBonusModal's "cooldown" view).
  const bonusTimer = useDailyBonusTimer(user?.id);
  const openDailyBonus = requireAuth(() => setBonusOpen(true));
  const closeDailyBonus = useCallback(() => {
    setBonusOpen(false);
    bonusTimer.refresh();
  }, [bonusTimer.refresh]);
  const onBonusClaimed = useCallback(
    (balance: number, amount: number) => {
      // Show the balance and let it count up to the new total.
      setShowBalance(true);
      if (amount > 0) {
        setBalance(balance);
        setBonusGain({ amount, key: Date.now() });
        // Clear it after the "+$x" has floated away, so hiding / showing the balance doesn't replay it.
        window.setTimeout(() => setBonusGain(null), 2500);
      }
    },
    [setBalance]
  );
  const lobbyGames = useVisibleLobbyGames();
  const allGames = useMemo(() => toHomeGames(lobbyGames), [lobbyGames]);
  // Favourite games: saved on the player's account (server), not in the browser.
  const { favorites, toggle: toggleFavorite } = useFavoriteGames(user?.id);
  // footer tab: which games the row shows (All Games by default)
  // (the one it was left on, coming back from a game — see SAVED_ROW_KEY)
  const [tab, setTab] = useState<GameTab>(() => readSavedRow()?.tab ?? "all");
  useEffect(() => {
    // signed out (not while the login is still being checked): back to All Games
    if (!user && !authLoading) setTab("all");
  }, [user, authLoading]);
  const games = useMemo(() => gamesForTab(allGames, tab, favorites), [allGames, tab, favorites]);
  // ♥ on a card: signed out → the login popup
  const onToggleFavorite = useCallback(
    (slug: string) => {
      if (!user) openLogin();
      else toggleFavorite(slug);
    },
    [user, openLogin, toggleFavorite]
  );
  const selectTab = (next: GameTab) => {
    // Favorites belong to an account: signed out → the login popup
    if (next === "favorites" && !user) return openLogin();
    // a new tab starts at its first card
    if (next !== tab) saveRow({ tab: next, slug: null });
    setTab(next);
  };
  const emptyMessage =
    tab === "favorites" ? (
      <div className="rounded-xl border border-[#FBC227]/40 bg-[#070d24]/85 px-5 py-3 font-title text-sm text-slate-200 shadow-lg lg:text-lg xl:px-8 xl:py-5 xl:text-2xl">
        No favourite games yet — tap the <span className="text-[#FBC227]">♥</span> on a game card to add it here.
      </div>
    ) : (
      <div className="rounded-xl border border-sky-400/30 bg-[#070d24]/85 px-5 py-3 font-title text-sm text-slate-200 lg:text-lg xl:text-2xl">
        No games here yet.
      </div>
    );

  /* Splash screen (shared/SplashScreen: loading image + gold progress bar, ~3s) before the page shows.
   * Stable callback: SplashScreen restarts its timers whenever onFinish changes identity, so an
   * unrelated re-render (e.g. auth finishing loading) must not hand it a new function. */
  const [showSplash, setShowSplash] = useState(true);
  const finishSplash = useCallback(() => setShowSplash(false), []);

  /* The lobby (header, cards, footer) shows only to a signed-in account; signed out, the login screen
   * shows straight after the splash: the logo and login panel on the same background
   * (components/LoginModal `screen`, no ✕). Logging in brings the lobby in (index.css .lobby-enter /
   * .lobby-return); logging out sends it away again. */
  // Signed out = the login screen only: the lobby (header, cards, footer) is for signed-in accounts.
  // (While a saved session is still being checked, neither shows — just the background.)
  const mustLogIn = !user && !authLoading;
  const loginOpen = homeLogin.open || mustLogIn;
  // "Log out" pressed: the same, with the spinner instead of the login (AuthContext logoutWithSpinner)
  const lobbyOn = !showSplash && !loginOpen && !loggingOut && signedIn;
  const logoutSpinner = usePresence(!showSplash && loggingOut, 320);
  const loginScreen = usePresence(!showSplash && loginOpen, 420);
  const lobbySeen = useRef(false);
  if (lobbyOn) lobbySeen.current = true;
  /** it has made way for the login before: it comes back as a whole, not card by card */
  const [cameBack, setCameBack] = useState(false);
  // the lobby's coming-in is over: the cards' animations may start (and tab switches don't replay it)
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    if (!lobbyOn && lobbySeen.current) setCameBack(true);
    // leaving: the cards' animations are let go only once the login panel has settled — doing that
    // takes a moment too, and would make its arrival stutter
    const id = window.setTimeout(() => setEntered(lobbyOn), lobbyOn ? 1300 : 1000);
    return () => window.clearTimeout(id);
  }, [lobbyOn]);
  // a visitor's first login screen is drawn once ahead of time, unseen, so it opens without a stutter
  const [loginWarm, setLoginWarm] = useState<"no" | "drawing" | "done">("no");
  useEffect(() => {
    if (loginWarm === "done" || !entered || signedIn || authLoading) return;
    if (loginWarm === "no") {
      // after the cards' animations have had their own start
      const id = window.setTimeout(() => setLoginWarm("drawing"), 700);
      return () => window.clearTimeout(id);
    }
    const id = window.setTimeout(() => setLoginWarm("done"), 600);
    return () => window.clearTimeout(id);
  }, [loginWarm, entered, signedIn, authLoading]);
  // this page shows the login itself — no popup over it
  const setLoginShown = homeLogin.setShown;
  useLayoutEffect(() => {
    setLoginShown(true);
    return () => setLoginShown(false);
  }, [setLoginShown]);
  // while the player types: fetch the pictures the first view needs, so nothing pops in after login
  useEffect(() => {
    if (!loginScreen.on || allGames.length === 0) return;
    const urls = [...HEADER_ICONS.map((i) => i.src), ...FOOTER_ITEMS.map((i) => i.icon), ...allGames.slice(0, 6).map((g) => g.image)];
    const images = urls.flatMap((src) => (src ? [Object.assign(new Image(), { src })] : []));
    return () => {
      images.length = 0;
    };
  }, [loginScreen.on, allGames]);

  // already behind the splash: the page's own pictures, then the first cards' animations, so it all
  // shows complete and starts moving right away
  const firstCards = allGames.slice(0, 6).map((g) => g.slug).join(" ");
  useEffect(() => {
    if (!firstCards || !showSplash) return; // (later the cards load their own)
    return preloadCardArt(
      [LOGO_URL, backgroundUrl, ...HEADER_ICONS.map((i) => i.src), ...FOOTER_ITEMS.map((i) => i.icon)],
      firstCards.split(" ").flatMap((slug) => {
        const a = HOME_CARD_ANIMATIONS[slug];
        return a ? [{ still: a.frames[0], pack: a.pack }] : [];
      })
    );
    // only when the games themselves change; the splash ending must not call it off
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstCards]);

  // the games' loading picture: fetched once the page and its cards are in, so opening a game shows it
  // at once (as a quiet extra, never before the page's own pictures)
  useEffect(() => {
    if (!entered) return;
    const id = window.setTimeout(() => {
      new Image().src = LOADING_IMAGE;
    }, 2000);
    return () => window.clearTimeout(id);
  }, [entered]);

  // The daily bonus never opens by itself — the player opens it from the footer's "Daily Bonus" or
  // the header's reward icon. While today's bonus is NOT collected yet (ready to open, or a won
  // prize still waiting for COLLECT), both show a red badge; once it's collected the badge goes and
  // the footer shows the countdown to the next one (and the badge comes back when that runs out).
  const bonusNotCollected = Boolean(user) && bonusTimer.loaded && !bonusTimer.locked;
  // …and the footer's Daily Bonus icon shakes with a light-yellow glow (index.css .daily-bonus-nudge):
  // 5s shaking, 2s still — 3 times, then it stops. Only for a signed-in player whose bonus isn't
  // collected yet; collecting it stops the shaking at once (the bonus clock locks), and a player who
  // has already collected today's never sees it. Starts once the page is showing (after the splash),
  // and again when a new bonus becomes ready (the countdown ran out) or another player logs in.
  const [bonusNudge, setBonusNudge] = useState(false);
  useEffect(() => {
    if (!bonusNotCollected || showSplash) return;
    const SHAKE_MS = 5000;
    const PAUSE_MS = 2000;
    const ROUNDS = 3;
    const timers: number[] = [];
    for (let i = 0; i < ROUNDS; i++) {
      const start = i * (SHAKE_MS + PAUSE_MS);
      timers.push(window.setTimeout(() => setBonusNudge(true), start));
      timers.push(window.setTimeout(() => setBonusNudge(false), start + SHAKE_MS));
    }
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      setBonusNudge(false);
    };
  }, [bonusNotCollected, showSplash, user?.id]);
  if (showSplash) {
    // Same 90° landscape rotation as the page itself on phones/tablets held upright — the
    // splash's own fixed full-screen root fills this rotated box (see index.css).
    // iPhone / iPad / Android Chrome: 1.3s instead of 3s, shown above the RotatePhone screen and
    // turned 90° when upright (.rotate-splash in index.css); after it, RotatePhone (upright) or this page.
    // Android app: the same short splash (after the app's own native launch screen).
    if (USES_ROTATE_SCREEN || IS_NATIVE) {
      return (
        <div className="rotate-splash">
          <SplashScreen onFinish={finishSplash} onHalfway={tryDesktopFullscreen} barDelay={300} fillDuration={1000} />
        </div>
      );
    }
    return (
      <div className="force-landscape-page">
        {/* desktop browsers: fullscreen when the bar is half full (components/DesktopFullscreen) */}
        <SplashScreen onFinish={finishSplash} onHalfway={tryDesktopFullscreen} />
      </div>
    );
  }

  return (
    // force-landscape-page: rotates this page 90° into landscape on phones/tablets held upright
    // (same rule as game pages + their loading screen; see index.css). The page is exactly one
    // screen tall: header pinned to the top edge, footer to the bottom edge, the cards in between.
    <>
    {/* Golden click pulse (shared/ClickGlow). Deliberately OUTSIDE the rotated
        .force-landscape-page wrapper: it positions glows at the click's viewport coordinates,
        which would land in the wrong spot inside the CSS-rotated box on phones. */}
    <ClickGlow />
    {/* The sharpening filter the header / footer icons use (index.css .lobby-icon): a mild unsharp mask
        — the icon pictures are 500–1000px shown at 24–44px, and shrinking them that far softens them.
        preserveAlpha: only the colours are sharpened, so the icons' edges don't fringe. */}
    <svg aria-hidden width="0" height="0" className="pointer-events-none absolute">
      <filter id="lobby-icon-sharpen" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feConvolveMatrix order="3" kernelMatrix="0 -0.6 0 -0.6 3.4 -0.6 0 -0.6 0" preserveAlpha="true" />
      </filter>
    </svg>
    <div className="force-landscape-page flex h-[100dvh] w-full justify-center overflow-hidden bg-[#050a1e] font-ui">
      <div className="relative flex h-full w-full max-w-[1800px] flex-col overflow-hidden">
        {/* the background picture on its own layer, its colours a little more vivid */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-cover bg-center bg-no-repeat [filter:saturate(1.3)_brightness(1.12)_contrast(1.05)]"
          style={{ backgroundImage: `url("${backgroundUrl}")` }}
        />
        {/* Night-city backdrop: deep midnight blue at the top and bottom (behind the header / footer),
            clearer through the middle, with a soft dark centre so the gold cards stand out. */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#030A20]/85 via-[#030A20]/25 to-[#030A20]/85" />
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_45%_at_50%_52%,rgba(3,10,32,0.35),transparent_75%)]" />

        {loginWarm === "drawing" && !loginScreen.mounted && (
          <LoginModal screen warmUp onClose={closeLogin} onLoggedIn={homeLogin.onLoggedIn} />
        )}
        {loginScreen.mounted && (
          <LoginModal
            screen
            // no ✕: signed out, there is no lobby to go back to
            locked
            leaving={!loginScreen.on}
            onClose={closeLogin}
            onLoggedIn={homeLogin.onLoggedIn}
            notice={homeLogin.notice ?? authError ?? undefined}
            onRetry={!homeLogin.notice && authError ? retryAuthCheck : undefined}
          />
        )}

        {logoutSpinner.mounted && (
          <div className={`pointer-events-none absolute inset-0 z-30 flex items-center justify-center ${logoutSpinner.on ? "logout-spinner" : "logout-spinner-leave"}`}>
            <GooeySpinner label="Logging out" />
          </div>
        )}

        {lobbySeen.current && (
        <div className={`relative flex h-full min-h-0 flex-col ${!lobbyOn ? "lobby-leave" : cameBack ? "lobby-return" : entered ? "" : "lobby-enter"}`} aria-hidden={!lobbyOn || undefined}>
          {/* ---------------- Header ---------------- */}
          {/* its height = the tallest item (avatar / icon tiles) + this padding, a step taller on each
              screen size; the logo fills that height */}
          {/* glossy navy: a light sheen across the top, deep midnight below, an electric-blue edge line
              with a soft glow beneath it */}
          {/* max-lg:mb-3: on phones / tablets the cards sit close under the header — room for the logo's
              hanging part, so it never covers a card */}
          <header className="lobby-header relative z-20 flex shrink-0 items-center justify-between gap-2 px-3 py-4 max-lg:mb-4 lg:px-6 lg:py-4 xl:gap-4 xl:px-8 xl:py-[18px]">
            {/* the logo, centred, about 140% of the header's height: 6px below the header's top, about 30%
                of it hanging below — a link to the home page. The box has the logo's own shape (437 × 208), so the
                header's cyan bottom border (HeaderContour, drawn in the logo's coordinates) dips around
                its lower part at every screen size. The header's background is drawn the same way
                (HeaderBackdrop), header and dip as one shape, so their colours always match. */}
            <HeaderBackdrop />
            <Link
              to="/"
              aria-label="Shamrock Spin — home"
              // LOGO_BOX: 6px clear of the header's top edge, the header's bottom edge at picture row 145
              className={`z-10 ${LOGO_BOX}`}
            >
              <HeaderContour />
              <img
                src={LOGO_URL}
                alt="Shamrock Spin"
                draggable={false}
                className="relative h-full w-full select-none object-contain"
              />
            </Link>
            <div className="flex items-center gap-2 xl:gap-5">
              <button
                type="button"
                // Super Admin / Vendor → straight to their dashboard; player → the profile popup
                // (also the Super Admin in the Android app, which has no dashboard)
                onClick={requireAuth(() => (hasDashboard ? goToDashboard() : setProfileOpen(true)))}
                aria-label={user ? (hasDashboard ? "Open dashboard" : "Open profile") : "Log in"}
                className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border-2 lobby-header-btn font-title text-sm font-bold text-white lg:h-11 lg:w-11 lg:text-base xl:h-14 xl:w-14 xl:rounded-xl xl:text-xl"
              >
                {/* signed out: slot machine icon → login; signed in: picture or first letter → dashboard (staff) / profile popup (players) */}
                {user ? (
                  // first letter of the player's Full Name (the username when no name was added)
                  <UserAvatar name={user.fullName?.trim() || user.username} src={user.avatarUrl} />
                ) : (
                  <SlotMachineIcon className="h-5 w-5 lg:h-7 lg:w-7 xl:h-9 xl:w-9" />
                )}
              </button>

              {/* fixed size (HEADER_PILL_SIZE, shared with the level badge): the pill never grows or
                  shrinks between ***** and the balance */}
              <div className={`flex shrink-0 items-center gap-1.5 lobby-balance rounded-lg border px-1.5 lg:gap-2 lg:px-2.5 xl:gap-3 xl:rounded-xl xl:px-3 ${HEADER_PILL_SIZE}`}>
                <img
                  src="/images/currency-icon.webp"
                  alt=""
                  aria-hidden
                  draggable={false}
                  className="lobby-icon h-6 w-6 shrink-0 object-contain lg:h-8 lg:w-8 xl:h-10 xl:w-10"
                />
                {/* signed in: the live balance, a tap hides / shows it; signed out: masked, a tap → login */}
                <button
                  type="button"
                  onClick={requireAuth(() => setShowBalance((v) => !v))}
                  aria-label={user ? (showBalance ? "Hide balance" : "Show balance") : "Log in to see your balance"}
                  // fills the rest of the pill and centres its text; equal-width digits so a
                  // counting balance doesn't wobble either
                  className={`min-w-0 flex-1 truncate text-center font-stats text-sm font-bold tabular-nums text-white lg:text-lg xl:text-[26px] ${user && showBalance ? "" : "tracking-[0.25em]"}`}
                >
                  {user && showBalance ? <CountingBalance value={user.balance} gain={bonusGain} /> : "*****"}
                </button>
              </div>

              {/* the player's level (tier + RP); tap → the level path — hidden for now */}
              {/* <LevelBadge signedIn={Boolean(user)} onLoginNeeded={() => openLogin()} /> */}
            </div>

            <div className="flex items-center gap-2 xl:gap-3">
              {/* BUY hidden for now (uncomment to bring it back)
              <button
                type="button"
                onClick={requireAuth()}
                className="flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-yellow-300 via-amber-400 to-amber-500 px-3 py-1 font-title text-xs font-extrabold text-slate-900 shadow-[0_4px_10px_rgba(0,0,0,0.4),inset_0_2px_2px_rgba(255,255,255,0.55)] transition-transform active:scale-95 lg:gap-2 lg:px-7 lg:py-1.5 lg:text-lg xl:gap-3 xl:rounded-xl xl:px-12 xl:py-2.5 xl:text-2xl"
              >
                <LuShoppingCart className="h-3.5 w-3.5 lg:h-5 lg:w-5 xl:h-7 xl:w-7" />
                BUY
              </button>
              */}
              {/* <button
                type="button"
                onClick={requireAuth()}
                className="flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-fuchsia-400 via-purple-500 to-violet-600 px-3 py-1 font-title text-xs font-extrabold text-white shadow-[0_4px_10px_rgba(0,0,0,0.4),inset_0_2px_2px_rgba(255,255,255,0.4)] transition-transform active:scale-95 lg:gap-2 lg:px-7 lg:py-1.5 lg:text-lg xl:gap-3 xl:rounded-xl xl:px-12 xl:py-2.5 xl:text-2xl"
              >
                <LuGift className="h-3.5 w-3.5 lg:h-5 lg:w-5 xl:h-7 xl:w-7" />
                DEAL
              </button> */}
              {/* REDEEM hidden for everyone for now (uncomment to bring it back)
              {showRedeem && (
                <button
                  type="button"
                  onClick={requireAuth(() => setWithdrawOpen(true))}
                  className="flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-emerald-300 via-emerald-500 to-green-700 px-3 py-1 font-title text-xs font-extrabold text-white shadow-[0_4px_10px_rgba(0,0,0,0.4),inset_0_2px_2px_rgba(255,255,255,0.4)] transition-transform active:scale-95 lg:gap-2 lg:px-7 lg:py-1.5 lg:text-lg xl:gap-3 xl:rounded-xl xl:px-12 xl:py-2.5 xl:text-2xl"
                >
                  <LuBanknote className="h-3.5 w-3.5 lg:h-5 lg:w-5 xl:h-7 xl:w-7" />
                  REDEEM
                </button>
              )} */}
            </div>

            <div className="flex items-center gap-1.5 xl:gap-4">
              {HEADER_ICONS.map((ic) => (
                <button
                  key={ic.alt}
                  type="button"
                  onClick={
                    ic.dailyBonus
                      ? openDailyBonus
                      : "soundSettings" in ic
                        ? () => setSoundOpen(true)
                        : "announcements" in ic
                          ? requireAuth(openAnnouncements)
                          : "leaderboard" in ic
                            ? requireAuth(() => setLeaderboardOpen(true))
                            : requireAuth()
                  }
                  aria-label={ic.alt}
                  className="relative flex h-8 w-8 shrink-0 items-center justify-center lobby-header-btn lobby-header-icon-box rounded-lg border hover:scale-110 active:scale-90 lg:h-11 lg:w-11 xl:h-16 xl:w-16 xl:rounded-xl"
                >
                  {ic.dailyBonus && user ? (
                    <BonusClockIcon
                      src={ic.src}
                      progress={bonusTimer.progress}
                      className="lobby-icon h-6 w-6 lg:h-8 lg:w-8 xl:h-11 xl:w-11"
                    />
                  ) : (
                    <img src={ic.src} alt="" className="lobby-icon h-6 w-6 object-contain lg:h-8 lg:w-8 xl:h-11 xl:w-11" />
                  )}
                  {/* red badge: the reward icon's only while today's daily bonus isn't collected */}
                  {ic.dot && (ic.dailyBonus ? bonusNotCollected : "announcements" in ic ? announcementsUnread > 0 : true) && (
                    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[#070d24] xl:-right-1 xl:-top-1 xl:h-3 xl:w-3" />
                  )}
                </button>
              ))}
            </div>
          </header>

          {/* ---------------- Cards ---------------- */}
          {/* no padding here: the gaps above / below the cards (5% of this area's height each) are the
              row's own padding (GamesCarousel, py-[5cqh] — cqh measured against this size container).
              translate-y: the row sits a little lower, for a bit more room under the header's border
              (moved, not resized — there's room to spare above the footer) */}
          <main className="flex min-h-0 flex-1 translate-y-1.5 items-center [container-type:size] lg:translate-y-3 xl:translate-y-4">
            {/* key: switching tabs starts the row from its first card */}
            <GamesCarousel key={tab} tab={tab} entering={!entered} hidden={!lobbyOn} firstOnly={!entered && !cameBack} games={games} favorites={favorites} onToggleFavorite={onToggleFavorite} empty={emptyMessage} />
          </main>

          {/* ---------------- Footer ---------------- */}
          {/* sits on the screen's bottom edge: no bottom margin, square bottom corners, no bottom
              border; on iPhones with a home bar the buttons stay above it (safe-area padding) */}
          {/* glossy midnight navy (index.css .lobby-footer): brighter blue at the top, a thin blue rim */}
          <footer className="lobby-footer z-20 mx-12 shrink-0 overflow-hidden rounded-t-xl border border-b-0 pb-[env(safe-area-inset-bottom)] lg:mx-16 xl:mx-24 xl:rounded-t-2xl">
            <nav className="flex items-stretch divide-x divide-[#3B82F6]/25">
              {FOOTER_ITEMS.map((item) => {
                const selected = !!item.tab && item.tab === tab;
                return (
                <button
                  key={item.label}
                  type="button"
                  aria-pressed={item.tab ? selected : undefined}
                  onClick={item.dailyBonus ? openDailyBonus : item.tab ? () => selectTab(item.tab!) : requireAuth()}
                  // index.css .lobby-footer-tab: the selected tab (.is-active) is glossy dark gold with a
                  // luminous gold top line; the others get a soft sapphire glow on hover
                  className={`lobby-footer-tab flex flex-1 flex-col items-center justify-center gap-0 py-1.5 active:scale-95 lg:py-2 xl:py-2.5 ${
                    item.gold ? "!border-l-[#D4AF37]/60" : ""
                  } ${selected ? "is-active" : ""}`}
                >
                  {item.dailyBonus && user ? (
                    <span className={`relative inline-flex ${bonusNudge && bonusNotCollected && !bonusOpen ? "daily-bonus-nudge" : ""}`}>
                      <BonusClockIcon
                        src={item.icon}
                        progress={bonusTimer.progress}
                        className="lobby-icon h-10 w-10 lg:h-16 lg:w-16 xl:h-[72px] xl:w-[72px]"
                      />
                      {/* red badge while today's daily bonus isn't collected (then the timer shows instead) */}
                      {bonusNotCollected && (
                        <span
                          aria-label="Daily bonus ready"
                          className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-[#070d24] lg:h-2.5 lg:w-2.5 xl:-right-1 xl:-top-0.5 xl:h-3 xl:w-3"
                        />
                      )}
                    </span>
                  ) : (
                    <img
                      src={item.icon}
                      alt=""
                      className="lobby-icon h-10 w-10 object-contain lg:h-16 lg:w-16 xl:h-[72px] xl:w-[72px]"
                    />
                  )}
                  <span
                    className={`-mt-0.5 whitespace-nowrap text-[8px] font-semibold leading-tight lg:-mt-1 xl:-mt-1.5 lg:text-[13px] xl:text-base ${
                      item.dailyBonus && bonusTimer.locked
                        ? "font-stats tabular-nums text-slate-300"
                        : selected
                          ? "text-[#FFD447] [text-shadow:0_0_6px_rgba(255,212,71,0.4)]"
                          : item.gold
                            ? "text-[#FFD447]"
                            : "text-white"
                    }`}
                  >
                    {/* while locked: the countdown to the next bonus instead of the name */}
                    {item.dailyBonus && bonusTimer.locked ? formatBonusCountdown(bonusTimer.remainingMs) : item.label}
                  </span>
                </button>
                );
              })}
            </nav>
          </footer>

          {/* the rules tab «, in the gap right of the footer (hidden while the rules are open: the popup
              draws it as » in the same spot) */}
          <RulesTab direction="open" hidden={rulesViewOpen && !showRules} onClick={() => setRulesViewOpen(true)} />
        </div>
        )}

        {bonusOpen && user && <DailyBonusModal onClose={closeDailyBonus} onClaimed={onBonusClaimed} />}
        {soundOpen && <SoundSettingsPopup onClose={closeSound} className="force-landscape-wrapper" />}
        {leaderboardOpen && user && <LeaderboardModal onClose={closeLeaderboard} />}
        {announcementsOpen && user && (
          <AnnouncementsModal
            announcements={announcements}
            loaded={announcementsLoaded}
            onClose={closeAnnouncements}
            onClear={clearAnnouncements}
          />
        )}
        {showRules && user && !loggingOut && (
          <SweepstakesRulesModal userId={user.id} onAgree={() => setRulesCheck((n) => n + 1)} onDecline={logoutWithSpinner} />
        )}
        {rulesViewOpen && !showRules && <SweepstakesRulesModal view onClose={() => setRulesViewOpen(false)} />}
        {/* REDEEM popup hidden for now: {withdrawOpen && user && <WithdrawModal onClose={closeWithdraw} onBalance={setBalance} />} */}
        {profileOpen && user && (
          <PlayerProfileModal
            user={user}
            onClose={closeProfile}
            onLogout={() => {
              setProfileOpen(false);
              logoutWithSpinner();
            }}
          />
        )}
      </div>
    </div>
    </>
  );
}
