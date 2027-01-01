import { lazy } from "react";
import { 
  Clover,
  // Coins, 
  Fish, Grid3x3, House, 
  // ShipWheel, Spade,
  type LucideIcon } from "lucide-react";
import { shamrockSpinMeta } from "./ShamrockSpin/meta";
import { cashMachineMeta } from "./CashMachine/meta";
import { buffalo777Meta } from "./Buffalo777/meta";
import { crazy777Meta } from "./Crazy777/meta";
import { fiveXRewindMeta } from "./FiveXRewind/meta";
import { sizzlingSevensMeta } from "./SizzlingSevens/meta";
import { crystalCloverMeta } from "./CrystalClover/meta";
import { fruity777Meta } from "./Fruity777/meta";
import { mega10xPayMeta } from "./Mega10XPay/meta";
import { vegasHitsMeta } from "./VegasHits/meta";
import { lifeOfLuxuryMeta } from "./LifeOfLuxury/meta";
import { theFinerThingMeta } from "./TheFinerThing/meta";
import { president47Meta } from "./President47/meta";
import { crazy7Meta } from "./Crazy7/meta";
import { goldBar7sMeta } from "./GoldBar7s/meta";
import { fortuneLuckMeta } from "./FortuneLuck/meta";
import { pancncksGoldMeta } from "./PancncksGold/meta";
import { rubberDuckMeta } from "./RubberDuck/meta";
import { topDollarMeta } from "./TopDollar/meta";
import { gemsDeluxeMeta } from "./GemsDeluxe/meta";
import { hexaKenoMeta } from "./HexaKeno/meta";
import { superKenoBallsMeta } from "./SuperKenoBalls/meta";
import { superNovaKenoMeta } from "./SuperNovaKeno/meta";
import { ultimateKenoMeta } from "./UltimateKeno/meta";
import { tigerStrikeMeta } from "./TigerStrike/meta";
import { zeusVsHadesMeta } from "./ZeusVsHades/meta";
import { gemTempleMeta } from "./GemTemple/meta";
import { goldenDragonMeta } from "./GoldenDragon/meta";
import { hot7Meta } from "./Hot7/meta";
import { milkyMoolahMeta } from "./MilkyMoolah/meta";
import { luckShamrockMeta } from "./LuckShamrock/meta";
import { lucky777Meta } from "./Lucky777/meta";

export type GameCategory = "slots" | "keno" | "table" | "live" | "jackpots" | "fishing";
/** Lobby card badges. Admin picks one per game on the "Lobby Games" page; keep in sync with
 * LOBBY_TAGS in backEnd/src/models/LobbyGame.ts. */
export const GAME_TAGS = [
  { id: "HOT", label: "Hot", className: "bg-red-500 text-white" },
  { id: "NEW", label: "New", className: "bg-emerald-500 text-white" },
  { id: "TOP", label: "Top", className: "bg-sky-500 text-white" },
  { id: "JACKPOT", label: "Jackpot", className: "bg-amber-400 text-slate-900" },
  { id: "EXCLUSIVE", label: "Exclusive", className: "bg-fuchsia-500 text-white" },
] as const;
export type GameTag = (typeof GAME_TAGS)[number]["id"];

export interface GameRegistryEntry {
  slug: string;
  name: string;
  description: string;
  category: GameCategory;
  tag?: GameTag;
  /** Omitted (live) unless marked otherwise — a "coming-soon" entry has no `component`
   * and renders as a locked preview card instead of a playable link. */
  status?: "coming-soon";
  /** Warm-gradient Tailwind classes + an emoji glyph, used instead of a thumbnail image
   * for entries that don't have real art yet (currently just the "coming soon" ones). */
  thumbnailGradient?: string;
  icon?: string;
  /** Card picture by address — the "Coming soon" cards the admin added on Games On/Off (built-in games
   * use GAME_THUMBNAILS). */
  thumbnailUrl?: string;
  component?: ReturnType<typeof lazy>;
  /** Played upright (1080x1920) on every device: phones aren't turned to landscape for it. */
  portrait?: boolean;
}

/** Sidebar categories, in display order — a category with no games yet still shows up
 * (matching an empty "no games match" state) so new games can slot into it later. */
export const CATEGORIES: { id: "all" | GameCategory; label: string; icon: LucideIcon }[] = [
  { id: "all", label: "Lobby", icon: House },
  { id: "slots", label: "Slots", icon: Clover },
  { id: "keno", label: "Keno", icon: Grid3x3 },
  // { id: "table", label: "Table Games", icon: Spade },
  // { id: "live", label: "Live Casino", icon: ShipWheel },
  // { id: "jackpots", label: "Jackpots", icon: Coins },
  { id: "fishing", label: "Fishing", icon: Fish },
];

// Add each new game's meta + lazy component here as it's built.
// Switched off 2026-12-15: every game except Fortune Luck and SuperNova Keno is commented out (and its
// import above). To bring one back, uncomment its entry and its import.
export const gameRegistry: GameRegistryEntry[] = [
  // Lobby order: Shamrock Spin, Top Dollar, Zeus vs Hades, Lucky Fruit, Lucky Gold Bricks first; then
  // the rest spread out by thumbnail colour so no two same-coloured cards (the greens especially:
  // Cash Machine, Gems Deluxe, Crystal Clover, Life of Luxury, Crazy 777, Pancnck's Gold) sit next to
  // each other; then the Keno games; the locked coming-soon cards always last.
  {
    slug: shamrockSpinMeta.slug,
    name: shamrockSpinMeta.name,
    description: shamrockSpinMeta.description,
    category: "slots",
    component: lazy(() =>
      import("./ShamrockSpin/ShamrockSpinGame").then((m) => ({ default: m.ShamrockSpinGame }))
    ),
  },
  {
    slug: topDollarMeta.slug,
    name: topDollarMeta.name,
    description: topDollarMeta.description,
    category: "slots",
    tag: "HOT",
    component: lazy(() =>
      import("./TopDollar/TopDollarGame").then((m) => ({ default: m.TopDollarGame }))
    ),
  },
  {
    slug: zeusVsHadesMeta.slug,
    name: zeusVsHadesMeta.name,
    description: zeusVsHadesMeta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() =>
      import("./ZeusVsHades/ZeusVsHadesGame").then((m) => ({ default: m.ZeusVsHadesGame }))
    ),
  },
  {
    slug: crazy7Meta.slug,
    name: crazy7Meta.name,
    description: crazy7Meta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() => import("./Crazy7/Crazy7Game").then((m) => ({ default: m.Crazy7Game }))),
  },
  {
    slug: goldBar7sMeta.slug,
    name: goldBar7sMeta.name,
    description: goldBar7sMeta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() => import("./GoldBar7s/GoldBar7sGame").then((m) => ({ default: m.GoldBar7sGame }))),
  },
  {
    slug: fortuneLuckMeta.slug,
    name: fortuneLuckMeta.name,
    description: fortuneLuckMeta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() => import("./FortuneLuck/FortuneLuckGame").then((m) => ({ default: m.FortuneLuckGame }))),
    portrait: true,
  },
  {
    slug: gemTempleMeta.slug,
    name: gemTempleMeta.name,
    description: gemTempleMeta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() => import("./GemTemple/GemTempleGame").then((m) => ({ default: m.GemTempleGame }))),
  },
  {
    slug: goldenDragonMeta.slug,
    name: goldenDragonMeta.name,
    description: goldenDragonMeta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() => import("./GoldenDragon/GoldenDragonGame").then((m) => ({ default: m.GoldenDragonGame }))),
  },
  {
    slug: hot7Meta.slug,
    name: hot7Meta.name,
    description: hot7Meta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() => import("./Hot7/Hot7Game").then((m) => ({ default: m.Hot7Game }))),
  },
  {
    slug: milkyMoolahMeta.slug,
    name: milkyMoolahMeta.name,
    description: milkyMoolahMeta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() => import("./MilkyMoolah/MilkyMoolahGame").then((m) => ({ default: m.MilkyMoolahGame }))),
  },
  {
    slug: luckShamrockMeta.slug,
    name: luckShamrockMeta.name,
    description: luckShamrockMeta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() => import("./LuckShamrock/LuckShamrockGame").then((m) => ({ default: m.LuckShamrockGame }))),
  },
  {
    slug: lucky777Meta.slug,
    name: lucky777Meta.name,
    description: lucky777Meta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() => import("./Lucky777/Lucky777Game").then((m) => ({ default: m.Lucky777Game }))),
  },
  {
    slug: vegasHitsMeta.slug,
    name: vegasHitsMeta.name,
    description: vegasHitsMeta.description,
    category: "slots",
    component: lazy(() =>
      import("./VegasHits/VegasHitsGame").then((m) => ({ default: m.VegasHitsGame }))
    ),
  },
  {
    slug: cashMachineMeta.slug,
    name: cashMachineMeta.name,
    description: cashMachineMeta.description,
    category: "slots",
    component: lazy(() =>
      import("./CashMachine/CashMachineGame").then((m) => ({ default: m.CashMachineGame }))
    ),
  },
  {
    slug: rubberDuckMeta.slug,
    name: rubberDuckMeta.name,
    description: rubberDuckMeta.description,
    category: "slots",
    component: lazy(() =>
      import("./RubberDuck/RubberDuckGame").then((m) => ({ default: m.RubberDuckGame }))
    ),
  },
  {
    slug: president47Meta.slug,
    name: president47Meta.name,
    description: president47Meta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() =>
      import("./President47/President47Game").then((m) => ({ default: m.President47Game }))
    ),
  },
  {
    slug: fruity777Meta.slug,
    name: fruity777Meta.name,
    description: fruity777Meta.description,
    category: "slots",
    component: lazy(() =>
      import("./Fruity777/Fruity777Game").then((m) => ({ default: m.Fruity777Game }))
    ),
  },
  {
    slug: gemsDeluxeMeta.slug,
    name: gemsDeluxeMeta.name,
    description: gemsDeluxeMeta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() =>
      import("./GemsDeluxe/GemsDeluxeGame").then((m) => ({ default: m.GemsDeluxeGame }))
    ),
  },
  {
    slug: fiveXRewindMeta.slug,
    name: fiveXRewindMeta.name,
    description: fiveXRewindMeta.description,
    category: "slots",
    component: lazy(() =>
      import("./FiveXRewind/FiveXRewindGame").then((m) => ({ default: m.FiveXRewindGame }))
    ),
  },
  {
    slug: crystalCloverMeta.slug,
    name: crystalCloverMeta.name,
    description: crystalCloverMeta.description,
    category: "slots",
    component: lazy(() =>
      import("./CrystalClover/CrystalCloverGame").then((m) => ({ default: m.CrystalCloverGame }))
    ),
  },
  {
    slug: buffalo777Meta.slug,
    name: buffalo777Meta.name,
    description: buffalo777Meta.description,
    category: "slots",
    component: lazy(() =>
      import("./Buffalo777/Buffalo777Game").then((m) => ({ default: m.Buffalo777Game }))
    ),
  },
  {
    slug: sizzlingSevensMeta.slug,
    name: sizzlingSevensMeta.name,
    description: sizzlingSevensMeta.description,
    category: "slots",
    component: lazy(() =>
      import("./SizzlingSevens/SizzlingSevensGame").then((m) => ({ default: m.SizzlingSevensGame }))
    ),
  },
  {
    slug: lifeOfLuxuryMeta.slug,
    name: lifeOfLuxuryMeta.name,
    description: lifeOfLuxuryMeta.description,
    category: "slots",
    component: lazy(() =>
      import("./LifeOfLuxury/LifeOfLuxuryGame").then((m) => ({ default: m.LifeOfLuxuryGame }))
    ),
  },
  {
    slug: crazy777Meta.slug,
    name: crazy777Meta.name,
    description: crazy777Meta.description,
    category: "slots",
    component: lazy(() =>
      import("./Crazy777/Crazy777Game").then((m) => ({ default: m.Crazy777Game }))
    ),
  },
  {
    slug: theFinerThingMeta.slug,
    name: theFinerThingMeta.name,
    description: theFinerThingMeta.description,
    category: "slots",
    component: lazy(() =>
      import("./TheFinerThing/TheFinerThingGame").then((m) => ({ default: m.TheFinerThingGame }))
    ),
  },
  {
    slug: pancncksGoldMeta.slug,
    name: pancncksGoldMeta.name,
    description: pancncksGoldMeta.description,
    category: "slots",
    tag: "NEW",
    component: lazy(() => import("./PancncksGold/PancncksGoldGame").then((m) => ({ default: m.PancncksGoldGame }))),
  },
  {
    slug: mega10xPayMeta.slug,
    name: mega10xPayMeta.name,
    description: mega10xPayMeta.description,
    category: "slots",
    component: lazy(() =>
      import("./Mega10XPay/Mega10XPayGame").then((m) => ({ default: m.Mega10XPayGame }))
    ),
  },
  // has its own route in App.tsx (its address isn't opened through GamePage)
  {
    slug: tigerStrikeMeta.slug,
    name: tigerStrikeMeta.name,
    description: tigerStrikeMeta.description,
    category: "fishing",
    tag: "NEW",
    component: lazy(() =>
      import("./TigerStrike/TigerStrikeGame").then((m) => ({ default: m.TigerStrikeGame }))
    ),
  },
  // Fishing games are still in development — these are placeholder cards (no
  // component, no route) so the category isn't empty in the lobby while they're built.
  // {
  //   slug: "fish-hunter",
  //   name: "Fish Hunter",
  //   description: "Lock onto a target and blast your way through the reef for a payout.",
  //   category: "fishing",
  //   status: "coming-soon",
  //   thumbnailGradient: "from-amber-500 via-orange-600 to-red-700",
  //   icon: "🎣",
  // },
  // {
  //   slug: "deep-sea-reels",
  //   name: "Deep Sea Reels",
  //   description: "Cast your line into the depths and reel in escalating multipliers.",
  //   category: "fishing",
  //   status: "coming-soon",
  //   thumbnailGradient: "from-orange-500 via-red-600 to-rose-700",
  //   icon: "🐟",
  // },
  // {
  //   slug: "golden-catch",
  //   name: "Golden Catch",
  //   description: "Chase the rarest catch of the day for the biggest payout in the reef.",
  //   category: "fishing",
  //   status: "coming-soon",
  //   thumbnailGradient: "from-yellow-500 via-amber-600 to-orange-700",
  //   icon: "🐠",
  // },
  // ---- Keno: after every other playable game ----
  {
    slug: hexaKenoMeta.slug,
    name: hexaKenoMeta.name,
    description: hexaKenoMeta.description,
    category: "keno",
    tag: "NEW",
    component: lazy(() =>
      import("./HexaKeno/HexaKenoGame").then((m) => ({ default: m.HexaKenoGame }))
    ),
  },
  {
    slug: superKenoBallsMeta.slug,
    name: superKenoBallsMeta.name,
    description: superKenoBallsMeta.description,
    category: "keno",
    tag: "NEW",
    component: lazy(() =>
      import("./SuperKenoBalls/SuperKenoBallsGame").then((m) => ({ default: m.SuperKenoBallsGame }))
    ),
  },
  {
    slug: superNovaKenoMeta.slug,
    name: superNovaKenoMeta.name,
    description: superNovaKenoMeta.description,
    category: "keno",
    tag: "NEW",
    component: lazy(() =>
      import("./SuperNovaKeno/SuperNovaKenoGame").then((m) => ({ default: m.SuperNovaKenoGame }))
    ),
  },
  {
    slug: ultimateKenoMeta.slug,
    name: ultimateKenoMeta.name,
    description: ultimateKenoMeta.description,
    category: "keno",
    tag: "NEW",
    // upright on a phone; on a computer the game lays itself out wide
    portrait: true,
    component: lazy(() =>
      import("./UltimateKeno/UltimateKenoGame").then((m) => ({ default: m.UltimateKenoGame }))
    ),
  },
  // ---- coming soon: locked preview cards, always last (art: public/symbols/comingSoon/) ----
  // switched off 2026-12-31: Luck Shamrock (above) is out, so its near-namesake isn't "coming soon"
  // {
  //   slug: "lucky-shamrock",
  //   name: "Lucky Shamrock",
  //   description: "Coming soon.",
  //   category: "slots",
  //   status: "coming-soon",
  // },
  {
    slug: "lucky-irish",
    name: "Lucky Irish",
    description: "Coming soon.",
    category: "slots",
    status: "coming-soon",
  },
  {
    slug: "mexico-hot",
    name: "Mexico Hot",
    description: "Coming soon.",
    category: "slots",
    status: "coming-soon",
  },
  // switched off 2026-12-26: Golden Dragon (above) is out, so its near-namesake isn't "coming soon"
  // {
  //   slug: "gold-dragon",
  //   name: "Gold Dragon",
  //   description: "Coming soon.",
  //   category: "slots",
  //   status: "coming-soon",
  // },
  // two more fishing games of their own
  {
    slug: "crab-avengers",
    name: "Crab Avengers",
    description: "Coming soon.",
    category: "fishing",
    status: "coming-soon",
  },
  {
    slug: "megalodon-strike",
    name: "Megalodon Strike",
    description: "Coming soon.",
    category: "fishing",
    status: "coming-soon",
  },
];

export function getGameBySlug(slug: string): GameRegistryEntry | undefined {
  return gameRegistry.find((g) => g.slug === slug);
}

/** Games whose web address differs from their id (the slug, which the server, saved settings and
 * spin history all key on). President 47 was President 45 until 2026-12-05: its id stayed
 * "president-45", only the address the player sees changed. */
const GAME_URL_SLUGS: Record<string, string> = { "president-45": "president-47" };

/** The address a game is opened at — use this for every link to a game. */
export function gamePath(slug: string): string {
  return `/games/${GAME_URL_SLUGS[slug] ?? slug}`;
}

/** The game id behind a `/games/:slug` address (the reverse of gamePath). */
export function gameIdFromUrlSlug(urlSlug: string): string {
  return Object.entries(GAME_URL_SLUGS).find(([, url]) => url === urlSlug)?.[0] ?? urlSlug;
}

/** Whether an address is a game played upright (see GameRegistryEntry.portrait). */
export function isPortraitGamePath(pathname: string): boolean {
  const [, games, urlSlug] = pathname.split("/");
  return games === "games" && !!urlSlug && getGameBySlug(gameIdFromUrlSlug(urlSlug))?.portrait === true;
}

/** Games with a real backend counterpart — excludes "coming soon" preview cards, which have
 * no route/RTP/paytable to manage. Admin game pickers (RTP, force-outcome, earnings, live
 * feed) should use this instead of the full registry. */
export const playableGames: GameRegistryEntry[] = gameRegistry.filter((g) => g.status !== "coming-soon");

/** Playable games that use the slot-style paytable/force-outcome admin tools. Fishing games are
 * managed separately on their own admin page (admin/AdminTigerStrikePage.tsx). */
export const slotGames: GameRegistryEntry[] = playableGames.filter((g) => g.category !== "fishing");
