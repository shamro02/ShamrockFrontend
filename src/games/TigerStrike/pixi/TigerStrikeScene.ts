import {
  Application,
  Container,
  FederatedPointerEvent,
  Graphics,
  Sprite,
  Text,
  TextStyle,
  Texture,
  Ticker,
} from "pixi.js";
import { Fish } from "./Fish";
import { Gun, type AimDirection } from "./Gun";
import { Bullet } from "./Bullet";
import { HitEffect } from "./HitEffect";
import { GunRing, LockIndicator } from "./LockIndicator";
import { WinPopup } from "./WinPopup";
import { WinSign } from "./WinSign";
import { destroyFireFrames, FireBurst, makeFireFrames } from "./FireBurst";
import { FlyingCoin } from "./FlyingCoin";
import { TigerStrikeArt, type ArtSetName } from "./art";
import { SPECIES, type SpeciesConfig } from "./species";
import { BlastTitle, ShockWave, type BlastKind } from "./blastEffects";
import { FireWhirl, WHIRL_TALL, WHIRL_TILT, whirlRadius } from "./fireWhirl";
import { CurrentRing, destroyElectricArt, LightningBolt, makeElectricArt, ringArrives, StormLight } from "./electric";
import { destroyLaserArt, Dusk, LaserBeam, LaserCharge, makeLaserArt } from "./laser";
import { destroyMissileArt, GuidedMissile, makeMissileArt, MissileImpact, TargetLock } from "./missiles";
import type { PlayClock } from "../playClock";
import { bonusCrossings, CIRCLE, CREATURES_BACK_MS } from "./formations";

// Catching a "freeze" creature (the ice crystal) stops every creature's movement for a random
// time in this range. Hitting another one while frozen extends it (never shortens it).
const FREEZE_MIN_MS = 10_000;
const FREEZE_MAX_MS = 15_000;

// A creature that's caught or swims off screen stays gone for a random time in this range, then
// a fresh one of the same species swims in from a random edge — so a catch feels real instead of
// the same creature instantly reappearing.
const RESPAWN_MIN_MS = 3000;
const RESPAWN_MAX_MS = 8000;
/** Creatures come in one by one: at least this long between two of them, so they never crowd in together. */
const ENTRY_GAP_MS = 750;
/** The ones coming in from a side keep away from the heights the last few came in at. */
const ENTRY_LANES_REMEMBERED = 3;
const ENTRY_MARGIN_Y = 140;

/** Normal play and bonus rounds take turns, with a wave washing over the screen at every change. In a
 * bonus round, on another background, a swarm and a circle of fish come first (formations.ts), then the usual
 * creatures until its time is up. It looks different, but each hit costs, catches and pays the same. */
const ROUND_MS = 10 * 60 * 1000;
/** Normal play only counts while the player is shooting: for this long after each shot. */
const PLAYING_MS = 10_000;
const PLAYED_SAVE_MS = 5_000;
const BONUS_MS = 180 * 1000;
/** The wave's and the next background's images are loaded this long before the round ends… */
const ROUND_PRELOAD_MS = 15_000;
/** …and if that fails, the round goes on for this long before the next try. */
const ROUND_RETRY_MS = 30_000;
const NORMAL_BACKGROUND = "background";
const BONUS_BACKGROUND = "bonusBackground";
/** The wave picture (scripts/build-tiger-strike-sets.py WAVE_SIZE), in canvas px. */
const WAVE_WIDTH = 2800;
const WAVE_SPEED = 1150; // px/sec, right to left
/** With its left edge here the wave hides the whole canvas: what's behind it is changed now. */
const WAVE_COVERS_X = -380;

const FREEZE_TEXT_STYLE = new TextStyle({
  fontFamily: "Arial Black, Arial, sans-serif",
  fontWeight: "900",
  fontSize: 64,
  fill: 0xe6f7ff,
  stroke: { color: 0x0b4f7a, width: 10 },
  align: "center",
});

/** A catch that pays at least this many times the bet gets the big sign with the win counting up. */
const BIG_CATCH_MULTIPLIER = 25;
/** The sign stays this far from the edges, so all of it can be read. */
const SIGN_MARGIN = { x: 230, y: 130 };

/** Blasts (startBlast): how far each reaches, and the most creatures it takes. */
const BLAST_REACH: Record<BlastKind, number> = { bomb: 620, missile: Infinity, lightning: 700, whirlwind: 760, current: 560, wheel: Infinity, laser: 130 };
const BLAST_MAX_CREATURES = 14;
/** The bomb crab: a few creatures around it, the small ones first. */
const BOMB_MAX_CREATURES = 6;
/** The jeweled crab's current: only a few creatures, and how its rings follow each other. */
const CURRENT_MAX_CREATURES = 6;
const CURRENT_RINGS = 4;
const CURRENT_RING_EVERY_MS = 230;
const CURRENT_RING_MS = 950;
/** The missiles: the marks close in for this long, then one leaves after the other, and at least this many. */
const MISSILE_AIM_MS = 380;
const MISSILE_GAP_MS = 110;
const MISSILES_LEAST = 3;
/** The fire whirl turns this long in all; at the end it bursts and throws its creatures out. */
const WHIRL_MS = 2900;
const WHIRL_FLING_MS = 300;
const LASER_MS = 1700;
/** The energy gathers for at least this long before the beam. */
const LASER_CHARGE_MS = 650;
/** How long a creature burns in the beam before it dies. */
const LASER_BURN_MS = 330;
const SHAKE_MS = 550;
/** Lightning: ms between two jumps, and how long a struck creature shakes before it dies. */
const STRIKE_GAP_MS = 150;
const STRUCK_MS = 480;
/** The wheel: ms its blast takes per px, and the most creatures it takes (the server's MAX_CLEARED). */
const SWEEP_MS_PER_PX = 0.75;
const SWEEP_MAX = 120;

/** Any one-shot effect driven by update(deltaMS) and removed once isFinished(). */
type TimedEffect = Container & { update(deltaMS: number): void; isFinished(): boolean };

/** Where caught coins fly to (the credits box, in canvas px), plus a callback as each one lands. */
export interface CoinTarget {
  getPosition(): { x: number; y: number } | null;
  onCoinLanded(): void;
}

export const CANVAS_WIDTH = 1920;
export const CANVAS_HEIGHT = 1080;

const GUN_SCALE = 0.6;
const GUN_Y_OFFSET = 30; // px the gun's mount point sits above the very bottom edge
const FIRE_COOLDOWN_MS = 220;

// Population auto-derives from a species' own payoutMultiplier instead of another number to
// hand-tune per species — small/cheap creatures should be common, big/valuable ones rare.
// Toughness is no longer decided here: the server rolls each hit's kill chance (rtp / multiplier),
// so valuable creatures naturally take many more hits on average.
function countForPayout(payoutMultiplier: number): number {
  if (payoutMultiplier <= 10) return 3;
  if (payoutMultiplier <= 40) return 2;
  return 1;
}

/** Bridges the scene to the player's balance and the server — implemented by TigerStrikeGame. */
export interface TigerStrikeWallet {
  /** Reserves one bet for a bullet about to be fired. Returns that bet, or null if the player
   * can't afford it (in which case nothing fires). */
  reserveShot(): number | null;
  /** A bullet left the screen without hitting anything — nothing is charged for it. */
  releaseShot(bet: number): void;
  /** A bullet hit a creature — the server charges the bet and decides whether it's caught.
   * Resolves null if the request failed. */
  /** `others`: asked for when the hit is sent, the species of everything else on screen (the wheel). */
  resolveHit(speciesId: string, bet: number, others?: () => string[]): Promise<{ killed: boolean; winAmount: number } | null>;
  /** Fires the free laser shot: what the server says it wins, or null if it couldn't be fired. */
  fireLaser(): Promise<{ winAmount: number; bet: number } | null>;
}

/** species.count if explicitly set, otherwise the auto-derived default — the one place both the
 * spawn loop and the frame-loading logic read from, so they can't drift out of sync. */
function resolvedCount(species: SpeciesConfig): number {
  return species.count ?? countForPayout(species.payoutMultiplier);
}

// Hit radius is derived per-species from that species' own native frame size (width+height
// averaged, so it's reasonable for both square frames and very elongated ones like the shark) times
// this fraction — no longer a single hardcoded frame size, since species now have wildly
// different source dimensions (GoldenFish's hand-drawn 500x500 frames vs. the trimmed
// high-res turtle renders below).
const HIT_RADIUS_FRACTION = 0.35;
/** A locked bullet aims at the creature's middle, and hits there even if the art has a gap at that spot. */
const LOCKED_HIT_RADIUS = 40;

function isBlast(effect: SpeciesConfig["effect"]): effect is Exclude<BlastKind, "laser"> {
  return effect !== undefined && effect !== "freeze";
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

interface LiveFish {
  fish: Fish;
  /** Part of a pattern: doesn't come back after it's caught or has left. */
  inFormation: boolean;
  speciesIndex: number;
  hitRadius: number;
  /** Where it was caught, once it has been — a second in-flight hit on the same creature can
   * also come back as a kill (each hit is paid for and rolled independently on the server), and
   * its popup still needs a position after the sprite itself is destroyed. */
  caughtAt: { x: number; y: number } | null;
}

export class TigerStrikeScene {
  private app: Application;
  private wallet: TigerStrikeWallet;
  private destroyed = false;
  private root: Container;
  private art: TigerStrikeArt;
  /** Phones: the species of each rare group that's in the game (or loading) now. */
  private visiting = new Map<string, number>();
  /** Phones: rare ones whose images are loaded, waiting for their turn to come in. */
  private loadedVisitors: number[] = [];
  private fishLayer: Container;
  private liveFish: LiveFish[] = [];
  /** Caught creatures playing their death fall — no longer hittable/lockable, just animating out. */
  private dyingFish: { fish: Fish; speciesIndex: number }[] = [];
  /** Species waiting to come back, and the scene time (ms) each one is due. */
  /** `side`: comes in from that side (the opening); otherwise from any edge. */
  private pendingRespawns: { speciesIndex: number; dueAt: number; side?: "left" | "right" }[] = [];
  private opened = false;
  private lastEntryAt = -Infinity;
  private lastEntryYs: number[] = [];
  private sceneTimeMs = 0;
  private bounds = { width: CANVAS_WIDTH, height: CANVAS_HEIGHT };

  private background: Sprite;
  private backgroundName = NORMAL_BACKGROUND;
  private bonus = false;
  /** What's still to come in at the start of a bonus round (waits while the pond is frozen). */
  private bonusPlan: { inMs: number; run: () => void }[] = [];
  private roundLeftMs: number;
  private lastShotMs = -Infinity; // in sceneTimeMs
  private playedSavedMs = 0; // in sceneTimeMs
  /** The next round's images: "ready" once they are on the graphics card. */
  private nextRound: "none" | "loading" | "ready" = "none";
  private wave: Sprite | null = null;

  private gun: Gun;
  private bulletTexture: Texture;
  private fireFrames = makeFireFrames();
  private electricArt = makeElectricArt();
  private laserArt = makeLaserArt();
  private missileArt = makeMissileArt(this.electricArt.glow);
  /** Creatures held by lightning, until they die. */
  private struck: Fish[] = [];
  private bulletsLayer: Container;
  private bullets: Bullet[] = [];
  private aimDirection: AimDirection = { x: 0, y: -1 };
  private lastFiredAt = -Infinity;
  private autoFire = false;
  private holdingFire = false;
  private autoTarget = false;
  private lockedTarget: LiveFish | null = null;
  private lockIndicator: LockIndicator;
  private gunRing: GunRing;
  /** The creature the lock indicator is on. */
  private indicated: LiveFish | null = null;

  private effectsLayer: Container;
  /** Above the creatures: a fire whirl and what it has caught, the nearer in front. */
  private whirlLayer = new Container({ sortableChildren: true });
  private effects: TimedEffect[] = [];
  private winPopups: (WinPopup | WinSign)[] = [];
  /** Things a blast still has to do, in scene time. */
  private steps: { inMs: number; run: () => void }[] = [];
  private shakeLeftMs = 0;
  private whirled: {
    entry: LiveFish;
    foot: { x: number; y: number };
    /** Where it's thrown in the end. */
    out: { x: number; y: number };
    atMs: number;
    angle: number;
    /** Turned this much further by the end, so they're all around it and not in one clump. */
    spread: number;
    far: number;
    scale: { x: number; y: number };
    /** How high it's carried, 0-1 of the whirl. */
    high: number;
    flungFrom: { x: number; y: number } | null;
  }[] = [];
  /** What each creature pays (× the bet) and whether the server knows it: set by setPays. */
  private pays = new Map<string, number>();
  /** The part of it that a creature caught by the wheel adds. */
  private clearedShare = 1;
  private laserArmed = false;
  private onLaserFired: (() => void) | null = null;
  /** The gun stays where it is while the beam is on. */
  private laserLeftMs = 0;
  private coins: FlyingCoin[] = [];
  private coinTarget: CoinTarget | null = null;

  private freezeRemainingMs = 0;
  private frostOverlay: Graphics;
  private freezeText: Text;
  /** Bullets fired while locked on, and the creature each one is homing in on. */
  private bulletTargets = new Map<Bullet, LiveFish>();

  private onTick = (ticker: Ticker) => {
    this.gun.update(ticker.deltaMS);

    this.updateBlasts(ticker.deltaMS);
    if (this.autoTarget && this.laserLeftMs <= 0) this.updateAutoTarget();
    // Auto-target also fires on its own — locking onto a creature is pointless if nothing then
    // shoots at it — independent of whether the separate auto-fire toggle is on.
    if (this.autoFire || this.autoTarget) this.fire();

    if (this.freezeRemainingMs > 0) this.updateFreeze(ticker.deltaMS);

    this.lockIndicator.update(ticker.deltaMS);
    const shown = this.autoTarget ? this.lockedTarget : null;
    if (shown && shown !== this.indicated) this.lockIndicator.startZoom();
    this.indicated = shown;
    this.gunRing.visible = this.autoTarget || this.laserArmed;
    this.gunRing.aim(this.aimDirection);
    if (this.lockedTarget && shown) {
      this.lockIndicator.visible = true;
      this.lockIndicator.x = this.lockedTarget.fish.x;
      this.lockIndicator.y = this.lockedTarget.fish.y;
    } else {
      this.lockIndicator.visible = false;
    }

    this.sceneTimeMs += ticker.deltaMS;
    if (this.opened) this.updateRound(ticker.deltaMS);

    for (let i = this.liveFish.length - 1; i >= 0; i--) {
      const entry = this.liveFish[i];
      entry.fish.update(ticker.deltaMS);
      if (entry.fish.hasExited()) {
        this.liveFish.splice(i, 1);
        this.removeUncaught(entry);
        if (!entry.inFormation) this.scheduleRespawn(entry.speciesIndex);
      }
    }

    // while the patterns cross, everything else waits
    const patternsOnly = this.bonusPlan.length > 0;
    if (!patternsOnly) this.letNextIn();
    if (this.art.oneVisitorAtATime && !patternsOnly) this.letVisitorsIn();

    for (let i = this.dyingFish.length - 1; i >= 0; i--) {
      const { fish, speciesIndex } = this.dyingFish[i];
      fish.update(ticker.deltaMS);
      if (fish.isDeathFinished()) {
        fish.removeFromParent();
        fish.destroy();
        this.dyingFish.splice(i, 1);
        this.visitorGone(speciesIndex);
      }
    }

    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const bullet = this.bullets[i];

      // A locked bullet homes in on its creature and ignores everything else in the way. If that
      // creature was already caught, it just carries on straight and can hit anything.
      let target = this.bulletTargets.get(bullet) ?? null;
      // Also stop homing once the creature swims off screen — steering at it would pin the bullet
      // against the edge it keeps bouncing off; it just keeps ricocheting normally instead.
      if (target && (!this.liveFish.includes(target) || !target.fish.isOnScreen())) {
        this.bulletTargets.delete(bullet);
        target = null;
      }
      if (target) bullet.steerToward(target.fish.x, target.fish.y);

      bullet.update(ticker.deltaMS, this.bounds);

      const hit = this.findHit(bullet, target, ticker.deltaMS);

      if (hit) {
        this.registerHit(hit.entry, bullet.bet, hit.x, hit.y);
        this.removeBullet(i);
        continue;
      }

      if (bullet.isExpired()) {
        this.wallet.releaseShot(bullet.bet);
        this.removeBullet(i);
      }
    }

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const effect = this.effects[i];
      effect.update(ticker.deltaMS);
      if (effect.isFinished()) {
        effect.removeFromParent();
        effect.destroy();
        this.effects.splice(i, 1);
      }
    }

    for (let i = this.winPopups.length - 1; i >= 0; i--) {
      const popup = this.winPopups[i];
      popup.update(ticker.deltaMS);
      if (popup.isFinished()) {
        this.effectsLayer.removeChild(popup);
        popup.destroy();
        this.winPopups.splice(i, 1);
      }
    }

    for (let i = this.coins.length - 1; i >= 0; i--) {
      const coin = this.coins[i];
      coin.update(ticker.deltaMS);
      if (coin.isFinished()) {
        this.coinTarget?.onCoinLanded();
        this.effectsLayer.removeChild(coin);
        coin.destroy();
        this.coins.splice(i, 1);
      }
    }
  };

  private onPointerMove = (e: FederatedPointerEvent) => {
    if (this.laserLeftMs > 0) return;
    this.aimDirection = this.gun.aimAt(e.global.x, e.global.y);
  };

  private onPointerDown = (e: FederatedPointerEvent) => {
    if (this.laserLeftMs > 0) return;
    this.aimDirection = this.gun.aimAt(e.global.x, e.global.y);
    if (this.laserArmed) {
      this.shootLaser();
      return;
    }

    // Clicking directly on a creature while auto-target is on locks onto that one specifically,
    // overriding whatever it would've auto-picked (nearest to the gun) — see updateAutoTarget.
    if (this.autoTarget) {
      const { x, y } = e.global;
      const clicked =
        this.fishAt(x, y) ?? this.liveFish.find(({ fish, hitRadius }) => Math.hypot(fish.x - x, fish.y - y) < hitRadius);
      if (clicked) this.lockedTarget = clicked;
    }

    this.fire();
  };

  private constructor(
    app: Application,
    wallet: TigerStrikeWallet,
    art: TigerStrikeArt,
    private readonly playClock: PlayClock
  ) {
    this.roundLeftMs = Math.max(0, ROUND_MS - playClock.load());
    this.app = app;
    this.wallet = wallet;
    this.root = new Container();
    app.stage.addChild(this.root);
    this.art = art;
    this.bulletTexture = art.get("bullet").frames[0];

    const bg = new Sprite(art.get("background").frames[0]);
    bg.width = CANVAS_WIDTH;
    bg.height = CANVAS_HEIGHT;
    this.background = bg;
    this.root.addChild(bg);

    this.fishLayer = new Container();
    this.root.addChild(this.fishLayer, this.whirlLayer);

    // Frosty wash over the pond while a freeze is active — above the creatures, below bullets,
    // effects and the gun so those still read clearly.
    this.frostOverlay = new Graphics()
      .rect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
      .fill({ color: 0x9fdcff, alpha: 0.18 })
      .rect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
      .stroke({ color: 0xe6f7ff, width: 60, alpha: 0.35 });
    this.frostOverlay.visible = false;
    this.root.addChild(this.frostOverlay);

    this.lockIndicator = new LockIndicator();
    this.root.addChild(this.lockIndicator);

    // The pond starts empty: normal creatures swim in once the game is shown (letFishIn), rare
    // visitors (absentMs set) make their first entrance after one of their own waits.
    SPECIES.forEach((species, speciesIndex) => {
      if (!species.absentMs) return;
      for (let i = 0; i < resolvedCount(species); i++) this.scheduleRespawn(speciesIndex);
    });

    this.bulletsLayer = new Container();
    this.root.addChild(this.bulletsLayer);

    this.effectsLayer = new Container();
    this.root.addChild(this.effectsLayer);

    this.freezeText = new Text({ text: "", style: FREEZE_TEXT_STYLE });
    this.freezeText.anchor.set(0.5, 0);
    this.freezeText.x = CANVAS_WIDTH / 2;
    this.freezeText.y = 40;
    this.freezeText.visible = false;
    this.root.addChild(this.freezeText);

    this.gun = new Gun(art.get("gunBase"), art.get("gunHead").frames, GUN_SCALE);
    this.gun.x = CANVAS_WIDTH / 2.8;
    this.gun.y = CANVAS_HEIGHT - GUN_Y_OFFSET;
    this.gun.aimAt(this.gun.x, 0);
    this.gunRing = new GunRing();
    this.gunRing.x = this.gun.x;
    this.gunRing.y = this.gun.y - 40;
    this.root.addChild(this.gunRing, this.gun);

    app.stage.eventMode = "static";
    app.stage.hitArea = app.screen;
    app.stage.on("pointermove", this.onPointerMove);
    app.stage.on("pointerdown", this.onPointerDown);

    app.ticker.add(this.onTick);
  }

  static async create(app: Application, wallet: TigerStrikeWallet, set: ArtSetName, playClock: PlayClock): Promise<TigerStrikeScene> {
    const art = await TigerStrikeArt.open(app, set);
    try {
      // species with a count of 0 are never spawned; on phones the rare groups load as they visit
      const species = SPECIES.filter((s) => resolvedCount(s) > 0 && !(art.oneVisitorAtATime && s.rareGroup));
      await art.loadAll(["background", "bullet", "gunBase", "gunHead", "fireWhirl", ...species.map((s) => s.art ?? s.folder)]);
      return new TigerStrikeScene(app, wallet, art, playClock);
    } catch (err) {
      art.destroy();
      throw err;
    }
  }

  /** Counts the round down (normal play: only while the player is shooting); when it's over, runs the wave that brings the next one. */
  private updateRound(deltaMS: number): void {
    if (this.freezeRemainingMs <= 0) {
      for (const step of this.bonusPlan) step.inMs -= deltaMS;
      while (this.bonusPlan.length > 0 && this.bonusPlan[0].inMs <= 0) this.bonusPlan.shift()!.run();
    }
    if (this.wave) {
      const before = this.wave.x;
      this.wave.x -= (WAVE_SPEED * deltaMS) / 1000;
      if (before > WAVE_COVERS_X && this.wave.x <= WAVE_COVERS_X) this.startNextRound();
      if (this.wave.x <= -WAVE_WIDTH) {
        this.wave.destroy();
        this.wave = null;
        this.art.unload("wave");
      }
      return;
    }

    if (this.bonus) {
      this.roundLeftMs -= deltaMS;
    } else if (this.sceneTimeMs - this.lastShotMs < PLAYING_MS) {
      this.roundLeftMs -= deltaMS;
      if (this.sceneTimeMs - this.playedSavedMs >= PLAYED_SAVE_MS) this.savePlayed();
    }
    if (this.roundLeftMs <= ROUND_PRELOAD_MS && this.nextRound === "none") this.loadNextRound();
    // a freeze the player won isn't cut short
    if (this.roundLeftMs > 0 || this.nextRound !== "ready" || this.freezeRemainingMs > 0) return;

    this.wave = new Sprite(this.art.get("wave").frames[0]);
    this.wave.width = WAVE_WIDTH;
    this.wave.height = CANVAS_HEIGHT;
    this.wave.x = CANVAS_WIDTH;
    this.root.addChild(this.wave);
  }

  /** The creature that has been due longest comes in, once the one before it has had its time. */
  private letNextIn(): void {
    if (this.sceneTimeMs - this.lastEntryAt < ENTRY_GAP_MS) return;
    const visitor = this.loadedVisitors.shift();
    if (visitor !== undefined) return this.spawnFish(visitor);
    let next: (typeof this.pendingRespawns)[number] | null = null;
    for (const p of this.pendingRespawns) {
      if (p.dueAt > this.sceneTimeMs || this.takesTurns(p.speciesIndex)) continue;
      if (this.bonus && SPECIES[p.speciesIndex].skipsBonus) continue;
      if (isBlast(SPECIES[p.speciesIndex].effect) && !this.pays.has(SPECIES[p.speciesIndex].folder)) continue;
      if (!next || p.dueAt < next.dueAt) next = p;
    }
    if (!next) return;
    this.pendingRespawns.splice(this.pendingRespawns.indexOf(next), 1);
    this.spawnFish(next.speciesIndex, next.side);
  }

  /** A height to come in at, away from the last few creatures': the freest of some random ones. */
  private freeEntryY(): number {
    let best = 0;
    let bestRoom = -1;
    for (let i = 0; i < 8; i++) {
      const y = randRange(ENTRY_MARGIN_Y, CANVAS_HEIGHT - ENTRY_MARGIN_Y);
      const room = Math.min(...this.lastEntryYs.map((other) => Math.abs(other - y)), CANVAS_HEIGHT);
      if (room > bestRoom) [best, bestRoom] = [y, room];
    }
    this.lastEntryYs = [best, ...this.lastEntryYs].slice(0, ENTRY_LANES_REMEMBERED);
    return best;
  }

  private savePlayed(): void {
    this.playedSavedMs = this.sceneTimeMs;
    this.playClock.save(this.bonus ? 0 : ROUND_MS - Math.max(0, this.roundLeftMs));
  }

  private nextBackground(): string {
    return this.bonus ? NORMAL_BACKGROUND : BONUS_BACKGROUND;
  }

  private loadNextRound(): void {
    this.nextRound = "loading";
    this.art
      .loadAll(["wave", this.nextBackground()])
      .then(() => {
        this.nextRound = "ready";
      })
      .catch((err) => {
        if (this.destroyed) return;
        console.error("[TigerStrike] couldn't load the next round (tries again later)", err);
        this.nextRound = "none";
        this.roundLeftMs = ROUND_PRELOAD_MS + ROUND_RETRY_MS;
      });
  }

  /** Behind the wave: the old creatures are gone, the background is another one, and a bonus round — or,
   * after one, normal play — begins. */
  private startNextRound(): void {
    const old = this.backgroundName;
    this.backgroundName = this.nextBackground();
    this.background.texture = this.art.get(this.backgroundName).frames[0];
    this.background.width = CANVAS_WIDTH;
    this.background.height = CANVAS_HEIGHT;
    this.art.unload(old);
    this.bonus = !this.bonus;
    this.roundLeftMs = this.bonus ? BONUS_MS : ROUND_MS;
    this.savePlayed();
    this.nextRound = "none";

    // shots still flying hit nothing any more: their bets are given back
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      this.wallet.releaseShot(this.bullets[i].bet);
      this.removeBullet(i);
    }
    this.lockedTarget = null;
    if (this.freezeRemainingMs > 0) this.updateFreeze(this.freezeRemainingMs);

    for (const entry of this.liveFish.splice(0)) {
      this.removeUncaught(entry);
      // rare visitors keep their own waits; the others all come in again below
      if (SPECIES[entry.speciesIndex].absentMs) this.scheduleRespawn(entry.speciesIndex);
    }
    this.pendingRespawns = this.pendingRespawns.filter((p) => SPECIES[p.speciesIndex].absentMs);
    this.bonusPlan = [];
    if (this.bonus) {
      for (const { atMs, folder, lane, speed, scale } of bonusCrossings()) {
        this.bonusPlan.push({ inMs: atMs, run: () => this.addPatternFish(folder, (fish) => fish.crossRightToLeft(lane, speed), scale) });
      }
      this.bonusPlan.push({ inMs: CIRCLE.atMs, run: () => this.spawnCircle() });
      this.bonusPlan.push({ inMs: CREATURES_BACK_MS, run: () => this.sendInCreatures() });
    } else {
      // whoever sat out the bonus round starts a new wait, instead of all being due at once now
      for (const { speciesIndex } of this.pendingRespawns.filter((p) => SPECIES[p.speciesIndex].skipsBonus)) {
        this.pendingRespawns = this.pendingRespawns.filter((p) => p.speciesIndex !== speciesIndex);
        this.scheduleRespawn(speciesIndex);
      }
      this.sendInCreatures(); // the same as when the game opens
    }
  }

  private addPatternFish(folder: string, enter: (fish: Fish) => void, scale = 1): void {
    this.addFish(SPECIES.findIndex((s) => s.folder === folder), true, enter, scale);
  }

  private spawnCircle(): void {
    const { folder, count, x, y, startRadius, speed } = CIRCLE;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const from = [x + Math.cos(angle) * startRadius, y + Math.sin(angle) * startRadius] as const;
      this.addPatternFish(folder, (fish) => fish.swimOutFrom(...from, angle, speed));
    }
  }

  /** Takes a creature that wasn't caught out of the game. */
  private removeUncaught(entry: LiveFish): void {
    this.fishLayer.removeChild(entry.fish);
    // a shot at it may still be waiting for the server: a win then shows where it was, or at the edge
    // where it left
    entry.caughtAt = {
      x: Math.min(this.bounds.width, Math.max(0, entry.fish.x)),
      y: Math.min(this.bounds.height, Math.max(0, entry.fish.y)),
    };
    entry.fish.destroy();
    this.visitorGone(entry.speciesIndex);
  }

  /** On phones, tigers (and crabs) take turns: see letVisitorsIn. */
  private takesTurns(speciesIndex: number): boolean {
    return this.art.oneVisitorAtATime && !!SPECIES[speciesIndex].rareGroup;
  }

  /** Phones: when a group has nobody in the game, the one of it that has been due longest is loaded and
   * swims in. The others keep waiting, so only one tiger and one crab are ever in memory. */
  private letVisitorsIn(): void {
    const next = new Map<string, { speciesIndex: number; dueAt: number }>();
    for (const p of this.pendingRespawns) {
      const group = SPECIES[p.speciesIndex].rareGroup;
      if (!group || p.dueAt > this.sceneTimeMs || this.visiting.has(group)) continue;
      const first = next.get(group);
      if (!first || p.dueAt < first.dueAt) next.set(group, p);
    }
    for (const [group, p] of next) {
      this.pendingRespawns.splice(this.pendingRespawns.indexOf(p), 1);
      this.visiting.set(group, p.speciesIndex);
      this.art
        .load(SPECIES[p.speciesIndex].folder)
        .then(() => {
          if (!this.destroyed) this.loadedVisitors.push(p.speciesIndex);
        })
        .catch((err) => {
          if (this.destroyed) return;
          console.error("[TigerStrike] couldn't load a visitor (it comes back later)", err);
          this.visiting.delete(group);
          this.scheduleRespawn(p.speciesIndex);
        });
    }
  }

  /** A creature has left for good (its sprite is gone): on phones a rare one's images are freed. */
  private visitorGone(speciesIndex: number): void {
    const { rareGroup, folder } = SPECIES[speciesIndex];
    if (!rareGroup || !this.takesTurns(speciesIndex)) return;
    this.art.unload(folder);
    this.visiting.delete(rareGroup);
  }

  private fire(): void {
    if (this.holdingFire || this.wave || this.laserLeftMs > 0) return;
    const now = performance.now();
    if (now - this.lastFiredAt < FIRE_COOLDOWN_MS) return;

    const bet = this.wallet.reserveShot();
    if (bet === null) return;
    this.lastFiredAt = now;
    this.lastShotMs = this.sceneTimeMs;

    const muzzle = this.gun.getMuzzlePosition(this.aimDirection);
    const bullet = new Bullet(this.bulletTexture, muzzle.x, muzzle.y, this.aimDirection, bet);
    this.bulletsLayer.addChild(bullet);
    this.bullets.push(bullet);
    if (this.autoTarget && this.lockedTarget) this.bulletTargets.set(bullet, this.lockedTarget);
  }

  /** Stops every creature's movement (their own animation keeps playing) for FREEZE_MIN_MS to
   * FREEZE_MAX_MS. Purely visual help for the player — it doesn't touch payouts or RTP. */
  private startFreeze(): void {
    const duration = FREEZE_MIN_MS + Math.random() * (FREEZE_MAX_MS - FREEZE_MIN_MS);
    this.freezeRemainingMs = Math.max(this.freezeRemainingMs, duration);
    for (const entry of this.liveFish) entry.fish.setFrozen(true);
    this.frostOverlay.visible = true;
    this.freezeText.visible = true;
  }

  private updateFreeze(deltaMS: number): void {
    this.freezeRemainingMs -= deltaMS;
    if (this.freezeRemainingMs <= 0) {
      this.freezeRemainingMs = 0;
      for (const entry of this.liveFish) entry.fish.setFrozen(false);
      this.frostOverlay.visible = false;
      this.freezeText.visible = false;
      return;
    }
    this.freezeText.text = `FROZEN ${Math.ceil(this.freezeRemainingMs / 1000)}`;
    // Gentle shimmer so the frost reads as "alive" rather than a flat color wash.
    this.frostOverlay.alpha = 0.85 + Math.sin(performance.now() / 300) * 0.15;
  }

  /** Where catch coins should fly to — set by the React layer, which knows where the credits box is. */
  setCoinTarget(target: CoinTarget | null): void {
    this.coinTarget = target;
  }

  /** Re-aims the gun at the currently locked target every tick, while autoTarget is on. Defaults
   * to whichever live fish is closest to the gun, auto-picked fresh each time there isn't
   * already a locked target (e.g. right after the previous one was caught) — but a fish the
   * player clicked on (see onPointerDown) stays locked instead of getting overridden by
   * "nearest," until it dies or they click a different one. */
  private updateAutoTarget(): void {
    // Let go once the creature is caught or has swum off screen — bullets can't reach it there.
    if (
      this.lockedTarget &&
      (!this.liveFish.includes(this.lockedTarget) || !this.lockedTarget.fish.isOnScreen())
    ) {
      this.lockedTarget = null;
    }

    if (!this.lockedTarget) {
      let nearest: LiveFish | null = null;
      let nearestDist = Infinity;
      for (const entry of this.liveFish) {
        if (!entry.fish.isOnScreen()) continue;
        const dist = Math.hypot(entry.fish.x - this.gun.x, entry.fish.y - this.gun.y);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearest = entry;
        }
      }
      this.lockedTarget = nearest;
    }

    if (this.lockedTarget) {
      this.aimDirection = this.gun.aimAt(this.lockedTarget.fish.x, this.lockedTarget.fish.y);
    }
  }

  /** Toggled from the on-screen "auto fire" button — while on, the gun fires continuously
   * (still respecting FIRE_COOLDOWN_MS) at whatever it's currently aimed at, no clicking needed. */
  setAutoFire(enabled: boolean): void {
    this.autoFire = enabled;
  }

  /** While on, nothing is fired, auto fire and auto target included (the info page is open). */
  setHoldFire(hold: boolean): void {
    this.holdingFire = hold;
  }

  /** Toggled from the on-screen "auto target" button — while on, the gun ignores the pointer and
   * continuously tracks a locked-on live fish instead (see updateAutoTarget). */
  setAutoTarget(enabled: boolean): void {
    this.autoTarget = enabled;
  }

  /** Rare visitors wait their own (longer) absentMs range; everything else the short default. */
  private scheduleRespawn(speciesIndex: number): void {
    const [min, max] = SPECIES[speciesIndex].absentMs ?? [RESPAWN_MIN_MS, RESPAWN_MAX_MS];
    this.pendingRespawns.push({ speciesIndex, dueAt: this.sceneTimeMs + randRange(min, max) });
  }

  /** Called when the loading screen has gone: the fish swim in from the left and right, in a random
   * order, half of them from each side. */
  letFishIn(): void {
    if (this.opened) return;
    this.opened = true;
    this.sendInCreatures();
  }

  /** Every normal creature, in a random order, one by one. */
  private sendInCreatures(): void {
    const arriving = SPECIES.flatMap((species, speciesIndex) =>
      species.absentMs ? [] : Array.from({ length: resolvedCount(species) }, () => ({ speciesIndex, order: Math.random() }))
    ).sort((a, b) => a.order - b.order);
    arriving.forEach(({ speciesIndex }, i) => {
      const dueAt = this.sceneTimeMs + i * ENTRY_GAP_MS;
      this.pendingRespawns.push({ speciesIndex, dueAt, side: i % 2 === 0 ? "left" : "right" });
    });
  }

  /** Swims in from `side`, or from just outside a random edge. */
  private spawnFish(speciesIndex: number, side?: "left" | "right"): void {
    this.lastEntryAt = this.sceneTimeMs;
    this.addFish(speciesIndex, false, (fish) => {
      if (side) fish.enterFromSide(side, this.freeEntryY());
      else fish.enterFromRandomEdge();
    });
  }

  private addFish(speciesIndex: number, inFormation: boolean, enter: (fish: Fish) => void, scale = 1): void {
    const species = SPECIES[speciesIndex];
    const { frames, speed, glow, solidAt } = this.art.get(species.art ?? species.folder);
    const fish = new Fish(frames, this.bounds, {
      scale: species.size * scale,
      speed: randRange(species.speedMin, species.speedMax),
      fps: randRange(species.fpsMin, species.fpsMax) * speed,
      facesRight: species.facesRight,
      loop: species.loop,
      artAngleDeg: species.artAngleDeg,
      preventUpsideDown: species.preventUpsideDown,
      xAxisOnly: species.xAxisOnly,
      glowColor: species.glowColor,
      glowFrames: glow,
      solidAt,
      exitProbability: species.exitChance,
    });
    if (species.electric) fish.electrify(this.electricArt, 1.5);
    enter(fish);
    if (this.freezeRemainingMs > 0) fish.setFrozen(true);
    this.fishLayer.addChild(fish);

    const nativeSize = (frames[0].width + frames[0].height) / 2;
    this.liveFish.push({
      fish,
      inFormation,
      speciesIndex,
      hitRadius: (nativeSize / 2) * species.size * scale * (species.hitRadiusFraction ?? HIT_RADIUS_FRACTION),
      caughtAt: null,
    });
  }

  private isAt({ fish, speciesIndex, hitRadius }: LiveFish, x: number, y: number): boolean {
    return fish.covers(x, y) || (!!SPECIES[speciesIndex].hollow && Math.hypot(fish.x - x, fish.y - y) < hitRadius);
  }

  /** The creature drawn at this spot — the front one where they overlap. */
  private fishAt(x: number, y: number): LiveFish | undefined {
    for (let i = this.liveFish.length - 1; i >= 0; i--) {
      if (this.isAt(this.liveFish[i], x, y)) return this.liveFish[i];
    }
    return undefined;
  }

  /** The first creature the bullet's nose touched on the way it just flew, and where. A bullet locked onto
   * `target` only touches that one. */
  private findHit(bullet: Bullet, target: LiveFish | null, deltaMS: number): { entry: LiveFish; x: number; y: number } | null {
    for (const { x, y } of bullet.touched(deltaMS)) {
      if (x < 0 || y < 0 || x > CANVAS_WIDTH || y > CANVAS_HEIGHT) continue;
      if (!target) {
        const entry = this.fishAt(x, y);
        if (entry) return { entry, x, y };
      } else if (this.isAt(target, x, y) || Math.hypot(target.fish.x - x, target.fish.y - y) < LOCKED_HIT_RADIUS) {
        return { entry: target, x, y };
      }
    }
    return null;
  }

  /** A bullet touched this fish — flash it red and burst fire where the bullet struck right away,
   * so the shot visibly registers, then let the server decide (and charge for) the outcome. Only
   * a server-confirmed kill catches the fish. */
  private registerHit(entry: LiveFish, bet: number, impactX: number, impactY: number): void {
    entry.fish.flashHit();
    const burst = new FireBurst(this.fireFrames, impactX, impactY);
    this.effectsLayer.addChild(burst);
    this.effects.push(burst);

    const { folder: speciesId, effect } = SPECIES[entry.speciesIndex];
    // the wheel takes everything along that is on screen when the hit is sent: the server adds up its prizes
    let along: LiveFish[] = [];
    const others = () => {
      along = this.liveFish.filter((e) => e !== entry && this.isInView(e)).slice(0, SWEEP_MAX);
      return along.map((e) => SPECIES[e.speciesIndex].folder);
    };
    this.wallet
      .resolveHit(speciesId, bet, effect === "wheel" ? others : undefined)
      .then((result) => {
        if (this.destroyed || !result?.killed) return;
        if (effect === "wheel") {
          this.sweep(entry, along, result.winAmount, bet);
          return;
        }
        this.catchFish(entry, result.winAmount, bet);
      })
      .catch((err) => console.error("[TigerStrike] failed to show catch", err));
  }

  /** A server-confirmed kill — remove the fish, spawn a splash + win-amount popup where it was, and
   * put a fresh one of the same species back in play, so each species' on-screen count stays
   * constant over time instead of slowly draining as fish get caught. If an earlier hit already
   * caught this same fish, the win is still real (already credited), so only the popup shows. */
  private catchFish(entry: LiveFish, winAmount: number, bet: number): void {
    const species = SPECIES[entry.speciesIndex];

    const goesOff = !entry.caughtAt && isBlast(species.effect) ? species.effect : null;

    if (!entry.caughtAt) {
      entry.caughtAt = { x: entry.fish.x, y: entry.fish.y };
      const index = this.liveFish.indexOf(entry);
      if (index !== -1) this.liveFish.splice(index, 1);
      entry.fish.die();
      this.dyingFish.push({ fish: entry.fish, speciesIndex: entry.speciesIndex });

      const effect = new HitEffect(entry.caughtAt.x, entry.caughtAt.y, 0.6 + species.size * 0.5);
      this.effectsLayer.addChild(effect);
      this.effects.push(effect);

      if (species.effect === "freeze") this.startFreeze();
      if (!entry.inFormation) this.scheduleRespawn(entry.speciesIndex);
    }

    const { x, y } = entry.caughtAt;
    if (goesOff) {
      this.startBlast(goesOff, { x, y }, winAmount, bet);
      return;
    }
    this.showWin(x, y, winAmount, bet);
  }

  /** Whether a good part of it can be seen, also when its middle is just past the edge. */
  private isInView({ fish, hitRadius }: LiveFish): boolean {
    const over = hitRadius * 2; // about 2/3 of the way from its middle to its end
    return fish.x > -over && fish.x < CANVAS_WIDTH + over && fish.y > -over && fish.y < CANVAS_HEIGHT + over;
  }

  /** The wheel was caught: it blows up and the blast runs over the whole pond, catching all of `along`. The
   * wheel's own prize and their shares (clearedShare) are `total`. */
  private sweep(wheel: LiveFish, along: LiveFish[], total: number, bet: number): void {
    const from = wheel.caughtAt ?? { x: wheel.fish.x, y: wheel.fish.y };
    if (!wheel.caughtAt) {
      this.takeOut(wheel);
      this.finishTaken(wheel, bet);
    }
    this.shakeLeftMs = SHAKE_MS * 1.6;
    this.addEffect(new FireBurst(this.fireFrames, from.x, from.y, 5.2, 1100));
    this.addEffect(new ShockWave(from.x, from.y, CANVAS_WIDTH * 1.1, 0xffd23f, 1700));
    this.after(140, () => this.addEffect(new ShockWave(from.x, from.y, CANVAS_WIDTH * 1.1, 0xff8a1f, 1700)));

    let doneMs = 700;
    for (const entry of along) {
      if (entry.caughtAt) continue; // gone since: its prize is in the total
      this.takeOut(entry);
      this.struck.push(entry.fish); // shakes until the blast gets there
      const atMs = 120 + Math.hypot(entry.fish.x - from.x, entry.fish.y - from.y) * SWEEP_MS_PER_PX;
      doneMs = Math.max(doneMs, atMs);
      this.after(atMs, () => {
        // of one at the edge, the amount still shows
        const x = Math.min(CANVAS_WIDTH - 70, Math.max(70, entry.fish.x));
        const y = Math.min(CANVAS_HEIGHT - 60, Math.max(60, entry.fish.y));
        this.addEffect(new FireBurst(this.fireFrames, x, y, 1.2));
        this.finishTaken(entry, bet, x, y, this.clearedShare);
        this.sprayCoins(x, y, 0, 3);
      });
    }

    const x = Math.min(CANVAS_WIDTH - 480, Math.max(480, from.x));
    this.addEffect(new BlastTitle("wheel", x, Math.min(CANVAS_HEIGHT - 260, Math.max(130, from.y - 170))));
    this.after(doneMs + 250, () => this.showWin(from.x, from.y, total, bet, true));
  }

  /** Out of the game from now on: can't be hit or locked. finishTaken ends it. */
  private takeOut(entry: LiveFish): void {
    this.liveFish.splice(this.liveFish.indexOf(entry), 1);
    entry.caughtAt = { x: entry.fish.x, y: entry.fish.y };
    if (!entry.inFormation) this.scheduleRespawn(entry.speciesIndex);
  }

  /** The amount where something was caught, and its coins. `big`: always the big sign. */
  private showWin(x: number, y: number, winAmount: number, bet: number, big = false): void {
    const multiplier = winAmount / bet;
    let popup: WinPopup | WinSign;
    if (big || multiplier >= BIG_CATCH_MULTIPLIER) {
      const signX = Math.min(CANVAS_WIDTH - SIGN_MARGIN.x, Math.max(SIGN_MARGIN.x, x));
      const signY = Math.min(CANVAS_HEIGHT - SIGN_MARGIN.y, Math.max(SIGN_MARGIN.y, y));
      popup = new WinSign(signX, signY, winAmount, multiplier, () => this.sprayCoins(signX, signY, multiplier));
    } else {
      popup = new WinPopup(x, y, winAmount);
      this.sprayCoins(x, y, multiplier);
    }
    this.effectsLayer.addChild(popup);
    this.winPopups.push(popup);
  }

  /** What each creature pays, from the server. The ones that go off only come once this is known. */
  setPays(species: { id: string; multiplier: number }[], clearedShare = 1): void {
    this.clearedShare = clearedShare;
    this.pays = new Map(species.map((s) => [s.id, s.multiplier]));
  }

  /** The next tap on the pond fires the laser there; `onFired` runs when it does. */
  armLaser(armed: boolean, onFired: () => void): void {
    this.laserArmed = armed;
    this.onLaserFired = onFired;
  }

  private shootLaser(): void {
    if (this.holdingFire || this.wave) return;
    this.laserArmed = false;
    this.laserLeftMs = Infinity; // until the server has answered
    this.onLaserFired?.();
    const muzzle = this.gun.getMuzzlePosition(this.aimDirection);
    const dusk = new Dusk(CANVAS_WIDTH, CANVAS_HEIGHT);
    const charge = new LaserCharge(this.electricArt, muzzle, LASER_CHARGE_MS);
    this.addEffect(dusk);
    this.addEffect(charge);
    const startedAt = this.sceneTimeMs;
    this.wallet
      .fireLaser()
      .then((shot) => {
        if (this.destroyed) return;
        if (!shot) {
          this.laserLeftMs = 0;
          charge.release();
          dusk.lift();
          return;
        }
        this.after(Math.max(0, LASER_CHARGE_MS - (this.sceneTimeMs - startedAt)), () => {
          this.laserLeftMs = LASER_MS;
          charge.release();
          this.after(LASER_MS - 250, () => dusk.lift());
          this.startBlast("laser", muzzle, shot.winAmount, shot.bet);
        });
      })
      .catch((err) => {
        this.laserLeftMs = 0;
        charge.release();
        dusk.lift();
        console.error("[TigerStrike] failed to fire the laser", err);
      });
  }

  private after(inMs: number, run: () => void): void {
    this.steps.push({ inMs, run });
  }

  private addEffect(effect: TimedEffect, layer = this.effectsLayer): void {
    layer.addChild(effect);
    this.effects.push(effect);
  }

  private updateBlasts(deltaMS: number): void {
    this.laserLeftMs = Math.max(0, this.laserLeftMs - deltaMS);
    if (this.steps.length > 0) {
      for (const step of this.steps) step.inMs -= deltaMS;
      const due = this.steps.filter((s) => s.inMs <= 0);
      this.steps = this.steps.filter((s) => s.inMs > 0);
      for (const step of due) step.run();
    }
    this.updateWhirled(deltaMS);
    for (const fish of this.struck) fish.convulse(deltaMS);
    if (this.shakeLeftMs > 0) {
      this.shakeLeftMs = Math.max(0, this.shakeLeftMs - deltaMS);
      const far = 16 * (this.shakeLeftMs / SHAKE_MS);
      const grow = (2 * far) / CANVAS_HEIGHT; // a little bigger while it shakes, so no edge shows
      this.root.scale.set(1 + grow);
      this.root.position.set((Math.random() * 2 - 1) * far - (CANVAS_WIDTH * grow) / 2, (Math.random() * 2 - 1) * far - (CANVAS_HEIGHT * grow) / 2);
    }
  }

  /**
   * A special creature was caught, or the laser fired. The server has already decided and paid the prize
   * (`total`); this shows it: creatures nearby are caught as long as their own pays fit in it, and the
   * sign at the end counts up the whole prize (what the creatures don't add up to is the blast's own).
   */
  private startBlast(kind: BlastKind, from: { x: number; y: number }, total: number, bet: number): void {
    const caught = this.takeCreatures(kind, from, total, bet);
    let doneMs = 500;
    const burst = (x: number, y: number, scale = 1, lifeMs?: number) => this.addEffect(new FireBurst(this.fireFrames, x, y, scale, lifeMs));
    const finishOff = (entry: LiveFish, atMs: number, x?: number, y?: number) => {
      doneMs = Math.max(doneMs, atMs);
      this.after(atMs, () => this.finishTaken(entry, bet, x, y));
    };

    if (kind === "bomb") {
      this.shakeLeftMs = SHAKE_MS;
      burst(from.x, from.y, 4.6, 950);
      this.addEffect(new ShockWave(from.x, from.y, BLAST_REACH.bomb, 0xffa030));
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2 + Math.random();
        const far = 160 + Math.random() * 190;
        this.after(120 + i * 60, () => burst(from.x + Math.cos(angle) * far, from.y + Math.sin(angle) * far, 1.5));
      }
      for (const entry of caught) {
        const atMs = 100 + Math.hypot(entry.fish.x - from.x, entry.fish.y - from.y) * 0.5;
        this.after(atMs, () => burst(entry.fish.x, entry.fish.y, 1.3));
        finishOff(entry, atMs);
      }
    } else if (kind === "missile") {
      this.shakeLeftMs = SHAKE_MS * 0.7;
      burst(from.x, from.y, 2.6, 800);
      this.addEffect(new MissileImpact(this.missileArt, from, 1.5));
      const dusk = new Dusk(CANVAS_WIDTH, CANVAS_HEIGHT, 0.42);
      this.addEffect(dusk);
      const { frames } = this.art.get("missile");
      const strikes: { to: { x: number; y: number }; entry?: LiveFish }[] = caught.map((entry) => ({ entry, to: { x: entry.fish.x, y: entry.fish.y } }));
      // a small prize takes few creatures along, or none: the rest of the volley hits the water
      while (strikes.length < MISSILES_LEAST) {
        strikes.push({ to: { x: randRange(260, CANVAS_WIDTH - 260), y: randRange(170, CANVAS_HEIGHT - 260) } });
      }
      let overMs = 0;
      strikes.forEach(({ to, entry }, i) => {
        const launch = MISSILE_AIM_MS + i * MISSILE_GAP_MS;
        const far = Math.hypot(to.x - from.x, to.y - from.y);
        const flight = 720 + far * 0.24;
        // out to the left and the right of the straight way, in turns
        const kick = Math.atan2(to.y - from.y, to.x - from.x) + (i % 2 ? 1 : -1) * randRange(0.7, 1.35);
        if (entry) this.after(i * 45, () => this.addEffect(new TargetLock(to, launch + flight - i * 45)));
        this.after(launch, () => this.addEffect(new GuidedMissile(this.missileArt, frames, from, to, kick, flight)));
        this.after(launch + flight, () => {
          burst(to.x, to.y, 2.1, 720);
          this.addEffect(new MissileImpact(this.missileArt, to));
          this.addEffect(new ShockWave(to.x, to.y, 210, 0xffa030, 420));
          this.shakeLeftMs = Math.max(this.shakeLeftMs, SHAKE_MS * 0.5);
        });
        if (entry) finishOff(entry, launch + flight + 30);
        overMs = Math.max(overMs, launch + flight);
      });
      doneMs = Math.max(doneMs, overMs);
      this.after(overMs, () => dusk.lift());
    } else if (kind === "lightning") {
      this.shakeLeftMs = SHAKE_MS / 2;
      this.addEffect(new StormLight(this.electricArt, from.x, from.y, CANVAS_WIDTH, CANVAS_HEIGHT, 900 + caught.length * STRIKE_GAP_MS));
      let last = from;
      caught.forEach((entry, i) => {
        const start = last;
        const to = { x: entry.fish.x, y: entry.fish.y };
        last = to;
        const atMs = 60 + i * STRIKE_GAP_MS;
        this.after(atMs, () => {
          this.addEffect(new LightningBolt(this.electricArt, start, to));
          entry.fish.electrify(this.electricArt, 1.8);
          this.struck.push(entry.fish);
        });
        finishOff(entry, atMs + STRUCK_MS);
      });
    } else if (kind === "current") {
      this.shakeLeftMs = SHAKE_MS;
      const reach = BLAST_REACH.current * 1.15;
      const allMs = CURRENT_RINGS * CURRENT_RING_EVERY_MS + CURRENT_RING_MS;
      this.addEffect(new StormLight(this.electricArt, from.x, from.y, CANVAS_WIDTH, CANVAS_HEIGHT, allMs));
      for (let i = 0; i < CURRENT_RINGS; i++) {
        this.after(i * CURRENT_RING_EVERY_MS, () => this.addEffect(new CurrentRing(this.electricArt, from.x, from.y, reach, CURRENT_RING_MS, 1 - i * 0.12)));
      }
      for (const entry of caught) {
        const far = Math.hypot(entry.fish.x - from.x, entry.fish.y - from.y);
        const atMs = ringArrives(far / reach) * CURRENT_RING_MS; // the first ring shocks it, the next ones keep it shaking
        this.after(atMs, () => {
          this.addEffect(new LightningBolt(this.electricArt, from, { x: entry.fish.x, y: entry.fish.y }));
          entry.fish.electrify(this.electricArt, 1.8);
          this.struck.push(entry.fish);
        });
        finishOff(entry, atMs + STRUCK_MS * 1.3);
      }
      doneMs = Math.max(doneMs, allMs - 500);
    } else if (kind === "whirlwind") {
      // it stands low enough that all of it can be seen
      const foot = { x: Math.min(CANVAS_WIDTH - 220, Math.max(220, from.x)), y: Math.min(CANVAS_HEIGHT - 130, Math.max(WHIRL_TALL + 110, from.y + 300)) };
      const middle = { x: foot.x, y: foot.y - WHIRL_TALL * 0.45 };
      const burstAt = WHIRL_MS - WHIRL_FLING_MS;
      const dusk = new Dusk(CANVAS_WIDTH, CANVAS_HEIGHT, 0.55);
      dusk.zIndex = -1;
      this.addEffect(dusk, this.whirlLayer);
      const whirl = new FireWhirl(this.missileArt, this.art.get("fireWhirl").frames, this.art.get("whirlwind").frames, from, foot, burstAt);
      whirl.zIndex = 1;
      this.addEffect(whirl, this.whirlLayer);
      for (let ms = 200; ms < burstAt; ms += 180) this.after(ms, () => (this.shakeLeftMs = Math.max(this.shakeLeftMs, SHAKE_MS * (0.12 + (0.25 * ms) / burstAt))));
      const turn = Math.random() * Math.PI * 2;
      caught.forEach((entry, i) => {
        const { x, y } = entry.fish;
        // thrown out all around, so the amounts can be read
        const angle = turn + (i / caught.length) * Math.PI * 2;
        const far = i % 2 ? 430 : 290;
        const out = {
          x: Math.min(CANVAS_WIDTH - 90, Math.max(90, middle.x + Math.cos(angle) * far)),
          y: Math.min(CANVAS_HEIGHT - 120, Math.max(80, middle.y + Math.sin(angle) * far * 0.75)),
        };
        this.whirlLayer.addChild(entry.fish);
        const start = Math.atan2(y - foot.y, x - foot.x);
        this.whirled.push({ entry, foot, out, atMs: 0, angle: start, spread: (((angle - start) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), far: Math.hypot(x - foot.x, y - foot.y), scale: { x: entry.fish.scale.x, y: entry.fish.scale.y }, high: randRange(0.3, 0.72), flungFrom: null });
        finishOff(entry, WHIRL_MS, out.x, out.y);
      });
      this.after(burstAt, () => {
        burst(middle.x, middle.y, 4.4, 950);
        this.addEffect(new MissileImpact(this.missileArt, middle, 2));
        this.addEffect(new ShockWave(middle.x, middle.y, 760, 0xff8a1f, 650));
        this.shakeLeftMs = SHAKE_MS * 1.3;
        dusk.lift();
      });
      doneMs = WHIRL_MS;
    } else {
      this.shakeLeftMs = SHAKE_MS;
      for (let ms = 220; ms < LASER_MS - 300; ms += 160) this.after(ms, () => (this.shakeLeftMs = Math.max(this.shakeLeftMs, SHAKE_MS * 0.4)));
      this.addEffect(new LaserBeam(this.laserArt, this.electricArt, from, this.aimDirection, { width: CANVAS_WIDTH, height: CANVAS_HEIGHT }, LASER_MS));
      for (const entry of caught) {
        const atMs = 60 + Math.hypot(entry.fish.x - from.x, entry.fish.y - from.y) * 0.4;
        this.after(atMs, () => {
          entry.fish.electrify(this.electricArt, 1.8, 0xd06bff);
          this.struck.push(entry.fish);
        });
        this.after(atMs + LASER_BURN_MS, () => burst(entry.fish.x, entry.fish.y, 0.95));
        finishOff(entry, atMs + LASER_BURN_MS + 40);
      }
      doneMs = LASER_MS * 0.7;
    }

    const at = kind === "laser" ? { x: from.x + this.aimDirection.x * 420, y: from.y + this.aimDirection.y * 420 } : from;
    // beside the fire whirl, on the side with more room
    const aside = kind === "whirlwind" ? (at.x < CANVAS_WIDTH / 2 ? 560 : -560) : 0;
    const titleX = Math.min(CANVAS_WIDTH - 340, Math.max(340, at.x + aside));
    const titleY = Math.min(CANVAS_HEIGHT - 260, Math.max(130, at.y - 150));
    this.addEffect(new BlastTitle(kind, titleX, titleY));
    if (total > 0) this.after(doneMs + 250, () => this.showWin(at.x, at.y, total, bet, true));
  }

  /** The creatures a blast catches: in its reach, and together worth no more than `total`. They're out of
   * the game from now on; finishTaken ends them. */
  private takeCreatures(kind: BlastKind, from: { x: number; y: number }, total: number, bet: number): LiveFish[] {
    const value = (entry: LiveFish) => this.creatureValue(entry, bet);
    const far = (entry: LiveFish, p: { x: number; y: number }) => Math.hypot(entry.fish.x - p.x, entry.fish.y - p.y);
    const { x: dx, y: dy } = this.aimDirection;
    let near = this.liveFish.filter((e) => e.fish.isOnScreen() && !SPECIES[e.speciesIndex].effect && value(e) > 0);

    if (kind === "laser") {
      const along = (e: LiveFish) => (e.fish.x - from.x) * dx + (e.fish.y - from.y) * dy;
      const beside = (e: LiveFish) => Math.abs((e.fish.x - from.x) * dy - (e.fish.y - from.y) * dx);
      near = near.filter((e) => along(e) > 0 && beside(e) < BLAST_REACH.laser).sort((a, b) => along(a) - along(b));
    } else if (kind === "missile") {
      near.sort((a, b) => value(b) - value(a));
    } else {
      near = near.filter((e) => kind === "lightning" || far(e, from) < BLAST_REACH[kind]).sort((a, b) => far(a, from) - far(b, from));
    }

    const taken: LiveFish[] = [];
    if (kind === "bomb") near.sort((a, b) => a.hitRadius - b.hitRadius); // the small ones first
    const most = kind === "current" ? CURRENT_MAX_CREATURES : kind === "bomb" ? BOMB_MAX_CREATURES : BLAST_MAX_CREATURES;
    let left = total + 0.001;
    let last = from;
    while (near.length > 0 && taken.length < most) {
      if (kind === "lightning") near.sort((a, b) => far(a, last) - far(b, last)); // it jumps to the closest one
      const entry = near.shift()!;
      if (kind === "lightning" && far(entry, last) > BLAST_REACH.lightning) break;
      if (value(entry) > left) continue;
      left -= value(entry);
      last = { x: entry.fish.x, y: entry.fish.y };
      taken.push(entry);
      this.takeOut(entry);
    }
    return taken;
  }

  private creatureValue(entry: LiveFish, bet: number, share = 1): number {
    return Math.round((this.pays.get(SPECIES[entry.speciesIndex].folder) ?? 0) * bet * share * 100) / 100;
  }

  /** A creature taken by a blast dies, with its amount shown there (or at x, y). */
  private finishTaken(entry: LiveFish, bet: number, x = entry.fish.x, y = entry.fish.y, share = 1): void {
    this.whirled = this.whirled.filter((w) => w.entry !== entry);
    this.struck = this.struck.filter((fish) => fish !== entry.fish);
    entry.caughtAt = { x, y };
    entry.fish.die();
    this.dyingFish.push({ fish: entry.fish, speciesIndex: entry.speciesIndex });
    const popup = new WinPopup(x, y, this.creatureValue(entry, bet, share));
    this.effectsLayer.addChild(popup);
    this.winPopups.push(popup);
  }

  /** Creatures caught in the fire whirl circle in closer and faster while it carries them up, passing in front
   * of it and behind it, until it bursts and throws them out. */
  private updateWhirled(deltaMS: number): void {
    const pullMs = WHIRL_MS - WHIRL_FLING_MS;
    for (const w of this.whirled) {
      const { fish } = w.entry;
      w.atMs += deltaMS;
      if (w.atMs >= pullMs) {
        w.flungFrom ??= { x: fish.x, y: fish.y };
        const k = 1 - (1 - Math.min(1, (w.atMs - pullMs) / WHIRL_FLING_MS)) ** 2;
        fish.position.set(w.flungFrom.x + (w.out.x - w.flungFrom.x) * k, w.flungFrom.y + (w.out.y - w.flungFrom.y) * k);
        fish.rotation += deltaMS * 0.016;
        fish.scale.set(w.scale.x, w.scale.y);
        fish.zIndex = 2;
        continue;
      }
      const t = w.atMs / pullMs;
      const near = t * t * (3 - 2 * t);
      w.angle += deltaMS * (0.0022 + 0.0105 * t);
      const up = w.high * t ** 1.5;
      const far = w.far + (whirlRadius(up) * 1.15 + 70 - w.far) * near;
      const tilt = 1 + (WHIRL_TILT - 1) * Math.min(1, near * 1.6);
      const angle = w.angle + w.spread * Math.min(1, near * 1.5);
      const front = Math.sin(angle);
      fish.position.set(w.foot.x + Math.cos(angle) * far, w.foot.y + front * far * tilt - up * WHIRL_TALL);
      fish.rotation = Math.atan2(Math.cos(angle) * tilt - 0.3 * t, -front);
      const size = (1 - 0.25 * near) * (1 + 0.2 * front * near); // smaller at the far side
      fish.scale.set(w.scale.x * size, w.scale.y * size);
      fish.zIndex = front > 0 ? 2 : 0;
    }
  }

  /** Gold coins that burst out of the catch and stream into the credits box — more coins for
   * bigger multipliers (4 for a small fish up to 16 for the top prizes). */
  private sprayCoins(x: number, y: number, multiplier: number, least = 4): void {
    const target = this.coinTarget?.getPosition();
    if (!target) return;
    const count = Math.round(Math.min(16, Math.max(least, 3 + multiplier / 10)));
    for (let i = 0; i < count; i++) {
      const coin = new FlyingCoin(x, y, target, i * 45);
      this.effectsLayer.addChild(coin);
      this.coins.push(coin);
    }
  }

  private removeBullet(index: number): void {
    const bullet = this.bullets[index];
    this.bulletTargets.delete(bullet);
    this.bulletsLayer.removeChild(bullet);
    bullet.destroy();
    this.bullets.splice(index, 1);
  }

  destroy(): void {
    this.savePlayed();
    this.destroyed = true;
    this.app.ticker.remove(this.onTick);
    this.app.stage.off("pointermove", this.onPointerMove);
    this.app.stage.off("pointerdown", this.onPointerDown);
    this.root.destroy({ children: true });
    this.art.destroy();
    destroyFireFrames(this.fireFrames);
    destroyElectricArt(this.electricArt);
    destroyLaserArt(this.laserArt);
    destroyMissileArt(this.missileArt);
  }
}
