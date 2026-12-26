// Asset manifest: every image the game can show, with its file name and display size.
//
// Most files are loaded from `${options.assetPath}/${file}@{1|2}x.${ext}`, e.g. background/backdrop@2x.webp;
// the game picks @1x or @2x from the screen (see README) and tries the other if one is missing.
// Entries marked `single` have one file, `${options.assetPath}/${file}.${ext}`, e.g. symbols/K.webp,
// decoded at the size the screen needs. A missing file falls back to the built-in placeholder
// drawing for that key, so the game always runs, with or without final art.
// Images are fitted INSIDE `size` (design pixels, the 1366x768 layout) keeping their aspect ratio,
// like CSS object-fit: contain.

export type AssetGroup =
  /** Needed for the first frame. */
  | 'core'
  /** Loaded after the game is on screen (spin blur, effects). Until then a fallback is used. */
  | 'deferred';

export interface AssetEntry {
  /** Key the code refers to. */
  key: string;
  /** Path under assetPath, without resolution suffix or extension. */
  file: string;
  /** Display box in design pixels, [width, height]: the image is fitted inside it (contain). @1x files should be this size, @2x twice it. */
  size: [number, number];
  group: AssetGroup;
  /** What the artist should draw. */
  note: string;
  /** File extension. Default 'webp'. */
  ext?: 'webp' | 'png' | 'jpg';
  /** No file: drawn by placeholders.ts. */
  drawn?: boolean;
  /** One file without an @1x/@2x suffix. */
  single?: boolean;
}

/**
 * Symbol id (as used by the engine) to file name under symbols/. Each is one square, transparent
 * image (symbols/K.webp), plus a motion-blur copy (symbols/K_blur.webp) for spinning reels.
 * Made from the delivered symbol sheet (its scripts/symbols.py).
 */
export const SYMBOL_FILES: Record<string, string> = {
  dragon: 'dragon',
  phoenix: 'phoenix',
  tiger: 'tiger',
  pig: 'pig',
  jade: 'jade',
  K: 'K',
  Q: 'Q',
  J: 'J',
  '8': '8',
  wild: 'coin',
};

/**
 * The box a symbol is fitted into (contain), centred in its reel cell: one cell, i.e. the column
 * spacing (REEL_PITCH x the painted column width) by the row height, in design px. The supplied
 * symbol images have this shape, with the art leaving a 7 px gap to the neighbouring cells.
 */
export const SYMBOL_SIZE: [number, number] = [177.4, 153.6];

export const symbolKey = (id: string, blur = false) => `sym_${id}${blur ? '_blur' : ''}`;

export const ASSET_MANIFEST: AssetEntry[] = [
  {
    key: 'backdrop',
    file: 'background/backdrop',
    size: [1366, 768],
    group: 'core',
    note: 'The whole blue-and-gold scene: reel frame with its 5 strips, lanterns, and the control bar with its '
      + 'buttons and value slots (painted empty; the game writes the text). @2x is 2688x1512. If the frame or '
      + 'buttons move, update the fractions in layout.ts.',
  },
  { key: 'title', file: 'ui/title', size: [190, 44], group: 'core', drawn: true, note: 'Game logo for the middle cartouche of the top bar, transparent background.' },
  { key: 'coin', file: 'fx/coin', size: [64, 64], group: 'deferred', drawn: true, note: 'Coin particle for win celebrations.' },
  ...Object.entries(SYMBOL_FILES).flatMap(([id, file]): AssetEntry[] => [
    { key: symbolKey(id), file: `symbols/${file}`, single: true, size: SYMBOL_SIZE, group: 'core', note: `Symbol "${id}", reel-cell shaped, transparent background.` },
    { key: symbolKey(id, true), file: `symbols/${file}_blur`, single: true, size: SYMBOL_SIZE, group: 'deferred', note: `Symbol "${id}" with vertical motion blur, shown while reels spin.` },
  ]),
];
