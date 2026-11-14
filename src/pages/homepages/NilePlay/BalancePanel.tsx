// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import { NP_IMAGES } from "./assets";
//
// interface BalancePanelProps {
//   kind: "coin" | "star";
//   panel: string;
//   amount: string;
//   /** Whether the amount shows (otherwise ***** ). */
//   revealed: boolean;
//   /** Tap on the amount: show / hide it (or the login popup when signed out — the page decides). */
//   onToggle: () => void;
//   onAdd?: () => void;
//   /** A short "+$1.87" note that rises under the balance. Change `key` to play it again. */
//   gain?: { text: string; key: number } | null;
// }
//
// /** A framed balance. Tap the asterisks to show the amount, and again to hide it. */
// export function BalancePanel({ kind, panel, amount, revealed, onToggle, onAdd, gain }: BalancePanelProps) {
//   const coin = kind === "coin";
//
//   return (
//     <div className={`relative -my-[5px] h-[92px] flex-none np-tall:-mx-1 ${coin ? "w-[246px]" : "w-[229px]"}`}>
//       <img src={panel} alt="" className="pointer-events-none block h-full w-full" />
//       <button
//         type="button"
//         aria-pressed={revealed}
//         aria-label={`${revealed ? "Hide" : "Show"} ${kind} balance`}
//         onClick={onToggle}
//         className={`absolute top-[30%] flex h-[40%] items-center justify-center rounded-md ${
//           coin ? "left-[31%] w-[40%]" : "left-[34%] w-[44%]"
//         }`}
//       >
//         {revealed ? (
//           <span
//             className={`whitespace-nowrap tracking-[0.5px] text-[#f8dc9a] tabular-nums [text-shadow:0_0_8px_#ffc76680] ${
//               amount.length > 9 ? "text-[19px]" : amount.length > 6 ? "text-[23px]" : "text-[29px]"
//             }`}
//           >
//             {amount}
//           </span>
//         ) : (
//           <img src={NP_IMAGES.header.asterisks} alt="" className="pointer-events-none block w-[94%]" />
//         )}
//       </button>
//       {gain && (
//         <span
//           key={gain.key}
//           aria-live="polite"
//           className="pointer-events-none absolute left-[31%] top-[92%] z-10 w-[40%] animate-[db-gain_2.6s_ease-out_forwards] whitespace-nowrap text-center text-[24px] font-semibold text-[#ffe08a] opacity-0 [text-shadow:0_0_8px_#ffb84d,0_2px_2px_#000]"
//         >
//           {gain.text}
//         </span>
//       )}
//       {onAdd && (
//         <button
//           type="button"
//           aria-label="Add coins"
//           onClick={onAdd}
//           className="absolute left-[75%] top-[32%] h-[38%] w-[15%] rounded-full transition-shadow duration-200 hover:shadow-[0_0_14px_#f8dc9a]"
//         />
//       )}
//     </div>
//   );
// }
//
export {};
