// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import { useCallback, useEffect, useMemo, useRef, useState } from "react";
// import { useNavigate } from "react-router-dom";
// import { useAuth } from "../../../context/AuthContext";
// import { useLoginModal } from "../../../context/LoginModalContext";
// import { useVisibleLobbyGames } from "../../../api/lobbyApi";
// import { GAME_THUMBNAILS } from "../../../games/thumbnails";
// import { formatBonusCountdown, useDailyBonusTimer } from "../../../components/dailyBonus/useDailyBonusTimer";
// import { useHomeAuthActions } from "../shared/useHomeAuthActions";
// import { NP_GAME_IMAGES, NP_IMAGES } from "./assets";
// import { Carousel } from "./Carousel";
// import { ClickSparks } from "./ClickSparks";
// import { Footer, DEFAULT_CATEGORY } from "./Footer";
// import type { NpGame } from "./GameCard";
// import { Header } from "./Header";
// import { Toast, useToast } from "./Toast";
// import { useCountUp } from "./useCountUp";
// import { useStageLayout } from "./useStageLayout";
// import { NileDailyBonusModal } from "./dailyBonus/NileDailyBonusModal";
// import "./nileplay.css";
//
// /**
//  * /home2 — the Nile Play lobby (design ported from the Nile Play project): Egyptian temple
//  * backdrop, purple + gold 3D header (avatar, coin and star balances, BUY / DEAL, icons), a
//  * draggable carousel of game cards and a framed category footer with the Daily Bonus.
//  *
//  * Wired to the real site like the "/" home page: the cards are the games the admin has switched on
//  * (tap to play; the login popup when signed out), the coin balance is the player's real balance,
//  * and the daily bonus is the server's (NileDailyBonusModal — the Nile Play popup design).
//  * The whole design is a fixed 1920-wide stage scaled to the screen (useStageLayout).
//  */
//
// /** Auto-open the daily bonus once per browser session per player — the same key as the "/" home
//  * page, so the two pages don't both pop it up. */
// const DAILY_BONUS_SEEN_KEY = "texas-slots-daily-bonus-seen";
//
// /** The site has no star points yet — the star panel shows this. */
// const STARS = "0";
//
// const formatCoins = (n: number) =>
//   n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
//
// export function NilePlayHome() {
//   const viewportRef = useRef<HTMLDivElement>(null);
//   const stageRef = useRef<HTMLDivElement>(null);
//   const headerRef = useRef<HTMLElement>(null);
//   const layout = useStageLayout(viewportRef, stageRef, headerRef);
//   const toast = useToast();
//   const navigate = useNavigate();
//   const { openLogin } = useLoginModal();
//   const { setBalance } = useAuth();
//   const { user, requireAuth, goToDashboard } = useHomeAuthActions();
//
//   const [category, setCategory] = useState(DEFAULT_CATEGORY);
//   const [coinsRevealed, setCoinsRevealed] = useState(false);
//   const [starsRevealed, setStarsRevealed] = useState(false);
//   const [coinGain, setCoinGain] = useState<{ text: string; key: number } | null>(null);
//   const [bonusOpen, setBonusOpen] = useState(false);
//
//   // Signed out: balances go back behind the asterisks.
//   useEffect(() => {
//     if (!user) {
//       setCoinsRevealed(false);
//       setStarsRevealed(false);
//     }
//   }, [user]);
//
//   const balance = user?.balance ?? 0;
//   const shownCoins = useCountUp(balance);
//
//   const lobbyGames = useVisibleLobbyGames();
//   const games = useMemo<NpGame[]>(
//     () =>
//       lobbyGames.map(({ game, tag }) => ({
//         slug: game.slug,
//         name: game.name,
//         image: NP_GAME_IMAGES[game.slug] ?? GAME_THUMBNAILS[game.slug],
//         icon: game.icon,
//         gradient: game.thumbnailGradient,
//         tag,
//         comingSoon: game.status === "coming-soon",
//       })),
//     [lobbyGames]
//   );
//
//   // ---- daily bonus (server clock: locked → the footer shows the countdown) ----
//   const bonusTimer = useDailyBonusTimer(user?.id);
//   const countdown = user && bonusTimer.locked ? formatBonusCountdown(bonusTimer.remainingMs) : null;
//   const openDailyBonus = requireAuth(() => {
//     if (bonusTimer.locked) toast.show(`Next daily bonus in ${formatBonusCountdown(bonusTimer.remainingMs)}`);
//     else setBonusOpen(true);
//   });
//   const closeDailyBonus = useCallback(() => {
//     setBonusOpen(false);
//     bonusTimer.refresh();
//   }, [bonusTimer.refresh]); // eslint-disable-line react-hooks/exhaustive-deps
//
//   // After COLLECT: show the balance, float "+$x.xx" under it, and count it up to the new total.
//   const onBonusClaimed = useCallback(
//     (newBalance: number, amount: number) => {
//       if (amount <= 0) return;
//       setCoinsRevealed(true);
//       setCoinGain({ text: `+$${amount.toFixed(2)}`, key: Date.now() });
//       window.setTimeout(() => setBalance(newBalance), 350);
//     },
//     [setBalance]
//   );
//
//   // Pop the daily bonus open when today's is waiting (once per session), or when a won prize is
//   // still waiting for COLLECT (always — so it's never lost).
//   const userId = user?.id;
//   const bonusReady = bonusTimer.loaded && !bonusTimer.locked;
//   const bonusPending = bonusTimer.pending;
//   useEffect(() => {
//     if (!userId || !bonusReady) return;
//     if (bonusPending) {
//       setBonusOpen(true);
//       return;
//     }
//     try {
//       if (sessionStorage.getItem(DAILY_BONUS_SEEN_KEY) === userId) return;
//       sessionStorage.setItem(DAILY_BONUS_SEEN_KEY, userId);
//     } catch {
//       /* storage blocked — open it anyway */
//     }
//     setBonusOpen(true);
//   }, [userId, bonusReady, bonusPending]);
//
//   // ---- header / cards ----
//   const onAction = (label: string) => requireAuth(() => toast.show(`${label} — coming soon`))();
//   const onSelectGame = (game: NpGame) => {
//     if (game.comingSoon) {
//       toast.show(`${game.name} — coming soon`);
//       return;
//     }
//     const to = `/games/${game.slug}`;
//     // signed out: the login popup right here (then the game opens)
//     if (!user) openLogin(to);
//     else navigate(to);
//   };
//
//   return (
//     <>
//       {/* Outside the rotated page box: draws at the click's screen position. */}
//       <ClickSparks />
//       {/* force-landscape-page: turned 90° into landscape on phones held upright in a browser
//           (index.css) — the stage then fits that landscape box. */}
//       <div
//         ref={viewportRef}
//         className="force-landscape-page np-root np-serif fixed left-0 top-0 h-[100dvh] w-full overflow-hidden [contain:strict]"
//       >
//         <div
//           ref={stageRef}
//           className="absolute left-0 top-0 origin-top-left touch-none select-none overflow-hidden font-semibold text-[#f7efdc]"
//         >
//           <div
//             style={{ backgroundImage: `url(${NP_IMAGES.temple})` }}
//             className="np-page-shade absolute inset-0 bg-cover bg-no-repeat blur-[1.5px] [background-position:center_30%]"
//           />
//           <Header
//             headerRef={headerRef}
//             coins={formatCoins(shownCoins === balance ? balance : Math.round(shownCoins * 100) / 100)}
//             stars={STARS}
//             coinsRevealed={Boolean(user) && coinsRevealed}
//             onCoinsToggle={requireAuth(() => setCoinsRevealed((v) => !v))}
//             starsRevealed={Boolean(user) && starsRevealed}
//             onStarsToggle={requireAuth(() => setStarsRevealed((v) => !v))}
//             coinGain={coinGain}
//             onAvatar={requireAuth(goToDashboard)}
//             avatarLabel={user ? (user.role === "admin" ? "Open dashboard" : user.username) : "Log in"}
//             onDailyBonus={openDailyBonus}
//             onAction={onAction}
//           />
//           <Carousel cards={games} layout={layout} stageRef={stageRef} onSelect={onSelectGame} />
//           <Toast message={toast.message} visible={toast.visible} />
//           <Footer
//             selected={category}
//             onSelect={setCategory}
//             onDailyBonus={openDailyBonus}
//             dailyBonusCountdown={countdown}
//           />
//         </div>
//         {bonusOpen && user && <NileDailyBonusModal onClose={closeDailyBonus} onClaimed={onBonusClaimed} />}
//       </div>
//     </>
//   );
// }
//
export {};
