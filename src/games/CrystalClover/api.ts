/**
 * 7 Crystal Clover's RNG, paytable, and balance are all computed entirely in the browser — RTP
 * and odds are configured client-side (see the RTP control below) and every spin resolves
 * locally, on the same tick, instead of over the network. Everything below (other than
 * `logSpinResult`) is a faithful port of what used to live in
 * `backEnd/src/games/CrystalClover/{config,engine,winCalc}.ts`, using the exact same tier
 * weights/payout multipliers/rule-tier map/reel-state chance that previously came from
 * `backEnd/src/services/paytableConfig.ts`'s `DEFAULT_CONFIGS["crystal-clover"]` and its
 * `computeCrystalCloverRtpPercent`. Kept as the same exported function names/signatures as the
 * old network calls (`spinRequest`, `getCrystalCloverConfig`) so `CrystalCloverGame.tsx` didn't
 * need type changes — `spinRequest` gains one new parameter (`currentBalance`), the same shape
 * every other already-offline game's `spinRequest` uses, since this game's `SpinResponse` (like
 * theirs) already carries a `balance` field.
 *
 * There's no bonus-round state to track here at all — this game has no free spins/respins, so
 * `spinRequest` was already a single-shot, per-call function even on the backend.
 *
 * Unlike Crazy 777/5x Rewind's static cosmetic paytables, `getCrystalCloverConfig()` stays live-
 * derived from the current RTP config (same as the old backend's /config route did) — the in-game
 * paytable modal (CrystalCloverGame.tsx's PaytableModal) actually renders these numbers, so they
 * need to track whatever the admin has configured, not a frozen snapshot.
 *
 * The one exception is `logSpinResult`: a write-only, fire-and-forget call to a minimal backend
 * endpoint (`backEnd/src/games/CrystalClover/routes.ts`) that just records the already-decided
 * result into the same `SpinHistory` collection every other game uses, so Crystal Clover spins
 * show up in the admin dashboard (Earnings, Player Detail, Live Feed) like every other game's. It
 * never influences gameplay — the spin itself is fully decided above before this is called.
 */

import { apiClient } from "../../api/client";

export type CrystalCloverSymbol = "SEVEN_CLOVER" | "TRIPLE_BAR" | "DOUBLE_BAR" | "BAR" | "WILD" | "MULTIPLIER_2X";

/** grid[reelIndex][rowIndex] — row 0 = TOP, 1 = MIDDLE, 2 = BOTTOM. `null` means that reel has
 * no symbol on this row at all — every reel always shows either 1 symbol on the middle row, or
 * 2 symbols on the top+bottom rows, never all 3. */
export type Grid = (CrystalCloverSymbol | null)[][];

export type WinTierName = "BIG WIN" | "MEGA WIN" | "JACKPOT";

export interface LineWin {
  lineNumber: number;
  symbol: CrystalCloverSymbol;
  matchCount: number;
  basePayout: number;
  wildCount: number;
  wildMultiplier: number;
  betMultiplier: number;
  finalWin: number;
  positions: [number, number][];
  isPureWild: boolean;
  isAnyBar: boolean;
}

export interface SpinEvaluation {
  lineWins: LineWin[];
  totalLineWin: number;
  multiplierCount: number;
  multiplierFactor: number;
  finalWin: number;
  winningPositions: [number, number][];
}

export interface SpinResponse {
  grid: Grid;
  evaluation: SpinEvaluation;
  winAmount: number;
  tier: WinTierName | null;
  balance: number;
  meta: { forced: boolean };
}

export interface PaytableRow {
  symbol: CrystalCloverSymbol;
  payout: number;
}

export interface CrystalCloverConfigResponse {
  meta: { id: string; name: string; description: string; minBet: number; maxBet: number };
  betLevels: number[];
  minBet: number;
  maxBet: number;
  paylineCount: number;
  paylines: [number, number, number][];
  paytable: PaytableRow[];
  anyBarPayout: number;
  wild: { symbol: "WILD"; multiplierBase: number; purePayout: Record<1 | 2 | 3, number> };
  multiplier: { symbol: "MULTIPLIER_2X"; base: number };
}

// --- Game shape — ported verbatim from backEnd/src/games/CrystalClover/config.ts ------------

const REEL_COUNT = 3;
const ROW_COUNT = 3;

const BET_LEVELS = [0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 15, 20, 25, 30];

/** The 9 fixed payline patterns — one row index (0/1/2) per reel. */
const PAYLINES: readonly [number, number, number][] = [
  [1, 1, 1], // 1 - MMM
  [0, 0, 0], // 2 - TTT
  [2, 2, 2], // 3 - BBB
  [0, 1, 2], // 4 - top-mid-bottom diagonal
  [2, 1, 0], // 5 - bottom-mid-top diagonal
  [0, 2, 0], // 6 - top-bottom-top (upper Λ)
  [2, 0, 2], // 7 - bottom-top-bottom (lower Λ)
  [1, 0, 1], // 8 - mid-top-mid (∧)
  [1, 2, 1], // 9 - mid-bottom-mid (∨)
];

const WILD_SYMBOL: CrystalCloverSymbol = "WILD";
const MULTIPLIER_SYMBOL: CrystalCloverSymbol = "MULTIPLIER_2X";

/** The 3 BAR-family symbols — a rolled ANY_BAR win renders as a mixed (non-identical) run of
 * these three. */
const BAR_FAMILY: CrystalCloverSymbol[] = ["BAR", "DOUBLE_BAR", "TRIPLE_BAR"];

/** Every cosmetic win pattern the reels can render, independent of payout — `ruleTierMap`
 * (admin-editable) decides which of simpleWin/bigWin/megaWin/jackpot each one actually pays as;
 * the id itself only decides which symbols get drawn. */
const WIN_RULE_IDS = ["SEVEN_CLOVER", "TRIPLE_BAR", "DOUBLE_BAR", "BAR", "ANY_BAR", "ONE_WILD", "TWO_WILD", "THREE_WILD"] as const;
export type WinRuleId = (typeof WIN_RULE_IDS)[number];

// --- Admin-adjustable RTP control (fully client-side — no backend for this game) ------------

export type TierKey = "loss" | "simpleWin" | "bigWin" | "megaWin" | "jackpot";
export type SpecialTierKey = "specialEmpty" | "multiplier2x" | "multiplier4x" | "multiplier8x";

export interface TierRow {
  key: TierKey;
  frequencyPercent: number;
  payoutMultiplier: number | null;
}

export interface SpecialTierRow {
  key: SpecialTierKey;
  frequencyPercent: number;
  payoutMultiplier: number | null;
}

export interface CrystalCloverRtpConfig {
  targetRtpPercent: number;
  tiers: TierRow[];
  ruleTierMap: Record<WinRuleId, TierKey>;
  celebrationMap: Partial<Record<TierKey, WinTierName | null>>;
  specialReelTiers: SpecialTierRow[];
  reelStateConfig: { centerRowChancePercent: number };
}

const RTP_CONFIG_STORAGE_KEY = "texas-slots-crystalclover-rtp-config";
export const DEFAULT_CRYSTAL_CLOVER_TARGET_RTP_PERCENT = 90.0;

/** Ported verbatim from paytableConfig.ts's DEFAULT_CONFIGS["crystal-clover"] — the actual live
 * odds this game shipped with. Frequencies/payouts solved to land at ~90%. NOTE (same caveat the
 * backend's own comment carried): computeCrystalCloverRtpPercent is only a LOWER BOUND on the
 * true realized RTP — since the grid can incidentally satisfy lines beyond the designated one,
 * every spin's *actual* payout can run a bit above this closed-form estimate. Accepted
 * trade-off, not a bug. */
const BASE_TIERS: TierRow[] = [
  { key: "loss", frequencyPercent: 45, payoutMultiplier: null },
  { key: "simpleWin", frequencyPercent: 48, payoutMultiplier: 0.5284 },
  { key: "bigWin", frequencyPercent: 5, payoutMultiplier: 3.1704 },
  { key: "megaWin", frequencyPercent: 1.5, payoutMultiplier: 10.5681 },
  { key: "jackpot", frequencyPercent: 0.5, payoutMultiplier: 52.8405 },
];

const BASE_RULE_TIER_MAP: Record<WinRuleId, TierKey> = {
  SEVEN_CLOVER: "bigWin",
  TRIPLE_BAR: "simpleWin",
  DOUBLE_BAR: "simpleWin",
  BAR: "simpleWin",
  ANY_BAR: "simpleWin",
  ONE_WILD: "simpleWin",
  TWO_WILD: "megaWin",
  THREE_WILD: "jackpot",
};

const BASE_CELEBRATION_MAP: Partial<Record<TierKey, WinTierName | null>> = {
  simpleWin: null,
  bigWin: "BIG WIN",
  megaWin: "MEGA WIN",
  jackpot: "JACKPOT",
};

/** MULTIPLIER_2X's independent roll — sums to 100% on its own. payoutMultiplier is the ×N
 * actually credited; MULTIPLIER_COPY_COUNT below pairs each row 1:1 with how many MULTIPLIER_2X
 * symbols cosmetically render. */
const BASE_SPECIAL_TIERS: SpecialTierRow[] = [
  { key: "specialEmpty", frequencyPercent: 95, payoutMultiplier: 1 },
  { key: "multiplier2x", frequencyPercent: 4, payoutMultiplier: 2 },
  { key: "multiplier4x", frequencyPercent: 0.8, payoutMultiplier: 4 },
  { key: "multiplier8x", frequencyPercent: 0.2, payoutMultiplier: 8 },
];

/** Chance a reel not forced by the designated win line lands 1-symbol-center vs.
 * 2-symbols-top+bottom — 50/50 out of the box. */
const BASE_REEL_STATE_CONFIG = { centerRowChancePercent: 50 };

export function getCrystalCloverDefaultConfig(): CrystalCloverRtpConfig {
  return {
    targetRtpPercent: DEFAULT_CRYSTAL_CLOVER_TARGET_RTP_PERCENT,
    tiers: BASE_TIERS.map((t) => ({ ...t })),
    ruleTierMap: { ...BASE_RULE_TIER_MAP },
    celebrationMap: { ...BASE_CELEBRATION_MAP },
    specialReelTiers: BASE_SPECIAL_TIERS.map((t) => ({ ...t })),
    reelStateConfig: { ...BASE_REEL_STATE_CONFIG },
  };
}

function isValidConfig(value: unknown): value is CrystalCloverRtpConfig {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.targetRtpPercent === "number" &&
    Array.isArray(v.tiers) &&
    v.tiers.length > 0 &&
    typeof v.ruleTierMap === "object" &&
    v.ruleTierMap !== null &&
    typeof v.celebrationMap === "object" &&
    v.celebrationMap !== null &&
    Array.isArray(v.specialReelTiers) &&
    v.specialReelTiers.length > 0 &&
    typeof v.reelStateConfig === "object" &&
    v.reelStateConfig !== null
  );
}

/** Reads the admin's saved RTP config from localStorage — falls back to the fresh default if
 * nothing's been saved yet, the stored value is corrupt/malformed, or localStorage itself is
 * unavailable (private browsing, etc.). */
export function getCrystalCloverRtpConfig(): CrystalCloverRtpConfig {
  try {
    const raw = localStorage.getItem(RTP_CONFIG_STORAGE_KEY);
    if (raw === null) return getCrystalCloverDefaultConfig();
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidConfig(parsed)) return getCrystalCloverDefaultConfig();
    return parsed;
  } catch {
    return getCrystalCloverDefaultConfig();
  }
}

/** Persists a new RTP config — takes effect on the very next spin (spinRequest re-reads this on
 * every call, see below), no reload or cross-tab wiring needed. Silently no-ops if localStorage
 * isn't available. */
export function setCrystalCloverRtpConfig(config: CrystalCloverRtpConfig): void {
  try {
    localStorage.setItem(RTP_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private browsing / storage disabled — setting just won't persist */
  }
}

/**
 * 7 Crystal Clover is outcome-first — one discrete tier rolled from `tiers`, then an independent
 * MULTIPLIER_2X roll from `specialReelTiers` applied as a flat multiplier on top. Both are plain
 * weighted rolls over admin-set frequencies/payouts, so this is exact closed-form arithmetic:
 * RTP = baseRTP × E[multiplier effect]. Ported verbatim from paytableConfig.ts's
 * computeCrystalCloverRtpPercent — see the module doc comment on why this is a lower bound, not
 * an exact figure, on the true realized RTP.
 */
export function computeCrystalCloverRtpPercent(config: CrystalCloverRtpConfig): number {
  const baseRtp = config.tiers.reduce((sum, t) => sum + (t.frequencyPercent / 100) * (t.payoutMultiplier ?? 0), 0);
  const multiplierEV =
    config.specialReelTiers.reduce((sum, t) => sum + (t.frequencyPercent / 100) * (t.payoutMultiplier ?? 1), 0) || 1;
  return baseRtp * multiplierEV * 100;
}

/** Rescales `tiers` to land on a new target — identical technique to the generic admin page's own
 * `rescaleLineTiers`: every tier with a real payoutMultiplier has its frequency scaled by `scale`
 * (clamped at 0), then `loss` absorbs whatever's left so frequencies still sum to exactly 100%.
 * RTP here is linear in the line tiers' own frequencies (multiplierEV depends only on
 * specialReelTiers, which this never touches), so a single pass lands exactly on target — no
 * iteration needed, unlike Crazy 777. */
export function rescaleCrystalCloverTiers(tiers: TierRow[], scale: number): TierRow[] {
  const scaled = tiers.map((t) =>
    t.payoutMultiplier !== null ? { ...t, frequencyPercent: Math.max(0, t.frequencyPercent * scale) } : t
  );
  const nonLossSum = scaled.reduce((sum, t) => (t.key === "loss" ? sum : sum + t.frequencyPercent), 0);
  return scaled.map((t) => (t.key === "loss" ? { ...t, frequencyPercent: Math.max(0, 100 - nonLossSum) } : t));
}

// --- Win-line logic — ported verbatim from backEnd/src/games/CrystalClover/{engine,winCalc}.ts

/** Pure structural classifier — does this line's 3 cells form one of the known win patterns? Any
 * `null` (empty) cell means an automatic non-match, since a reel in either 2-state shape always
 * leaves at least one payline's worth of cells empty on it. Mirrors buildSymbolsForRule exactly,
 * in reverse. */
function classifyLine(
  cells: [CrystalCloverSymbol | null, CrystalCloverSymbol | null, CrystalCloverSymbol | null]
): WinRuleId | null {
  if (cells.some((c) => c === null)) return null;
  const [a, b, c] = cells as [CrystalCloverSymbol, CrystalCloverSymbol, CrystalCloverSymbol];

  const wildCount = [a, b, c].filter((s) => s === WILD_SYMBOL).length;
  if (wildCount === 3) return "THREE_WILD";
  if (wildCount === 2) return "TWO_WILD";
  if (wildCount === 1) return "ONE_WILD";

  if (a === b && b === c) {
    if (a === "SEVEN_CLOVER") return "SEVEN_CLOVER";
    if (a === "TRIPLE_BAR") return "TRIPLE_BAR";
    if (a === "DOUBLE_BAR") return "DOUBLE_BAR";
    if (a === "BAR") return "BAR";
    return null; // MULTIPLIER_2X x3 isn't a real win pattern
  }

  if (BAR_FAMILY.includes(a) && BAR_FAMILY.includes(b) && BAR_FAMILY.includes(c)) {
    return "ANY_BAR";
  }

  return null;
}

function getCelebration(tierKey: TierKey, config: CrystalCloverRtpConfig): WinTierName | null {
  const configured = config.celebrationMap[tierKey];
  return configured !== undefined ? configured : (BASE_CELEBRATION_MAP[tierKey] ?? null);
}

/** Ranks a celebration tier so a spin with several incidental wins celebrates at least as big as
 * its best individual matched line. */
function celebrationRank(tier: WinTierName | null): number {
  if (tier === "JACKPOT") return 3;
  if (tier === "MEGA WIN") return 2;
  if (tier === "BIG WIN") return 1;
  return 0;
}

/** Weighted-random pick of one tier row by frequencyPercent. */
function weightedPick<T extends { frequencyPercent: number }>(rows: T[]): T | null {
  if (rows.length === 0) return null;
  const total = rows.reduce((sum, t) => sum + t.frequencyPercent, 0);
  let roll = Math.random() * total;
  for (const row of rows) {
    roll -= row.frequencyPercent;
    if (roll < 0) return row;
  }
  return rows[rows.length - 1];
}

/** Uniform pick among whichever WIN_RULE_IDs the admin's ruleTierMap has mapped to this tier
 * key. Purely cosmetic. */
function pickRuleForTier(ruleTierMap: Record<WinRuleId, TierKey>, tierKey: TierKey): WinRuleId {
  const candidates = (Object.entries(ruleTierMap) as [WinRuleId, TierKey][]).filter(([, v]) => v === tierKey).map(([k]) => k);
  if (candidates.length === 0) return WIN_RULE_IDS[Math.floor(Math.random() * WIN_RULE_IDS.length)];
  return candidates[Math.floor(Math.random() * candidates.length)];
}

/** How many MULTIPLIER_2X copies to cosmetically place on the grid for each special-reel tier —
 * paired 1:1 with that tier's own admin-editable payoutMultiplier. Purely a display count; the
 * credited factor always comes from the rolled row's own payoutMultiplier, not from this count. */
const MULTIPLIER_COPY_COUNT: Partial<Record<SpecialTierKey, number>> = {
  specialEmpty: 0,
  multiplier2x: 1,
  multiplier4x: 2,
  multiplier8x: 3,
};

const FILLER_POOL: CrystalCloverSymbol[] = ["SEVEN_CLOVER", "BAR", "DOUBLE_BAR", "TRIPLE_BAR"];
function randomFiller(): CrystalCloverSymbol {
  return FILLER_POOL[Math.floor(Math.random() * FILLER_POOL.length)];
}

function randomBarFamily(exclude?: CrystalCloverSymbol): CrystalCloverSymbol {
  const pool = exclude ? BAR_FAMILY.filter((s) => s !== exclude) : BAR_FAMILY;
  return pool[Math.floor(Math.random() * pool.length)];
}

function shuffle3<T>(items: [T, T, T]): [T, T, T] {
  const arr = [...items] as [T, T, T];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** The exact 3-symbol line for a given rule — the only place a rule's cosmetic pattern is
 * defined. */
function buildSymbolsForRule(ruleId: WinRuleId): [CrystalCloverSymbol, CrystalCloverSymbol, CrystalCloverSymbol] {
  switch (ruleId) {
    case "SEVEN_CLOVER":
      return ["SEVEN_CLOVER", "SEVEN_CLOVER", "SEVEN_CLOVER"];
    case "TRIPLE_BAR":
      return ["TRIPLE_BAR", "TRIPLE_BAR", "TRIPLE_BAR"];
    case "DOUBLE_BAR":
      return ["DOUBLE_BAR", "DOUBLE_BAR", "DOUBLE_BAR"];
    case "BAR":
      return ["BAR", "BAR", "BAR"];
    case "ANY_BAR": {
      const a = randomBarFamily();
      const b = randomBarFamily(a);
      return [a, b, a];
    }
    case "ONE_WILD":
      return shuffle3([WILD_SYMBOL, randomFiller(), randomFiller()]);
    case "TWO_WILD":
      return shuffle3([WILD_SYMBOL, WILD_SYMBOL, randomFiller()]);
    case "THREE_WILD":
      return [WILD_SYMBOL, WILD_SYMBOL, WILD_SYMBOL];
  }
}

function rollReelState(centerRowChancePercent: number): "CENTER" | "TOP_BOTTOM" {
  return Math.random() * 100 < centerRowChancePercent ? "CENTER" : "TOP_BOTTOM";
}

/** Builds the full grid: the designated line (if any) gets `lineSymbols` on its 3 cells, which
 * also forces each of those 3 reels' 2-state shape. A reel the designated line doesn't touch
 * (only possible when there's no designated line at all, i.e. a rolled "loss") rolls its own
 * state via `centerRowChancePercent`. `multiplierCopies` MULTIPLIER_2X symbols are then
 * sprinkled onto cells that are outside the designated line AND already hold a real filler
 * symbol (never onto an empty slot, which would break a reel's 2-state shape). */
function buildGrid(
  designatedLineIndex: number | null,
  lineSymbols: [CrystalCloverSymbol, CrystalCloverSymbol, CrystalCloverSymbol] | null,
  multiplierCopies: number,
  centerRowChancePercent: number
): Grid {
  const grid: (CrystalCloverSymbol | null)[][] = Array.from({ length: REEL_COUNT }, () => new Array(ROW_COUNT).fill(null));
  const designatedCells = new Set<string>();
  if (designatedLineIndex !== null) {
    PAYLINES[designatedLineIndex].forEach((row, reel) => designatedCells.add(`${reel},${row}`));
  }

  for (let reel = 0; reel < REEL_COUNT; reel++) {
    const requiredRow = designatedLineIndex !== null ? PAYLINES[designatedLineIndex][reel] : null;

    if (requiredRow !== null && lineSymbols) {
      const requiredSymbol = lineSymbols[reel];
      if (requiredRow === 1) {
        grid[reel][1] = requiredSymbol; // center-only — rows 0/2 stay null
      } else {
        grid[reel][requiredRow] = requiredSymbol;
        grid[reel][requiredRow === 0 ? 2 : 0] = randomFiller(); // top+bottom — row 1 stays null
      }
    } else {
      const state = rollReelState(centerRowChancePercent);
      if (state === "CENTER") {
        grid[reel][1] = randomFiller();
      } else {
        grid[reel][0] = randomFiller();
        grid[reel][2] = randomFiller();
      }
    }
  }

  if (multiplierCopies > 0) {
    const eligible: [number, number][] = [];
    for (let reel = 0; reel < REEL_COUNT; reel++) {
      for (let row = 0; row < ROW_COUNT; row++) {
        if (designatedCells.has(`${reel},${row}`)) continue;
        if (grid[reel][row] === null) continue;
        eligible.push([reel, row]);
      }
    }
    for (let i = eligible.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
    }
    eligible.slice(0, multiplierCopies).forEach(([reel, row]) => (grid[reel][row] = MULTIPLIER_SYMBOL));
  }

  return grid as Grid;
}

/** Checks all 9 PAYLINES against the built grid and pays every one that matches, summed — not
 * just the designated line. `bestTier` is the celebration for whichever matched line resolves to
 * the highest tier, so a spin with several incidental wins still celebrates appropriately. */
function evaluateAllLines(
  grid: Grid,
  config: CrystalCloverRtpConfig,
  betMultiplier: number
): { lineWins: LineWin[]; totalLineWin: number; winningPositions: [number, number][]; bestTier: WinTierName | null } {
  const ruleTierMap = config.ruleTierMap;
  const lineWins: LineWin[] = [];
  let totalLineWin = 0;
  let bestTier: WinTierName | null = null;
  const winningPositions: [number, number][] = [];
  const seenPositions = new Set<string>();

  PAYLINES.forEach((line, lineIdx) => {
    const cells = line.map((row, reel) => grid[reel][row]) as [
      CrystalCloverSymbol | null,
      CrystalCloverSymbol | null,
      CrystalCloverSymbol | null,
    ];
    const ruleId = classifyLine(cells);
    if (!ruleId) return;

    const tierKey = ruleTierMap[ruleId];
    const tierRow = tierKey ? config.tiers.find((t) => t.key === tierKey) : undefined;
    const basePayout = tierRow?.payoutMultiplier ?? 0;
    if (basePayout <= 0) return;

    const symbols = cells as [CrystalCloverSymbol, CrystalCloverSymbol, CrystalCloverSymbol];
    const isPureWild = ruleId === "ONE_WILD" || ruleId === "TWO_WILD" || ruleId === "THREE_WILD";
    const isAnyBar = ruleId === "ANY_BAR";
    const wildCount = symbols.filter((s) => s === WILD_SYMBOL).length;
    const positions: [number, number][] = line.map((row, reel) => [reel, row] as [number, number]);
    const lineFinalWin = basePayout * betMultiplier;

    lineWins.push({
      lineNumber: lineIdx + 1,
      symbol: isPureWild ? WILD_SYMBOL : symbols[0],
      matchCount: 3,
      basePayout,
      wildCount,
      wildMultiplier: 1,
      betMultiplier,
      finalWin: lineFinalWin,
      positions,
      isPureWild,
      isAnyBar,
    });
    totalLineWin += lineFinalWin;

    const lineTier = tierKey ? getCelebration(tierKey, config) : null;
    if (celebrationRank(lineTier) > celebrationRank(bestTier)) bestTier = lineTier;

    for (const pos of positions) {
      const key = `${pos[0]},${pos[1]}`;
      if (!seenPositions.has(key)) {
        seenPositions.add(key);
        winningPositions.push(pos);
      }
    }
  });

  return { lineWins, totalLineWin, winningPositions, bestTier };
}

function resolve(
  tierRow: TierRow,
  totalBet: number,
  config: CrystalCloverRtpConfig
): { grid: Grid; evaluation: SpinEvaluation; winAmount: number; tier: WinTierName | null } {
  const multiplierRow = weightedPick(config.specialReelTiers);
  const multiplierFactor = multiplierRow?.payoutMultiplier ?? 1;
  const multiplierCopies = (multiplierRow && MULTIPLIER_COPY_COUNT[multiplierRow.key]) ?? 0;

  let lineIndex: number | null = null;
  let lineSymbols: [CrystalCloverSymbol, CrystalCloverSymbol, CrystalCloverSymbol] | null = null;

  if (tierRow.key !== "loss") {
    const ruleId = pickRuleForTier(config.ruleTierMap, tierRow.key);
    lineIndex = Math.floor(Math.random() * PAYLINES.length);
    lineSymbols = buildSymbolsForRule(ruleId);
  }

  const grid = buildGrid(lineIndex, lineSymbols, multiplierCopies, config.reelStateConfig.centerRowChancePercent);

  const { lineWins, totalLineWin, winningPositions, bestTier } = evaluateAllLines(grid, config, totalBet);
  const finalWin = totalLineWin * multiplierFactor;
  const winAmount = Math.round(finalWin * 100) / 100;

  const evaluation: SpinEvaluation = {
    lineWins,
    totalLineWin,
    multiplierCount: multiplierCopies,
    multiplierFactor,
    finalWin,
    winningPositions,
  };

  return { grid, evaluation, winAmount, tier: bestTier };
}

/** Runs one local, outcome-first spin: the tier is decided first (by frequency), then the grid
 * is synthesized to match — same algorithm as the old backend's engine.ts. `currentBalance` is
 * the player's balance right before this spin — the new balance (bet deducted, win credited) is
 * computed here and returned. Resolves on the same tick (no network involved), kept as an async
 * function purely so call sites can keep using `await spinRequest(...)` unchanged. */
export async function spinRequest(betLevel: number, currentBalance = 0): Promise<SpinResponse> {
  const config = getCrystalCloverRtpConfig();
  const tierRow = weightedPick(config.tiers) ?? { key: "loss" as const, frequencyPercent: 100, payoutMultiplier: null };
  const { grid, evaluation, winAmount, tier } = resolve(tierRow, betLevel, config);

  const balance = Math.round((currentBalance - betLevel + winAmount) * 100) / 100;

  return { grid, evaluation, winAmount, tier, balance, meta: { forced: false } };
}

/** The payout a cosmetic WIN_RULE_ID actually credits — whatever tier the admin's ruleTierMap
 * currently assigns it to. Falls back to 0 if unmapped. */
function payoutForRule(ruleId: WinRuleId, config: CrystalCloverRtpConfig): number {
  const tierKey = config.ruleTierMap[ruleId];
  const tierRow = tierKey ? config.tiers.find((t) => t.key === tierKey) : undefined;
  return tierRow?.payoutMultiplier ?? 0;
}

export async function getCrystalCloverConfig(): Promise<CrystalCloverConfigResponse> {
  const config = getCrystalCloverRtpConfig();

  const paytable: PaytableRow[] = (["SEVEN_CLOVER", "TRIPLE_BAR", "DOUBLE_BAR", "BAR"] as const).map((symbol) => ({
    symbol,
    payout: payoutForRule(symbol, config),
  }));

  return {
    meta: {
      id: "crystal-clover",
      name: "7 Crystal Clover",
      description: "Classic 3-reel, 9-line slot with wild substitution and a 2X multiplier symbol",
      minBet: BET_LEVELS[0],
      maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    },
    betLevels: BET_LEVELS,
    minBet: BET_LEVELS[0],
    maxBet: BET_LEVELS[BET_LEVELS.length - 1],
    paylineCount: PAYLINES.length,
    paylines: PAYLINES as [number, number, number][],
    paytable,
    anyBarPayout: payoutForRule("ANY_BAR", config),
    wild: {
      symbol: "WILD",
      multiplierBase: 2,
      purePayout: {
        1: payoutForRule("ONE_WILD", config),
        2: payoutForRule("TWO_WILD", config),
        3: payoutForRule("THREE_WILD", config),
      },
    },
    multiplier: { symbol: "MULTIPLIER_2X", base: 2 },
  };
}

/** Fire-and-forget: records a spin that already happened (locally) into the backend's
 * SpinHistory, purely for admin record-keeping — see the module doc comment above. */
export async function logSpinResult(params: {
  betAmount: number;
  winAmount: number;
  reelSymbols: Grid;
  balanceAfter: number;
  tier: WinTierName | null;
}): Promise<void> {
  await apiClient.post("/api/games/crystal-clover/spin-log", params);
}
