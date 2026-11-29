/**
 * iPhone HEIC photos: GalleryKit ships no HEVC decoder (patent licensing). Instead the browser
 * converts them with the operating system's own decoder where it can (Safari on macOS and iOS),
 * producing a high-quality JPEG with orientation applied. Elsewhere the file is rejected with
 * instructions. Note: camera metadata (date, lens) isn't carried over in the conversion.
 */

export const HEIC_HELP =
  "This browser can't read iPhone HEIC photos. Use Safari, or export them as JPEG (Photos → File → Export).";

export function isHeic(file: File): boolean {
  return /\.(heic|heif)$/i.test(file.name) || /^image\/hei[cf]/i.test(file.type);
}

export async function heicToJpeg(file: File): Promise<File | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.93),
    );
    if (!blob || blob.size === 0) return null;
    // Same name and timestamp, so re-adding the same photo still resumes instead of duplicating.
    return new File([blob], file.name.replace(/\.(heic|heif)$/i, "") + ".jpg", {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    return null;
  } finally {
    bitmap.close();
  }
}
