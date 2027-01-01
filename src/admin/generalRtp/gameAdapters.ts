/**
 * How the General RTP page re-tunes each game to a new target RTP.
 *
 *  - "fit" games re-fit their own odds to whatever target their saved config carries, every time
 *    they load (each game's applyHouseRules) — so re-tuning is just: store the config with the new
 *    target, read it back through the game's own loader, and save what comes out. Instant.
 *  - "solve" games only check the target; their weights are found by simulation (the same solver
 *    as the "Solve for target" button on their RTP page). About a minute each.
 *  - "own" games keep a different kind of settings (Keno's per-pick paytables, Zeus vs Hades'
 *    tuning, Tiger Strike has none) — they're shown on the page but set on their own pages.
 *
 * Everything runs in the admin's browser, with the game's own code, so what's saved is exactly
 * what the game itself would accept.
 */
import { getBuffaloRtpConfig, getBuffaloDefaultConfig } from "../../games/Buffalo777/api";
import { getCashRtpConfig, getCashDefaultConfig } from "../../games/CashMachine/api";
import { getCrazy777RtpConfig, getCrazy777DefaultConfig } from "../../games/Crazy777/api";
import { getCrystalCloverRtpConfig, getCrystalCloverDefaultConfig } from "../../games/CrystalClover/api";
import { getFiveXRtpConfig, getFiveXDefaultConfig } from "../../games/FiveXRewind/api";
import { getFruityRtpConfig, getFruityDefaultConfig } from "../../games/Fruity777/api";
import { getGemsDeluxeRtpConfig, getGemsDeluxeDefaultConfig } from "../../games/GemsDeluxe/api";
import { getMega10xRtpConfig, getMega10xDefaultConfig } from "../../games/Mega10XPay/api";
import { getRubberDuckRtpConfig, getRubberDuckDefaultConfig } from "../../games/RubberDuck/api";
import { getShamrockRtpConfig, getShamrockDefaultConfig } from "../../games/ShamrockSpin/api";
import { getTopDollarRtpConfig, getTopDollarDefaultConfig } from "../../games/TopDollar/api";
import { getGemTempleRtpConfig, getGemTempleDefaultConfig } from "../../games/GemTemple/api";
import { getGoldenDragonRtpConfig, getGoldenDragonDefaultConfig, solveGoldenDragonTarget } from "../../games/GoldenDragon/api";
import { HOT7_RTP_STORAGE_KEY, getHot7RtpConfig, getHot7DefaultConfig, solveHot7Target } from "../../games/Hot7/api";
import { MILKY_MOOLAH_RTP_STORAGE_KEY, getMilkyMoolahRtpConfig, getMilkyMoolahDefaultConfig, solveMilkyMoolahTarget } from "../../games/MilkyMoolah/api";
import { LUCK_SHAMROCK_RTP_STORAGE_KEY, getLuckShamrockRtpConfig, getLuckShamrockDefaultConfig, solveLuckShamrockTarget } from "../../games/LuckShamrock/api";
import { LUCKY_777_RTP_STORAGE_KEY, getLucky777RtpConfig, getLucky777DefaultConfig, solveLucky777Target } from "../../games/Lucky777/api";
import { getLifeOfLuxuryRtpConfig, getLifeOfLuxuryDefaultConfig, solveLifeOfLuxuryWeights } from "../../games/LifeOfLuxury/api";
import { getTheFinerThingRtpConfig, getTheFinerThingDefaultConfig, solveTheFinerThingWeights } from "../../games/TheFinerThing/api";
import { getSizzlingRtpConfig, getSizzlingDefaultConfig, solveSizzlingWeights } from "../../games/SizzlingSevens/api";
import { getVegasHitsRtpConfig, getVegasHitsDefaultConfig, solveVegasHitsWeights } from "../../games/VegasHits/api";
import { getPresident47RtpConfig, getPresident47DefaultConfig, solvePresident47Weights } from "../../games/President47/api";
import { getCrazy7RtpConfig, getCrazy7DefaultConfig, solveCrazy7Loss } from "../../games/Crazy7/api";
import { getGoldBar7sRtpConfig, getGoldBar7sDefaultConfig, solveGoldBar7sLoss } from "../../games/GoldBar7s/api";
import { getFortuneLuckRtpConfig, getFortuneLuckDefaultConfig, solveFortuneLuckLoss } from "../../games/FortuneLuck/api";
import { getPancncksGoldRtpConfig, getPancncksGoldDefaultConfig, solvePancncksGoldLoss } from "../../games/PancncksGold/api";

import { KENO_RTP_PAGES } from "../kenoPages";

type Config = { targetRtpPercent: number } & Record<string, unknown>;
type Progress = (fraction: number) => void;

export type GameKind = "fit" | "solve" | "own";

export interface GameAdapter {
  /** The id its RTP config is stored under on the server (/api/admin/rtp-config/<id>). */
  gameId: string;
  name: string;
  kind: GameKind;
  /** The ids its spins are logged under (Keno's config covers three games). */
  spinIds: string[];
  /** Admin page for this game. */
  page: string;
  /** Games that share this config but each have their own page (Keno) — linked one by one. */
  pages?: { name: string; page: string }[];
  storageKey?: string;
  getConfig?: () => Config;
  getDefault?: () => Config;
  solve?: (config: Config, target: number, onProgress?: Progress) => Promise<{ config: Config; reachable: boolean }>;
}

// The games' own config types are richer than Config; these casts only widen them for this table.
const cfg = (f: () => unknown) => f as () => Config;
const solver = (f: (c: never, t: number, p?: Progress) => Promise<{ config: unknown; reachable: boolean }>) =>
  f as unknown as (config: Config, target: number, onProgress?: Progress) => Promise<{ config: Config; reachable: boolean }>;

const fit = (gameId: string, name: string, page: string, storageKey: string, getConfig: () => unknown, getDefault: () => unknown): GameAdapter => ({
  gameId,
  name,
  kind: "fit",
  spinIds: [gameId],
  page,
  storageKey,
  getConfig: cfg(getConfig),
  getDefault: cfg(getDefault),
});

const solve = (
  gameId: string,
  name: string,
  page: string,
  storageKey: string,
  getConfig: () => unknown,
  getDefault: () => unknown,
  run: (c: never, t: number, p?: Progress) => Promise<{ config: unknown; reachable: boolean }>
): GameAdapter => ({ ...fit(gameId, name, page, storageKey, getConfig, getDefault), kind: "solve", solve: solver(run) });

export const GAME_ADAPTERS: GameAdapter[] = [
  fit("buffalo-777", "Buffalo 777", "/admin/buffalo-rtp", "texas-slots-buffalo777-rtp-config", getBuffaloRtpConfig, getBuffaloDefaultConfig),
  fit("cash-machine", "Cash Machine", "/admin/cash-machine-rtp", "texas-slots-cashmachine-rtp-config", getCashRtpConfig, getCashDefaultConfig),
  fit("crazy-777", "Crazy 777", "/admin/crazy777-rtp", "texas-slots-crazy777-rtp-config", getCrazy777RtpConfig, getCrazy777DefaultConfig),
  fit("crystal-clover", "7 Crystal Clover", "/admin/crystal-clover-rtp", "texas-slots-crystalclover-rtp-config", getCrystalCloverRtpConfig, getCrystalCloverDefaultConfig),
  fit("5x-rewind", "5x Rewind", "/admin/5x-rewind-rtp", "texas-slots-5xrewind-rtp-config", getFiveXRtpConfig, getFiveXDefaultConfig),
  fit("fruity-777", "777 Fruity", "/admin/fruity-777-rtp", "texas-slots-fruity777-rtp-config", getFruityRtpConfig, getFruityDefaultConfig),
  fit("gems-deluxe", "Gems Deluxe", "/admin/gems-deluxe-rtp", "texas-slots-gemsdeluxe-rtp-config", getGemsDeluxeRtpConfig, getGemsDeluxeDefaultConfig),
  fit("mega-10x-pay", "Mega 10X Pay", "/admin/mega-10x-pay-rtp", "texas-slots-mega10xpay-rtp-config", getMega10xRtpConfig, getMega10xDefaultConfig),
  fit("rubber-duck", "Rubber Duck", "/admin/rubber-duck-rtp", "texas-slots-rubberduck-rtp-config", getRubberDuckRtpConfig, getRubberDuckDefaultConfig),
  fit("shamrock-spin", "Shamrock Spin", "/admin/shamrock-rtp", "texas-slots-shamrockspin-rtp-config", getShamrockRtpConfig, getShamrockDefaultConfig),
  fit("top-dollar", "Top Dollar", "/admin/top-dollar-rtp", "texas-slots-topdollar-rtp-config", getTopDollarRtpConfig, getTopDollarDefaultConfig),
  fit("gem-temple", "Gem Temple", "/admin/gem-temple-rtp", "texas-slots-gemtemple-rtp-config", getGemTempleRtpConfig, getGemTempleDefaultConfig),
  solve("life-of-luxury", "Life of Luxury", "/admin/life-of-luxury-rtp", "texas-slots-lifeofluxury-rtp-config", getLifeOfLuxuryRtpConfig, getLifeOfLuxuryDefaultConfig, solveLifeOfLuxuryWeights),
  solve("the-finer-thing", "Final Thing", "/admin/the-finer-thing-rtp", "texas-slots-thefinerthing-rtp-config", getTheFinerThingRtpConfig, getTheFinerThingDefaultConfig, solveTheFinerThingWeights),
  solve("sizzling-7s", "Sizzling 7s", "/admin/sizzling-rtp", "texas-slots-sizzling7s-rtp-config", getSizzlingRtpConfig, getSizzlingDefaultConfig, solveSizzlingWeights),
  solve("vegas-hits", "Vegas Hits", "/admin/vegas-hits-rtp", "texas-slots-vegashits-rtp-config", getVegasHitsRtpConfig, getVegasHitsDefaultConfig, solveVegasHitsWeights),
  solve("president-45", "President 47", "/admin/president-47-rtp", "texas-slots-president45-rtp-config", getPresident47RtpConfig, getPresident47DefaultConfig, solvePresident47Weights),
  // Crazy 7's reels alone pay well over 100% on 30 lines, so its target is met with the losing share.
  solve("crazy-7", "Lucky Fruit", "/admin/crazy-7-rtp", "texas-slots-crazy7-rtp-config", getCrazy7RtpConfig, getCrazy7DefaultConfig, solveCrazy7Loss),
  // Gold Bar 7s, like Crazy 7: its target is met with the losing share.
  solve("gold-bar-7s", "Gold Bar 7s", "/admin/gold-bar-7s-rtp", "texas-slots-goldbar7s-rtp-config", getGoldBar7sRtpConfig, getGoldBar7sDefaultConfig, solveGoldBar7sLoss),
  // Fortune Luck, like Gold Bar 7s: its target is met with the losing share (ways wins and feature triggers).
  solve("fortune-luck", "Fortune Luck", "/admin/fortune-luck-rtp", "texas-slots-fortuneluck-rtp-config", getFortuneLuckRtpConfig, getFortuneLuckDefaultConfig, solveFortuneLuckLoss),
  // Pancnck's Gold, like Gold Bar 7s: its target is met with the losing share.
  solve("pancncks-gold", "Pancnck's Gold", "/admin/pancncks-gold-rtp", "texas-slots-pancncksgold-rtp-config", getPancncksGoldRtpConfig, getPancncksGoldDefaultConfig, solvePancncksGoldLoss),
  // Golden Dragon: its target is met with the losing share too, worked out exactly (instant).
  solve("golden-dragon", "Golden Dragon", "/admin/golden-dragon-rtp", "texas-slots-goldendragon-rtp-config", getGoldenDragonRtpConfig, getGoldenDragonDefaultConfig, solveGoldenDragonTarget),
  // Hot 7, like Golden Dragon. Its Buy Bonus prices follow the target too.
  solve("hot-7", "Hot 7", "/admin/hot-7-rtp", HOT7_RTP_STORAGE_KEY, getHot7RtpConfig, getHot7DefaultConfig, solveHot7Target),
  solve("milky-moolah", "Milky Moolah", "/admin/milky-moolah-rtp", MILKY_MOOLAH_RTP_STORAGE_KEY, getMilkyMoolahRtpConfig, getMilkyMoolahDefaultConfig, solveMilkyMoolahTarget),
  solve("luck-shamrock", "Luck Shamrock", "/admin/luck-shamrock-rtp", LUCK_SHAMROCK_RTP_STORAGE_KEY, getLuckShamrockRtpConfig, getLuckShamrockDefaultConfig, solveLuckShamrockTarget),
  solve("lucky-777", "Lucky 777", "/admin/lucky-777-rtp", LUCKY_777_RTP_STORAGE_KEY, getLucky777RtpConfig, getLucky777DefaultConfig, solveLucky777Target),
  { gameId: "keno", name: "Hexa Keno + Super Keno Balls + SuperNova Keno", kind: "own", spinIds: KENO_RTP_PAGES.map((k) => k.id), page: `/admin/${KENO_RTP_PAGES[0].path}`, pages: KENO_RTP_PAGES.map((k) => ({ name: k.name, page: `/admin/${k.path}` })) },
  { gameId: "ultimate-keno", name: "Ultimate Keno", kind: "own", spinIds: ["ultimate-keno"], page: "/admin/ultimate-keno-rtp" },
  { gameId: "zeus-vs-hades", name: "Zeus vs Hades", kind: "own", spinIds: ["zeus-vs-hades"], page: "/admin/zeus-vs-hades-rtp" },
  { gameId: "tiger-strike", name: "Tiger Strike", kind: "own", spinIds: ["tiger-strike"], page: "/admin/tiger-strike" },
];

/** The target a game plays when nothing has been saved for it. */
export function defaultTargetOf(a: GameAdapter): number | null {
  try {
    return a.getDefault ? a.getDefault().targetRtpPercent : null;
  } catch {
    return null;
  }
}

/**
 * One table of `a` re-tuned to `target`: the saved table (or the game's default when none) is
 * stored under the game's key with the new target and read back through the game's own loader —
 * which re-fits the odds ("fit" games); "solve" games then run their solver from there. The
 * admin's own stored copy is put back afterwards.
 */
export async function retarget(a: GameAdapter, saved: Config | null, target: number, onProgress?: Progress): Promise<Config> {
  if (!a.storageKey || !a.getConfig || !a.getDefault) throw new Error(`${a.name} is set on its own page`);
  let previous: string | null = null;
  try {
    previous = localStorage.getItem(a.storageKey);
  } catch {
    /* storage unavailable */
  }
  try {
    const base = saved ?? a.getDefault();
    localStorage.setItem(a.storageKey, JSON.stringify({ ...base, targetRtpPercent: target }));
    const loaded = a.getConfig();
    if (Math.abs(loaded.targetRtpPercent - target) > 1e-6) {
      throw new Error(`${a.name} doesn't accept ${target}% (it kept ${loaded.targetRtpPercent}%)`);
    }
    if (a.kind === "fit") {
      onProgress?.(1);
      return loaded;
    }
    const solved = await a.solve!(loaded, target, onProgress);
    // The solver's weights couldn't get there with these pays — don't save a table that's off target.
    if (!solved.reachable) throw new Error(`${a.name} can't reach ${target}% with its current pays — change its pays on its own page`);
    return { ...solved.config, targetRtpPercent: target };
  } finally {
    try {
      if (previous === null) localStorage.removeItem(a.storageKey);
      else localStorage.setItem(a.storageKey, previous);
    } catch {
      /* storage unavailable */
    }
  }
}
