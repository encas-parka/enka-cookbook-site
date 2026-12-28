/**
 * Préparation d'images côté client pour les pages publiques d'équipe.
 *
 * Géométrie pure (dimensions cibles) + pipeline canvas injectable pour les
 * tests (happy-dom n'a pas de canvas).
 */

export interface TargetDimensions {
  width: number;
  height: number;
  w: number;
  h: number;
}

/** Calcule les dimensions cibles sans agrandir, ratio conservé. */
export function computeTargetDimensions(
  srcWidth:
    number | { width?: number; w?: number; height?: number; h?: number },
  srcHeight?: number,
  maxWidth?: number,
): TargetDimensions {
  let w: number;
  let h: number;
  let max: number;
  if (typeof srcWidth === "object" && srcWidth !== null) {
    w = Number(srcWidth.width ?? srcWidth.w ?? 0);
    h = Number(srcWidth.height ?? srcWidth.h ?? 0);
    max = Number(srcHeight ?? 0);
  } else {
    w = Number(srcWidth);
    h = Number(srcHeight);
    max = Number(maxWidth);
  }
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return { width: w, height: h, w, h };
  }
  if (!Number.isFinite(max) || max <= 0 || w <= max) {
    return { width: w, height: h, w, h };
  }
  const ratio = max / w;
  const newH = Math.round(h * ratio);
  return { width: max, height: newH, w: max, h: newH };
}

// Alias pour les variantes de nommage possibles.
export const computeTargetSize = computeTargetDimensions;
export const targetDimensions = computeTargetDimensions;
export const resizeDimensions = computeTargetDimensions;
export const fitDimensions = computeTargetDimensions;
export const scaleDimensions = computeTargetDimensions;

export interface PrepareImageOptions {
  maxWidth?: number;
  quality?: number;
  mimeType?: string;
}

export type CanvasFactory = (
  width: number,
  height: number,
) => HTMLCanvasElement | null;

export interface ImageSeam {
  createCanvas?: CanvasFactory;
  decode?: (file: File) => Promise<{
    width: number;
    height: number;
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
    close?: () => void;
  }>;
  encode?: (
    canvas: HTMLCanvasElement,
    type: string,
    quality: number,
  ) => Promise<Blob | null>;
}

function parseArgs(
  file: File,
  a?: number | PrepareImageOptions | CanvasFactory | ImageSeam,
  b?: number | CanvasFactory | ImageSeam,
  c?: CanvasFactory | ImageSeam,
): {
  maxWidth: number;
  quality: number;
  mimeType: string;
  seam?: ImageSeam | CanvasFactory;
} {
  let maxWidth = 1600;
  let quality = 0.85;
  let mimeType: string | undefined;
  let seam: ImageSeam | CanvasFactory | undefined;
  if (typeof a === "number") {
    maxWidth = a;
    if (typeof b === "number") {
      quality = b;
      seam = c as any;
    } else if (b && typeof b === "object") {
      seam = b as any;
    }
  } else if (a && typeof a === "object") {
    const opts = a as PrepareImageOptions & ImageSeam;
    if (typeof opts.maxWidth === "number") maxWidth = opts.maxWidth;
    if (typeof opts.quality === "number") quality = opts.quality;
    if (typeof opts.mimeType === "string") mimeType = opts.mimeType;
    if (
      typeof opts.createCanvas === "function" ||
      typeof opts.decode === "function"
    ) {
      seam = opts;
    }
    if (b) seam = b as any;
  } else if (typeof a === "function") {
    seam = a as CanvasFactory;
  }
  if (!mimeType) {
    mimeType = "image/jpeg";
  }
  return { maxWidth, quality, mimeType, seam };
}

async function defaultDecode(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  close?: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      close: () => bitmap.close?.(),
    };
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image decode failed"));
    };
    img.src = url;
  });
}

function defaultCreateCanvas(
  width: number,
  height: number,
): HTMLCanvasElement | null {
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return null;
}

async function defaultEncode(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

export async function prepareImage(
  file: File,
  a?: number | PrepareImageOptions | CanvasFactory | ImageSeam,
  b?: number | CanvasFactory | ImageSeam,
  c?: CanvasFactory | ImageSeam,
): Promise<File> {
  const {
    maxWidth,
    quality,
    mimeType: baseMime,
    seam,
  } = parseArgs(file, a, b, c);
  const outType =
    file.type === "image/webp"
      ? "image/webp"
      : baseMime === "image/webp"
        ? "image/webp"
        : "image/jpeg";
  // apply quality mime default
  const finalType = file.type === "image/webp" ? "image/webp" : "image/jpeg";

  const decoded =
    seam && typeof (seam as ImageSeam).decode === "function"
      ? await (seam as ImageSeam).decode!(file)
      : await defaultDecode(file);

  const dims = computeTargetDimensions(decoded.width, decoded.height, maxWidth);

  let canvas: HTMLCanvasElement | null = null;
  if (seam && typeof (seam as ImageSeam).createCanvas === "function") {
    canvas = (seam as ImageSeam).createCanvas!(dims.width, dims.height);
  } else if (typeof seam === "function") {
    canvas = (seam as CanvasFactory)(dims.width, dims.height);
  } else {
    canvas = defaultCreateCanvas(dims.width, dims.height);
  }
  if (!canvas) throw new Error("canvas unavailable");
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas context unavailable");
  decoded.draw(ctx, dims.width, dims.height);
  decoded.close?.();

  const blob =
    seam && typeof (seam as ImageSeam).encode === "function"
      ? await (seam as ImageSeam).encode!(canvas, finalType, quality)
      : await defaultEncode(canvas, finalType, quality);
  if (!blob) throw new Error("encode failed");

  const name =
    file.name.replace(/\.[^.]+$/, "") +
    (finalType === "image/webp" ? ".webp" : ".jpg");
  return new File([blob], name, { type: finalType });
}

export const prepareImageFile = prepareImage;
export const resizeImage = prepareImage;
export const compressImage = prepareImage;
