import type { FilterMode } from '../types';
import { clamp } from './geometry';

function applyContrastBrightness(val: number, brightness: number, contrast: number): number {
  const bShift = brightness * 1.65;
  const cFactor = (259 * (contrast * 1.6 + 255)) / (255 * (259 - contrast * 1.6));
  return clamp(cFactor * (val - 128) + 128 + bShift, 0, 255);
}

/** Computes integral image of grayscale luminance for fast adaptive local thresholding. */
function buildIntegralGray(data: Uint8ClampedArray, w: number, h: number): {
  gray: Uint8Array;
  integral: Float64Array;
} {
  const gray = new Uint8Array(w * h);
  const stride = w + 1;
  const integral = new Float64Array((w + 1) * (h + 1));

  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const g = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      gray[y * w + x] = g;
      rowSum += g;
      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + rowSum;
    }
  }
  return { gray, integral };
}

/** Lightweight unsharp mask on RGB buffer (strength 0..100). */
function applyUnsharp(data: Uint8ClampedArray, w: number, h: number, strength: number): void {
  if (strength <= 2) return;
  const amount = (strength / 100) * 0.72;
  const copy = new Uint8ClampedArray(data);
  const rowBytes = w * 4;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * rowBytes + x * 4;
      for (let c = 0; c < 3; c++) {
        const center = copy[idx + c];
        const blur =
          (copy[idx - 4 + c] +
            copy[idx + 4 + c] +
            copy[idx - rowBytes + c] +
            copy[idx + rowBytes + c]) *
          0.25;
        data[idx + c] = clamp(center + (center - blur) * amount, 0, 255);
      }
    }
  }
}

/**
 * Applies ZScan's real pixel-level document filters directly to ImageData.
 */
export function applyDocumentFilter(
  imageData: ImageData,
  filter: FilterMode,
  brightness: number,
  contrast: number,
  sharpness: number
): ImageData {
  const { data, width: w, height: h } = imageData;
  const count = w * h;

  if (filter === 'original') {
    if (brightness !== 0 || contrast !== 0) {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = applyContrastBrightness(data[i], brightness, contrast);
        data[i + 1] = applyContrastBrightness(data[i + 1], brightness, contrast);
        data[i + 2] = applyContrastBrightness(data[i + 2], brightness, contrast);
      }
    }
    if (sharpness > 0) applyUnsharp(data, w, h, sharpness * 0.5);
    return imageData;
  }

  if (filter === 'grayscale') {
    for (let i = 0; i < data.length; i += 4) {
      const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const v = applyContrastBrightness(g, brightness + 4, contrast + 10);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
    }
    if (sharpness > 0) applyUnsharp(data, w, h, sharpness * 0.6);
    return imageData;
  }

  if (filter === 'magic') {
    // Fast local background illumination estimation for shadow removal + vibrance
    const { gray, integral } = buildIntegralGray(data, w, h);
    const radius = Math.max(12, Math.round(Math.min(w, h) * 0.045));
    const stride = w + 1;

    for (let y = 0; y < h; y++) {
      const y1 = Math.max(0, y - radius);
      const y2 = Math.min(h, y + radius);
      for (let x = 0; x < w; x++) {
        const x1 = Math.max(0, x - radius);
        const x2 = Math.min(w, x + radius);
        const area = (x2 - x1) * (y2 - y1);
        const localMean =
          (integral[y2 * stride + x2] -
            integral[y1 * stride + x2] -
            integral[y2 * stride + x1] +
            integral[y1 * stride + x1]) /
          area;

        const targetPaper = Math.max(localMean, 130);
        const gain = clamp(248 / targetPaper, 0.85, 1.72);
        const idx = (y * w + x) * 4;

        let r = data[idx] * gain;
        let g = data[idx + 1] * gain;
        let b = data[idx + 2] * gain;

        // Clean paper highlights slightly without washing out colored stamps/signatures
        const luma = gray[y * w + x];
        if (luma > localMean - 14) {
          r = r * 0.72 + 255 * 0.28;
          g = g * 0.72 + 255 * 0.28;
          b = b * 0.72 + 255 * 0.28;
        }

        // Mild ink contrast boost
        const finalContrast = contrast + 14;
        data[idx] = applyContrastBrightness(r, brightness, finalContrast);
        data[idx + 1] = applyContrastBrightness(g, brightness, finalContrast);
        data[idx + 2] = applyContrastBrightness(b, brightness, finalContrast);
      }
    }
    if (sharpness > 0) applyUnsharp(data, w, h, Math.max(sharpness, 18));
    return imageData;
  }

  if (filter === 'document') {
    // High-contrast crisp paper-whitening grayscale
    const { gray, integral } = buildIntegralGray(data, w, h);
    const radius = Math.max(10, Math.round(Math.min(w, h) * 0.04));
    const stride = w + 1;

    for (let y = 0; y < h; y++) {
      const y1 = Math.max(0, y - radius);
      const y2 = Math.min(h, y + radius);
      for (let x = 0; x < w; x++) {
        const x1 = Math.max(0, x - radius);
        const x2 = Math.min(w, x + radius);
        const area = (x2 - x1) * (y2 - y1);
        const localMean =
          (integral[y2 * stride + x2] -
            integral[y1 * stride + x2] -
            integral[y2 * stride + x1] +
            integral[y1 * stride + x1]) /
          area;

        const p = gray[y * w + x];
        const ratio = p / Math.max(localMean, 40);
        // Stretch ink dark and push paper cleanly to white
        const stretched = clamp((ratio - 0.56) / (0.94 - 0.56), 0, 1) * 255;
        const v = applyContrastBrightness(stretched, brightness, contrast + 12);
        const idx = (y * w + x) * 4;
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = v;
      }
    }
    if (sharpness > 0) applyUnsharp(data, w, h, Math.max(sharpness, 22));
    return imageData;
  }

  // 'bw' adaptive binarization (Bradley-Roth integral threshold)
  const { gray, integral } = buildIntegralGray(data, w, h);
  const radius = Math.max(8, Math.round(Math.min(w, h) * 0.032));
  const stride = w + 1;
  const sensitivity = clamp(0.87 + brightness * 0.002 - contrast * 0.001, 0.72, 0.96);

  for (let y = 0; y < h; y++) {
    const y1 = Math.max(0, y - radius);
    const y2 = Math.min(h, y + radius);
    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - radius);
      const x2 = Math.min(w, x + radius);
      const area = (x2 - x1) * (y2 - y1);
      const localMean =
        (integral[y2 * stride + x2] -
          integral[y1 * stride + x2] -
          integral[y2 * stride + x1] +
          integral[y1 * stride + x1]) /
        area;

      const idx = (y * w + x) * 4;
      const ink = gray[y * w + x] < localMean * sensitivity && gray[y * w + x] < 210 ? 18 : 255;
      data[idx] = ink;
      data[idx + 1] = ink;
      data[idx + 2] = ink;
    }
  }
  void count;
  return imageData;
}
