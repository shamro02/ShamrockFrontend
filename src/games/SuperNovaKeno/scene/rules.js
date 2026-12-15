/** Timing of the draw sequence, in milliseconds. (The game's odds and pays live in shared/keno.ts.) */
export const TIMING = {
  ballInterval: 160,
  // after the last ball is revealed: its trip up the left pipe and along the top (~1.2 s) plus the drop and bounce
  settleDelay: 1800,
  autoPlayDelay: 1400,
  // after a celebrated win, auto play waits for the CONGRATULATIONS animation
  autoPlayWinDelay: 4200,
  // HIT WIN animation: short pause after the ball lands, zoom and 360 degree turn of the sun, win text, fade out
  hitWin: { wait: 120, spin: 1300, show: 2700, fade: 350 },
};

/** How long the whole HIT WIN animation takes. */
export const HIT_WIN_MS = TIMING.hitWin.wait + TIMING.hitWin.spin + TIMING.hitWin.show + TIMING.hitWin.fade;
