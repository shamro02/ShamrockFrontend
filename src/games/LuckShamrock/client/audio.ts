// The game's own sounds, made from oscillators and noise and played by the site's sound engine, so the
// player's sound settings apply.
import { playEffect } from '../../shared/sound/soundEngine';

/** The delivered game played everything at half volume. */
const LEVEL = 0.5;

let noiseBuffer: AudioBuffer | null = null;
function noise(ctx: AudioContext) {
  if (noiseBuffer?.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return noiseBuffer;
}

function tone(freq: number, at: number, seconds: number, volume = 0.2, wave: OscillatorType = 'triangle', slideTo?: number) {
  playEffect((ctx, out, now) => {
    const t = now + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + seconds);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume * LEVEL, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + seconds + 0.02);
  });
}

function hiss(at: number, seconds: number, from: number, to: number, volume: number) {
  playEffect((ctx, out, now) => {
    const t = now + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise(ctx);
    s.loop = true;
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + seconds);
    g.gain.setValueAtTime(volume * LEVEL, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    s.connect(f).connect(g).connect(out);
    s.start(t);
    s.stop(t + seconds);
  });
}

function coins(count: number) {
  for (let i = 0; i < count; i++) {
    const f = 2100 + Math.random() * 1900, at = Math.random() * 0.09 * count * 0.6;
    tone(f, at, 0.16, 0.05, 'sine');
    tone(f * 1.51, at, 0.1, 0.03, 'sine');
  }
}

const JIG = [0, 4, 7, 12, 7, 12, 16, 12, 16, 19, 16, 19, 24];

export const sfx = {
  coins,
  click: () => tone(620, 0, 0.06, 0.12, 'square', 420),
  spin: () => { hiss(0, 0.5, 300, 1900, 0.22); tone(180, 0, 0.3, 0.12, 'sawtooth', 420); },
  reelStop: (reel: number) => { tone(150 - reel * 6, 0, 0.14, 0.45, 'sine', 62); hiss(0, 0.05, 1700, 700, 0.2); },
  /** A Rainbow landing (or a Special Symbol turning over), higher each time. */
  scatter: (n: number) => [0, 4, 7].forEach((s, i) => tone(523 * 2 ** ((s + n * 3) / 12), i * 0.06, 0.4, 0.16)),
  /** Falling whistle, then a shimmer as the rainbow lands. */
  expand: (speed: number) => {
    tone(1500, 0, 0.8 * speed, 0.12, 'sine', 240);
    hiss(0.72 * speed, 0.7 * speed, 900, 6000, 0.16);
    [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => tone(523 * 2 ** (s / 12), (1.1 + i * 0.09) * speed, 0.4, 0.12));
  },
  tick: (p: number) => tone(780 + p * 700, 0, 0.045, 0.07, 'square'),
  /** A short jig in D; longer for bigger wins. */
  win: (level: 0 | 1 | 2 | 3) => JIG.slice(0, [4, 6, 9, 13][level]).forEach((s, i) => {
    tone(587 * 2 ** (s / 12), i * 0.095, 0.26, 0.15);
    if (i % 3 === 0) tone(147 * 2 ** ((s % 12) / 24), i * 0.095, 0.3, 0.14, 'sawtooth');
  }),
  fanfare: () => {
    [0, 0, 0, 5, 9, 12, 9, 12, 17].forEach((s, i) => {
      for (const k of [0, 4, 7]) tone(392 * 2 ** ((s + k) / 12), i * 0.14, i === 8 ? 1.2 : 0.24, 0.07, 'sawtooth');
    });
    coins(26);
  },
};
