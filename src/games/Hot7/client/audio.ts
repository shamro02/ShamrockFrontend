// The game's sounds, played by the site's sound engine so the player's sound settings apply.
import * as sound from '../../shared/sound/soundEngine';

let stopRoll: (() => void) | null = null;
let ticks = 0;
let lastTick = 0;

export const sfx = {
  click(): void {
    sound.resumeAudio();
    sound.playCoinTick(0);
  },
  spinStart(): void {
    sound.resumeAudio();
    sound.startReelSpinLoop();
  },
  spinStop(): void { sound.stopReelSpinLoop(); },
  reelStop(): void { sound.playReelStop(); },
  /** The n-th feature symbol landed. */
  featureSymbol(n: number): void { sound.playSymbolHit(n); },
  suspenseStart(ms: number): void {
    sfx.suspenseStop();
    stopRoll = sound.startDrumRoll(ms);
  },
  suspenseStop(): void {
    stopRoll?.();
    stopRoll = null;
  },
  thud(): void { sound.playDrumBeat(); },
  /** For counters and the wheel: at most one tick per 70 ms. */
  tick(): void {
    const now = performance.now();
    if (now - lastTick < 70) return;
    lastTick = now;
    sound.playCoinTick(ticks++ % 8);
  },
  win(big: boolean): void {
    if (big) sound.playCelebration('BIG WIN');
    else sound.playWinChime();
  },
  feature(): void { sound.playCardFanfare('start'); },
  quiet(): void {
    sfx.suspenseStop();
    sound.stopReelSpinLoop();
  },
};
