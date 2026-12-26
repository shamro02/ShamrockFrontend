// Asset manifest. Every path is relative to options.assetPath. Any file that is missing (or when no assetPath
// is given) falls back to the built-in vector art and synthesised sound, so the game always runs.
//
// For artists: drop final files at these paths under the asset folder. Recommended budgets for iPhone Safari:
//   images/logo.webp        <= 512x256,  < 60 KB   (transparent; replaces the vector logo)
//   images/background.webp  <= 1280x1280, < 150 KB (opaque; covers the screen behind the table)
//   sounds/*.m4a            AAC, mono, 44.1 kHz, < 30 KB each (mp3 also works; Safari has no Ogg Vorbis)
// Keep every texture at or below 2048 px on its longest side.
import { Assets } from 'pixi.js';

export const ASSET_MANIFEST = Object.freeze({
  textures: Object.freeze({
    logo: 'images/logo.webp',
    background: 'images/background.webp',
  }),
  sounds: Object.freeze({
    tap: 'sounds/tap.m4a',
    start: 'sounds/start.m4a',
    ball: 'sounds/ball.m4a',
    hit: 'sounds/hit.m4a',
    win: 'sounds/win.m4a',
  }),
});

const join = (base, path) => `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;

/**
 * Loads the textures listed in the manifest (merged with any overrides) from `assetPath`.
 * @returns {Promise<{ textures: Record<string, import('pixi.js').Texture>, sounds: Record<string, string>, urls: string[] }>}
 */
export async function loadAssets(assetPath, overrides = {}) {
  if (!assetPath) return { textures: {}, sounds: {}, urls: [] };
  const textures = { ...ASSET_MANIFEST.textures, ...overrides.textures };
  const sounds = { ...ASSET_MANIFEST.sounds, ...overrides.sounds };
  const loaded = {};
  const urls = [];
  await Promise.all(Object.entries(textures).map(async ([key, path]) => {
    if (!path) return;
    const url = join(assetPath, path);
    try {
      // Check first, so a missing file is a quiet fallback rather than a loader error.
      const head = await fetch(url, { method: 'HEAD' });
      if (!head.ok) return;
      loaded[key] = await Assets.load(url);
      urls.push(url);
    } catch { /* fall back to vector art */ }
  }));
  const soundUrls = Object.fromEntries(Object.entries(sounds).filter(([, p]) => p).map(([k, p]) => [k, join(assetPath, p)]));
  return { textures: loaded, sounds: soundUrls, urls };
}

/** Frees the GPU and cache memory of textures loaded by loadAssets. */
export async function unloadAssets(urls) {
  await Promise.all(urls.map((u) => Assets.unload(u).catch(() => {})));
}
