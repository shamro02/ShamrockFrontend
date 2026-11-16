// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import type { CSSProperties } from "react";
// import type { DailyBonusKind } from "../../../../api/userApi";
// import type { BoxStyle } from "../assets";
//
// /** What an opened box held (from the server). */
// export interface BoxPrize {
//   kind: DailyBonusKind;
//   amount: number;
// }
//
// interface GiftBoxProps {
//   style: BoxStyle;
//   /** Order in the grid, used to stagger the idle float. */
//   order: number;
//   /** What it held, once opened (null while closed). */
//   prize: BoxPrize | null;
//   /** The box the round ended on: gold frame. */
//   picked: boolean;
//   /** Can be clicked right now. */
//   pickable: boolean;
//   /** Greyed out (the boxes the player didn't end on, or all of them while the bonus is locked). */
//   dim: boolean;
//   /** Rattles while the server answers this pick. */
//   waiting: boolean;
//   onPick: () => void;
// }
//
// export const money = (n: number) => `$${n.toFixed(2)}`;
//
// /** A gift box that lifts and glows on hover, and pops its lid to show what's inside. */
// export function GiftBox({ style, order, prize, picked, pickable, dim, waiting, onPick }: GiftBoxProps) {
//   const open = prize !== null;
//   const label = prize
//     ? prize.kind === "prize"
//       ? `Box ${order + 1}: ${money(prize.amount)}`
//       : prize.kind === "retry"
//         ? `Box ${order + 1}: try again`
//         : `Box ${order + 1}: empty`
//     : `Mystery box ${order + 1}`;
//
//   return (
//     <button
//       type="button"
//       data-box
//       aria-label={label}
//       disabled={!pickable}
//       onClick={onPick}
//       className={`group relative h-[170px] w-[170px] rounded-[22px] outline-offset-4 ${pickable ? "cursor-pointer" : "cursor-default"}`}
//       style={{ "--box-glow": style.glow } as CSSProperties}
//     >
//       {/* Gold frame around the chosen box */}
//       {picked && (
//         <span className="absolute -inset-[6px] animate-[db-frame-in_.35s_ease-out_both] rounded-[22px] border-[3px] border-[#f8dc9a] bg-[#ffd36a14] shadow-[0_0_18px_#ffc766b0,inset_0_0_14px_#ffc76655]" />
//       )}
//
//       {/* Twinkling sparkles while closed */}
//       {!open && !dim && (
//         <>
//           <Sparkle className="left-0 top-[30px]" color={style.glow} delay={order * 0.37} />
//           <Sparkle className="right-[2px] top-[8px]" color="#ffe7a8" delay={order * 0.37 + 0.9} />
//           <Sparkle className="bottom-[40px] right-0" color={style.glow} delay={order * 0.37 + 1.6} />
//         </>
//       )}
//
//       <span
//         className={`absolute inset-0 block ${!open && !waiting ? "animate-[db-float_3.2s_ease-in-out_infinite]" : ""} ${
//           waiting ? "animate-[np-box-wait_.18s_linear_infinite]" : ""
//         }`}
//         style={{ animationDelay: waiting ? "0s" : `${-order * 0.4}s` }}
//       >
//         <span
//           className={`absolute inset-[10px] block transition-[transform,filter] duration-200 ease-out ${
//             pickable
//               ? "group-hover:-translate-y-[10px] group-hover:scale-[1.09] group-hover:[filter:drop-shadow(0_0_14px_var(--box-glow))_drop-shadow(0_0_4px_var(--box-glow))] group-active:scale-[1.02]"
//               : ""
//           } ${waiting ? "[filter:drop-shadow(0_0_14px_var(--box-glow))_drop-shadow(0_0_4px_var(--box-glow))]" : ""} ${
//             dim ? "[filter:saturate(.55)_brightness(.62)]" : ""
//           }`}
//         >
//           {/* Box art: about 150 × 147 inside the 170 cell */}
//           <span className="relative block aspect-[192/188] w-full">
//             <span className="absolute inset-x-[10%] -bottom-[3%] h-[9%] rounded-[50%] bg-[radial-gradient(closest-side,#000a,transparent)]" />
//             {!open ? (
//               <img src={style.closed} alt="" draggable={false} className="absolute inset-0 h-full w-full" />
//             ) : (
//               <>
//                 <img src={style.open} alt="" draggable={false} className="absolute inset-0 h-full w-full" />
//                 <img
//                   src={style.lid}
//                   alt=""
//                   draggable={false}
//                   className="absolute inset-0 h-full w-full origin-[50%_50%] animate-[db-lid-off_.6s_cubic-bezier(.3,.7,.4,1)_forwards]"
//                 />
//               </>
//             )}
//
//             {/* Shine sweep on hover, clipped to the box's own shape */}
//             {pickable && (
//               <span
//                 className="absolute inset-0 overflow-hidden"
//                 style={{
//                   maskImage: `url(${style.closed})`,
//                   WebkitMaskImage: `url(${style.closed})`,
//                   maskSize: "100% 100%",
//                   WebkitMaskSize: "100% 100%",
//                 }}
//               >
//                 <span className="np-box-shine absolute inset-y-0 -left-[40%] w-[30%] bg-[linear-gradient(90deg,transparent,#ffffff8c,transparent)]" />
//               </span>
//             )}
//           </span>
//         </span>
//       </span>
//
//       {/* What was inside */}
//       {prize && <Reveal prize={prize} picked={picked} />}
//     </button>
//   );
// }
//
// function Reveal({ prize, picked }: { prize: BoxPrize; picked: boolean }) {
//   if (prize.kind === "prize") {
//     return (
//       <>
//         <span className="pointer-events-none absolute left-1/2 top-[10px] -ml-[27px] block h-[54px] w-[54px] animate-[db-coin-pop_.55s_cubic-bezier(.3,1.5,.5,1)_.15s_both]">
//           <span className="block h-full w-full animate-[db-coin-spin_2.6s_ease-in-out_1s_infinite]">
//             <Coin />
//           </span>
//         </span>
//         <span
//           className={`pointer-events-none absolute inset-x-0 top-[93px] block animate-[db-label-in_.4s_ease-out_.3s_both] text-center text-[34px] font-semibold leading-none tabular-nums [text-shadow:0_2px_0_#3b1d05,0_0_10px_#000] ${
//             picked ? "text-[#f8dc9a]" : "text-[#e9d3a0]"
//           }`}
//         >
//           {money(prize.amount)}
//         </span>
//       </>
//     );
//   }
//   if (prize.kind === "retry") {
//     return (
//       <span className="pointer-events-none absolute inset-x-0 top-[34px] flex animate-[db-label-in_.4s_ease-out_.2s_both] flex-col items-center gap-1">
//         <svg
//           viewBox="0 0 24 24"
//           className="h-[30px] w-[30px] text-[#7ff0dc] [filter:drop-shadow(0_0_6px_#4fe0cc)]"
//           fill="none"
//           stroke="currentColor"
//           strokeWidth="2.6"
//           strokeLinecap="round"
//         >
//           <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5" />
//         </svg>
//         <span className="rounded-[8px] border-2 border-[#7ff0dc] bg-[#0d4f5acc] px-3 py-[3px] text-[22px] font-semibold leading-none tracking-[1px] text-[#e9fffb] shadow-[0_0_10px_#4fe0cc88]">
//           TRY AGAIN
//         </span>
//       </span>
//     );
//   }
//   return (
//     <span className="pointer-events-none absolute inset-x-0 top-[44px] flex animate-[db-label-in_.4s_ease-out_.2s_both] justify-center">
//       <span className="rounded-[8px] border-2 border-[#8a7aa8] bg-[#1b1029e6] px-3 py-[3px] text-[22px] font-semibold leading-none tracking-[1.5px] text-[#d9cfe8]">
//         EMPTY
//       </span>
//     </span>
//   );
// }
//
// function Coin() {
//   return (
//     <svg viewBox="0 0 54 54" className="h-full w-full [filter:drop-shadow(0_0_8px_#ffc766)_drop-shadow(0_3px_2px_#0008)]">
//       <defs>
//         <radialGradient id="np-db-coin" cx=".35" cy=".3" r=".8">
//           <stop offset="0" stopColor="#fff4c6" />
//           <stop offset=".5" stopColor="#f6c24c" />
//           <stop offset="1" stopColor="#b5761a" />
//         </radialGradient>
//       </defs>
//       <circle cx="27" cy="27" r="25" fill="url(#np-db-coin)" stroke="#8a5a17" strokeWidth="2" />
//       <circle cx="27" cy="27" r="19" fill="none" stroke="#fff2c2" strokeOpacity=".7" strokeWidth="1.5" />
//       <text x="27" y="36" textAnchor="middle" fontSize="27" fontWeight="700" fill="#7a4a0e" fontFamily="Georgia, serif">
//         $
//       </text>
//     </svg>
//   );
// }
//
// function Sparkle({ className, delay, color }: { className: string; delay: number; color: string }) {
//   return (
//     <svg
//       viewBox="0 0 10 10"
//       className={`pointer-events-none absolute h-[14px] w-[14px] animate-[db-twinkle_2.4s_ease-in-out_infinite] ${className}`}
//       style={{ animationDelay: `${delay}s`, color, filter: `drop-shadow(0 0 4px ${color})` }}
//     >
//       <path d="M5 0 6 4 10 5 6 6 5 10 4 6 0 5 4 4z" fill="currentColor" />
//     </svg>
//   );
// }
//
export {};
