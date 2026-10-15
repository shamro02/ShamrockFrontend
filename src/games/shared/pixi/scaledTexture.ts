import { Texture } from "pixi.js";

/** Texture at `scale` of the art's own size (1 = full size). Below 1 it's drawn through a
 * canvas first, so only the smaller copy is ever uploaded to the GPU. Sprites that fit themselves
 * to a box from the texture's size draw at the same on-screen size either way. */
export function makeScaledTexture(img: HTMLImageElement, scale: number): Texture {
  if (scale >= 0.98) return Texture.from(img);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return Texture.from(img);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return Texture.from(canvas);
}
