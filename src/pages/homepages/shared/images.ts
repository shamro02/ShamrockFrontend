/** Static image paths used by the home page (/ and /home2) and its splash screen — served from
 * public/images/homepages (copied over from the source GameFun project), not bundled as ES module
 * imports, matching how every other page in this app references its own /images and /symbols assets. */

const BASE = "/images/homepages";

export const HOME_IMAGES = {
  backgroundBody: `${BASE}/background-body.webp`,
  firstImage: `${BASE}/first-image.webp`,
  bonusReward: `${BASE}/bonus-reward.webp`,
  cashPrize: `${BASE}/cash-prize.webp`,
  settings: `${BASE}/settings.webp`,
  trophy: `${BASE}/trophy.webp`,
  notification: `${BASE}/notification.webp`,
  fav: `${BASE}/fav.webp`,
  all: `${BASE}/all.webp`,
  reels: `${BASE}/reels.webp`,
  share: `${BASE}/share.webp`,
  fish: `${BASE}/fish.webp`,
  others: `${BASE}/others.webp`,
  dailyBonus: `${BASE}/daily-bonus.webp`,
} as const;
