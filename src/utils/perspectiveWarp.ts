import type { PageAdjustments, Point, Quad } from '../types';
import {
  applyHomography,
  computeHomography,
  estimateOutputSize,
  isFullFrameQuad,
  isValidQuad,
} from './geometry';
import { applyDocumentFilter } from './imageFilters';

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image'));
    img.src = src;
  });
}

/**
 * Warps a normalized quadrilateral from source image into a flat rectangular canvas using
 * bilinear interpolation over a 3x3 inverse homography matrix.
 */
function warpQuadToCanvas(
  img: HTMLImageElement,
  quad: Quad,
  maxDimension: number
): HTMLCanvasElement {
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;

  if (isFullFrameQuad(quad) || !isValidQuad(quad)) {
    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const w = Math.max(120, Math.round(srcW * scale));
    const h = Math.max(120, Math.round(srcH * scale));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    return c;
  }

  // Downscale source slightly if huge to keep warping snappy on mobile CPUs
  const srcScale = Math.min(1, Math.max(maxDimension * 1.1, 1800) / Math.max(srcW, srcH));
  const sw = Math.round(srcW * srcScale);
  const sh = Math.round(srcH * srcScale);
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = sw;
  srcCanvas.height = sh;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true })!;
  srcCtx.drawImage(img, 0, 0, sw, sh);
  const srcData = srcCtx.getImageData(0, 0, sw, sh).data;

  const { width: outW, height: outH } = estimateOutputSize(quad, srcW, srcH, maxDimension);
  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = outW;
  dstCanvas.height = outH;
  const dstCtx = dstCanvas.getContext('2d')!;
  const dstImg = dstCtx.createImageData(outW, outH);
  const dstData = dstImg.data;

  const srcPts: [Point, Point, Point, Point] = [
    { x: quad[0].x * (sw - 1), y: quad[0].y * (sh - 1) },
    { x: quad[1].x * (sw - 1), y: quad[1].y * (sh - 1) },
    { x: quad[2].x * (sw - 1), y: quad[2].y * (sh - 1) },
    { x: quad[3].x * (sw - 1), y: quad[3].y * (sh - 1) },
  ];
  const dstPts: [Point, Point, Point, Point] = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];

  const H = computeHomography(srcPts, dstPts);

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const p = applyHomography(H, x, y);
      const outIdx = (y * outW + x) * 4;

      if (p.x < 0 || p.x >= sw - 1 || p.y < 0 || p.y >= sh - 1) {
        dstData[outIdx] = 255;
        dstData[outIdx + 1] = 255;
        dstData[outIdx + 2] = 255;
        dstData[outIdx + 3] = 255;
        continue;
      }

      const x0 = Math.floor(p.x);
      const y0 = Math.floor(p.y);
      const fx = p.x - x0;
      const fy = p.y - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * sw + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + sw * 4;
      const i11 = i01 + 4;

      dstData[outIdx] = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
      dstData[outIdx + 1] =
        srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
      dstData[outIdx + 2] =
        srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
      dstData[outIdx + 3] = 255;
    }
  }

  dstCtx.putImageData(dstImg, 0, 0);
  return dstCanvas;
}

function rotateCanvas(
  source: HTMLCanvasElement,
  rotation: 0 | 90 | 180 | 270,
  straightenDeg: number
): HTMLCanvasElement {
  if (rotation === 0 && Math.abs(straightenDeg) < 0.1) return source;

  const swap = rotation === 90 || rotation === 270;
  const w = swap ? source.height : source.width;
  const h = swap ? source.width : source.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.rotate(((rotation + straightenDeg) * Math.PI) / 180);

  // Scale slightly when fine-straightening so corners don't show white triangles
  if (Math.abs(straightenDeg) >= 0.1) {
    const rad = Math.abs((straightenDeg * Math.PI) / 180);
    const boost = Math.cos(rad) + Math.sin(rad) * 1.12;
    ctx.scale(boost, boost);
  }
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return c;
}

export interface RenderPageResult {
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Full non-destructive page render pipeline:
 * Perspective Warp -> Rotate/Straighten -> Document Filter -> Signature Overlay.
 */
export async function renderProcessedPage(
  originalDataUrl: string,
  quad: Quad,
  adjustments: PageAdjustments,
  options?: {
    maxDimension?: number;
    jpegQuality?: number;
    signatureDataUrl?: string;
    signatureBox?: { x: number; y: number; width: number; height: number };
  }
): Promise<RenderPageResult> {
  const maxDimension = options?.maxDimension ?? 1400;
  const jpegQuality = options?.jpegQuality ?? 0.88;
  const img = await loadImageElement(originalDataUrl);

  const warped = warpQuadToCanvas(img, quad, maxDimension);
  const rotated = rotateCanvas(warped, adjustments.rotation, adjustments.straighten);

  const ctx = rotated.getContext('2d', { willReadFrequently: true })!;
  const imgData = ctx.getImageData(0, 0, rotated.width, rotated.height);
  applyDocumentFilter(
    imgData,
    adjustments.filter,
    adjustments.brightness,
    adjustments.contrast,
    adjustments.sharpness
  );
  ctx.putImageData(imgData, 0, 0);

  if (options?.signatureDataUrl) {
    try {
      const sigImg = await loadImageElement(options.signatureDataUrl);
      const box = options.signatureBox ?? { x: 0.54, y: 0.78, width: 0.34, height: 0.12 };
      ctx.drawImage(
        sigImg,
        box.x * rotated.width,
        box.y * rotated.height,
        box.width * rotated.width,
        box.height * rotated.height
      );
    } catch {
      // Ignore unreadable signature layer cleanly
    }
  }

  return {
    dataUrl: rotated.toDataURL('image/jpeg', jpegQuality),
    width: rotated.width,
    height: rotated.height,
  };
}

function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

/** Normalizes any uploaded/captured image File into a crisp JPEG data URL + natural dimensions. */
export async function fileToNormalizedDataUrl(
  file: File | Blob,
  maxDimension = 2200
): Promise<{ dataUrl: string; width: number; height: number }> {
  let objectUrl: string | null = null;
  let img: HTMLImageElement;
  try {
    objectUrl = URL.createObjectURL(file);
    img = await loadImageElement(objectUrl);
  } catch {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    const fallbackDataUrl = await readFileAsDataUrl(file);
    img = await loadImageElement(fallbackDataUrl);
  }

  try {
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const scale = Math.min(1, maxDimension / Math.max(1, natW, natH));
    const width = Math.max(100, Math.round(natW * scale));
    const height = Math.max(100, Math.round(natH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.92),
      width,
      height,
    };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}
