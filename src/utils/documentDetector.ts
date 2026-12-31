import type { Point, Quad } from '../types';
import { FULL_FRAME_QUAD } from '../types';
import { clamp, distance, isValidQuad, orderQuadClockwise } from './geometry';

export interface DocumentDetectionResult {
  quad: Quad;
  detected: boolean;
  confidence: number;
  coverage: number;
  isClearlyVisible: boolean;
}

export interface StabilityFrame {
  quad: Quad;
  isClearlyVisible: boolean;
  timestamp: number;
}

export interface StabilityResult {
  stable: boolean;
  progress: number;
  smoothedQuad: Quad | null;
}

/** Max corner-to-corner distance between two normalized quads. */
export function quadDifference(a: Quad, b: Quad): number {
  let maxDist = 0;
  for (let i = 0; i < 4; i++) {
    const d = distance(a[i], b[i]);
    if (d > maxDist) maxDist = d;
  }
  return maxDist;
}

/** Exponentially smooths corner coordinates so live camera overlays glide smoothly. */
export function smoothQuad(prev: Quad | null, next: Quad, alpha = 0.35): Quad {
  if (!prev) return next;
  const lerp = (a: number, b: number) => a + (b - a) * alpha;
  return [
    { x: lerp(prev[0].x, next[0].x), y: lerp(prev[0].y, next[0].y) },
    { x: lerp(prev[1].x, next[1].x), y: lerp(prev[1].y, next[1].y) },
    { x: lerp(prev[2].x, next[2].x), y: lerp(prev[2].y, next[2].y) },
    { x: lerp(prev[3].x, next[3].x), y: lerp(prev[3].y, next[3].y) },
  ];
}

/**
 * Computes quad area using shoelace formula (0..1 in normalized coords).
 */
export function quadArea(quad: Quad): number {
  const sum =
    quad[0].x * quad[1].y - quad[1].x * quad[0].y +
    quad[1].x * quad[2].y - quad[2].x * quad[1].y +
    quad[2].x * quad[3].y - quad[3].x * quad[2].y +
    quad[3].x * quad[0].y - quad[0].x * quad[3].y;
  return Math.abs(sum) * 0.5;
}

/**
 * Evaluates whether a document has remained clearly visible and steady long enough
 * to safely trigger live auto-capture.
 */
export function evaluateStability(
  history: StabilityFrame[],
  options?: {
    holdDurationMs?: number;
    maxCornerJitter?: number;
    minFrames?: number;
  }
): StabilityResult {
  const holdDurationMs = options?.holdDurationMs ?? 1100;
  const maxCornerJitter = options?.maxCornerJitter ?? 0.045;
  const minFrames = options?.minFrames ?? 3;

  if (history.length === 0) {
    return { stable: false, progress: 0, smoothedQuad: null };
  }

  const latest = history[history.length - 1];
  if (!latest.isClearlyVisible) {
    return { stable: false, progress: 0, smoothedQuad: null };
  }

  // Walk backwards gathering consecutive visible, steady frames matching the latest quad
  let streakStart = latest.timestamp;
  let streakCount = 1;
  let smoothed: Quad = latest.quad;

  for (let i = history.length - 2; i >= 0; i--) {
    const frame = history[i];
    if (!frame.isClearlyVisible) break;
    if (quadDifference(frame.quad, latest.quad) > maxCornerJitter) break;
    streakStart = frame.timestamp;
    streakCount++;
    smoothed = smoothQuad(frame.quad, smoothed, 0.5);
  }

  const elapsed = Math.max(0, latest.timestamp - streakStart);
  const progress = clamp(elapsed / holdDurationMs, 0, 1);
  const stable = progress >= 1 && streakCount >= minFrames;

  return {
    stable,
    progress,
    smoothedQuad: smoothed,
  };
}

/**
 * Analyzes an image, video frame, or canvas to locate a document sheet
 * and report detection confidence and visibility clarity.
 */
export function analyzeDocumentFrame(
  source: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement
): DocumentDetectionResult {
  const srcW =
    source instanceof HTMLImageElement
      ? source.naturalWidth
      : source instanceof HTMLVideoElement
        ? source.videoWidth
        : source.width;
  const srcH =
    source instanceof HTMLImageElement
      ? source.naturalHeight
      : source instanceof HTMLVideoElement
        ? source.videoHeight
        : source.height;

  if (srcW < 40 || srcH < 40) {
    return {
      quad: FULL_FRAME_QUAD,
      detected: false,
      confidence: 0,
      coverage: 0,
      isClearlyVisible: false,
    };
  }

  const targetW = 160;
  const targetH = Math.max(40, Math.round((srcH / srcW) * targetW));
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      quad: FULL_FRAME_QUAD,
      detected: false,
      confidence: 0,
      coverage: 0,
      isClearlyVisible: false,
    };
  }

  ctx.drawImage(source, 0, 0, targetW, targetH);
  const { data } = ctx.getImageData(0, 0, targetW, targetH);

  const lum = new Float32Array(targetW * targetH);
  let borderSum = 0;
  let borderCount = 0;
  let centerSum = 0;
  let centerCount = 0;

  for (let y = 0; y < targetH; y++) {
    for (let x = 0; x < targetW; x++) {
      const i = (y * targetW + x) * 4;
      const v = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      lum[y * targetW + x] = v;

      const isBorder = x < 6 || y < 6 || x >= targetW - 6 || y >= targetH - 6;
      if (isBorder) {
        borderSum += v;
        borderCount++;
      } else if (
        x > targetW * 0.28 &&
        x < targetW * 0.72 &&
        y > targetH * 0.28 &&
        y < targetH * 0.72
      ) {
        centerSum += v;
        centerCount++;
      }
    }
  }

  const borderMean = borderCount ? borderSum / borderCount : 128;
  const centerMean = centerCount ? centerSum / centerCount : 128;
  const contrastDelta = centerMean - borderMean;

  // If the page already fills the frame (very small luminance delta), no distinct border is visible
  if (contrastDelta < 22) {
    return {
      quad: FULL_FRAME_QUAD,
      detected: false,
      confidence: clamp(contrastDelta / 40, 0, 0.4),
      coverage: 1,
      isClearlyVisible: false,
    };
  }

  const threshold = borderMean + contrastDelta * 0.42;

  let tl: Point = { x: 0.06, y: 0.06 };
  let tr: Point = { x: 0.94, y: 0.06 };
  let br: Point = { x: 0.94, y: 0.94 };
  let bl: Point = { x: 0.06, y: 0.94 };

  let minSum = Infinity;
  let maxSum = -Infinity;
  let maxDiff = -Infinity;
  let minDiff = Infinity;
  let brightCount = 0;

  for (let y = 2; y < targetH - 2; y++) {
    for (let x = 2; x < targetW - 2; x++) {
      if (lum[y * targetW + x] < threshold) continue;
      // Basic 4-neighbor erosion check to ignore isolated specular specks
      if (
        lum[y * targetW + (x - 1)] < threshold * 0.85 ||
        lum[y * targetW + (x + 1)] < threshold * 0.85 ||
        lum[(y - 1) * targetW + x] < threshold * 0.85 ||
        lum[(y + 1) * targetW + x] < threshold * 0.85
      ) {
        continue;
      }
      brightCount++;
      const sum = x + y;
      const diff = x - y;
      if (sum < minSum) {
        minSum = sum;
        tl = { x: x / (targetW - 1), y: y / (targetH - 1) };
      }
      if (sum > maxSum) {
        maxSum = sum;
        br = { x: x / (targetW - 1), y: y / (targetH - 1) };
      }
      if (diff > maxDiff) {
        maxDiff = diff;
        tr = { x: x / (targetW - 1), y: y / (targetH - 1) };
      }
      if (diff < minDiff) {
        minDiff = diff;
        bl = { x: x / (targetW - 1), y: y / (targetH - 1) };
      }
    }
  }

  const coverage = brightCount / (targetW * targetH);
  if (coverage < 0.14 || coverage > 0.94) {
    return {
      quad: FULL_FRAME_QUAD,
      detected: false,
      confidence: 0,
      coverage,
      isClearlyVisible: false,
    };
  }

  const ordered = orderQuadClockwise([
    { x: clamp(tl.x, 0, 1), y: clamp(tl.y, 0, 1) },
    { x: clamp(tr.x, 0, 1), y: clamp(tr.y, 0, 1) },
    { x: clamp(br.x, 0, 1), y: clamp(br.y, 0, 1) },
    { x: clamp(bl.x, 0, 1), y: clamp(bl.y, 0, 1) },
  ]);

  if (!isValidQuad(ordered)) {
    return {
      quad: FULL_FRAME_QUAD,
      detected: false,
      confidence: 0,
      coverage,
      isClearlyVisible: false,
    };
  }

  // Rectangularity check: bright document pixels should fill most of the bounding quad
  const qArea = quadArea(ordered);
  const fillRatio = qArea > 0 ? clamp(coverage / qArea, 0, 1) : 0;

  // Penalize corners clipped off the very edge slightly when evaluating auto-capture clarity
  const marginClear = ordered.every(
    (p) => p.x > 0.015 && p.x < 0.985 && p.y > 0.015 && p.y < 0.985
  );

  const contrastScore = clamp((contrastDelta - 18) / 55, 0, 1);
  const confidence = clamp(contrastScore * 0.55 + fillRatio * 0.45, 0, 1);
  const isClearlyVisible =
    confidence >= 0.58 &&
    coverage >= 0.18 &&
    coverage <= 0.9 &&
    fillRatio >= 0.62 &&
    marginClear;

  return {
    quad: ordered,
    detected: true,
    confidence,
    coverage,
    isClearlyVisible,
  };
}

/** Backwards-compatible helper returning only the best detected document quad. */
export function detectDocumentQuad(
  img: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement
): Quad {
  return analyzeDocumentFrame(img).quad;
}
