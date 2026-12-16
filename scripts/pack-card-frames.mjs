/**
 * Home page card animations: joins each card's frame pictures (public/symbols/<game>/mainCardSprite/
 * <prefix>-00.webp, -01 …) into ONE file beside them, <prefix>-all.webp, so a card needs one download
 * instead of 16. The pictures are put one after another exactly as they are — nothing is re-compressed.
 * Read back by src/pages/homepages/Home2/cardFrames.ts.
 *
 * Run it again after adding or changing a card's frames:   npm run pack:cards
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = "public/symbols";
for (const game of readdirSync(root)) {
  const dir = join(root, game, "mainCardSprite");
  if (!existsSync(dir)) continue;
  const frames = readdirSync(dir).filter((f) => /-\d\d\.webp$/.test(f)).sort();
  if (!frames.length) continue;
  const prefix = frames[0].replace(/-\d\d\.webp$/, "");
  const parts = frames.map((f) => {
    const b = readFileSync(join(dir, f));
    // a WebP says its own length (after "RIFF") — that's how the pictures are told apart again
    const size = b.readUInt32LE(4) + 8;
    if (!f.startsWith(prefix) || b.toString("latin1", 0, 4) !== "RIFF" || size > b.length) throw new Error(`${dir}/${f}: not usable`);
    return b.subarray(0, size);
  });
  const all = Buffer.concat(parts);
  writeFileSync(join(dir, `${prefix}-all.webp`), all);
  console.log(`${prefix}: ${frames.length} frames, ${Math.round(all.length / 1024)} KB`);
}
