import { registerTable2Builder } from "../games/shared/serverRtpConfig";
import { computeBuffaloRtpPercent, getBuffaloRtpConfig } from "../games/Buffalo777/api";
import { computeCashRtpPercent, getCashRtpConfig } from "../games/CashMachine/api";
import { computeCrazy777RtpPercent, getCrazy777RtpConfig } from "../games/Crazy777/api";
import { computeCrystalCloverRtpPercent, getCrystalCloverRtpConfig } from "../games/CrystalClover/api";
import { computeFiveXRtpPercent, getFiveXRtpConfig } from "../games/FiveXRewind/api";
import { computeFruityRtpPercent, getFruityRtpConfig } from "../games/Fruity777/api";
import { computeGemsDeluxeRtpPercent, getGemsDeluxeRtpConfig } from "../games/GemsDeluxe/api";
import { computeMega10xRtpPercent, getMega10xRtpConfig } from "../games/Mega10XPay/api";
import { computeRubberDuckRtpPercent, getRubberDuckRtpConfig } from "../games/RubberDuck/api";
import { computeShamrockRtpPercent, getShamrockRtpConfig } from "../games/ShamrockSpin/api";
import { computeTopDollarRtpPercent, getTopDollarRtpConfig } from "../games/TopDollar/api";
import { computeGemTempleTableRtpPercent, getGemTempleRtpConfig } from "../games/GemTemple/api";
import { getGoldenDragonTable2 } from "../games/GoldenDragon/api";
import { getHot7Table2 } from "../games/Hot7/api";
import { getMilkyMoolahTable2 } from "../games/MilkyMoolah/api";
import { getLuckShamrockTable2 } from "../games/LuckShamrock/api";
import { getLucky777Table2 } from "../games/Lucky777/api";
import { TABLE2_PRESETS } from "./rtpTable2Presets";

/**
 * Table 2 for each game's admin RTP page: built from table 1 when the admin first opens it (and by
 * the page's "Rebuild table 2" button). Same target RTP as table 1, but:
 *  - fewer losing spins (about 20% fewer than table 1),
 *  - wins come more often — the small pays get more of the win frequency, the big pays less,
 *  - the free-spin / bonus trigger lands up to 1.5x as often (less where a costly bonus would eat
 *    the loss cut — see BONUS_BOOSTS).
 * Pays are never changed — only how often each outcome lands. The RTP is checked with the game's
 * own exact RTP formula, so table 2 plays at the same RTP as table 1.
 *
 * Games whose RTP is measured by simulation (Life of Luxury, The Finer Thing, Sizzling 7s, Vegas
 * Hits) have table 2 worked out ahead of time instead (rtpTable2Presets.ts).
 */

/** Table 2's loss rate as a share of table 1's. */
const LOSS_SHARE = 0.8;
/** How much more often the free-spin / bonus trigger lands in table 2 — the first that still cuts
 * the losses by at least MIN_LOSS_CUT is used (a costly bonus would otherwise eat the cut). */
const BONUS_BOOSTS = [1.5, 1.35, 1.2, 1.1];
const MIN_LOSS_CUT = 0.15;
/** The steepest tilt toward small pays allowed (keeps the big pays reachable). */
const MAX_TILT = 3;

type Row = { key: string; frequencyPercent: number; payoutMultiplier?: number | null };
type Config = Record<string, unknown>;

interface GameSpec {
  get: () => Config;
  rtp: (config: Config) => number;
  /** The odds table edited here. */
  table: "tiers" | "outcomes";
  /** Bonus / free-spin trigger rows (boosted, not tilted). */
  bonusKeys: string[];
  /** Rows that pay nothing — they absorb whatever frequency the rest doesn't use. */
  lossKeys: string[];
  /** The share of spins (0-100) that pay nothing. Default: the loss rows' total. */
  lossRate?: (config: Config) => number;
  /** Changes made before fitting (e.g. a bonus that lives in another table), given the bonus boost. */
  prepare?: (config: Config, bonusBoost: number) => Config;
}

const rowsOf = (config: Config, table: GameSpec["table"]) => config[table] as Row[];
const r4 = (v: number) => Math.round(v * 10000) / 10000;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Raises one row of a side table by BONUS_BOOST, taking the difference from another row. */
function boostSideRow(config: Config, tableKey: string, boostKey: string, fromKey: string, factor: number): Config {
  const rows = (config[tableKey] as Row[]).map((r) => ({ ...r }));
  const boost = rows.find((r) => r.key === boostKey);
  const from = rows.find((r) => r.key === fromKey);
  if (!boost || !from) return config;
  const extra = Math.min(boost.frequencyPercent * (factor - 1), from.frequencyPercent * 0.5);
  boost.frequencyPercent = r4(boost.frequencyPercent + extra);
  from.frequencyPercent = r4(from.frequencyPercent - extra);
  return { ...config, [tableKey]: rows };
}

/**
 * Table 1 → table 2 (see the module comment). `tilt` k reshapes the paying rows by (smallestPay /
 * pay)^k — more weight on small pays — then one scale factor on all paying rows brings the RTP back
 * to the target, the loss rows taking up the rest. k is searched so the loss rate lands at
 * LOSS_SHARE of table 1's (or as close as MAX_TILT allows).
 */
function buildTable2(spec: GameSpec, table1: Config): Config {
  const lossRate = spec.lossRate ?? ((c: Config) => rowsOf(c, spec.table).filter((r) => spec.lossKeys.includes(r.key)).reduce((s, r) => s + r.frequencyPercent, 0));
  const loss1 = lossRate(table1);
  let best: Config | null = null;
  for (const boost of BONUS_BOOSTS) {
    const c = buildWithBoost(spec, table1, boost, lossRate);
    if (!c) continue;
    if (!best || lossRate(c) < lossRate(best)) best = c;
    if (lossRate(c) <= loss1 * (1 - MIN_LOSS_CUT)) {
      best = c;
      break;
    }
  }
  return best ?? table1;
}

function buildWithBoost(spec: GameSpec, table1: Config, bonusBoost: number, lossRate: (c: Config) => number): Config | null {
  const target = Number(table1.targetRtpPercent);
  const base = spec.prepare ? spec.prepare(table1, bonusBoost) : table1;
  const targetLoss = lossRate(table1) * LOSS_SHARE;

  const rows = rowsOf(base, spec.table);
  const isPay = (r: Row) => !spec.lossKeys.includes(r.key) && !spec.bonusKeys.includes(r.key) && (r.payoutMultiplier ?? 0) > 0;
  const minPay = Math.min(...rows.filter(isPay).map((r) => r.payoutMultiplier as number));
  const lossTotal = rows.filter((r) => spec.lossKeys.includes(r.key)).reduce((s, r) => s + r.frequencyPercent, 0);

  /** The config for tilt k and scale s (paying rows × s; bonus rows × BONUS_BOOST; loss rows fill
   * the rest in their current proportions). Null if the loss rows would go negative. */
  const make = (k: number, s: number): Config | null => {
    const next = rows.map((r) => {
      if (spec.bonusKeys.includes(r.key)) return { ...r, frequencyPercent: r.frequencyPercent * bonusBoost };
      if (isPay(r)) return { ...r, frequencyPercent: r.frequencyPercent * s * Math.pow(minPay / (r.payoutMultiplier as number), k) };
      return { ...r };
    });
    const used = next.filter((r) => !spec.lossKeys.includes(r.key)).reduce((sum, r) => sum + r.frequencyPercent, 0);
    const left = 100 - used;
    if (left < 1) return null;
    for (const r of next) if (spec.lossKeys.includes(r.key)) r.frequencyPercent = lossTotal > 0 ? (r.frequencyPercent / lossTotal) * left : left / spec.lossKeys.length;
    return { ...base, [spec.table]: next };
  };

  /** For tilt k: the scale that puts the RTP on target (bisection — RTP rises with s). */
  const fit = (k: number): Config | null => {
    let lo = 0;
    let hi = 1;
    while (hi < 1e6) {
      const c = make(k, hi);
      if (!c || spec.rtp(c) >= target) break;
      lo = hi;
      hi *= 2;
    }
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      const c = make(k, mid);
      if (c && spec.rtp(c) < target) lo = mid;
      else hi = mid;
    }
    return make(k, lo);
  };

  // Search the tilt: the loss rate falls as k rises.
  let best = fit(0);
  let lo = 0;
  let hi = MAX_TILT;
  const atMax = fit(MAX_TILT);
  if (atMax && lossRate(atMax) > targetLoss) {
    best = atMax;
  } else {
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      const c = fit(mid);
      if (!c) {
        hi = mid;
        continue;
      }
      best = c;
      if (lossRate(c) > targetLoss) lo = mid;
      else hi = mid;
    }
  }
  if (!best) return null;

  // Round to 6 decimals; the loss rows take the rounding so it sums to 100.
  const rounded = rowsOf(best, spec.table).map((r) => ({ ...r, frequencyPercent: r6(r.frequencyPercent) }));
  const drift = 100 - rounded.reduce((s, r) => s + r.frequencyPercent, 0);
  const firstLoss = rounded.find((r) => spec.lossKeys.includes(r.key));
  if (firstLoss) firstLoss.frequencyPercent = r6(firstLoss.frequencyPercent + drift);
  return { ...best, [spec.table]: rounded };
}

const BUFFALO_TABLE2_FREE_GAMES_PERCENT = 10;

const RUBBER_DUCK_FRUITS = ["AVOCADO", "BANANA", "COCONUT", "GRAPES", "LEMON", "STRAWBERRY"];

const SPECS: Record<string, GameSpec> = {
  "buffalo-777": {
    get: getBuffaloRtpConfig as unknown as () => Config,
    rtp: (c) => computeBuffaloRtpPercent(c.tiers as never, c.freeSpinMinRange as never),
    table: "tiers",
    bonusKeys: [],
    lossKeys: ["loss"],
    // Table 2's free games (3x Gold Coin) land 1 spin in 10 (table 1: 1 in 20); the paying rows
    // are re-fitted around it.
    prepare: (c) => ({
      ...c,
      tiers: (c.tiers as Row[]).map((r) => (r.key === "coin" ? { ...r, frequencyPercent: BUFFALO_TABLE2_FREE_GAMES_PERCENT } : r)),
    }),
  },
  "gem-temple": {
    get: getGemTempleRtpConfig as unknown as () => Config,
    rtp: (c) => computeGemTempleTableRtpPercent(c as never),
    table: "tiers",
    bonusKeys: [],
    lossKeys: ["loss"],
  },
  "cash-machine": {
    get: getCashRtpConfig as unknown as () => Config,
    rtp: (c) => computeCashRtpPercent(c as never),
    table: "tiers",
    bonusKeys: ["zeroRespin"],
    lossKeys: ["loss"],
  },
  "crazy-777": {
    get: getCrazy777RtpConfig as unknown as () => Config,
    rtp: (c) => computeCrazy777RtpPercent(c as never),
    table: "tiers",
    bonusKeys: [],
    lossKeys: ["loss"],
    // The respin (free spins) trigger is on the special reel.
    prepare: (c, boost) => boostSideRow(c, "specialReelTiers", "respin", "specialEmpty", boost),
  },
  "crystal-clover": {
    get: getCrystalCloverRtpConfig as unknown as () => Config,
    rtp: (c) => computeCrystalCloverRtpPercent(c as never),
    table: "outcomes",
    bonusKeys: [],
    lossKeys: ["loss"],
  },
  "5x-rewind": {
    get: getFiveXRtpConfig as unknown as () => Config,
    rtp: (c) => computeFiveXRtpPercent(c as never),
    table: "tiers",
    bonusKeys: [],
    lossKeys: ["loss"],
  },
  "fruity-777": {
    get: getFruityRtpConfig as unknown as () => Config,
    rtp: (c) => computeFruityRtpPercent(c as never),
    table: "tiers",
    bonusKeys: ["freeSpin"],
    lossKeys: ["loss"],
  },
  "gems-deluxe": {
    get: getGemsDeluxeRtpConfig as unknown as () => Config,
    rtp: (c) => computeGemsDeluxeRtpPercent(c as never),
    table: "tiers",
    bonusKeys: ["dollarBonus"],
    lossKeys: ["loss"],
  },
  "mega-10x-pay": {
    get: getMega10xRtpConfig as unknown as () => Config,
    rtp: (c) => computeMega10xRtpPercent(c as never),
    table: "tiers",
    bonusKeys: [],
    lossKeys: ["loss"],
  },
  "rubber-duck": {
    get: getRubberDuckRtpConfig as unknown as () => Config,
    rtp: (c) => computeRubberDuckRtpPercent(c as never),
    table: "tiers",
    bonusKeys: ["BONUS"],
    lossKeys: RUBBER_DUCK_FRUITS,
    // A spin loses when all 5 reels land a fruit.
    lossRate: (c) => {
      const fruit = (c.tiers as Row[]).filter((r) => RUBBER_DUCK_FRUITS.includes(r.key)).reduce((s, r) => s + r.frequencyPercent, 0) / 100;
      return Math.pow(fruit, 5) * 100;
    },
  },
  "shamrock-spin": {
    get: getShamrockRtpConfig as unknown as () => Config,
    rtp: (c) => computeShamrockRtpPercent(c as never),
    table: "outcomes",
    bonusKeys: ["freeSpin"],
    lossKeys: ["loss"],
  },
  "top-dollar": {
    get: getTopDollarRtpConfig as unknown as () => Config,
    rtp: (c) => computeTopDollarRtpPercent(c as never),
    table: "tiers",
    bonusKeys: ["dollarBonus"],
    lossKeys: ["loss"],
  },
};

/** Table 2 for `gameId`, built from its table 1 (the config the game's getter reads now). */
export function buildGameTable2(gameId: string): Config | null {
  const preset = TABLE2_PRESETS[gameId];
  if (preset) return preset();
  const spec = SPECS[gameId];
  if (!spec) return null;
  return buildTable2(spec, spec.get());
}

/** Golden Dragon's and Hot 7's odds are reels, not outcomes: their table 2 is a second set of reels. */
TABLE2_PRESETS["golden-dragon"] = () => ({ ...getGoldenDragonTable2() });
TABLE2_PRESETS["hot-7"] = () => ({ ...getHot7Table2() });
TABLE2_PRESETS["milky-moolah"] = () => ({ ...getMilkyMoolahTable2() });
TABLE2_PRESETS["luck-shamrock"] = () => ({ ...getLuckShamrockTable2() });
TABLE2_PRESETS["lucky-777"] = () => ({ ...getLucky777Table2() });

/** Games that have a table 2. */
export const TABLE2_GAMES = new Set([...Object.keys(SPECS), ...Object.keys(TABLE2_PRESETS)]);

for (const gameId of TABLE2_GAMES) {
  registerTable2Builder(gameId, () => buildGameTable2(gameId));
}
