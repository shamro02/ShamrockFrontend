// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import { NP_IMAGES } from "./assets";
//
// export interface Category {
//   id: string;
//   label: string;
//   image: string;
//   /** Replaces `image` while selected, and brings its own highlighted tile. */
//   activeImage?: string;
// }
//
// export const CATEGORIES: Category[] = [
//   { id: "favorites", label: "Favorites", image: NP_IMAGES.footer.favorites },
//   { id: "all-games", label: "All Games", image: NP_IMAGES.footer.allGames, activeImage: NP_IMAGES.footer.allGamesActive },
//   { id: "reels", label: "Reels", image: NP_IMAGES.footer.reels },
//   { id: "share", label: "Share", image: NP_IMAGES.footer.share },
//   { id: "fish", label: "Fish", image: NP_IMAGES.footer.fish },
//   { id: "other", label: "Other", image: NP_IMAGES.footer.other },
//   { id: "daily-bonus", label: "Daily Bonus", image: NP_IMAGES.footer.dailyBonus },
// ];
//
// export const DEFAULT_CATEGORY = "all-games";
//
// interface FooterProps {
//   selected: string;
//   onSelect: (id: string) => void;
//   /** Opens the daily bonus. */
//   onDailyBonus: () => void;
//   /** Time until the next daily bonus, e.g. "23:59:59", or null when it's ready. */
//   dailyBonusCountdown: string | null;
// }
//
// export function Footer({ selected, onSelect, onDailyBonus, dailyBonusCountdown }: FooterProps) {
//   return (
//     <nav
//       aria-label="Categories"
//       style={{ borderImage: `url(${NP_IMAGES.footer.frame}) 0 96 0 96 fill stretch` }}
//       className="np-footer-3d absolute bottom-1.5 left-1/2 z-[4] flex h-28 w-[1578px] -translate-x-1/2 items-stretch border-x-[46px] border-y-0 border-solid py-1.5 np-tall:w-[816px]"
//     >
//       {CATEGORIES.map(({ id, label, image, activeImage }) => {
//         const bonus = id === "daily-bonus";
//         const active = !bonus && id === selected;
//         const stateClasses = !active
//           ? "border-transparent shadow-[inset_0_1px_0_#ffffff14,inset_0_-3px_5px_-2px_#000a] hover:border-[#b98cff55] hover:bg-[#b98cff14]"
//           : `border-[#b98cff] shadow-[0_0_10px_#9b5cff80,inset_0_0_12px_#9b5cff40] ${
//               activeImage ? "bg-[#3e0e59]" : "bg-[#9b5cff14]"
//             }`;
//         return (
//           <button
//             key={id}
//             type="button"
//             aria-label={bonus && dailyBonusCountdown ? `${label}, next in ${dailyBonusCountdown}` : label}
//             aria-current={active ? "true" : undefined}
//             onClick={() => (bonus ? onDailyBonus() : onSelect(id))}
//             className={`np-footer-item relative flex min-w-0 flex-[1_1_0] items-center justify-center rounded-xl border-[1.5px] transition-[color,background-color,border-color,transform] duration-150 active:scale-[.96] ${stateClasses}`}
//           >
//             {bonus && dailyBonusCountdown ? (
//               <span className="pointer-events-none flex flex-col items-center gap-[6px]">
//                 <ClockIcon />
//                 <span className="text-[24px] leading-none tracking-[1px] text-[#f7efdc] tabular-nums [text-shadow:0_2px_2px_#000]">
//                   {dailyBonusCountdown}
//                 </span>
//               </span>
//             ) : (
//               <img
//                 src={active && activeImage ? activeImage : image}
//                 alt=""
//                 className="pointer-events-none block h-full max-w-full object-contain"
//               />
//             )}
//           </button>
//         );
//       })}
//     </nav>
//   );
// }
//
// /** Shown in place of the Daily Bonus icon while it counts down. */
// function ClockIcon() {
//   return (
//     <svg viewBox="0 0 48 48" className="h-[50px] w-[50px] [filter:drop-shadow(0_0_6px_#ffb84d88)]">
//       <defs>
//         <linearGradient id="np-footer-clock" x1="0" y1="0" x2="0" y2="1">
//           <stop offset="0" stopColor="#fff2c2" />
//           <stop offset=".5" stopColor="#f2c25e" />
//           <stop offset="1" stopColor="#a8701f" />
//         </linearGradient>
//       </defs>
//       <circle cx="24" cy="25" r="20" fill="#1b1029" stroke="url(#np-footer-clock)" strokeWidth="3.5" />
//       <path d="M18 3h12M24 3v3M38 9l3-3" stroke="url(#np-footer-clock)" strokeWidth="3.5" strokeLinecap="round" />
//       <path d="M24 13v12l8 5" stroke="#f8dc9a" strokeWidth="3" strokeLinecap="round" fill="none" />
//       <circle cx="24" cy="25" r="2.5" fill="#f8dc9a" />
//     </svg>
//   );
// }
//
export {};
