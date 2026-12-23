/**
 * Builds a "Coming soon" lobby card from any picture, the same way the built-in ones are made
 * (public/symbols/comingSoon/): a tall 380×745 card with the picture across the middle at full width,
 * and a blurred, darkened copy of it filling the space above and below.
 *
 * The blur is a shrink-then-stretch (works in every browser, Safari included — canvas `filter` doesn't).
 * Saved as WebP, or JPEG where the browser can't write WebP (Safari).
 */
export const CARD_WIDTH = 380;
export const CARD_HEIGHT = 745;
/** Same darkening as the built-in cards' blurred fill. */
const FILL_DARKEN = 0.55;

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file isn't a picture this browser can open."));
    };
    img.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function makeComingSoonCard(file: Blob): Promise<Blob> {
  const img = await loadImage(file);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) throw new Error("That picture is empty.");

  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't make the card.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // the blurred fill: the picture covering the whole card, shrunk to a few pixels and stretched back
  const cover = Math.max(CARD_WIDTH / w, CARD_HEIGHT / h);
  const small = document.createElement("canvas");
  small.width = 16;
  small.height = Math.round((16 * CARD_HEIGHT) / CARD_WIDTH);
  const sctx = small.getContext("2d")!;
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = "high";
  const sScale = small.width / CARD_WIDTH;
  sctx.drawImage(img, ((CARD_WIDTH - w * cover) / 2) * sScale, ((CARD_HEIGHT - h * cover) / 2) * sScale, w * cover * sScale, h * cover * sScale);
  // stretched back in two steps, so it's a smooth blur rather than blocks
  const mid = document.createElement("canvas");
  mid.width = 64;
  mid.height = Math.round((64 * CARD_HEIGHT) / CARD_WIDTH);
  const mctx = mid.getContext("2d")!;
  mctx.imageSmoothingEnabled = true;
  mctx.imageSmoothingQuality = "high";
  mctx.drawImage(small, 0, 0, mid.width, mid.height);
  ctx.drawImage(mid, 0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.fillStyle = `rgba(0, 0, 0, ${FILL_DARKEN})`;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // the picture itself, across the middle (fitted inside the card if it's very tall)
  const fit = Math.min(CARD_WIDTH / w, CARD_HEIGHT / h);
  const dw = w * fit;
  const dh = h * fit;
  ctx.drawImage(img, (CARD_WIDTH - dw) / 2, (CARD_HEIGHT - dh) / 2, dw, dh);

  const webp = await toBlob(canvas, "image/webp", 0.9);
  if (webp && webp.type === "image/webp") return webp;
  const jpeg = await toBlob(canvas, "image/jpeg", 0.9);
  if (!jpeg) throw new Error("This browser can't make the card.");
  return jpeg;
}
