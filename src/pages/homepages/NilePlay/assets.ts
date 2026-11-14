// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// /** Nile Play lobby images (/home2), served from public/images/nileplay (copied from the Nile Play
//  * design project). Referenced by path, like every other page in this app. */
//
// const BASE = "/images/nileplay";
//
// export const NP_IMAGES = {
//   temple: `${BASE}/background/temple.webp`,
//   crest: `${BASE}/cards/crest.webp`,
//   header: {
//     avatarFrame: `${BASE}/header/avatar-frame.webp`,
//     coinPanel: `${BASE}/header/coin-panel.webp`,
//     starPanel: `${BASE}/header/star-panel.webp`,
//     asterisks: `${BASE}/header/asterisks.webp`,
//     buy: `${BASE}/header/buy.webp`,
//     deal: `${BASE}/header/deal.webp`,
//     rewards: `${BASE}/header/icon-rewards.webp`,
//     bonus: `${BASE}/header/icon-bonus.webp`,
//     settings: `${BASE}/header/icon-settings.webp`,
//     leaderboard: `${BASE}/header/icon-leaderboard.webp`,
//     announcements: `${BASE}/header/icon-announcements.webp`,
//   },
//   footer: {
//     frame: `${BASE}/footer/frame.webp`,
//     favorites: `${BASE}/footer/favorites.webp`,
//     allGames: `${BASE}/footer/all-games.webp`,
//     allGamesActive: `${BASE}/footer/all-games-active.webp`,
//     reels: `${BASE}/footer/reels.webp`,
//     share: `${BASE}/footer/share.webp`,
//     fish: `${BASE}/footer/fish.webp`,
//     other: `${BASE}/footer/other.webp`,
//     dailyBonus: `${BASE}/footer/daily-bonus.webp`,
//   },
// } as const;
//
// /** Egyptian-themed ("-Neil") card pictures used on this page instead of the games' normal
//  * thumbnails (games/thumbnails.ts, which the "/" home page and the admin pages keep using).
//  * Games not listed here show their normal thumbnail. */
// export const NP_GAME_IMAGES: Record<string, string> = {
//   "shamrock-spin": "/symbols/shamrockSpin/Shamrock-Neil.webp",
//   "crazy-777": "/symbols/carzy777/Crazzy-Neil.webp",
//   "5x-rewind": "/symbols/5xRewind/FiveX-Neil.webp",
//   "sizzling-7s": "/symbols/sizzling7s/Sizzling-Neil.webp",
// };
//
// /** One gift box colour: the closed box, just its lid (for the opening animation) and the open box. */
// export interface BoxStyle {
//   name: string;
//   /** Glow and sparkle colour on hover. */
//   glow: string;
//   closed: string;
//   lid: string;
//   open: string;
// }
//
// const box = (n: number, name: string, glow: string): BoxStyle => ({
//   name,
//   glow,
//   closed: `${BASE}/daily-bonus/box-${n}.webp`,
//   lid: `${BASE}/daily-bonus/box-${n}-lid.webp`,
//   open: `${BASE}/daily-bonus/box-${n}-open.webp`,
// });
//
// /** The eight Egyptian gift boxes of the daily bonus. */
// export const BOX_STYLES: BoxStyle[] = [
//   box(1, "amethyst", "#b98cff"),
//   box(2, "lapis", "#6aa8ff"),
//   box(3, "gold", "#ffcf5c"),
//   box(4, "turquoise", "#4fe6d6"),
//   box(5, "carnelian", "#ff9a4d"),
//   box(6, "rose", "#ff7fae"),
//   box(7, "lavender", "#cdb6ff"),
//   box(8, "jade", "#8fe3a6"),
// ];
//
export {};
