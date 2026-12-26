// The game's sounds, played by the site's sound engine so the player's sound settings apply.
import * as sound from '../../shared/sound/soundEngine';

let stopped = 0;

export const sfx = {
  click(): void {
    sound.resumeAudio();
    sound.playCoinTick(0);
  },
  spin(): void {
    sound.resumeAudio();
    stopped = 0;
    sound.startReelSpinLoop();
  },
  /** A reel landed; the spin sound ends with the last one. */
  stop(): void {
    sound.playReelStop();
    if (++stopped >= 5) sound.stopReelSpinLoop();
  },
  wild(): void { sound.playSymbolHit(stopped); },
  /** tier 0-1: a normal win; 2: BIG WIN and up. */
  win(tier: number): void {
    if (tier >= 2) sound.playCelebration('BIG WIN');
    else sound.playWinChime();
  },
  error(): void { sound.stopReelSpinLoop(); },
  quiet(): void { sound.stopReelSpinLoop(); },
};
