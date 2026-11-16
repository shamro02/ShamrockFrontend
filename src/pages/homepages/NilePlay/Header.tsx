// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import type { RefObject } from "react";
// import { BalancePanel } from "./BalancePanel";
// import { NP_IMAGES } from "./assets";
//
// const ICONS = [
//   { id: "rewards", label: "Rewards", image: NP_IMAGES.header.rewards },
//   { id: "bonus", label: "Daily Bonus", image: NP_IMAGES.header.bonus },
//   { id: "settings", label: "Settings", image: NP_IMAGES.header.settings },
//   { id: "leaderboard", label: "Leaderboard", image: NP_IMAGES.header.leaderboard },
//   { id: "announcements", label: "Announcements", image: NP_IMAGES.header.announcements },
// ] as const;
//
// interface HeaderProps {
//   headerRef: RefObject<HTMLElement>;
//   coins: string;
//   stars: string;
//   coinsRevealed: boolean;
//   onCoinsToggle: () => void;
//   starsRevealed: boolean;
//   onStarsToggle: () => void;
//   coinGain?: { text: string; key: number } | null;
//   /** Avatar: the admin dashboard for admins (website), the login popup when signed out. */
//   onAvatar: () => void;
//   avatarLabel: string;
//   /** Opens the daily bonus (the "Bonus" icon). */
//   onDailyBonus: () => void;
//   /** Every other button (BUY, DEAL, add coins, icons): `label` names it. */
//   onAction: (label: string) => void;
// }
//
// const bigButton =
//   "-my-[5px] block h-[90px] w-[232px] transition-[filter,transform] duration-200 active:scale-[.97] np-tall:h-[112px] np-tall:w-auto np-tall:flex-1";
//
// export function Header({
//   headerRef,
//   coins,
//   stars,
//   coinsRevealed,
//   onCoinsToggle,
//   starsRevealed,
//   onStarsToggle,
//   coinGain,
//   onAvatar,
//   avatarLabel,
//   onDailyBonus,
//   onAction,
// }: HeaderProps) {
//   return (
//     <header
//       ref={headerRef}
//       className="np-header-3d absolute inset-x-0 top-0 z-[3] flex min-h-[108px] items-center gap-[26px] px-10 py-3.5 np-tall:flex-wrap np-tall:justify-between np-tall:gap-x-4 np-tall:gap-y-3.5 np-tall:px-5"
//     >
//       <button
//         type="button"
//         aria-label={avatarLabel}
//         onClick={onAvatar}
//         className="-my-[5px] block h-[92px] w-[89px] flex-none transition-[filter,transform] duration-200 hover:[filter:brightness(1.08)] active:scale-[.96]"
//       >
//         <img src={NP_IMAGES.header.avatarFrame} alt="" className="pointer-events-none block h-full w-full" />
//       </button>
//       <BalancePanel
//         kind="coin"
//         panel={NP_IMAGES.header.coinPanel}
//         amount={coins}
//         revealed={coinsRevealed}
//         onToggle={onCoinsToggle}
//         gain={coinGain}
//         onAdd={() => onAction("Add coins")}
//       />
//       <BalancePanel
//         kind="star"
//         panel={NP_IMAGES.header.starPanel}
//         amount={stars}
//         revealed={starsRevealed}
//         onToggle={onStarsToggle}
//       />
//
//       <div className="mx-auto flex flex-none gap-4 np-tall:order-3 np-tall:m-0 np-tall:w-full">
//         <button
//           type="button"
//           aria-label="Buy"
//           onClick={() => onAction("Buy")}
//           className={`${bigButton} [filter:drop-shadow(0_0_7px_#ffb84d70)] hover:[filter:brightness(1.08)_drop-shadow(0_0_13px_#ffb84d)]`}
//         >
//           <img src={NP_IMAGES.header.buy} alt="" className="pointer-events-none block h-full w-full object-contain" />
//         </button>
//         <button
//           type="button"
//           aria-label="Deal"
//           onClick={() => onAction("Deal")}
//           className={`${bigButton} [filter:drop-shadow(0_0_7px_#a875ff80)] hover:[filter:brightness(1.1)_drop-shadow(0_0_13px_#a875ff)]`}
//         >
//           <img src={NP_IMAGES.header.deal} alt="" className="pointer-events-none block h-full w-full object-contain" />
//         </button>
//       </div>
//
//       <div className="flex flex-none gap-[18px] np-tall:order-4 np-tall:w-full np-tall:justify-between">
//         {ICONS.map(({ id, label, image }) => (
//           <button
//             key={id}
//             type="button"
//             aria-label={label}
//             onClick={() => (id === "bonus" ? onDailyBonus() : onAction(label))}
//             className="-my-[5px] block h-[92px] w-20 transition-[filter,transform] duration-200 hover:[filter:brightness(1.08)_drop-shadow(0_0_4px_#ffc76680)] active:scale-[.96]"
//           >
//             <img src={image} alt="" className="pointer-events-none block h-full w-full object-contain" />
//           </button>
//         ))}
//       </div>
//     </header>
//   );
// }
//
export {};
