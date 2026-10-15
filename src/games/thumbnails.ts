/** Each game's card thumbnail, by slug — used by the lobby cards and the admin RTP pages. */
import shamrockSpinThumbnail from "../../public/symbols/shamrockSpin/thumbnail.webp";
import cashMachineThumbnail from "../../public/symbols/moneyMachine/thumbnail.png";
import buffalo777Thumbnail from "../../public/symbols/buffalo777/thumbnail.png";
import crazy777Thumbnail from "../../public/symbols/carzy777/thumnail.webp";
import fivexRewindThumbnail from "../../public/symbols/5xRewind/thumbnail.png";
import sizzlingThumbnail from "../../public/symbols/sizzling7s/thumbnail.webp";
import crystalCloverThumbnail from "../../public/symbols/crystalClover/thumbnail.png";
import fruity777Thumbnail from "../../public/symbols/fruity777/thumbnail.webp";
import mega10xPayThumbnail from "../../public/symbols/mega10x/thumbnail.png";
import vegasHitsThumbnail from "../../public/symbols/vegasHit/thumbnail.png";
import lifeOfLuxuryThumbnail from "../../public/symbols/lifeOfLuxury/thumbnail.png";
import theFinerThingThumbnail from "../../public/symbols/theFinerThing/thumbnail.png";
import rubberDuckThumbnail from "../../public/symbols/rubberDuck/thumbnail.png";
// No dedicated thumbnail.png shipped for this game yet — reusing the Top Dollar logo medallion
// as a reasonable stand-in until a real card thumbnail is provided.
import topDollarThumbnail from "../../public/symbols/dollarGame/thumbnail.png";

// Gems Deluxe is a duplicate of Top Dollar reskinned under a new name — reuses the same
// placeholder thumbnail (frontEnd/public/symbols/gemsDeluxe/) until real gem art is provided.
import gemsDeluxeThumbnail from "../../public/symbols/gemsDeluxe/thumbnail.png";

import hexaKenoThumbnail from "../../public/symbols/hexaKeno/thumbnail.png";
import superKenoBallsThumbnail from "../../public/symbols/superKenoBall/thumbnail.png";

import fishGameThumbanail from "../../public/symbols/fishGame/thumbnail.png";
import zeusVsHadesThumbnail from "../../public/symbols/zeusVsHades/thumnail.png";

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
  "rubber-duck": rubberDuckThumbnail,
  "top-dollar": topDollarThumbnail,

  "gems-deluxe": gemsDeluxeThumbnail,

  "hexa-keno": hexaKenoThumbnail,
  "super-keno-balls": superKenoBallsThumbnail,
  "fish-game": fishGameThumbanail,
  "zeus-vs-hades": zeusVsHadesThumbnail,
};
