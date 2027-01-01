/** Each game's card thumbnail, by slug — used by the lobby cards and the admin RTP pages. */
import shamrockSpinThumbnail from "/symbols/shamrockSpin/thumbnail.webp";
import cashMachineThumbnail from "/symbols/moneyMachine/thumbnail.webp";
import buffalo777Thumbnail from "/symbols/buffalo777/thumbnail.webp";
import crazy777Thumbnail from "/symbols/carzy777/thumnail.webp";
import fivexRewindThumbnail from "/symbols/5xRewind/thumbnail.webp";
import sizzlingThumbnail from "/symbols/sizzling7s/thumbnail.webp";
import crystalCloverThumbnail from "/symbols/crystalClover/thumbnail.webp";
import fruity777Thumbnail from "/symbols/fruity777/thumbnail.webp";
import mega10xPayThumbnail from "/symbols/mega10x/thumbnail.webp";
import vegasHitsThumbnail from "/symbols/vegasHit/thumbnail.webp";
import lifeOfLuxuryThumbnail from "/symbols/lifeOfLuxury/thumbnail.webp";
import theFinerThingThumbnail from "/symbols/theFinerThing/thumbnail.webp";
import president47Thumbnail from "/symbols/president47/thumbnail.webp";
import crazy7Thumbnail from "/symbols/crazy7/thumbnail.webp";
import goldBar7sThumbnail from "/symbols/luckGoldBrick/thumbnail.webp";
import fortuneLuckThumbnail from "/symbols/fortuneLuck/thumbnail.webp";
import pancncksGoldThumbnail from "/symbols/pancnckGold/thumbnail.webp";
import rubberDuckThumbnail from "/symbols/rubberDuck/thumbnail.webp";
// No dedicated thumbnail.png shipped for this game yet — reusing the Top Dollar logo medallion
// as a reasonable stand-in until a real card thumbnail is provided.
import topDollarThumbnail from "/symbols/dollarGame/thumbnail.webp";

// Gems Deluxe is a duplicate of Top Dollar reskinned under a new name — reuses the same
// placeholder thumbnail (frontEnd/public/symbols/gemsDeluxe/) until real gem art is provided.
import gemsDeluxeThumbnail from "/symbols/gemsDeluxe/thumbnail.webp";

import hexaKenoThumbnail from "/symbols/hexaKeno/thumbnail.webp";
import superKenoBallsThumbnail from "/symbols/superKenoBall/thumbnail.webp";
import superNovaKenoThumbnail from "/symbols/superNovaKeno/thumbnail.webp";
import ultimateKenoThumbnail from "/symbols/ultimateKeno/thumbnail.webp";

import tigerStrikeThumbnail from "/symbols/tigerStrike/thumbnail.webp";
import zeusVsHadesThumbnail from "/symbols/zeusVsHades/thumnail.webp";
// placeholder card art (an SVG drawn for it) until real art comes
import gemTempleThumbnail from "/symbols/gemTemple/thumbnail.webp";
import goldenDragonThumbnail from "/symbols/goldenDragon/thumbnail.webp";
import hot7Thumbnail from "/symbols/hot7/thumbnail.webp";
import milkyMoolahThumbnail from "/symbols/milkyMoolah/thumbnail.webp";
import luckShamrockThumbnail from "/symbols/luckShamrock/thumbnail.webp";
import lucky777Thumbnail from "/symbols/lucky777/thumbnail.webp";
// "coming soon" cards (locked) — the art on a tall card, see public/symbols/comingSoon/
import luckyShamrockThumbnail from "/symbols/comingSoon/lucky-shamrock.webp";
import luckyIrishThumbnail from "/symbols/comingSoon/lucky-irish.webp";
import mexicoHotThumbnail from "/symbols/comingSoon/mexico-hot.webp";
import goldDragonThumbnail from "/symbols/comingSoon/gold-dragon.webp";
import crabAvengersThumbnail from "/symbols/comingSoon/crab-avengers.webp";
import megalodonStrikeThumbnail from "/symbols/comingSoon/megalodon-strike.webp";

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
  "president-45": president47Thumbnail,
  "crazy-7": crazy7Thumbnail,
  "gold-bar-7s": goldBar7sThumbnail,
  "fortune-luck": fortuneLuckThumbnail,
  "pancncks-gold": pancncksGoldThumbnail,
  "rubber-duck": rubberDuckThumbnail,
  "top-dollar": topDollarThumbnail,

  "gems-deluxe": gemsDeluxeThumbnail,

  "hexa-keno": hexaKenoThumbnail,
  "super-keno-balls": superKenoBallsThumbnail,
  "supernova-keno": superNovaKenoThumbnail,
  "ultimate-keno": ultimateKenoThumbnail,
  "zeus-vs-hades": zeusVsHadesThumbnail,
  "gem-temple": gemTempleThumbnail,
  "golden-dragon": goldenDragonThumbnail,
  "hot-7": hot7Thumbnail,
  "milky-moolah": milkyMoolahThumbnail,
  "luck-shamrock": luckShamrockThumbnail,
  "lucky-777": lucky777Thumbnail,

  "lucky-shamrock": luckyShamrockThumbnail,
  "lucky-irish": luckyIrishThumbnail,
  "mexico-hot": mexicoHotThumbnail,
  "gold-dragon": goldDragonThumbnail,
  "tiger-strike": tigerStrikeThumbnail,
  "crab-avengers": crabAvengersThumbnail,
  "megalodon-strike": megalodonStrikeThumbnail,
};


/**
 * Home page cards played as a frame-by-frame animation with PixiJS (Home2/PixiCardArt.tsx): each
 * game's "main card sprite" (16 frames unless set below), from an optimised copy in public/symbols/<game>/mainCardSprite/
 * (520×800 WebP, about 0.4–1.6 MB per game; the full-size originals stay in each game's
 * "… main card sprite" folder). Add a game here once it has a mainCardSprite folder, then run
 * `npm run pack:cards`: it joins the frames into one file (`pack`), so a card is one download, not 16.
 */
interface SpriteConfig {
  folder: string;
  prefix: string;
  frames?: number;
  first?: number;
}
const CARD_SPRITES: Record<string, SpriteConfig> = {
  "shamrock-spin": { folder: "shamrockSpin", prefix: "shamrock-spin" },
  "5x-rewind": { folder: "5xRewind", prefix: "5x-rewind" },
  "buffalo-777": { folder: "buffalo777", prefix: "buffalo" },
  "crazy-777": { folder: "carzy777", prefix: "crazy777" },
  "crazy-7": { folder: "crazy7", prefix: "crazy-7-falling-coins" },
  "crystal-clover": { folder: "crystalClover", prefix: "crystal-clover" },
  "top-dollar": { folder: "dollarGame", prefix: "top-dollar" },
  "fruity-777": { folder: "fruity777", prefix: "fruity-classic" },
  "gems-deluxe": { folder: "gemsDeluxe", prefix: "gems-deluxe" },
  "hexa-keno": { folder: "hexaKeno", prefix: "hexa-keno" },
  // 15 frames (-00 … -14), not the usual 16
  "life-of-luxury": { folder: "lifeOfLuxury", prefix: "life-of-luxury", frames: 15 },
  "mega-10x-pay": { folder: "mega10x", prefix: "mega-10x-pay" },
  "cash-machine": { folder: "moneyMachine", prefix: "cash-machine" },
  "rubber-duck": { folder: "rubberDuck", prefix: "little-rubber-ducky" },
  "sizzling-7s": { folder: "sizzling7s", prefix: "sizzling-7s" },
  // Lucky Goldbricks (files start with a capital L — the live server is case-sensitive)
  "gold-bar-7s": { folder: "luckGoldBrick", prefix: "Lucky-Goldbricks" },
  "vegas-hits": { folder: "vegasHit", prefix: "vegas-hits" },
  "zeus-vs-hades": { folder: "zeusVsHades", prefix: "zeus-vs-hades" },
  "the-finer-thing": { folder: "theFinerThing", prefix: "thefinalthing" },
};
/** frames per card unless a game says otherwise (`frames` above) */
const SPRITE_FRAMES = 16;
/** playback speed for every card animation: 10 fps → one loop every 1.6 s (relaxed) */
const SPRITE_FPS = 10;

/** `first`: the number on the first frame file (0 → -00, the usual; 1 → -01) */
const spriteFrames = ({ folder, prefix, frames = SPRITE_FRAMES, first = 0 }: SpriteConfig) =>
  Array.from({ length: frames }, (_, i) => `/symbols/${folder}/mainCardSprite/${prefix}-${String(first + i).padStart(2, "0")}.webp`);

export const HOME_CARD_ANIMATIONS: Record<string, { frames: string[]; pack: string; fps: number }> = Object.fromEntries(
  Object.entries(CARD_SPRITES).map(([slug, s]) => [slug, { frames: spriteFrames(s), pack: `/symbols/${s.folder}/mainCardSprite/${s.prefix}-all.webp`, fps: SPRITE_FPS }])
);

/**
 * Home page card pictures. Animated cards (above) use their FIRST FRAME here — the still picture
 * shown until the animation runs (and where it can't: no WebGL, reduced motion). Games without a
 * sprite keep their animated SVG card art (832×1280, CSS animations inside the file, no scripts).
 * Games in neither list keep their GAME_THUMBNAILS image. Kept separate from GAME_THUMBNAILS on
 * purpose: the dashboard shows many thumbnails at once as tiny icons, where the light webp files
 * are better.
 */
export const HOME_CARD_IMAGES: Record<string, string> = {
  // no card sprite yet → SVG card art
  // (drawn on a taller 800×1400 canvas — see HOME_CARD_IMAGE_FIT)
  "president-45": "/symbols/president47/president-47-animated.svg",
  // (heavier than the others; loads only when its card is shown)
  "super-keno-balls": "/symbols/superKenoBall/super-keno-ball-animated.svg",
  // sprite cards → their first frame
  ...Object.fromEntries(Object.entries(HOME_CARD_ANIMATIONS).map(([slug, a]) => [slug, a.frames[0]])),
};

/** Home card pictures that don't share the others' 832×1280 shape: shown whole ("contain") instead
 * of cropped, with `background` filling the thin strips beside them. President 47's art is 800×1400
 * (taller) — cropping it cut off its "PRESIDENT 47" title or its "47" logo. */
export const HOME_CARD_IMAGE_FIT: Record<string, { background: string }> = {
  "president-45": { background: "linear-gradient(180deg, #5a1838 0%, #3a0b28 55%, #24061a 100%)" },
};
