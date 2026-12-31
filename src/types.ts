export interface Point {
  /** Normalized horizontal coordinate in [0, 1] */
  x: number;
  /** Normalized vertical coordinate in [0, 1] */
  y: number;
}

/** Ordered clockwise: [topLeft, topRight, bottomRight, bottomLeft] */
export type Quad = [Point, Point, Point, Point];

export type FilterMode = 'original' | 'magic' | 'document' | 'bw' | 'grayscale';

export type DocCategory =
  | 'all'
  | 'receipts'
  | 'contracts'
  | 'invoices'
  | 'notes'
  | 'id_cards';

export type ThemeSeed = 'sage' | 'cobalt' | 'terracotta' | 'indigo';

export type PdfPageSize = 'auto' | 'a4' | 'letter' | 'legal';
export type PdfOrientation = 'auto' | 'portrait' | 'landscape';
export type PdfQuality = 'high' | 'balanced' | 'compact';
export type PdfMargin = 'none' | 'small' | 'normal';

export interface PageAdjustments {
  filter: FilterMode;
  /** -100 to 100 */
  brightness: number;
  /** -100 to 100 */
  contrast: number;
  /** 0 to 100 */
  sharpness: number;
  /** 0, 90, 180, 270 */
  rotation: 0 | 90 | 180 | 270;
  /** Fine tilt correction in degrees (-15 to 15) */
  straighten: number;
}

export interface ScannedPage {
  id: string;
  /** Original unedited image data URL (JPEG) */
  originalDataUrl: string;
  originalWidth: number;
  originalHeight: number;
  /** Normalized 4-corner crop quad on the original image */
  quad: Quad;
  adjustments: PageAdjustments;
  /** Optional transparent PNG signature overlay drawn over the rendered page */
  signatureDataUrl?: string;
  /** Optional signature placement box in normalized coords */
  signatureBox?: { x: number; y: number; width: number; height: number };
  /** Rendered processed preview/export data URL */
  processedDataUrl: string;
  processedWidth: number;
  processedHeight: number;
  createdAt: number;
}

export interface ScanDocument {
  id: string;
  title: string;
  category: Exclude<DocCategory, 'all'>;
  starred: boolean;
  pages: ScannedPage[];
  createdAt: number;
  updatedAt: number;
}

export interface PdfExportOptions {
  pageSize: PdfPageSize;
  orientation: PdfOrientation;
  quality: PdfQuality;
  margin: PdfMargin;
  showPageNumbers: boolean;
}

export interface AppSettings {
  themeSeed: ThemeSeed;
  darkMode: boolean;
  defaultFilter: FilterMode;
  defaultPdfOptions: PdfExportOptions;
  viewMode: 'grid' | 'list';
  /** Automatically detect and perspective-crop document edges on capture/import (default ON) */
  autoCrop: boolean;
  /** Automatically take a picture in live camera view when document is clearly visible and steady */
  autoCapture: boolean;
}

export const DEFAULT_ADJUSTMENTS: PageAdjustments = {
  filter: 'magic',
  brightness: 0,
  contrast: 0,
  sharpness: 15,
  rotation: 0,
  straighten: 0,
};

export const FULL_FRAME_QUAD: Quad = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export const DEFAULT_PDF_OPTIONS: PdfExportOptions = {
  pageSize: 'a4',
  orientation: 'auto',
  quality: 'high',
  margin: 'small',
  showPageNumbers: true,
};

export const DEFAULT_SETTINGS: AppSettings = {
  themeSeed: 'sage',
  darkMode: false,
  defaultFilter: 'magic',
  defaultPdfOptions: DEFAULT_PDF_OPTIONS,
  viewMode: 'grid',
  autoCrop: true,
  autoCapture: false,
};

export const CATEGORY_LABELS: Record<DocCategory, string> = {
  all: 'All Scans',
  invoices: 'Invoices',
  receipts: 'Receipts',
  contracts: 'Contracts',
  notes: 'Notes',
  id_cards: 'ID & Cards',
};

export const FILTER_LABELS: Record<FilterMode, string> = {
  original: 'Original',
  magic: 'Magic Color',
  document: 'Crisp Doc',
  bw: 'B&W Ink',
  grayscale: 'Soft Gray',
};
