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
import { LockIndicator, RADIUS as LOCK_INDICATOR_RADIUS } from "./LockIndicator";
import { WinPopup } from "./WinPopup";
import { FireBurst } from "./FireBurst";
import { FlyingCoin } from "./FlyingCoin";
import { TigerStrikeArt, type ArtSetName } from "./art";
import { SPECIES, type SpeciesConfig } from "./species";
import { FORMATIONS, FORMATIONS_MS, FORMATION_SPEED, type FormationFish } from "./formations";

// Catching a "freeze" creature (the ice crystal) stops every creature's movement for a random
// time in this range. Hitting another one while frozen extends it (never shortens it).
const FREEZE_MIN_MS = 10_000;
const FREEZE_MAX_MS = 15_000;

// A creature that's caught or swims off screen stays gone for a random time in this range, then
// a fresh one of the same species swims in from a random edge — so a catch feels real instead of
// the same creature instantly reappearing.
const RESPAWN_MIN_MS = 3000;
const RESPAWN_MAX_MS = 8000;
/** Creatures come in one by one: at least this long between two of them, so they never crowd in together.
 * In a bonus round they all come from the same side and swim slower, so longer. */
const ENTRY_GAP_MS = 750;
const BONUS_ENTRY_GAP_MS = 1500;
/** The ones coming in from a side keep away from the heights the last few came in at. */
const ENTRY_LANES_REMEMBERED = 3;
const ENTRY_MARGIN_Y = 140;

/** FOR TESTING: true = the bonus round comes after TEST_BONUS_SHOTS shots instead of after 5 minutes.
 * Only works on the dev server (npm run dev); a built site always waits the full time. */
const TEST_BONUS = true;
const TEST_BONUS_SHOTS = 5;

/** Normal play and bonus rounds take turns, with a wave washing over the screen at every change. In a
 * bonus round, on another background, fish patterns (formations.ts) and then every creature swim from
 * right to left. It looks different, but each hit costs, catches and pays the same. */
const ROUND_MS = 5 * 60 * 1000;
const BONUS_MS = 180 * 1000;
/** The wave's and the next background's images are loaded this long before the round ends… */
const ROUND_PRELOAD_MS = 15_000;
/** …and if that fails, the round goes on for this long before the next try. */
const ROUND_RETRY_MS = 30_000;
const NORMAL_BACKGROUND = "background";
/** Bonus rounds use these in turn. */
const BONUS_BACKGROUNDS = ["background2", "background3"];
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
  resolveHit(speciesId: string, bet: number): Promise<{ killed: boolean; winAmount: number } | null>;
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
  private bonusesPlayed = 0;
  /** Shots fired since normal play began (for TEST_BONUS). */
  private shotsFired = 0;
  /** What's still to come in at the start of a bonus round (waits while the pond is frozen). */
  private bonusPlan: { inMs: number; run: () => void }[] = [];
  private roundLeftMs = ROUND_MS;
  /** The next round's images: "ready" once they are on the graphics card. */
  private nextRound: "none" | "loading" | "ready" = "none";
  private wave: Sprite | null = null;

  private gun: Gun;
  private bulletTexture: Texture;
  private bulletsLayer: Container;
  private bullets: Bullet[] = [];
  private aimDirection: AimDirection = { x: 0, y: -1 };
  private lastFiredAt = -Infinity;
  private autoFire = false;
  private holdingFire = false;
  private autoTarget = false;
  private lockedTarget: LiveFish | null = null;
  private lockIndicator: LockIndicator;

  private effectsLayer: Container;
  private effects: TimedEffect[] = [];
  private winPopups: WinPopup[] = [];
  private coins: FlyingCoin[] = [];
  private coinTarget: CoinTarget | null = null;

  private freezeRemainingMs = 0;
  private frostOverlay: Graphics;
  private freezeText: Text;
  /** Bullets fired while locked on, and the creature each one is homing in on. */
  private bulletTargets = new Map<Bullet, LiveFish>();

  private onTick = (ticker: Ticker) => {
    this.gun.update(ticker.deltaMS);

    if (this.autoTarget) this.updateAutoTarget();
    // Auto-target also fires on its own — locking onto a creature is pointless if nothing then
    // shoots at it — independent of whether the separate auto-fire toggle is on.
    if (this.autoFire || this.autoTarget) this.fire();

    if (this.freezeRemainingMs > 0) this.updateFreeze(ticker.deltaMS);

    this.lockIndicator.update(ticker.deltaMS);
    if (this.autoTarget && this.lockedTarget) {
      this.lockIndicator.visible = true;
      this.lockIndicator.x = this.lockedTarget.fish.x;
      this.lockIndicator.y = this.lockedTarget.fish.y;
      this.lockIndicator.scale.set(this.lockedTarget.hitRadius / LOCK_INDICATOR_RADIUS);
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
        this.fishLayer.removeChild(fish);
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

      const touches = (entry: LiveFish) =>
        Math.hypot(entry.fish.x - bullet.x, entry.fish.y - bullet.y) < entry.hitRadius;
      const hit = target ? (touches(target) ? target : null) : (this.liveFish.find(touches) ?? null);

      if (hit) {
        this.registerHit(hit, bullet.bet, bullet.x, bullet.y);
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
        this.effectsLayer.removeChild(effect);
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
    this.aimDirection = this.gun.aimAt(e.global.x, e.global.y);
  };

  private onPointerDown = (e: FederatedPointerEvent) => {
    this.aimDirection = this.gun.aimAt(e.global.x, e.global.y);

    // Clicking directly on a creature while auto-target is on locks onto that one specifically,
    // overriding whatever it would've auto-picked (nearest to the gun) — see updateAutoTarget.
    if (this.autoTarget) {
      const clicked = this.liveFish.find(
        (entry) => Math.hypot(entry.fish.x - e.global.x, entry.fish.y - e.global.y) < entry.hitRadius
      );
      if (clicked) this.lockedTarget = clicked;
    }

    this.fire();
  };

  private constructor(
    app: Application,
    wallet: TigerStrikeWallet,
    art: TigerStrikeArt
  ) {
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
    this.root.addChild(this.fishLayer);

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
    this.root.addChild(this.gun);

    app.stage.eventMode = "static";
    app.stage.hitArea = app.screen;
    app.stage.on("pointermove", this.onPointerMove);
    app.stage.on("pointerdown", this.onPointerDown);

    app.ticker.add(this.onTick);
  }

  static async create(app: Application, wallet: TigerStrikeWallet, set: ArtSetName): Promise<TigerStrikeScene> {
    const art = await TigerStrikeArt.open(app, set);
    try {
      // species with a count of 0 are never spawned; on phones the rare groups load as they visit
      const species = SPECIES.filter((s) => resolvedCount(s) > 0 && !(art.oneVisitorAtATime && s.rareGroup));
      await art.loadAll(["background", "bullet", "gunBase", "gunHead", ...species.map((s) => s.folder)]);
      return new TigerStrikeScene(app, wallet, art);
    } catch (err) {
      art.destroy();
      throw err;
    }
  }

  /** Counts the round down; when it's over, runs the wave that brings the next one. */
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

    this.roundLeftMs -= deltaMS;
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
    if (this.sceneTimeMs - this.lastEntryAt < this.entryGapMs()) return;
    const visitor = this.loadedVisitors.shift();
    if (visitor !== undefined) return this.spawnFish(visitor);
    let next: (typeof this.pendingRespawns)[number] | null = null;
    for (const p of this.pendingRespawns) {
      if (p.dueAt > this.sceneTimeMs || this.takesTurns(p.speciesIndex)) continue;
      if (this.bonus && SPECIES[p.speciesIndex].skipsBonus) continue;
      if (!next || p.dueAt < next.dueAt) next = p;
    }
    if (!next) return;
    this.pendingRespawns.splice(this.pendingRespawns.indexOf(next), 1);
    this.spawnFish(next.speciesIndex, next.side);
  }

  private entryGapMs(): number {
    return this.bonus ? BONUS_ENTRY_GAP_MS : ENTRY_GAP_MS;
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

  private nextBackground(): string {
    return this.bonus ? NORMAL_BACKGROUND : BONUS_BACKGROUNDS[this.bonusesPlayed % BONUS_BACKGROUNDS.length];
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
    this.shotsFired = 0;
    if (this.bonus) this.bonusesPlayed += 1;
    this.roundLeftMs = this.bonus ? BONUS_MS : ROUND_MS;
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
      for (const { atMs, fish } of FORMATIONS) this.bonusPlan.push({ inMs: atMs, run: () => this.spawnFormation(fish) });
      this.bonusPlan.push({ inMs: FORMATIONS_MS, run: () => this.sendInCreatures() });
    } else {
      // whoever sat out the bonus round starts a new wait, instead of all being due at once now
      for (const { speciesIndex } of this.pendingRespawns.filter((p) => SPECIES[p.speciesIndex].skipsBonus)) {
        this.pendingRespawns = this.pendingRespawns.filter((p) => p.speciesIndex !== speciesIndex);
        this.scheduleRespawn(speciesIndex);
      }
      this.sendInCreatures(); // the same as when the game opens
    }
  }

  private spawnFormation(group: FormationFish[]): void {
    for (const { folder, behind, y } of group) {
      const speciesIndex = SPECIES.findIndex((s) => s.folder === folder);
      this.addFish(speciesIndex, true, (fish) => fish.swimInFormation(behind, y, FORMATION_SPEED));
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
    if (this.holdingFire || this.wave) return;
    const now = performance.now();
    if (now - this.lastFiredAt < FIRE_COOLDOWN_MS) return;

    const bet = this.wallet.reserveShot();
    if (bet === null) return;
    this.lastFiredAt = now;

    this.shotsFired += 1;
    if (import.meta.env.DEV && TEST_BONUS && !this.bonus && this.shotsFired === TEST_BONUS_SHOTS) this.roundLeftMs = 0;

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
      const dueAt = this.sceneTimeMs + i * this.entryGapMs();
      this.pendingRespawns.push({ speciesIndex, dueAt, side: i % 2 === 0 ? "left" : "right" });
    });
  }

  /** Swims in from `side`, or from just outside a random edge. In a bonus round: always from the right,
   * straight across to the left. */
  private spawnFish(speciesIndex: number, side?: "left" | "right"): void {
    this.lastEntryAt = this.sceneTimeMs;
    this.addFish(speciesIndex, false, (fish) => {
      if (this.bonus) fish.crossRightToLeft(this.freeEntryY());
      else if (side) fish.enterFromSide(side, this.freeEntryY());
      else fish.enterFromRandomEdge();
    });
  }

  private addFish(speciesIndex: number, inFormation: boolean, enter: (fish: Fish) => void): void {
    const species = SPECIES[speciesIndex];
    const { frames, speed, glow } = this.art.get(species.folder);
    const fish = new Fish(frames, this.bounds, {
      scale: species.size,
      speed: randRange(species.speedMin, species.speedMax),
      fps: randRange(species.fpsMin, species.fpsMax) * speed,
      facesRight: species.facesRight,
      loop: species.loop,
      artAngleDeg: species.artAngleDeg,
      preventUpsideDown: species.preventUpsideDown,
      xAxisOnly: species.xAxisOnly,
      glowColor: species.glowColor,
      glowFrames: glow,
      exitProbability: species.exitChance,
    });
    enter(fish);
    if (this.freezeRemainingMs > 0) fish.setFrozen(true);
    this.fishLayer.addChild(fish);

    const nativeSize = (frames[0].width + frames[0].height) / 2;
    this.liveFish.push({
      fish,
      inFormation,
      speciesIndex,
      hitRadius: (nativeSize / 2) * species.size * (species.hitRadiusFraction ?? HIT_RADIUS_FRACTION),
      caughtAt: null,
    });
  }

  /** A bullet touched this fish — flash it red and burst fire where the bullet struck right away,
   * so the shot visibly registers, then let the server decide (and charge for) the outcome. Only
   * a server-confirmed kill catches the fish. */
  private registerHit(entry: LiveFish, bet: number, impactX: number, impactY: number): void {
    entry.fish.flashHit();
    const burst = new FireBurst(impactX, impactY, 0.9);
    this.effectsLayer.addChild(burst);
    this.effects.push(burst);

    const speciesId = SPECIES[entry.speciesIndex].folder;
    this.wallet
      .resolveHit(speciesId, bet)
      .then((result) => {
        if (this.destroyed || !result?.killed) return;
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

    const popup = new WinPopup(entry.caughtAt.x, entry.caughtAt.y, winAmount);
    this.effectsLayer.addChild(popup);
    this.winPopups.push(popup);

    this.sprayCoins(entry.caughtAt.x, entry.caughtAt.y, winAmount / bet);
  }

  /** Gold coins that burst out of the catch and stream into the credits box — more coins for
   * bigger multipliers (4 for a small fish up to 16 for the top prizes). */
  private sprayCoins(x: number, y: number, multiplier: number): void {
    const target = this.coinTarget?.getPosition();
    if (!target) return;
    const count = Math.round(Math.min(16, Math.max(4, 3 + multiplier / 10)));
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
    this.destroyed = true;
    this.app.ticker.remove(this.onTick);
    this.app.stage.off("pointermove", this.onPointerMove);
    this.app.stage.off("pointerdown", this.onPointerDown);
    this.root.destroy({ children: true });
    this.art.destroy();
  }
}
