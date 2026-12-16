/**
 * The home page card animations' pictures: downloads a card's one joined file (made by
 * scripts/pack-card-frames.mjs — its 16 frames one after another, untouched) and splits it again.
 *
 * Downloads run a few at a time, the cards on screen first and from the left, so the first cards are complete as early
 * as possible instead of all of them slowly together. What's downloaded is kept (still compressed, at
 * most ~16 MB for every game), so a card scrolled back to, or the page after a game, starts at once.
 */
const AT_ONCE = 2;

interface Job {
  url: string;
  urgent: boolean;
  order: number;
  promise: Promise<Blob[]>;
  run: () => Promise<void>;
}
const jobs = new Map<string, Job>();
const queue: Job[] = [];
let running = 0;

function split(bytes: ArrayBuffer): Blob[] {
  const view = new DataView(bytes);
  const frames: Blob[] = [];
  let at = 0;
  while (at + 12 <= bytes.byteLength) {
    // "RIFF", then this picture's length
    if (view.getUint32(at) !== 0x52494646) throw new Error("not a card frames file");
    const size = view.getUint32(at + 4, true) + 8;
    if (at + size > bytes.byteLength) throw new Error("card frames file is cut off");
    frames.push(new Blob([new Uint8Array(bytes, at, size)], { type: "image/webp" }));
    at += size;
  }
  if (frames.length < 2) throw new Error("not enough frames to animate");
  return frames;
}

function next() {
  while (running < AT_ONCE && queue.length) {
    queue.sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.order - b.order);
    const job = queue.shift()!;
    running += 1;
    void job.run().finally(() => {
      running -= 1;
      next();
    });
  }
}

/** A card's frames, in order. `order`: its place in the row. `urgent`: it's on screen — before any
 * others still waiting. */
export function loadCardFrames(url: string, order: number, urgent: boolean): Promise<Blob[]> {
  const known = jobs.get(url);
  if (known) {
    if (urgent) known.urgent = true;
    return known.promise;
  }
  let resolve!: (frames: Blob[]) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<Blob[]>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  promise.catch(() => {}); // a failed early download isn't an error by itself
  const job: Job = {
    url,
    urgent,
    order,
    promise,
    run: async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
        resolve(split(await res.arrayBuffer()));
      } catch (err) {
        jobs.delete(url); // may be tried again later
        reject(err);
      }
    },
  };
  jobs.set(url, job);
  queue.push(job);
  window.setTimeout(next, 0); // all cards asking at this moment are in the queue before the first starts
  return promise;
}
