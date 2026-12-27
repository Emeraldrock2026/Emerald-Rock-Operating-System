/**
 * Turns any chosen picture into a small, square, greyscale JPEG in the browser. The colour original never leaves the
 * device: only the greyscale copy is stored, shown and printed. Browser-only; call from an event handler.
 */
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const PHOTO_SIDE = 480;

/** Luminance of each pixel, written back to all three channels. */
export function greyPixels(data: Uint8ClampedArray): void {
  for (let i = 0; i < data.length; i += 4) {
    const y = Math.round(0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0));
    data[i] = y; data[i + 1] = y; data[i + 2] = y;
  }
}

export async function toGreyJpeg(file: Blob, side: number = PHOTO_SIDE): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Choose a JPEG, PNG or WebP picture.");
  if (file.size > PHOTO_MAX_BYTES) throw new Error("That picture is larger than 8 MB. Choose a smaller one.");
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error("That file couldn't be read as a picture."); }
  const crop = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(side, crop);
  const canvas = document.createElement("canvas");
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx || size < 1) throw new Error("That file couldn't be read as a picture.");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, size, size);
  ctx.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, size, size);
  bitmap.close();
  const image = ctx.getImageData(0, 0, size, size);
  greyPixels(image.data);
  ctx.putImageData(image, 0, 0);
  const out = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!out) throw new Error("That picture couldn't be prepared.");
  return out;
}
