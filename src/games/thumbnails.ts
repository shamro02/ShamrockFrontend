/** Each game's card thumbnail, by slug — used by the lobby cards and the admin RTP pages. */
import shamrockSpinThumbnail from "/symbols/shamrockSpin/thumbnail.webp";
import cashMachineThumbnail from "/symbols/moneyMachine/thumbnail.webp";
import buffalo777Thumbnail from "/symbols/buffalo777/thumbnail.png";
import crazy777Thumbnail from "/symbols/carzy777/thumnail.webp";
import fivexRewindThumbnail from "/symbols/5xRewind/thumbnail.webp";
import sizzlingThumbnail from "/symbols/sizzling7s/thumbnail.webp";
import crystalCloverThumbnail from "/symbols/crystalClover/thumbnail.webp";
import fruity777Thumbnail from "/symbols/fruity777/thumbnail.webp";
import mega10xPayThumbnail from "/symbols/mega10x/thumbnail.webp";
import vegasHitsThumbnail from "/symbols/vegasHit/thumbnail.webp";
import lifeOfLuxuryThumbnail from "/symbols/lifeOfLuxury/thumbnail.webp";
import theFinerThingThumbnail from "/symbols/theFinerThing/thumbnail.webp";
import president45Thumbnail from "/symbols/president45/thumbnail.webp";
import crazy7Thumbnail from "/symbols/crazy7/thumbnail.webp";
import goldBar7sThumbnail from "/symbols/luckGoldBrick/thumbnail.webp";
// No dedicated thumbnail shipped yet — the clover Wild stands in until a real card thumbnail is provided.
import pancncksGoldThumbnail from "/symbols/pancnckGold/wild.webp";
import rubberDuckThumbnail from "/symbols/rubberDuck/thumbnail.webp";
// No dedicated thumbnail.png shipped for this game yet — reusing the Top Dollar logo medallion
// as a reasonable stand-in until a real card thumbnail is provided.
import topDollarThumbnail from "/symbols/dollarGame/thumbnail.webp";

// Gems Deluxe is a duplicate of Top Dollar reskinned under a new name — reuses the same
// placeholder thumbnail (frontEnd/public/symbols/gemsDeluxe/) until real gem art is provided.
import gemsDeluxeThumbnail from "/symbols/gemsDeluxe/thumbnail.webp";

import hexaKenoThumbnail from "/symbols/hexaKeno/thumbnail.png";
import superKenoBallsThumbnail from "/symbols/superKenoBall/thumbnail.png";

import fishGameThumbanail from "/symbols/fishGame/thumbnail.png";
import zeusVsHadesThumbnail from "/symbols/zeusVsHades/thumnail.webp";

export const GAME_THUMBNAILS: Record<string, string> = {
  "shamrock-spin": shamrockSpinThumbnail,
  "cash-machine": cashMachineThumbnail,
  "buffalo-777": buffalo777Thumbnail,
  "crazy-777": crazy777Thumbnail,
  "5x-rewind": fivexRewindThumbnail,
  "sizzling-7s": sizzlingThumbnail,
  "crystal-clover": crystalCloverThumbnail,
  "fruity-777": fruity777Thumbnail,
  "mega-10x-pay": mega10xPayThumbnail,
  "vegas-hits": vegasHitsThumbnail,
  "life-of-luxury": lifeOfLuxuryThumbnail,
  "the-finer-thing": theFinerThingThumbnail,
  "president-45": president45Thumbnail,
  "crazy-7": crazy7Thumbnail,
  "gold-bar-7s": goldBar7sThumbnail,
  "pancncks-gold": pancncksGoldThumbnail,
  "rubber-duck": rubberDuckThumbnail,
  "top-dollar": topDollarThumbnail,

  "gems-deluxe": gemsDeluxeThumbnail,

  "hexa-keno": hexaKenoThumbnail,
  "super-keno-balls": superKenoBallsThumbnail,
  "fish-game": fishGameThumbanail,
  "zeus-vs-hades": zeusVsHadesThumbnail,
};


/**
 * Home page cards only: animated SVG card art (832×1280, gold burst / glowing rays — CSS
 * animations inside the file, no scripts). Games not listed here keep their GAME_THUMBNAILS image.
 * Kept separate from GAME_THUMBNAILS on purpose: some of these files are large (up to ~760 KB), and
 * the dashboard shows many thumbnails at once as tiny icons, where the light webp files are better.
 * Plain URLs (served from public/), so each file is only downloaded when a card shows it.
 */
export const HOME_CARD_IMAGES: Record<string, string> = {
  "life-of-luxury": "/symbols/lifeOfLuxury/life-of-luxury-animated.svg",
  "vegas-hits": "/symbols/vegasHit/vegas-hits-animated.svg",
  "cash-machine": "/symbols/moneyMachine/cash-machine-animated.svg",
  "mega-10x-pay": "/symbols/mega10x/mega-10x-pay-animated.svg",
  "fruity-777": "/symbols/fruity777/fruity-classic-animated.svg",
  "crazy-777": "/symbols/carzy777/crazy777-gold-burst.svg",
  "gems-deluxe": "/symbols/gemsDeluxe/gems-deluxe-animated.svg",
  "5x-rewind": "/symbols/5xRewind/5x-rewind-gold-burst.svg",
  "shamrock-spin": "/symbols/shamrockSpin/shamrock-spin-gold-burst.svg",
  "crystal-clover": "/symbols/crystalClover/crystal-clover-animated.svg",
  "crazy-7": "/symbols/crazy7/crazy-7-falling-coins.svg",
  "top-dollar": "/symbols/dollarGame/top-dollar-animated.svg",
  // (drawn on a taller 800×1400 canvas — see HOME_CARD_IMAGE_FIT)
  "president-45": "/symbols/president45/president-45-animated.svg",
  "rubber-duck": "/symbols/rubberDuck/little-rubber-ducky-animated.svg",
  "sizzling-7s": "/symbols/sizzling7s/sizzling-7s-animated.svg",
  "the-finer-thing": "/symbols/theFinerThing/final-thing-animated.svg",
  "buffalo-777": "/symbols/buffalo777/buffalo-animated.svg",
  // (both ~4 MB — much heavier than the others; they load only when their card is shown)
  "hexa-keno": "/symbols/hexaKeno/hexa-keno-animated.svg",
  "super-keno-balls": "/symbols/superKenoBall/super-keno-ball-animated.svg",
  "zeus-vs-hades": "/symbols/zeusVsHades/zeus-vs-hades-animated.svg",
};

/** Home card pictures that don't share the others' 832×1280 shape: shown whole ("contain") instead
 * of cropped, with `background` filling the thin strips beside them. President 45's art is 800×1400
 * (taller) — cropping it cut off its "PRESIDENT 45" title or its "45" logo. */
export const HOME_CARD_IMAGE_FIT: Record<string, { background: string }> = {
  "president-45": { background: "linear-gradient(180deg, #5a1838 0%, #3a0b28 55%, #24061a 100%)" },
};
