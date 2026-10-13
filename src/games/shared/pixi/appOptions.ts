/** Shared renderer settings for every game's `app.init({...})` — tune GPU cost for all games here.
 *
 * At idle most of a game's GPU memory is the canvas's own drawing buffers (color + depth/stencil
 * + the compositor's copy), each width × height × resolution² × 4 bytes — so resolution is the
 * biggest lever, and antialias (MSAA) is the most expensive flag: it keeps 4 samples per pixel,
 * roughly quadrupling those buffers. */

/** Highest backing resolution (before any per-game `upscale`). */
const MAX_RESOLUTION = 1.25;

/**
 * @param upscale extra multiplier for games whose canvas is CSS-scaled up past its design size
 *   (e.g. TheFinerThing), so the cap scales with it and the reels stay crisp.
 */
export function gameRendererOptions(upscale = 1) {
  const dpr = window.devicePixelRatio || 1;
  return {
    resolution: Math.min(dpr, MAX_RESOLUTION) * upscale,
    // Off: MSAA ~4× the canvas buffers' GPU memory. Only Graphics edges get slightly less smooth;
    // sprites and text are unaffected.
    antialias: false,
    // Lets dual-GPU laptops stay on the integrated GPU — plenty for 2D slot rendering.
    powerPreference: "low-power" as const,
  };
}
