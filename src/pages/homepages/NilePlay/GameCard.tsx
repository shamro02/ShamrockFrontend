// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import { LuLock } from "react-icons/lu";
// import { GAME_TAGS } from "../../../games/registry";
// import { NP_IMAGES } from "./assets";
//
// /** A lobby game as the Nile Play cards show it (from the admin's live lobby list). */
// export interface NpGame {
//   slug: string;
//   name: string;
//   /** Card thumbnail, if the game has one. */
//   image?: string;
//   /** Emoji + gradient classes, for games without a thumbnail. */
//   icon?: string;
//   gradient?: string;
//   tag?: string | null;
//   comingSoon: boolean;
// }
//
// interface GameCardProps {
//   game: NpGame;
//   index: number;
//   pressed: boolean;
//   dragging: boolean;
//   onSelect: (game: NpGame) => void;
// }
//
// /** A game in the Nile Play frame: gold border, winged crest on top, gem below — the game's own
//  * picture inside. Tap to play ("coming soon" games are locked). */
// export function GameCard({ game, index, pressed, dragging, onSelect }: GameCardProps) {
//   const tag = !game.comingSoon ? GAME_TAGS.find((t) => t.id === game.tag) : undefined;
//
//   return (
//     <button
//       type="button"
//       data-card-index={index}
//       aria-label={game.comingSoon ? `${game.name} — coming soon` : `Play ${game.name}`}
//       aria-disabled={game.comingSoon || undefined}
//       onClick={() => onSelect(game)}
//       className={`np-card group relative block h-[var(--ch,590px)] w-[var(--cw,272px)] flex-none ${
//         pressed ? "is-pressed" : ""
//       } ${dragging ? "is-dragging cursor-grabbing" : game.comingSoon ? "is-locked !cursor-not-allowed" : "cursor-pointer"}`}
//     >
//       {/* Gold border with a thin inner line — glows on hover (.np-card in nileplay.css) */}
//       <div className="np-card-frame absolute inset-0 overflow-hidden rounded-[14px] border-[3px] border-[#e9c170] bg-[#20122f]">
//         {game.image ? (
//           <img
//             src={game.image}
//             alt=""
//             draggable={false}
//             loading="lazy"
//             className="np-card-art pointer-events-none block h-full w-full object-cover"
//           />
//         ) : (
//           <span
//             className={`pointer-events-none flex h-full w-full items-center justify-center bg-gradient-to-br text-[96px] ${
//               game.gradient ?? "from-[#2d1948] to-[#150a22]"
//             }`}
//           >
//             {game.icon}
//           </span>
//         )}
//         {game.comingSoon && (
//           <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0f081ab8] text-[#f8dc9a]">
//             <LuLock className="h-16 w-16" />
//             <span className="np-display text-[26px] font-bold tracking-[2px]">COMING SOON</span>
//           </span>
//         )}
//         <div className="pointer-events-none absolute inset-0 rounded-[11px] shadow-[inset_0_0_0_1px_#f8dc9a66,inset_0_-30px_30px_-18px_#170e26cc]" />
//       </div>
//       {tag && (
//         <span
//           className={`pointer-events-none absolute bottom-[22px] left-1/2 z-[1] -translate-x-1/2 rounded-full px-4 py-1 text-[20px] font-bold uppercase tracking-wider shadow-[0_2px_6px_#000a] ${tag.className}`}
//         >
//           {tag.label}
//         </span>
//       )}
//       {/* Winged crest on the top edge */}
//       <img
//         src={NP_IMAGES.crest}
//         alt=""
//         draggable={false}
//         className="pointer-events-none absolute -top-2.5 left-1/2 block w-[176px] max-w-none -translate-x-1/2 [filter:drop-shadow(0_2px_3px_#000a)]"
//       />
//       {/* Small gem on the bottom edge */}
//       <span className="pointer-events-none absolute -bottom-[7px] left-1/2 block h-[14px] w-[14px] -translate-x-1/2 rotate-45 rounded-[2px] border-2 border-[#e9c170] bg-[linear-gradient(135deg,#d3bdfd,#7a4ae0)] shadow-[0_0_6px_#a875ff99]" />
//     </button>
//   );
// }
//
export {};
