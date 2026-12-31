import type { PdfExportOptions, PdfMargin, PdfPageSize, ScannedPage } from '../types';

export interface PageSizeMm {
  width: number;
  height: number;
}

const STANDARD_SIZES_MM: Record<Exclude<PdfPageSize, 'auto'>, PageSizeMm> = {
  a4: { width: 210, height: 297 },
  letter: { width: 215.9, height: 279.4 },
  legal: { width: 215.9, height: 355.6 },
};

const MARGIN_MM: Record<PdfMargin, number> = {
  none: 0,
  small: 6,
  normal: 12,
};

export const QUALITY_CONFIG = {
  high: { jpegQuality: 0.92, maxDim: 1800, label: 'High (Print-Ready)' },
  balanced: { jpegQuality: 0.78, maxDim: 1400, label: 'Balanced' },
  compact: { jpegQuality: 0.58, maxDim: 1050, label: 'Compact (Email)' },
} as const;

/**
 * Resolves the physical PDF page size (in mm) and orientation for a given scanned image aspect ratio.
 */
export function resolvePdfPageDimensions(
  imgWidth: number,
  imgHeight: number,
  options: Pick<PdfExportOptions, 'pageSize' | 'orientation'>
): { widthMm: number; heightMm: number; orientation: 'portrait' | 'landscape' } {
  const isImgLandscape = imgWidth > imgHeight;
  const orientation: 'portrait' | 'landscape' =
    options.orientation === 'auto'
      ? isImgLandscape
        ? 'landscape'
        : 'portrait'
      : options.orientation;

  if (options.pageSize === 'auto') {
    const longSide = 297;
    const aspect = imgHeight > 0 ? imgWidth / imgHeight : 210 / 297;
    if (isImgLandscape) {
      return {
        widthMm: longSide,
        heightMm: Math.round((longSide / Math.max(aspect, 0.2)) * 10) / 10,
        orientation: 'landscape',
      };
    }
    return {
      widthMm: Math.round(longSide * Math.min(aspect, 5) * 10) / 10,
      heightMm: longSide,
      orientation: 'portrait',
    };
  }

  const base = STANDARD_SIZES_MM[options.pageSize];
  if (orientation === 'landscape') {
    return { widthMm: base.height, heightMm: base.width, orientation };
  }
  return { widthMm: base.width, heightMm: base.height, orientation };
}

/**
 * Computes centered fit-inside draw rectangle (mm) inside a PDF page honoring margins and optional footer space.
 */
export function computeFitRect(
  imgWidth: number,
  imgHeight: number,
  pageWidthMm: number,
  pageHeightMm: number,
  margin: PdfMargin,
  reserveFooter: boolean
): { x: number; y: number; width: number; height: number } {
  const m = MARGIN_MM[margin];
  const footerPad = reserveFooter ? 8 : 0;
  const availW = Math.max(10, pageWidthMm - m * 2);
  const availH = Math.max(10, pageHeightMm - m * 2 - footerPad);

  const imgRatio = imgHeight > 0 ? imgWidth / imgHeight : 1;
  const boxRatio = availW / availH;

  let drawW = availW;
  let drawH = availH;
  if (imgRatio > boxRatio) {
    drawH = availW / imgRatio;
  } else {
    drawW = availH * imgRatio;
  }

  return {
    x: m + (availW - drawW) / 2,
    y: m + (availH - drawH) / 2,
    width: drawW,
    height: drawH,
  };
}

/** Estimates final PDF byte size before export. */
export function estimatePdfSizeBytes(
  pages: Pick<ScannedPage, 'processedWidth' | 'processedHeight' | 'adjustments'>[],
  options: PdfExportOptions
): number {
  const q = QUALITY_CONFIG[options.quality];
  const baseOverhead = 14_000;
  const perPage = pages.reduce((acc, p) => {
    const scale = Math.min(1, q.maxDim / Math.max(p.processedWidth || 1000, p.processedHeight || 1400));
    const pxCount = (p.processedWidth || 1000) * (p.processedHeight || 1400) * scale * scale;
    const isMonochrome = p.adjustments.filter === 'bw';
    const bytesPerPx = isMonochrome ? 0.045 : p.adjustments.filter === 'document' ? 0.065 : 0.14;
    return acc + Math.max(25_000, Math.round(pxCount * bytesPerPx * q.jpegQuality));
  }, 0);
  return baseOverhead + perPage;
}

/** Sanitizes document titles for clean cross-platform PDF filenames. */
export function sanitizePdfFilename(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[<>:"/\\|?*·•\x00-\x1F]+/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  const base = cleaned || 'ZScan-Document';
  return base.toLowerCase().endsWith('.pdf') ? base : `${base}.pdf`;
}
