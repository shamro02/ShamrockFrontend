// Sound for one game instance. Uses the decoded files from the asset manifest when present, otherwise small
// synthesised effects, so local development needs no audio files at all.

const SYNTH = {
  tap: (t) => t(520, 0, 0.06, 'triangle', 0.12),
  start: (t) => [392, 523, 659].forEach((f, i) => t(f, i * 0.08, 0.16, 'triangle', 0.12)),
  ball: (t) => t(300, 0, 0.04, 'square', 0.025),
  hit: (t) => { t(880, 0, 0.1, 'square', 0.05); t(1320, 0.05, 0.12, 'square', 0.05); },
  win: (t) => [523, 659, 784, 1047].forEach((f, i) => t(f, i * 0.09, 0.2, 'triangle', 0.14)),
};

export function createAudio({ enabled = true } = {}) {
  let ctx = null;
  let files = {};
  const buffers = new Map(); // name -> AudioBuffer
  let pending = null;
  let dead = false;

  const tone = (freq, at, length, type, volume) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = ctx.currentTime + at;
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + length);
  };

  /** Fetches and decodes the sound files once the context exists (after the first tap, as Safari requires). */
  const loadFiles = () => {
    pending ??= Promise.all(Object.entries(files).map(async ([name, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const data = await res.arrayBuffer();
        if (ctx) buffers.set(name, await ctx.decodeAudioData(data));
      } catch { /* missing or unsupported file: the synthesised effect plays instead */ }
    }));
  };

  return {
    enabled,
    /** Sound file URLs by effect name (from the asset manifest). Loaded after the first tap. */
    setFiles(urls) {
      files = { ...urls };
      pending = null;
      if (ctx) loadFiles();
    },
    play(name) {
      if (!this.enabled || dead) return;
      // Browsers only allow audio after a tap or key press, which is always what gets us here.
      if (!ctx) {
        const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        loadFiles();
      }
      if (ctx.state === 'suspended') ctx.resume();
      const buffer = buffers.get(name);
      if (buffer) {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        src.start();
      } else {
        SYNTH[name]?.(tone);
      }
    },
    destroy() {
      dead = true;
      buffers.clear();
      ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}
