import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { jsPDF } from 'jspdf';
import type { PdfExportOptions, ScanDocument } from '../types';
import {
  computeFitRect,
  QUALITY_CONFIG,
  resolvePdfPageDimensions,
  sanitizePdfFilename,
} from './pdfPlanner';
import { loadImageElement } from './perspectiveWarp';

async function prepareImageForPdf(
  dataUrl: string,
  maxDim: number,
  jpegQuality: number
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImageElement(dataUrl);
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(64, Math.round(img.naturalWidth * scale));
  const height = Math.max(64, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return {
    dataUrl: canvas.toDataURL('image/jpeg', jpegQuality),
    width,
    height,
  };
}

/**
 * Generates a high-quality multi-page PDF Blob directly on-device using jsPDF.
 */
export async function generatePdfBlob(
  doc: ScanDocument,
  options: PdfExportOptions,
  onProgress?: (current: number, total: number) => void
): Promise<{ blob: Blob; filename: string; pageCount: number }> {
  if (doc.pages.length === 0) {
    throw new Error('Add at least one page before exporting to PDF.');
  }

  const quality = QUALITY_CONFIG[options.quality];
  const filename = sanitizePdfFilename(doc.title);

  let pdf: jsPDF | null = null;
  const total = doc.pages.length;

  for (let i = 0; i < total; i++) {
    onProgress?.(i + 1, total);
    const page = doc.pages[i];
    const prepared = await prepareImageForPdf(
      page.processedDataUrl,
      quality.maxDim,
      quality.jpegQuality
    );
    const dims = resolvePdfPageDimensions(prepared.width, prepared.height, options);

    if (!pdf) {
      pdf = new jsPDF({
        orientation: dims.orientation,
        unit: 'mm',
        format: [dims.widthMm, dims.heightMm],
        compress: true,
      });
      pdf.setProperties({
        title: doc.title,
        creator: 'ZScan',
        subject: 'Scanned PDF Document',
      });
    } else {
      pdf.addPage([dims.widthMm, dims.heightMm], dims.orientation);
    }

    const rect = computeFitRect(
      prepared.width,
      prepared.height,
      dims.widthMm,
      dims.heightMm,
      options.margin,
      options.showPageNumbers
    );

    pdf.addImage(
      prepared.dataUrl,
      'JPEG',
      rect.x,
      rect.y,
      rect.width,
      rect.height,
      undefined,
      'FAST'
    );

    if (options.showPageNumbers) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.setTextColor(110, 118, 114);
      pdf.text(`${i + 1} / ${total}`, dims.widthMm / 2, dims.heightMm - 4.2, {
        align: 'center',
      });
    }
  }

  if (!pdf) {
    throw new Error('Could not initialize PDF document.');
  }

  return {
    blob: pdf.output('blob'),
    filename,
    pageCount: total,
  };
}

export function triggerAnchorDownload(blobUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  // Delay cleanup so Android Chrome & iPadOS download managers finish reading the blob URL
  setTimeout(() => {
    a.remove();
  }, 1500);
}

/** Converts a Blob into raw base64 data (without the data: prefix) for Capacitor Filesystem. */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not encode file'));
    reader.readAsDataURL(blob);
  });
}

/** Downloads a Blob reliably across phones, tablets, desktops, and native Android APK. */
export async function savePdfToDevice(blob: Blob, filename: string): Promise<'saved' | 'downloaded'> {
  if (Capacitor.isNativePlatform()) {
    const base64 = await blobToBase64(blob);
    try {
      await Filesystem.writeFile({
        path: `ZScan/${filename}`,
        data: base64,
        directory: Directory.Documents,
        recursive: true,
      });
      return 'saved';
    } catch {
      const cached = await Filesystem.writeFile({
        path: filename,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
      await Share.share({
        title: filename,
        url: cached.uri,
        dialogTitle: 'Save or share PDF',
      });
      return 'saved';
    }
  }

  const url = URL.createObjectURL(blob);
  triggerAnchorDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}

/** Shares the generated PDF via native Android/iOS Share sheet or Web Share API, falling back cleanly if unsupported. */
export async function sharePdfFile(
  blob: Blob,
  filename: string,
  title: string
): Promise<'shared' | 'fallback-downloaded'> {
  if (Capacitor.isNativePlatform()) {
    const base64 = await blobToBase64(blob);
    const cached = await Filesystem.writeFile({
      path: filename,
      data: base64,
      directory: Directory.Cache,
      recursive: true,
    });
    await Share.share({
      title,
      text: `Shared from ZScan: ${filename}`,
      url: cached.uri,
      dialogTitle: 'Share PDF',
    });
    return 'shared';
  }

  const file = new File([blob], filename, { type: 'application/pdf' });
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
  };

  if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
    try {
      await nav.share({
        title,
        text: `Shared from ZScan: ${filename}`,
        files: [file],
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // If user activation expired or share blocked, let caller handle fallback cleanly
      throw err;
    }
  }

  await savePdfToDevice(blob, filename);
  return 'fallback-downloaded';
}

/** Opens the PDF blob inside a clean hidden print frame. */
export function printPdfBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.src = url;
  document.body.appendChild(iframe);
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      // Fallback gracefully if sandbox blocks print frame
    }
    setTimeout(() => {
      iframe.remove();
      URL.revokeObjectURL(url);
    }, 60_000);
  };
}

/** Exports a single page image as JPG download using a blob URL or native Filesystem inside APK. */
export async function downloadImageDataUrl(dataUrl: string, filename: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    try {
      await Filesystem.writeFile({
        path: `ZScan/${filename}`,
        data: base64,
        directory: Directory.Documents,
        recursive: true,
      });
      return;
    } catch {
      const cached = await Filesystem.writeFile({
        path: filename,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
      await Share.share({
        title: filename,
        url: cached.uri,
        dialogTitle: 'Save or share image',
      });
      return;
    }
  }

  try {
    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    triggerAnchorDownload(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    triggerAnchorDownload(dataUrl, filename);
  }
}
