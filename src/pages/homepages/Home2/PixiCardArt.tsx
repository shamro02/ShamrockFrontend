import { useEffect, useRef, useState } from "react";
import type { Application } from "pixi.js";

/**
 * A home page card picture played as a frame-by-frame animation with PixiJS (an AnimatedSprite).
 * Used for every card that has a sprite sequence (games/thumbnails.ts → HOME_CARD_ANIMATIONS).
 *
 * Built so the whole row of animated cards stays light, also on phones:
 *   - PixiJS itself (a large library the home page doesn't otherwise need) and a card's frames load
 *     only once that card is on screen — never during the first view of the page;
 *   - a card that scrolls well out of view is fully torn down (its canvas, its WebGL context and its
 *     frames' GPU memory are released) — browsers allow only ~16 WebGL contexts at a time, and phones
 *     have little graphics memory;
 *   - at most MAX_LIVE cards animate at once; any further card waits as a still picture until a slot
 *     frees up;
 *   - until its animation runs, a card shows its first frame as a plain picture, so it's never blank;
 *     with no WebGL, or when the player prefers reduced motion, that picture just stays;
 *   - the animation pauses while the tab is hidden.
 * The frames are drawn like `object-cover` (fill the card window, centred). The canvas never takes
 * clicks — taps go to the card (play / log in) as usual.
 */

interface Props {
  /** frame image URLs, in order */
  frames: string[];
  /** playback speed in frames per second */
  fps: number;
  /** shown until the animation runs (normally the first frame) */
  fallbackSrc: string;
  alt: string;
}

/** Phones / tablets: little graphics memory, and a game opened from here needs its own WebGL context. */
const IS_TOUCH = typeof window !== "undefined" && !!window.matchMedia?.("(hover: none) and (pointer: coarse)").matches;
/** most cards animating at the same time — each holds its 16 frames in graphics memory (~27 MB at
 * 520×800), so too many at once can run a laptop's graphics chip out of memory: Chrome then stops
 * painting the cards further along the row (they show see-through until a hover repaints them).
 * The row shows 4.65 cards on a laptop / desktop, 4 on phones; further cards wait as still pictures. */
const MAX_LIVE = IS_TOUCH ? 4 : 5;
/** sharpest a card renders at (device pixels per CSS pixel) — a little lower on phones */
const MAX_RES = IS_TOUCH ? 2 : 2.5;
/** how long a card stays alive after leaving the screen before it's torn down (fast swipes back) */
const TEARDOWN_DELAY_MS = 2500;

/* ---------- a tiny shared slot pool: how many cards are animating right now ---------- */
let liveCount = 0;
const waiters = new Set<() => void>();
function takeSlot(): boolean {
  if (liveCount >= MAX_LIVE) return false;
  liveCount += 1;
  return true;
}
function releaseSlot() {
  liveCount = Math.max(0, liveCount - 1);
  // let a waiting on-screen card start
  const next = waiters.values().next();
  if (!next.done) {
    waiters.delete(next.value);
    next.value();
  }
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function PixiCardArt({ frames, fps, fallbackSrc, alt }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [running, setRunning] = useState(false);
  /** the mouse is over this card: the animation is paused and its first frame shows as a still */
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || frames.length === 0 || prefersReducedMotion()) return;

    let unmounted = false;
    let onScreen = false;
    let hovering = false;
    let teardownTimer: number | undefined;
    let waitingForStill = false;
    /** one start → teardown cycle; `alive` is false once torn down (stale async work bails out) */
    let session: { alive: boolean; app: Application | null; slot: boolean; ro: ResizeObserver | null; fit: (() => void) | null } | null = null;

    const syncPlayback = () => {
      const app = session?.app;
      if (!app) return;
      if (onScreen && !hovering && document.visibilityState === "visible") app.ticker.start();
      else app.ticker.stop();
    };

    const teardown = () => {
      const s = session;
      session = null;
      waiters.delete(tryStart);
      if (!s) return;
      s.alive = false;
      s.ro?.disconnect();
      const app = s.app;
      if (app) {
        if (s.fit) app.renderer.off("resize", s.fit);
        const gl = (app.renderer as unknown as { gl?: WebGLRenderingContext }).gl;
        app.destroy(true, { children: true, texture: false });
        // free the WebGL context right away (don't wait for the browser to collect it)
        gl?.getExtension("WEBGL_lose_context")?.loseContext();
        // free the frames' memory — they're fetched again (from the HTTP cache) if the card returns
        void import("pixi.js").then((PIXI) => PIXI.Assets.unload(frames)).catch(() => {});
      }
      if (s.slot) releaseSlot();
      if (!unmounted) setRunning(false);
    };

    const tryStart = () => {
      if (session || unmounted || !onScreen) return;
      // The still picture first: on a slow connection the animation's 16 frames would otherwise
      // compete with it for bandwidth and the card would sit empty. Start once it has arrived.
      const still = imgRef.current;
      if (still && !still.complete) {
        if (!waitingForStill) {
          waitingForStill = true;
          const go = () => {
            waitingForStill = false;
            tryStart();
          };
          still.addEventListener("load", go, { once: true });
          still.addEventListener("error", go, { once: true });
        }
        return;
      }
      if (!takeSlot()) {
        // all slots busy: wait as a still picture until one frees up
        waiters.add(tryStart);
        return;
      }
      const s = { alive: true, app: null as Application | null, slot: true, ro: null as ResizeObserver | null, fit: null as (() => void) | null };
      session = s;
      void (async () => {
        try {
          // loaded only now — the home page never pays for PixiJS until a card is visible
          const PIXI = await import("pixi.js");
          if (!s.alive) return;
          const pixi = new PIXI.Application();
          // The card sits inside a CSS-scaled frame (SlotFrame): render at the size it really appears
          // on screen (box size × that scale × device pixels), so the art stays sharp.
          const screenScale = () => {
            const r = host.getBoundingClientRect();
            return host.clientWidth ? r.width / host.clientWidth : 1;
          };
          await pixi.init({
            backgroundAlpha: 0,
            antialias: false,
            autoDensity: true,
            resolution: Math.min((window.devicePixelRatio || 1) * screenScale(), MAX_RES),
            resizeTo: host,
            preference: "webgl",
          });
          if (!s.alive) {
            pixi.destroy(true, { children: true });
            return;
          }
          s.app = pixi;
          Object.assign(pixi.canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
          host.appendChild(pixi.canvas);
          // The phone took this card's WebGL context away: show the still picture instead of a
          // blank card, and go back to the animation if the browser gives the context back.
          pixi.canvas.addEventListener("webglcontextlost", () => {
            if (s.alive && !unmounted) setRunning(false);
          });
          pixi.canvas.addEventListener("webglcontextrestored", () => {
            if (s.alive && !unmounted) setRunning(true);
          });

          // Each frame on its own: one missing or broken frame file (e.g. a folder with 15 of its 16
          // frames) must not stop the whole card — it plays the frames that did load, in order.
          const results = await Promise.allSettled(frames.map((url) => PIXI.Assets.load<import("pixi.js").Texture>(url)));
          if (!s.alive) return;
          const textures = results.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
          const missing = frames.filter((_, i) => results[i].status === "rejected");
          if (missing.length) console.warn(`Card animation: ${missing.length} frame(s) couldn't load and are skipped:`, missing);
          if (textures.length < 2) throw new Error("not enough frames to animate");
          const sprite = new PIXI.AnimatedSprite(textures);
          sprite.anchor.set(0.5);
          // the ticker runs at ~60 fps: advance fps/60 frames per tick
          sprite.animationSpeed = fps / 60;
          sprite.loop = true;
          pixi.stage.addChild(sprite);

          // like object-cover: fill the window, centred
          s.fit = () => {
            const w = pixi.screen.width;
            const h = pixi.screen.height;
            const scale = Math.max(w / textures[0].width, h / textures[0].height);
            sprite.scale.set(scale);
            sprite.position.set(w / 2, h / 2);
          };
          s.fit();
          pixi.renderer.on("resize", s.fit);
          s.ro = new ResizeObserver(() => {
            pixi.renderer.resolution = Math.min((window.devicePixelRatio || 1) * screenScale(), MAX_RES);
            pixi.resize();
            // resizing clears the canvas: draw again now (a paused card wouldn't redraw on its own)
            pixi.render();
          });
          s.ro.observe(host);

          // Put every frame on the graphics card now (each is drawn once), ending on the first frame,
          // and only then hide the still picture. If the graphics card can't take them (out of
          // memory, context lost), the still picture stays — the card is never left see-through.
          const gl = (pixi.renderer as unknown as { gl?: WebGLRenderingContext }).gl;
          gl?.getError(); // clear any earlier error
          for (let i = textures.length - 1; i >= 0; i--) {
            sprite.gotoAndStop(i);
            pixi.render();
          }
          if (gl && (gl.isContextLost() || gl.getError() === gl.OUT_OF_MEMORY)) {
            throw new Error("not enough graphics memory for this card's animation");
          }
          sprite.play();
          if (!unmounted) setRunning(true);
          syncPlayback();
        } catch (err) {
          // no WebGL / a frame failed to load: the still picture simply stays
          console.warn("Card animation unavailable:", err);
          if (session === s) teardown();
        }
      })();
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.isIntersecting;
        if (onScreen) {
          window.clearTimeout(teardownTimer);
          if (!session) tryStart();
        } else {
          waiters.delete(tryStart);
          // scrolled away: release it soon (a quick swipe back keeps it running)
          window.clearTimeout(teardownTimer);
          teardownTimer = window.setTimeout(teardown, TEARDOWN_DELAY_MS);
        }
        syncPlayback();
      },
      { rootMargin: "80px" }
    );
    io.observe(host);
    document.addEventListener("visibilitychange", syncPlayback);

    // Mouse over the card (the whole card, jackpot sign included): pause on the first frame — the
    // still picture shows on top and the animation clock stops; it carries on when the mouse leaves.
    // Mouse only: on touch screens a tap would leave the card paused.
    const card = (host.closest(".group") as HTMLElement | null) ?? host;
    const onEnter = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      hovering = true;
      if (!unmounted) setHovered(true);
      syncPlayback();
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      hovering = false;
      if (!unmounted) setHovered(false);
      syncPlayback();
    };
    card.addEventListener("pointerenter", onEnter);
    card.addEventListener("pointerleave", onLeave);

    return () => {
      unmounted = true;
      window.clearTimeout(teardownTimer);
      io.disconnect();
      document.removeEventListener("visibilitychange", syncPlayback);
      card.removeEventListener("pointerenter", onEnter);
      card.removeEventListener("pointerleave", onLeave);
      teardown();
    };
  }, [frames, fps]);

  return (
    <div ref={hostRef} className="relative h-full w-full overflow-hidden">
      <img
        ref={imgRef}
        src={fallbackSrc}
        alt={alt}
        draggable={false}
        loading="lazy"
        decoding="async"
        // shown before the animation runs, and on top of it (z-[1]) while the mouse is over the card
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${running && !hovered ? "opacity-0" : "opacity-100"} ${hovered ? "z-[1]" : ""}`}
      />
    </div>
  );
}
