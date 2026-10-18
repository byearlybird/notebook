// Wide enough for a full-width banner on a high-density laptop screen.
const MAX_EDGE_PX = 1600;
const JPEG_QUALITY = 0.85;

/**
 * A photo resized to fit MAX_EDGE_PX, as a JPEG. A phone photo is several
 * megabytes, and every byte uploads once and downloads to each device; the app
 * only ever shows it at screen size. Rejects when the browser can't decode the
 * image.
 */
export async function shrinkPhoto(image: Blob): Promise<Blob> {
  // Applies the camera's orientation, so a portrait photo isn't stored on its side
  const bitmap = await createImageBitmap(image, { imageOrientation: "from-image" });
  const scale = Math.min(1, MAX_EDGE_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(
    Math.round(bitmap.width * scale),
    Math.round(bitmap.height * scale),
  );
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Couldn't resize the photo: the browser has no 2D canvas");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.convertToBlob({ type: "image/jpeg", quality: JPEG_QUALITY });
}
