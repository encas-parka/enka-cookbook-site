/**
 * Préparation d'images côté client pour les pages publiques d'équipe.
 */

export function computeTargetDimensions(
  width: number,
  height: number,
  maxWidth: number,
): { width: number; height: number } {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return { width, height };
  }
  const largest = Math.max(width, height);
  if (!Number.isFinite(maxWidth) || maxWidth <= 0 || largest <= maxWidth) {
    return { width, height };
  }
  const ratio = maxWidth / largest;
  return {
    width: Math.round(width * ratio),
    height: Math.round(height * ratio),
  };
}

export interface PrepareImageOptions {
  quality?: number;
}

export async function prepareImage(
  file: File,
  maxWidth: number,
  options: PrepareImageOptions = {},
): Promise<File> {
  const quality = options.quality ?? 0.85;
  const outType = file.type === "image/webp" ? "image/webp" : "image/jpeg";
  try {
    if (typeof createImageBitmap !== "function") return file;
    const bitmap = await createImageBitmap(file);
    const dims = computeTargetDimensions(bitmap.width, bitmap.height, maxWidth);
    const canvas = document.createElement("canvas");
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close?.();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, dims.width, dims.height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), outType, quality);
    });
    if (!blob) return file;
    const name =
      file.name.replace(/\.[^.]+$/, "") +
      (outType === "image/webp" ? ".webp" : ".jpg");
    return new File([blob], name, { type: outType });
  } catch {
    return file;
  }
}
