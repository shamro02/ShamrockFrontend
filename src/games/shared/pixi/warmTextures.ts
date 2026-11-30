import "pixi.js/prepare"; // adds renderer.prepare (uploading textures to the GPU ahead of time)
import { PrepareBase, type Application, type Texture } from "pixi.js";
import { texturesSinceGameMounted } from "./textureCleanup";

/** The longest the loading screen waits for the upload (a slow device still gets in). */
const WARM_TIMEOUT_MS = 6000;
/** Textures uploaded per frame while warming (Pixi's default is 4). */
const UPLOADS_PER_FRAME = 24;

/**
 * Uploads every texture the game has loaded since it opened (trackGameTextures) to the GPU — call it
 * while the loading screen is still up, right before the game says it's ready. Without it, each
 * texture is uploaded the first time it's drawn: the first spin then shows the reels' symbols (and
 * their blurred versions) for the first time and stutters while dozens of them upload at once —
 * what made a game's first spin feel slow, most of all on slower phones.
 * Never throws; gives up after WARM_TIMEOUT_MS.
 */
export async function warmGameTextures(app: Application | null | undefined): Promise<void> {
  const prepare = (app?.renderer as unknown as { prepare?: { upload: (r: Texture[]) => Promise<void> } } | undefined)?.prepare;
  if (!prepare) return;
  const textures = texturesSinceGameMounted().filter((t) => !t.destroyed);
  if (textures.length === 0) return;
  const before = PrepareBase.uploadsPerFrame;
  PrepareBase.uploadsPerFrame = UPLOADS_PER_FRAME;
  try {
    await Promise.race([prepare.upload(textures), new Promise<void>((resolve) => window.setTimeout(resolve, WARM_TIMEOUT_MS))]);
  } catch {
    /* an upload failing only means that texture uploads when first drawn, as before */
  } finally {
    PrepareBase.uploadsPerFrame = before;
  }
}
