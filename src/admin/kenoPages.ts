import type { KenoGameId } from "../games/shared/keno";

/** Each Keno game's own RTP page (its path inside the dashboard). The games still share one saved
 * RTP config on the server ("keno") — each page changes only its own game in it. */
export const KENO_RTP_PAGES: { id: KenoGameId; name: string; path: string }[] = [
  { id: "hexa-keno", name: "Hexa Keno", path: "hexa-keno-rtp" },
  { id: "super-keno-balls", name: "Super Keno Balls", path: "super-keno-balls-rtp" },
  { id: "supernova-keno", name: "SuperNova Keno", path: "supernova-keno-rtp" },
];
