import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import {
  BET_LEVELS,
  WAYS,
  FORTUNE_LUCK_GAME_ID,
  buyFeature,
  chooseFeature,
  featureSpin,
  getFortuneLuckConfig,
  getFortuneLuckRtpConfig,
  isCoin,
  logSpinResult,
  resetFortuneLuckRound,
  spinRequest,
  syncFortuneLuckRtpConfigFromServer,
  type BonusGameResult,
  type FeatureKind,
  type FeatureStart,
  type FeatureTrigger,
  type Grid,
  type JackpotTier,
} from "./api";
import { Reels, keyOf, type ReelsHandle } from "./Reels";
import { ALL_IMAGES, UI, preloadImages, symbolUrl } from "./symbols";
import { BuyConfirm, DISPLAY_FONT, FeatureOutro, GOLD_TEXT, JackpotPick } from "./Overlays";
import { BonusDoors } from "./BonusDoors";
import { InfoScreen } from "./InfoScreen";
import { TieredBigWin, bigWinTier, type BigWinTier, type BigWinTheme } from "../shared/TieredBigWin";
import * as sound from "../shared/sound/soundEngine";
import { watchPlayerReward } from "../shared/playerReward";
import { LoadingScreen } from "../shared/LoadingScreen";
import { useFitScale } from "../shared/useFitScale";
import { BalanceReadout, CONTROLS_HEIGHT, CONTROLS_WIDTH, PortraitControls, Readout, WinReadout } from "./PortraitControls";
import { GameMenu, type GameMenuTheme } from "../shared/GameMenu";
import { GameJackpotBar } from "../shared/jackpot/JackpotBar";
import { JACKPOT_FONT, formatAmount } from "../shared/jackpot/JackpotTicker";
import type { JackpotInfo, JackpotTierKey } from "../shared/jackpot/jackpotApi";
import { waitWinReveal } from "../shared/winReveal";
import { useCollectRoundWin } from "../shared/useCollectRoundWin";
import { useFreeGamesMusic } from "../shared/sound/useFreeGamesMusic";
import { useGameMusic } from "../shared/sound/useGameMusic";

/** This game's background music (public/Sound). */
const BG_MUSIC_URL = "/Sound/chinese-theme.mp3";
/** The 6 red coins' horn: this music is loud, so the horn plays fuller and the music nearly stops under it. */
const HORN_GAIN = 1.08;
const HORN_MUSIC_LEVEL = 0.08;

/** Design space: an upright 1080x1920 screen on every device (registry `portrait`), CSS-scaled to
 * fit the viewport (useFitScale). */
const CANVAS_WIDTH = 1080;
const CARD_HEIGHT = 1920;
const LOGO = { width: 963, height: 168, top: 14 };
/** frame-game.webp (1187 x 1483), fitted to the card's width. Everything in it is placed by FRAME_AT. */
const FRAME_SCALE = CANVAS_WIDTH / 1187;
const FRAME_TOP = 166;
/** A box of the frame picture (its own px: centre x, centre y, width, height) in the card. */
const inFrame = (cx: number, cy: number, w: number, h: number) => ({
  left: (cx - w / 2) * FRAME_SCALE,
  top: FRAME_TOP + (cy - h / 2) * FRAME_SCALE,
  width: w * FRAME_SCALE,
  height: h * FRAME_SCALE,
});
const FRAME_AT = {
  jackpot: inFrame(205, 98, 320, 98),
  major: inFrame(983, 98, 320, 98),
  mini: inFrame(171, 248, 280, 92),
  minor: inFrame(1016, 248, 280, 92),
  sign: inFrame(596, 336, 320, 58),
  /** The purple plate under the reels. */
  plate: inFrame(595, 1217, 480, 130),
  balance: inFrame(218, 1376, 340, 130),
  win: inFrame(594, 1376, 340, 130),
  bet: inFrame(971, 1376, 340, 130),
} as const;
/** Dark edge for the big letters on the purple plate. */
const PLATE_SHADOW = "0 3px 0 #3a0060, 0 0 6px rgba(40,0,70,0.9)";

const JACKPOT_PLATES: { key: JackpotTierKey; label: string }[] = [
  { key: "jackpot", label: "JACKPOT" },
  { key: "major", label: "MAJOR" },
  { key: "minor", label: "MINOR" },
  { key: "mini", label: "MINI" },
];

/** The shared jackpot pool in the frame's four plates: the tier's prize, as the other games' jackpot
 * bar shows it, or a lock when this game doesn't have that tier (not in the pool, not connected). */
function JackpotPlates({ info }: { info: JackpotInfo | null }) {
  return (
    <>
      {JACKPOT_PLATES.map(({ key, label }) => {
        const tier = info?.inPool ? info.tiers.find((t) => t.key === key) : undefined;
        return (
          <div key={key} className="absolute flex flex-col items-center justify-center whitespace-nowrap" style={{ ...FRAME_AT[key], fontFamily: JACKPOT_FONT, opacity: tier ? 1 : 0.75 }}>
            <div className="text-[32px] leading-none text-white" style={{ textShadow: "0 3px 0 rgba(0,0,0,0.7), 0 0 5px rgba(0,0,0,0.8)" }}>
              {label}
            </div>
            <div className={`leading-none tabular-nums ${tier && !tier.inProgress ? "text-[42px]" : "text-[32px]"}`} style={tier ? GOLD_TEXT : { color: "#fff" }}>
              {!tier ? "🔒 LOCKED" : tier.inProgress ? "IN PROGRESS" : formatAmount(tier.max)}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** The five windows: their middles are 206 frame px apart. */
const CELL_W = 187;
const CELL_H = 222;
const REELS_LEFT = Math.round(594 * FRAME_SCALE - CELL_W * 2.5);
const REELS_TOP = Math.round(FRAME_TOP + 785 * FRAME_SCALE - CELL_H * 1.5);
const CONTROLS_TOP = CARD_HEIGHT - CONTROLS_HEIGHT - 20;

/** TieredBigWin is drawn for a wide game: laid out on a bigger box, then shrunk to this one. */
const BIG_WIN_SCALE = 0.7;

const AUTOPLAY_GAP_MS = 700;
const FEATURE_SPIN_GAP_MS = 750;
/** Fortune: the coins that landed are seen before their balls fly. */
const COLLECT_PAUSE_MS = 400;

const MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(15,90,58,0.96), rgba(4,36,24,0.97))",
  panelBorder: "rgba(255,210,63,0.8)",
  faceBorder: "rgba(255,233,168,0.9)",
  iconShadow: "rgba(60,0,10,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #ffd0d0 0%, #ff4a4a 30%, #b3122a 65%, #4a0610 100%)",
    info: "radial-gradient(circle at 50% 28%, #c8ffd8 0%, #2ecc71 30%, #128a3e 65%, #064020 100%)",
  },
};

const BIG_WIN_THEME: BigWinTheme = {
  dropImages: [symbolUrl("GOLD"), symbolUrl("RED")],
  plate: "linear-gradient(180deg, rgba(15,110,70,0.95), rgba(4,40,26,0.95))",
  tint: "5,60,35",
  amountShadow: "#04301f",
};

const cents = (x: number) => Math.round(x * 100) / 100;

/** "intro": the bonus is set up and the doors are opening on it. */
type Phase = "base" | "select" | "intro" | "feature" | "outro";

interface FeatureState {
  kind: FeatureKind;
  bet: number;
  played: number;
  total: number;
  /** Free Spins: the gold pot (money). Vault Lock: the sticky coins' points (money). */
  meter: number;
  rewardId: string | null;
}

export function FortuneLuckGame() {
  const { user, setBalance } = useAuth();
  const balanceRef = useRef(0);
  balanceRef.current = user?.balance ?? 0;
  const reelsRef = useRef<ReelsHandle | null>(null);
  const gameCardRef = useRef<HTMLDivElement | null>(null);
  const fitScale = useFitScale([gameCardRef], { fillViewport: true, upright: true });
  const busyRef = useRef(false);

  const [assetsReady, setAssetsReady] = useState(false);
  const [rtpReady, setRtpReady] = useState(false);
  const [showLoadingScreen, setShowLoadingScreen] = useState(true);
  useGameMusic(BG_MUSIC_URL, !showLoadingScreen);
  const [betLevels, setBetLevels] = useState<number[]>(BET_LEVELS);
  const [betIndex, setBetIndex] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winAmount, setWinAmount] = useState(0);
  const { collecting, collectingRef, collect } = useCollectRoundWin(setWinAmount, setBalance, balanceRef, 0);
  const [error, setError] = useState<string | null>(null);
  const [autoplay, setAutoplay] = useState(false);
  const [fast, setFast] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [highlight, setHighlight] = useState<Set<string> | null>(null);
  const [sticky, setSticky] = useState<boolean[][] | null>(null);
  const [banner, setBanner] = useState<{ id: number; text: string } | null>(null);
  const [bigWin, setBigWin] = useState<{ id: number; tier: BigWinTier; amount: number } | null>(null);

  const [phase, setPhase] = useState<Phase>("base");
  const [bonusGame, setBonusGame] = useState<{ result: BonusGameResult; bet: number; ways: number } | null>(null);
  const [trigger, setTrigger] = useState<FeatureTrigger | null>(null);
  /** A trigger that waits for the Vault Pick to finish first. */
  const queuedTriggerRef = useRef<FeatureTrigger | null>(null);
  const [feature, setFeature] = useState<FeatureState | null>(null);
  const [outro, setOutro] = useState<{ kind: FeatureKind; total: number; spins: number } | null>(null);
  const [buyAsk, setBuyAsk] = useState(false);
  const [jackpotTiers, setJackpotTiers] = useState<JackpotTier[]>(() => getFortuneLuckRtpConfig().bonusGame.tiers);
  const [redTrigger, setRedTrigger] = useState(() => getFortuneLuckRtpConfig().redCoin.triggerCount);
  const [buyX, setBuyX] = useState(() => getFortuneLuckRtpConfig().buyFeatureX);
  /** The feature's running total (money), trigger coins included. */
  const roundWinRef = useRef(0);
  const [roundWin, setRoundWin] = useState(0);

  const bet = betLevels[betIndex] ?? betLevels[0];
  const inFeature = phase !== "base";
  useFreeGamesMusic(phase === "feature" || phase === "intro");

  useEffect(() => watchPlayerReward(), []);
  useEffect(() => () => resetFortuneLuckRound(), []);
  useEffect(() => {
    let cancelled = false;
    void preloadImages(ALL_IMAGES).then(() => !cancelled && setAssetsReady(true));
    void syncFortuneLuckRtpConfigFromServer().then(() => {
      if (cancelled) return;
      const config = getFortuneLuckRtpConfig();
      setJackpotTiers(config.bonusGame.tiers);
      setBuyX(config.buyFeatureX);
      setRedTrigger(config.redCoin.triggerCount);
      setRtpReady(true);
    });
    void getFortuneLuckConfig().then((c) => !cancelled && setBetLevels(c.betLevels));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(() => setBanner(null), 1700);
    return () => window.clearTimeout(id);
  }, [banner]);

  const addRoundWin = (amount: number) => {
    roundWinRef.current = cents(roundWinRef.current + amount);
    setRoundWin(roundWinRef.current);
  };

  const startTrigger = useCallback((t: FeatureTrigger) => {
    setTrigger(t);
    setPhase("select");
    setAutoplay(false);
  }, []);

  // --- Base spin ---------------------------------------------------------------------------------

  const runSpin = useCallback(async () => {
    if (!reelsRef.current || busyRef.current || collectingRef.current || phase !== "base") return;
    if (!user || balanceRef.current < bet) {
      setError("Insufficient balance");
      setAutoplay(false);
      return;
    }
    busyRef.current = true;
    setSpinning(true);
    setError(null);
    sound.resumeAudio();
    const balanceBefore = balanceRef.current;
    setBalance(cents(balanceBefore - bet));
    setWinAmount(0);
    setHighlight(null);
    let resolved = false;
    try {
      const result = await spinRequest(bet, balanceBefore);
      resolved = true;
      sound.startReelSpinLoop();
      const reelStop = sound.reelStopSounds(5);
      await reelsRef.current.spin(result.grid, { fast, onReelLand: () => reelStop() });
      sound.stopReelSpinLoop();

      logSpinResult({ betAmount: bet, winAmount: result.winAmount, grid: result.grid, balanceAfter: result.balance }).catch(() => {});

      const lit = new Set<string>();
      result.wayWins.forEach((w) => w.positions.forEach(([r, row]) => lit.add(keyOf(r, row))));
      if (result.trigger) result.grid.forEach((reel, r) => reel.forEach((c, row) => c.symbol === "RED" && lit.add(keyOf(r, row))));
      if (lit.size > 0) setHighlight(lit);
      if (result.trigger || result.bonusGame) sound.playWinHorn(HORN_GAIN, HORN_MUSIC_LEVEL);
      else if (result.waysWin > 0) sound.playWinChime();

      setWinAmount(result.waysWin);
      setBalance(cents(balanceBefore - bet + result.waysWin));
      const tier = result.trigger || result.bonusGame ? null : bigWinTier(result.waysWin, bet);
      if (tier) setBigWin({ id: Date.now(), tier, amount: result.waysWin });

      if (result.trigger) {
        roundWinRef.current = result.trigger.redTotal;
        setRoundWin(result.trigger.redTotal);
      }
      if (result.bonusGame) {
        await waitWinReveal();
        queuedTriggerRef.current = result.trigger;
        setAutoplay(false);
        setBonusGame({ result: result.bonusGame, bet, ways: result.waysWin });
      } else if (result.trigger) {
        await waitWinReveal();
        startTrigger(result.trigger);
      }
    } catch (err) {
      if (!resolved) setBalance(balanceBefore);
      setError(err instanceof Error ? err.message : "Spin failed");
      setAutoplay(false);
    } finally {
      sound.stopReelSpinLoop();
      busyRef.current = false;
      setSpinning(false);
    }
  }, [bet, fast, phase, user, setBalance, collectingRef, startTrigger]);

  const finishBonusGame = useCallback(() => {
    if (!bonusGame) return;
    const { result, ways } = bonusGame;
    setBonusGame(null);
    if (result.amount > 0) {
      setWinAmount(cents(ways + result.amount));
      setBalance(cents(balanceRef.current + result.amount));
      const tier = bigWinTier(result.amount, bonusGame.bet);
      if (tier) setBigWin({ id: Date.now(), tier, amount: result.amount });
    }
    const queued = queuedTriggerRef.current;
    queuedTriggerRef.current = null;
    if (queued) startTrigger(queued);
  }, [bonusGame, setBalance, startTrigger]);

  // --- Features ----------------------------------------------------------------------------------

  const beginFeature = useCallback((start: FeatureStart) => {
    setFeature({ kind: start.kind, bet: start.bet, played: 0, total: start.spins, meter: 0, rewardId: start.rewardId });
    setSticky(start.kind === "vault" ? Array.from({ length: 5 }, () => [false, false, false]) : null);
    setHighlight(null);
    setPhase("intro");
  }, []);

  const onChooseFeature = useCallback(
    (kind: FeatureKind) => {
      try {
        beginFeature(chooseFeature(kind));
      } catch (err) {
        setTrigger(null);
        setError(err instanceof Error ? err.message : "Feature failed");
        setPhase("base");
      }
    },
    [beginFeature]
  );

  const runFeatureSpin = useCallback(async () => {
    if (!reelsRef.current || busyRef.current || !feature) return;
    busyRef.current = true;
    setSpinning(true);
    setHighlight(null);
    try {
      const r = featureSpin();
      sound.startReelSpinLoop();
      const reelStop = sound.reelStopSounds(5);
      let shownGrid: Grid;
      if (r.kind === "free") {
        await reelsRef.current.spin(r.spin.grid, { fast, onReelLand: () => reelStop() });
        sound.stopReelSpinLoop();
        shownGrid = r.spin.grid;
        const lit = new Set<string>();
        r.spin.wayWins.forEach((w) => w.positions.forEach(([reel, row]) => lit.add(keyOf(reel, row))));
        r.spin.grid.forEach((reel, ri) => reel.forEach((c, row) => c.symbol === "GOLD" && lit.add(keyOf(ri, row))));
        if (lit.size > 0) setHighlight(lit);
        if (r.spin.fullReelX > 0) setBanner({ id: Date.now(), text: `FULL BOARD BONUS ${(r.spin.fullReelX * feature.bet).toFixed(2)}` });
        else if (r.spin.addedSpins > 0) setBanner({ id: Date.now(), text: `+${r.spin.addedSpins} FREE SPINS` });
        if (r.spin.goldX > 0 || r.spinWin > 0) sound.playWinChime();
        addRoundWin(r.spinWin);
        setFeature((f) => (f ? { ...f, played: f.played + 1, total: r.totalSpins, meter: r.pot } : f));
        if (r.potPaid > 0) {
          addRoundWin(r.potPaid);
        }
      } else {
        await reelsRef.current.spin(r.spin.grid, { fast, held: r.spin.held, onReelLand: () => reelStop() });
        sound.stopReelSpinLoop();
        shownGrid = r.spin.after;
        // every coin is stuck from now on; the collecting ones are hit by the others' balls
        setSticky(r.spin.after.map((reel) => reel.map((c) => isCoin(c.symbol))));
        if (r.spin.collections.length > 0) {
          await new Promise((res) => window.setTimeout(res, fast ? COLLECT_PAUSE_MS / 2 : COLLECT_PAUSE_MS));
          await reelsRef.current?.collect(r.spin.collections, r.spin.after, fast);
        }
        if (r.spin.fullReelX > 0) setBanner({ id: Date.now(), text: `FULL BOARD BONUS ${r.fullReel.toFixed(2)}` });
        else if (r.spin.addedSpins > 0) setBanner({ id: Date.now(), text: `+${r.spin.addedSpins} SPIN` });
        addRoundWin(r.winAmount);
        setFeature((f) => (f ? { ...f, played: f.played + 1, total: r.totalSpins, meter: r.sticky } : f));
      }
      logSpinResult({
        betAmount: 0,
        winAmount: r.winAmount,
        grid: shownGrid,
        balanceAfter: cents(balanceRef.current + roundWinRef.current),
        rewardId: r.rewardId,
      }).catch(() => {});
      if (r.done) {
        await waitWinReveal();
        setOutro({ kind: r.kind, total: roundWinRef.current, spins: r.totalSpins });
        setPhase("outro");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Spin failed");
      setOutro({ kind: feature.kind, total: roundWinRef.current, spins: feature.played });
      setPhase("outro");
    } finally {
      sound.stopReelSpinLoop();
      busyRef.current = false;
      setSpinning(false);
    }
  }, [fast, feature]);

  const collectFeature = useCallback(() => {
    const total = roundWinRef.current;
    roundWinRef.current = 0;
    setRoundWin(0);
    setOutro(null);
    setFeature(null);
    setSticky(null);
    setHighlight(null);
    setPhase("base");
    collect(total);
  }, [collect]);

  /** Special Feature: the reels spin and land the red coins, then the Bonus Choice opens. */
  const startBuy = useCallback(async () => {
    setBuyAsk(false);
    if (!reelsRef.current || busyRef.current || collectingRef.current || phase !== "base") return;
    busyRef.current = true;
    setError(null);
    setAutoplay(false);
    setSpinning(true);
    const balanceBefore = balanceRef.current;
    try {
      const r = await buyFeature(bet, balanceBefore);
      // the red coins' total joins the round's win, paid in when the bonus ends
      setBalance(cents(balanceBefore - r.cost));
      setWinAmount(0);
      setHighlight(null);
      logSpinResult({ betAmount: r.cost, winAmount: r.trigger.redTotal, grid: r.grid, balanceAfter: r.balance }).catch(() => {});
      sound.startReelSpinLoop();
      const reelStop = sound.reelStopSounds(5);
      await reelsRef.current.spin(r.grid, { fast, onReelLand: () => reelStop() });
      sound.stopReelSpinLoop();
      const reds = new Set<string>();
      r.grid.forEach((reel, ri) => reel.forEach((c, row) => c.symbol === "RED" && reds.add(keyOf(ri, row))));
      setHighlight(reds);
      sound.playWinHorn(HORN_GAIN, HORN_MUSIC_LEVEL);
      roundWinRef.current = r.trigger.redTotal;
      setRoundWin(r.trigger.redTotal);
      await waitWinReveal();
      startTrigger(r.trigger);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Buy failed");
    } finally {
      sound.stopReelSpinLoop();
      busyRef.current = false;
      setSpinning(false);
    }
  }, [bet, fast, phase, setBalance, collectingRef, startTrigger]);

  // --- Loops -------------------------------------------------------------------------------------

  const ready = assetsReady && rtpReady;
  const overlayOpen = showInfo || bonusGame !== null || bigWin !== null || buyAsk;

  useEffect(() => {
    if (!autoplay || spinning || collecting || !ready || phase !== "base" || overlayOpen) return;
    const id = window.setTimeout(() => void runSpin(), AUTOPLAY_GAP_MS);
    return () => window.clearTimeout(id);
  }, [autoplay, spinning, collecting, ready, phase, overlayOpen, runSpin]);

  useEffect(() => {
    if (phase !== "feature" || spinning || !feature || feature.played >= feature.total || showInfo) return;
    const id = window.setTimeout(() => void runFeatureSpin(), FEATURE_SPIN_GAP_MS);
    return () => window.clearTimeout(id);
  }, [phase, spinning, feature, showInfo, runFeatureSpin]);

  useEffect(() => {
    if (!error) return;
    const id = window.setTimeout(() => setError(null), 2600);
    return () => window.clearTimeout(id);
  }, [error]);

  const betLocked = spinning || autoplay || inFeature;
  const changeBet = (direction: 1 | -1) => {
    if (betLocked) return;
    setBetIndex((i) => Math.min(Math.max(i + direction, 0), betLevels.length - 1));
  };
  const spinDisabled = !ready || spinning || inFeature || overlayOpen || collecting;
  const shownBet = feature ? feature.bet : bet;
  const buyCost = cents(bet * buyX);
  const canBuy = buyX > 0 && !spinDisabled && !autoplay && (user?.balance ?? 0) >= buyCost;

  return (
    <>
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden bg-[#02120b]">
        <img src={UI.bg} alt="" draggable={false} className="block h-full w-full select-none object-cover" />
      </div>
      <style>{CV_KEYFRAMES}</style>

      {/* A phone held sideways: the game is small, so ask to turn it. Beside the game, never over it. */}
      <div
        className="pointer-events-none fixed left-0 top-1/2 hidden -translate-y-1/2 justify-center px-3 [@media(orientation:landscape)_and_(pointer:coarse)_and_(max-height:600px)]:flex"
        style={{ width: `calc((100vw - ${CANVAS_WIDTH * fitScale}px) / 2)` }}
      >
        <div role="status" className="flex max-w-[210px] flex-col items-center gap-3 rounded-2xl border-2 border-[#ffd23f] bg-[#4a0008]/90 px-5 py-4 text-center text-[22px] leading-tight text-white" style={{ fontFamily: JACKPOT_FONT }}>
          <svg viewBox="0 0 80 80" className="h-[80px] w-[80px]" aria-hidden>
            <g className="motion-reduce:![animation:none]" style={{ transformOrigin: "40px 40px", animation: "flTurnPhone 2.6s ease-in-out infinite" }}>
              <rect x="22" y="6" width="36" height="68" rx="7" fill="#2a0004" stroke="#ffd23f" strokeWidth="4" />
              <line x1="35" y1="66" x2="45" y2="66" stroke="#ffd23f" strokeWidth="3" strokeLinecap="round" />
            </g>
          </svg>
          Turn your phone upright
        </div>
      </div>

      <div
        className="relative overflow-hidden"
        style={{ width: CANVAS_WIDTH * fitScale, height: CARD_HEIGHT * fitScale, boxShadow: "0 0 0 2px rgba(255,210,63,0.55), 0 0 60px rgba(0,0,0,0.75)" }}
      >
        <div
          ref={gameCardRef}
          className="relative overflow-hidden"
          style={{ width: CANVAS_WIDTH, height: CARD_HEIGHT, transform: fitScale !== 1 ? `scale(${fitScale})` : undefined, transformOrigin: "top left", background: `url(${UI.bgGame}) center / cover` }}
        >
          {/* a golden glow while a bonus plays */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 transition-opacity duration-700"
            style={{ opacity: inFeature ? 1 : 0, background: "radial-gradient(ellipse at 50% 35%, rgba(255,190,60,0.5) 0%, rgba(255,120,20,0.22) 50%, rgba(60,0,0,0.35) 100%)" }}
          />
          <img
            src={UI.logo}
            alt="Fortune Luck"
            draggable={false}
            className="pointer-events-none absolute select-none"
            style={{ left: (CANVAS_WIDTH - LOGO.width) / 2, top: LOGO.top, width: LOGO.width, height: LOGO.height, animation: "cvLogoGlow 3s ease-in-out infinite" }}
          />

          <img
            src={UI.frame}
            alt=""
            draggable={false}
            className="pointer-events-none absolute left-0 select-none"
            style={{ top: FRAME_TOP, width: CANVAS_WIDTH, height: 1483 * FRAME_SCALE }}
          />

          {/* The four plates: the shared jackpot pool's tiers (locked while this game isn't in it). */}
          <GameJackpotBar gameId={FORTUNE_LUCK_GAME_ID} show="slot" busy={spinning || inFeature} renderBar={(info) => <JackpotPlates info={info} />} />

          {/* The sign under the roof: the ways, or what the bonus has collected so far. */}
          <div className="absolute flex items-center justify-center gap-2 whitespace-nowrap text-[30px] font-black leading-none" style={{ ...FRAME_AT.sign, fontFamily: DISPLAY_FONT }}>
            {feature ? (
              <>
                <img src={symbolUrl("GOLD")} alt="" className="h-[40px] w-[40px]" />
                <span className="text-[24px] text-[#ffe9a8]">{feature.kind === "free" ? "POT" : "COINS"}</span>
                <span className="tabular-nums" style={GOLD_TEXT}>
                  {feature.meter.toFixed(2)}
                </span>
              </>
            ) : (
              <span style={GOLD_TEXT}>{WAYS} WAYS</span>
            )}
          </div>

          <div className="absolute" style={{ left: REELS_LEFT, top: REELS_TOP }}>
            <Reels ref={reelsRef} cellW={CELL_W} cellH={CELL_H} bet={shownBet} highlight={highlight} sticky={sticky} />
          </div>

          {/* The purple plate: the Special Feature button, or the bonus's spins while one plays. */}
          {feature ? (
            <div className="absolute flex items-center justify-center gap-3 whitespace-nowrap leading-none" style={{ ...FRAME_AT.plate, fontFamily: JACKPOT_FONT }}>
              <span className="text-[34px] text-white" style={{ textShadow: PLATE_SHADOW }}>
                {feature.kind === "free" ? "FREE SPINS" : "SPINS"}
              </span>
              <span className="text-[46px] tabular-nums" style={GOLD_TEXT}>
                {feature.played} / {feature.total}
              </span>
            </div>
          ) : (
            buyX > 0 && (
              <button
                type="button"
                disabled={!canBuy}
                onClick={() => {
                  sound.resumeAudio();
                  setBuyAsk(true);
                }}
                className="absolute flex touch-manipulation items-center justify-center rounded-full outline-none transition-transform duration-150 focus-visible:ring-4 focus-visible:ring-white enabled:hover:scale-105 enabled:active:scale-95"
                style={{ ...FRAME_AT.plate, fontFamily: JACKPOT_FONT }}
              >
                <span className="whitespace-nowrap text-[45px] leading-none text-white transition-opacity" style={{ textShadow: PLATE_SHADOW, opacity: canBuy ? 1 : 0.5 }}>
                  SPECIAL FEATURE
                </span>
              </button>
            )
          )}

          {/* The three boxes at the bottom of the frame. */}
          <div className="absolute" style={FRAME_AT.balance}>
            <BalanceReadout value={user?.balance ?? 0} />
          </div>
          <div className="absolute" style={FRAME_AT.win}>
            <WinReadout label={feature ? "BONUS WIN" : "WIN"} value={feature ? roundWin : winAmount} />
          </div>
          <div className="absolute" style={FRAME_AT.bet}>
            <Readout label="BET" value={shownBet.toFixed(2)} />
          </div>

          {banner && (
            <div
              key={`banner-${banner.id}`}
              className="pointer-events-none absolute left-1/2 z-20 whitespace-nowrap rounded-full border-4 border-[#ffd23f] px-10 py-3 text-[46px] font-black text-[#fff3b0]"
              style={{
                top: REELS_TOP + (CELL_H * 3) / 2,
                fontFamily: DISPLAY_FONT,
                background: "linear-gradient(180deg, rgba(15,110,70,0.95), rgba(4,40,26,0.95))",
                boxShadow: "0 0 40px rgba(255,210,63,0.7)",
                textShadow: "0 3px 0 #04301f",
                animation: "cvBanner 1.7s ease-out forwards",
              }}
            >
              {banner.text}
            </div>
          )}

          {bigWin && (
            <div
              className="absolute left-0 top-0 z-50"
              style={{ width: CANVAS_WIDTH / BIG_WIN_SCALE, height: CARD_HEIGHT / BIG_WIN_SCALE, transform: `scale(${BIG_WIN_SCALE})`, transformOrigin: "top left" }}
            >
              <TieredBigWin key={`bigwin-${bigWin.id}`} tier={bigWin.tier} amount={bigWin.amount} theme={BIG_WIN_THEME} onDone={() => setBigWin(null)} fallPx={CARD_HEIGHT / BIG_WIN_SCALE + 200} />
            </div>
          )}

          {error && (
            <div className="absolute left-1/2 top-1/2 z-[60] -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-yellow-300 bg-[#04301f]/90 px-10 py-5 text-center text-4xl text-white">
              {error}
            </div>
          )}

          {bonusGame && <JackpotPick result={bonusGame.result} tiers={jackpotTiers} bet={bonusGame.bet} onDone={finishBonusGame} />}
          {trigger && (
            <BonusDoors
              freeSpins={getFortuneLuckRtpConfig().freeGame.spins}
              fortuneSpins={getFortuneLuckRtpConfig().vaultLock.spins}
              redTotal={trigger.redTotal}
              forced={trigger.forced}
              onChoose={onChooseFeature}
              onOpened={() => {
                setTrigger(null);
                setPhase("feature");
              }}
            />
          )}
          {phase === "outro" && outro && <FeatureOutro kind={outro.kind} total={outro.total} spins={outro.spins} onDismiss={collectFeature} />}
          {buyAsk && <BuyConfirm cost={buyCost} redCount={redTrigger} freeSpins={getFortuneLuckRtpConfig().freeGame.spins} onConfirm={() => void startBuy()} onCancel={() => setBuyAsk(false)} />}

          <div className="absolute left-0" style={{ top: CONTROLS_TOP, width: CONTROLS_WIDTH }}>
            <PortraitControls
              onBetDecrease={() => changeBet(-1)}
              onBetIncrease={() => changeBet(1)}
              betDecreaseDisabled={betLocked || betIndex === 0}
              betIncreaseDisabled={betLocked || betIndex === betLevels.length - 1}
              turbo={fast}
              onToggleTurbo={() => setFast((v) => !v)}
              auto={autoplay}
              onToggleAuto={() => {
                sound.resumeAudio();
                if (!inFeature) setAutoplay((v) => !v);
              }}
              autoDisabled={inFeature}
              spinDisabled={spinDisabled}
              onSpin={() => void runSpin()}
              onMenu={() => {
                sound.resumeAudio();
                setShowMenu((v) => !v);
              }}
            />
          </div>

          {showMenu && (
            <GameMenu
              theme={MENU_THEME}
              muted={false}
              onToggleSound={() => {}}
              onInfo={() => setShowInfo(true)}
              onClose={() => setShowMenu(false)}
              hideSound
              scale={1.45}
              style={{ left: 28, bottom: 190 }}
            />
          )}
        </div>
      </div>

      {showInfo && <InfoScreen bet={shownBet} onClose={() => setShowInfo(false)} />}

      {showLoadingScreen && <LoadingScreen title="Fortune Luck" ready={ready} onDone={() => setShowLoadingScreen(false)} />}
    </>
  );
}

const CV_KEYFRAMES = `
  @keyframes flTurnPhone { 0%, 20% { transform: rotate(-90deg) } 55%, 100% { transform: rotate(0) } }
  @keyframes cvBanner { 0% { opacity: 0; transform: translate(-50%,-50%) scale(.5); } 15% { opacity: 1; transform: translate(-50%,-50%) scale(1.08); } 25% { transform: translate(-50%,-50%) scale(1); } 80% { opacity: 1; transform: translate(-50%,-50%) } 100% { opacity: 0; transform: translate(-50%,-50%) } }
  @keyframes cvLogoGlow { 0%, 100% { filter: drop-shadow(0 0 6px rgba(255,210,63,0.35)) } 50% { filter: drop-shadow(0 0 22px rgba(255,226,120,0.85)) } }
`;
