/**
 * Table 2 for the games whose RTP is measured by simulation (see rtpTable2.ts) — worked out ahead
 * of time by a simulation search (2M spins each to confirm): same 85% RTP, more free spins, and as
 * few losing spins as the reels allow. On these reel games most losing spins come from the
 * paytable itself, so the cut is smaller than on the outcome-table games.
 */
export const TABLE2_PRESETS: Record<string, () => Record<string, unknown>> = {
  // Lower pays than table 1 (win = bet × x, whole numbers, at least 1x) — 85.9% RTP over 3M spins,
  // 73.1% losing spins (table 1: 74.7%). With 20 lines each paying at least 1x, ~73% is about the
  // lowest losing rate an 85% table can have.
  "president-45": () =>
    structuredClone({
      targetRtpPercent: 85,
      tiers: [
        { key: "LADY", frequencyPercent: 4.9459 },
        { key: "USA", frequencyPercent: 6.5168 },
        { key: "AEROPLANE", frequencyPercent: 8.2599 },
        { key: "FAKE", frequencyPercent: 7.1457 },
        { key: "FORTY_SEVEN", frequencyPercent: 18.1316 },
        { key: "K", frequencyPercent: 21.1532 },
        { key: "Q", frequencyPercent: 12.25 },
        { key: "J", frequencyPercent: 19.7957 },
        { key: "WILD", frequencyPercent: 1.8011 },
      ],
      symbolPayouts: {
        LADY: { x3: 2, x4: 6, x5: 20 },
        USA: { x3: 2, x4: 5, x5: 15 },
        AEROPLANE: { x3: 2, x4: 4, x5: 12 },
        FAKE: { x3: 1, x4: 4, x5: 10 },
        FORTY_SEVEN: { x3: 1, x4: 2, x5: 6 },
        K: { x3: 1, x4: 2, x5: 5 },
        Q: { x3: 1, x4: 2, x5: 4 },
        J: { x3: 1, x4: 2, x5: 4 },
      },
      scatterRules: {
        trumpChancePercent: 1.946,
        jokerChancePercent: 1.5,
        trumpFreeGames: 5,
        jokerFreeGames: { x3: 20, x4: 50, x5: 100 },
        trumpExtraFreeGames: 1,
      },
    }),
  // Lower 4/5-of-a-kind pays and more Good Luck / 7 than table 1 (win = bet × x, whole numbers) —
  // ~85% RTP over 3×2M spins, ~72.7% losing spins (table 1: ~73.3%), free games on 1.01% of spins
  // (table 1: 0.79%). With 30 lines each paying at least 1x, ~72% is about the lowest losing rate
  // an 85% table can have.
  // Pancnck's Gold: more cards, fewer Wilds (and more of them 2x) — smaller, more frequent wins.
  // 84.7% RTP from the reels before the losing share (2 x 1M spins), ~39% losing spins (table 1: ~42%).
  "pancncks-gold": () =>
    structuredClone({
      targetRtpPercent: 85,
      tiers: [
        { key: "BEER", frequencyPercent: 12.96 },
        { key: "HAT", frequencyPercent: 14.49 },
        { key: "HORSESHOE", frequencyPercent: 15.25 },
        { key: "PIPE", frequencyPercent: 18.3 },
        { key: "A", frequencyPercent: 6.84 },
        { key: "K", frequencyPercent: 7.22 },
        { key: "Q", frequencyPercent: 7.6 },
        { key: "J", frequencyPercent: 7.98 },
        { key: "TEN", frequencyPercent: 8.36 },
        { key: "WILD", frequencyPercent: 1 },
      ],
      payouts: {
        BEER: { x3: 3, x4: 15, x5: 90 },
        HAT: { x3: 3, x4: 15, x5: 75 },
        HORSESHOE: { x3: 3, x4: 15, x5: 75 },
        PIPE: { x3: 3, x4: 15, x5: 60 },
        CARDS: { x3: 3, x4: 9, x5: 45 },
      },
      wildMultipliers: [
        { value: 2, weight: 60 },
        { value: 3, weight: 25 },
        { value: 4, weight: 10 },
        { value: 5, weight: 5 },
      ],
      forcedLossPercent: 1.95,
    }),
  "crazy-7": () =>
    structuredClone({
      targetRtpPercent: 85,
      tiers: [
        { key: "BAR", frequencyPercent: 8 },
        { key: "CHERRY", frequencyPercent: 10 },
        { key: "LEMON", frequencyPercent: 12 },
        { key: "APPLE", frequencyPercent: 14 },
        { key: "WATERMELON", frequencyPercent: 16 },
        { key: "GRAPES", frequencyPercent: 19 },
        { key: "ORANGE", frequencyPercent: 20 },
        { key: "WILD", frequencyPercent: 1 },
      ],
      symbolPayouts: {
        BAR: { x3: 2, x4: 4, x5: 12 },
        CHERRY: { x3: 1, x4: 3, x5: 10 },
        LEMON: { x3: 1, x4: 3, x5: 8 },
        APPLE: { x3: 1, x4: 2, x5: 6 },
        WATERMELON: { x3: 1, x4: 2, x5: 5 },
        GRAPES: { x3: 1, x4: 2, x5: 4 },
        ORANGE: { x3: 1, x4: 2, x5: 3 },
      },
      scatterRules: {
        bonusChancePercent: 4.8,
        sevenChancePercent: 3.3,
        bonusFreeGames: 10,
        sevenFreeGames: { x3: 10, x4: 20, x5: 30 },
        bonusExtraFreeGames: 1,
      },
      forcedLossPercent: 22.3,
    }),
  // coin (free spins) 2.96% → 3.85%, small symbols weighted up — 85.0% RTP, loss 79.5% → 79.3%
  "life-of-luxury": () =>
    structuredClone({
      targetRtpPercent: 85,
      tiers: [
        { key: "AEROPLANE", frequencyPercent: 0.9642 },
        { key: "BOAT", frequencyPercent: 2.7236 },
        { key: "CAR", frequencyPercent: 9.3744 },
        { key: "RING", frequencyPercent: 11.5896 },
        { key: "MONEY", frequencyPercent: 13.2914 },
        { key: "WATCH", frequencyPercent: 13.8857 },
        { key: "GOLD_BAR", frequencyPercent: 14.9932 },
        { key: "SILVER_BAR", frequencyPercent: 16.1816 },
        { key: "BRONZE_BAR", frequencyPercent: 16.4787 },
        { key: "WILD", frequencyPercent: 0.5175 },
      ],
      symbolPayouts: {
        AEROPLANE: { x3: 4, x4: 20, x5: 150 },
        BOAT: { x3: 3, x4: 10, x5: 50 },
        CAR: { x3: 2, x4: 6, x5: 25 },
        RING: { x3: 2, x4: 5, x5: 12 },
        MONEY: { x3: 2, x4: 4, x5: 10 },
        WATCH: { x3: 2, x4: 3, x5: 8 },
        GOLD_BAR: { x3: 2, x4: 3, x5: 8 },
        SILVER_BAR: { x3: 2, x4: 3, x5: 6 },
        BRONZE_BAR: { x3: 2, x4: 3, x5: 5 },
      },
      scatterRules: {
        chancePercent: 3.85,
        x3: 0,
        x4: 3,
        x5: 19,
        freeSpinsAwarded: 10,
      },
    }),
  // coin (free spins) 2.96% → 3.85%, small symbols weighted up — 85.0% RTP, loss 79.5% → 79.3%
  "the-finer-thing": () =>
    structuredClone({
      targetRtpPercent: 85,
      tiers: [
        { key: "AEROPLANE", frequencyPercent: 0.9642 },
        { key: "BOAT", frequencyPercent: 2.7236 },
        { key: "CAR", frequencyPercent: 9.3744 },
        { key: "RING", frequencyPercent: 11.5896 },
        { key: "MONEY", frequencyPercent: 13.2914 },
        { key: "WATCH", frequencyPercent: 13.8857 },
        { key: "GOLD_BAR", frequencyPercent: 14.9932 },
        { key: "SILVER_BAR", frequencyPercent: 16.1816 },
        { key: "BRONZE_BAR", frequencyPercent: 16.4787 },
        { key: "WILD", frequencyPercent: 0.5175 },
      ],
      symbolPayouts: {
        AEROPLANE: { x3: 4, x4: 20, x5: 150 },
        BOAT: { x3: 3, x4: 10, x5: 50 },
        CAR: { x3: 2, x4: 6, x5: 25 },
        RING: { x3: 2, x4: 5, x5: 12 },
        MONEY: { x3: 2, x4: 4, x5: 10 },
        WATCH: { x3: 2, x4: 3, x5: 8 },
        GOLD_BAR: { x3: 2, x4: 3, x5: 8 },
        SILVER_BAR: { x3: 2, x4: 3, x5: 6 },
        BRONZE_BAR: { x3: 2, x4: 3, x5: 5 },
      },
      scatterRules: {
        chancePercent: 3.85,
        x3: 0,
        x4: 3,
        x5: 19,
        freeSpinsAwarded: 10,
      },
    }),
  // BONUS weight ×1.3, sevens re-weighted, forced loss 31.66% → 26% — 85.1% RTP, loss 73.3% → 72.0%
  "vegas-hits": () =>
    structuredClone({
      targetRtpPercent: 85,
      tiers: [
        { key: "GREEN_7", frequencyPercent: 18.4926, payoutMultiplier: 210 },
        {
          key: "DOUBLE_GREEN_7",
          frequencyPercent: 8.2087,
          payoutMultiplier: 510,
        },
        {
          key: "TRIPLE_GREEN_7",
          frequencyPercent: 3.7848,
          payoutMultiplier: 1020,
        },
        { key: "RED_7", frequencyPercent: 32.3832, payoutMultiplier: 120 },
        { key: "BLUE_7", frequencyPercent: 31.4626, payoutMultiplier: 150 },
        { key: "WILD", frequencyPercent: 1.2209, payoutMultiplier: null },
        { key: "BONUS", frequencyPercent: 4.4472, payoutMultiplier: null },
      ],
      amountThresholds: { bigWinMin: 15, megaWinMin: 35, jackpotMin: 70 },
      reelStateConfig: { centerRowChancePercent: 61.11 },
      wildRules: {
        onePureBet: 30,
        twoPureBet: 30,
        threePureBet: 3540,
        oneCompleteMultiplier: 3,
        twoCompleteMultiplier: 6,
        anyMixBet: 60,
      },
      forcedLossPercent: 26,
    }),
  // BONUS weight ×1.3, bars re-weighted, loss 79.07% → 75.84% — 85.1% RTP
  "sizzling-7s": () =>
    structuredClone({
      targetRtpPercent: 85,
      tiers: [
        { key: "BAR", frequencyPercent: 23.8754, payoutMultiplier: 60 },
        { key: "DOUBLE_BAR", frequencyPercent: 14.1139, payoutMultiplier: 60 },
        { key: "TRIPLE_BAR", frequencyPercent: 8.9781, payoutMultiplier: 90 },
        { key: "BLUE_7", frequencyPercent: 32.9769, payoutMultiplier: 90 },
        { key: "RED_7", frequencyPercent: 16.5647, payoutMultiplier: 300 },
        { key: "BONUS", frequencyPercent: 3.465, payoutMultiplier: 180 },
        { key: "WILD_2X", frequencyPercent: 0.0261, payoutMultiplier: 120 },
      ],
      mixedPays: { anyBar: 60, anySeven: 30 },
      lossPercent: 75.84,
      naturalLossPercent: 56.51,
    }),
};
