// The game's sounds, played by the site's sound engine so the player's sound settings apply. The farm's own
// (animals, slices, tractor…) are made here, from oscillators and noise: there are no sound files for them.
import * as sound from '../../shared/sound/soundEngine';
import type { SymbolId } from '../math';

type Paint = (ctx: BaseAudioContext, out: AudioNode, t: number) => void;
/** A curve: pairs of [seconds from the start, value]. */
type Curve = [number, number][];

const follow = (param: AudioParam, t: number, curve: Curve) => curve.forEach(([at, v], i) => {
  if (i) param.linearRampToValueAtTime(v, t + at);
  else param.setValueAtTime(v, t + at);
});

/** Loudness: up in `attack`, held, then away by the end. */
function envelope(ctx: BaseAudioContext, out: AudioNode, t: number, peak: number, seconds: number, attack = 0.01, hold = 0) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  if (hold) g.gain.setValueAtTime(peak, t + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
  g.connect(out);
  return g;
}

function osc(ctx: BaseAudioContext, to: AudioNode, type: OscillatorType, pitch: Curve, t: number, seconds: number) {
  const o = ctx.createOscillator();
  o.type = type;
  follow(o.frequency, t, pitch);
  o.connect(to);
  o.start(t);
  o.stop(t + seconds + 0.03);
  return o;
}

function filter(ctx: BaseAudioContext, to: AudioNode, type: BiquadFilterType, freq: Curve, t: number, q = 1) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  follow(f.frequency, t, freq);
  f.connect(to);
  return f;
}

let noiseBuffer: AudioBuffer | null = null;
function noise(ctx: BaseAudioContext, to: AudioNode, t: number, seconds: number) {
  if (noiseBuffer?.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const n = ctx.createBufferSource();
  n.buffer = noiseBuffer;
  n.loop = true;
  n.connect(to);
  n.start(t, Math.random() * 0.9);
  n.stop(t + seconds + 0.03);
}

// ------------------------------------------------------------------ building blocks

const note = (ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, peak: number, seconds: number, type: OscillatorType = 'triangle') => {
  osc(ctx, envelope(ctx, out, t, peak, seconds), type, [[0, freq]], t, seconds);
};
/** A plucked banjo string. */
const pluck = (ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, peak = 0.16) => {
  const body = filter(ctx, envelope(ctx, out, t, peak, 0.28, 0.004), 'lowpass', [[0, 5200], [0.2, 900]], t);
  osc(ctx, body, 'sawtooth', [[0, freq * 1.01], [0.03, freq]], t, 0.28);
};
/** Air: a blade, or something flying by. */
const swish = (ctx: BaseAudioContext, out: AudioNode, t: number, from: number, to: number, seconds: number, peak: number) => {
  noise(ctx, filter(ctx, envelope(ctx, out, t, peak, seconds, seconds * 0.3), 'bandpass', [[0, from], [seconds, to]], t, 1.6), t, seconds);
};
const thud = (ctx: BaseAudioContext, out: AudioNode, t: number, freq: number, peak: number, seconds = 0.16) => {
  osc(ctx, envelope(ctx, out, t, peak, seconds, 0.004), 'sine', [[0, freq * 1.9], [seconds * 0.5, freq]], t, seconds);
};
const glide = (ctx: BaseAudioContext, out: AudioNode, t: number, pitch: Curve, peak: number, type: OscillatorType = 'sine') => {
  const seconds = pitch[pitch.length - 1][0];
  osc(ctx, envelope(ctx, out, t, peak, seconds, 0.02, seconds * 0.5), type, pitch, t, seconds);
};
const cowbell = (ctx: BaseAudioContext, out: AudioNode, t: number, peak = 0.1) => {
  const f = filter(ctx, envelope(ctx, out, t, peak, 0.22, 0.003), 'bandpass', [[0, 1100]], t, 1.2);
  osc(ctx, f, 'square', [[0, 562]], t, 0.22);
  osc(ctx, f, 'square', [[0, 845]], t, 0.22);
};
const tambourine = (ctx: BaseAudioContext, out: AudioNode, t: number, peak = 0.09) => {
  noise(ctx, filter(ctx, envelope(ctx, out, t, peak, 0.13, 0.003), 'highpass', [[0, 6500]], t), t, 0.13);
};

// ------------------------------------------------------------------ voices

/** Two resonances of a throat over a buzzing voice. */
function voice(ctx: BaseAudioContext, out: AudioNode, t: number, pitch: Curve, throat: [Curve, Curve], peak: number, attack: number) {
  const seconds = pitch[pitch.length - 1][0];
  const g = envelope(ctx, out, t, peak, seconds, attack, seconds * 0.45);
  const low = filter(ctx, g, 'bandpass', throat[0], t, 3.5), high = filter(ctx, g, 'bandpass', throat[1], t, 6);
  const o = osc(ctx, low, 'sawtooth', pitch, t, seconds);
  o.connect(high);
  return { o, g, seconds };
}

const moo: Paint = (ctx, out, t) => {
  voice(ctx, out, t, [[0, 128], [0.2, 172], [0.65, 164], [0.95, 118]], [[[0, 260], [0.25, 620], [0.95, 380]], [[0, 700], [0.25, 1150], [0.95, 800]]], 0.95, 0.09);
};
const oink: Paint = (ctx, out, t) => {
  [0, 0.21].forEach((at, i) => {
    const s = t + at;
    const { o, g } = voice(ctx, out, s, [[0, 210], [0.06, 330 + i * 40], [0.17, 170]], [[[0, 650], [0.08, 1000], [0.17, 600]], [[0, 1900], [0.17, 1500]]], 0.85, 0.015);
    // the snort: the pitch rattles
    const rattle = ctx.createGain();
    rattle.gain.value = 55;
    rattle.connect(o.frequency);
    osc(ctx, rattle, 'square', [[0, 58]], s, 0.17);
    noise(ctx, filter(ctx, g, 'bandpass', [[0, 1300]], s, 2), s, 0.12);
  });
};
const gobble: Paint = (ctx, out, t) => {
  // short, quick syllables, falling
  for (let i = 0; i < 7; i++) {
    const s = t + 0.05 + i * 0.075, f = 640 - i * 34;
    voice(ctx, out, s, [[0, f * 0.75], [0.025, f], [0.07, f * 0.6]], [[[0, 900], [0.07, 700]], [[0, 2100], [0.07, 1700]]], 0.75 - i * 0.05, 0.008);
  }
};
const scarecrow: Paint = (ctx, out, t) => {
  for (let i = 0; i < 3; i++) swish(ctx, out, t + i * 0.09, 3200, 5200, 0.1, 0.12); // straw
  glide(ctx, out, t + 0.12, [[0, 900], [0.14, 1500], [0.3, 1250], [0.46, 1900]], 0.12); // and a whistle
};
const rev: Paint = (ctx, out, t) => {
  const g = envelope(ctx, out, t, 0.17, 0.95, 0.05, 0.5);
  const f = filter(ctx, g, 'lowpass', [[0, 420], [0.3, 1100], [0.95, 420]], t, 2);
  osc(ctx, f, 'sawtooth', [[0, 48], [0.3, 104], [0.55, 88], [0.95, 52]], t, 0.95);
  osc(ctx, f, 'square', [[0, 24], [0.3, 52], [0.55, 44], [0.95, 26]], t, 0.95);
};
const VOICES: Partial<Record<SymbolId, Paint>> = { cow: moo, pig: oink, turkey: gobble, wild: scarecrow, bonus: rev };

/** Major scale up from D, for everything that climbs. */
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19];
const step = (i: number, base = 587) => base * 2 ** (SCALE[Math.min(Math.max(i, 0), SCALE.length - 1)] / 12);

// ------------------------------------------------------------------ the tractor's engine

interface Engine { gain: GainNode; tone: BiquadFilterNode; oscs: OscillatorNode[]; ctx: BaseAudioContext; speed: number }
let running: Engine | null = null;

function stopEngine() {
  const e = running;
  running = null;
  if (!e) return;
  const t = e.ctx.currentTime;
  e.gain.gain.cancelScheduledValues(t);
  e.gain.gain.setTargetAtTime(0, t, 0.08);
  e.oscs.forEach((o) => o.stop(t + 0.5));
}

const play = (paint: Paint) => sound.playEffect(paint);

export const sfx = {
  // -- reels
  spinStart(): void {
    sound.resumeAudio();
    sound.startReelSpinLoop();
  },
  reelStop(): void { sound.playReelStop(); },
  spinStop(): void { sound.stopReelSpinLoop(); },
  /** A tractor landed: a higher note each time. */
  tractor(nth: number): void {
    sound.playSymbolHit(nth);
    play(rev);
  },
  bet(up: boolean): void { play((c, o, t) => { note(c, o, t, up ? 660 : 520, 0.14, 0.08); note(c, o, t + 0.05, up ? 880 : 390, 0.14, 0.1); }); },
  /** TURBO, AUTO and START. */
  press(): void { play((c, o, t) => { thud(c, o, t, 240, 0.25, 0.07); note(c, o, t + 0.03, 1175, 0.1, 0.12); }); },

  // -- combos
  win(big: boolean): void {
    if (big) sound.playCelebration('BIG WIN');
    else sound.playWinChime();
  },
  /** Characters on a winning line: each kind calls once, over a few bars of banjo while they dance. */
  dance(ids: Iterable<SymbolId>): void {
    play((c, o, t) => {
      [...new Set(ids)].forEach((id, i) => VOICES[id]?.(c, o, t + 0.08 + i * 0.3));
      [0, 4, 7, 9, 7, 4, 7, 12].forEach((n, i) => pluck(c, o, t + i * 0.13, 294 * 2 ** (n / 12), 0.1));
    });
  },
  /** The COMBO sign: higher with every combo. */
  combo(nth: number): void {
    play((c, o, t) => {
      swish(c, o, t, 500, 2600, 0.2, 0.2);
      [0, 2, 4].forEach((n, i) => pluck(c, o, t + 0.12 + i * 0.07, step(nth - 1 + n), 0.2));
    });
  },
  slice(): void { play((c, o, t) => { swish(c, o, t, 2200, 7000, 0.13, 0.35); note(c, o, t + 0.04, 3520, 0.05, 0.16, 'sine'); }); },
  splat(): void {
    play((c, o, t) => {
      noise(c, filter(c, envelope(c, o, t, 0.5, 0.2, 0.004), 'lowpass', [[0, 2600], [0.2, 260]], t, 5), t, 0.2);
      thud(c, o, t, 105, 0.35);
      [0.09, 0.14, 0.2].forEach((at, i) => glide(c, o, t + at, [[0, 500 + i * 160], [0.05, 950 + i * 160]], 0.07)); // drips
    });
  },
  /** The fruit panes crumble. */
  crumble(): void {
    play((c, o, t) => {
      noise(c, filter(c, envelope(c, o, t, 0.28, 0.4, 0.05), 'bandpass', [[0, 3000], [0.4, 900]], t, 0.8), t, 0.4);
      for (let i = 0; i < 7; i++) note(c, o, t + 0.04 + i * 0.045 + Math.random() * 0.02, 1500 + Math.random() * 1700, 0.045, 0.06);
    });
  },
  burst(): void { sound.playBurst(); },
  /** Symbols that fell land, one reel after the other. */
  land(col: number): void { play((c, o, t) => { thud(c, o, t, 120 + col * 12, 0.2, 0.12); swish(c, o, t, 900, 500, 0.05, 0.1); }); },

  // -- FREE % meter
  meterUp(percent: number): void {
    play((c, o, t) => {
      const top = 420 + percent * 9;
      glide(c, o, t, [[0, top * 0.6], [0.45, top]], 0.13, 'triangle');
      note(c, o, t + 0.42, top * 1.5, 0.12, 0.3, 'sine');
    });
  },
  meterFull(): void { play((c, o, t) => [0, 2, 4, 7, 9].forEach((n, i) => note(c, o, t + 0.4 + i * 0.07, step(n, 784), 0.18, 0.4))); },
  meterEmpty(): void { play((c, o, t) => glide(c, o, t, [[0, 420], [0.4, 170]], 0.13, 'triangle')); },

  // -- Free Spins
  feature(): void { sound.playCardFanfare('start'); },
  /** The cast jumps in. */
  cast(): void { play((c, o, t) => [moo, oink, gobble].forEach((call, i) => call(c, o, t + 1.5 + i * 0.75))); },
  spinsLeft(): void { play((c, o, t) => { pluck(c, o, t, 587, 0.18); pluck(c, o, t + 0.08, 880, 0.18); }); },
  cheer(): void {
    play((c, o, t) => { for (let i = 0; i < 8; i++) { tambourine(c, o, t + i * 0.13, i % 2 ? 0.07 : 0.13); if (i % 2 === 0) cowbell(c, o, t + i * 0.13); } });
  },
  count(nth: number): void { sound.playCoinTick(nth); },
  ding(): void { sound.playCoinDing(); },
  total(): void { sound.playCardFanfare('total'); },

  // -- Treasure Run
  /** Three tractors: the horn every game has for its bonus. */
  bonus(): void { sound.playWinHorn(); },
  /** Something springs into view. */
  pop(nth = 0): void { play((c, o, t) => glide(c, o, t, [[0, 260 + nth * 45], [0.09, 620 + nth * 70]], 0.16)); },
  choose(): void { play((c, o, t) => { pluck(c, o, t, 587, 0.2); pluck(c, o, t + 0.14, 784, 0.2); pluck(c, o, t + 0.28, 1175, 0.2); }); },
  chosen(): void { play((c, o, t) => { [0, 4, 7].forEach((n, i) => note(c, o, t + i * 0.06, step(n, 784), 0.18, 0.28)); rev(c, o, t + 0.12); }); },
  /** The scoreboard drops in on its chains. */
  board(): void {
    play((c, o, t) => {
      for (let i = 0; i < 6; i++) note(c, o, t + i * 0.045, 1900 + Math.random() * 900, 0.05, 0.05, 'square');
      thud(c, o, t + 0.3, 95, 0.4, 0.2);
    });
  },
  fruit(nth: number): void {
    sound.playCoinTick(nth % 8);
    play((c, o, t) => { noise(c, filter(c, envelope(c, o, t, 0.25, 0.1, 0.003), 'lowpass', [[0, 2400], [0.1, 400]], t, 4), t, 0.1); });
  },
  /** The farmer punches the air. */
  yeehaw(): void { play((c, o, t) => glide(c, o, t, [[0, 700], [0.12, 1250], [0.24, 820], [0.6, 2100]], 0.14)); },
  crash(): void {
    sound.playShakeRattle();
    play((c, o, t) => {
      noise(c, filter(c, envelope(c, o, t, 0.8, 0.5, 0.003), 'lowpass', [[0, 4200], [0.5, 200]], t), t, 0.5);
      thud(c, o, t, 62, 0.6, 0.4);
      [0.02, 0.07, 0.15, 0.24].forEach((at) => thud(c, o, t + at, 300 + Math.random() * 260, 0.25, 0.06)); // planks
      glide(c, o, t + 0.1, [[0, 300], [0.35, 950], [0.8, 260]], 0.12); // up in the air and down again
    });
  },
  /** Back on its wheels. */
  bump(): void { play((c, o, t) => { thud(c, o, t, 70, 0.55, 0.25); swish(c, o, t, 700, 250, 0.2, 0.25); }); },
  /** The engine while the farm track is on: 0 idles, 1 is full speed. Call it as often as wanted. */
  engine(speed: number): void {
    if (!running) {
      play((ctx, out, t) => {
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, t);
        gain.connect(out);
        const tone = ctx.createBiquadFilter();
        tone.type = 'lowpass';
        tone.Q.value = 2;
        tone.connect(gain);
        const oscs = (['sawtooth', 'square'] as const).map((type) => {
          const o = ctx.createOscillator();
          o.type = type;
          o.connect(tone);
          o.start(t);
          return o;
        });
        running = { gain, tone, oscs, ctx, speed: -1 };
      });
    }
    const e = running as Engine | null;
    if (!e || Math.abs(speed - e.speed) < 0.04) return;
    e.speed = speed;
    const t = e.ctx.currentTime;
    e.gain.gain.setTargetAtTime(0.05 + 0.06 * speed, t, 0.12);
    e.tone.frequency.setTargetAtTime(380 + 520 * speed, t, 0.12);
    e.oscs.forEach((o, i) => o.frequency.setTargetAtTime((44 + 46 * speed) / (i + 1), t, 0.12));
  },
  engineOff: stopEngine,
  quiet(): void {
    sound.stopReelSpinLoop();
    stopEngine();
  },
};
