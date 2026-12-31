import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, FileCheck2, Printer, Share2, X } from 'lucide-react';
import type {
  PdfExportOptions,
  PdfMargin,
  PdfOrientation,
  PdfPageSize,
  PdfQuality,
  ScanDocument,
} from '../types';
import {
  estimatePdfSizeBytes,
  QUALITY_CONFIG,
  sanitizePdfFilename,
} from '../utils/pdfPlanner';
import {
  generatePdfBlob,
  printPdfBlob,
  savePdfToDevice,
  sharePdfFile,
} from '../utils/pdfExporter';
import { formatBytes } from '../utils/documentLogic';

interface ExportPdfSheetProps {
  doc: ScanDocument;
  initialOptions: PdfExportOptions;
  onOptionsChange: (opts: PdfExportOptions) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const PAGE_SIZES: { id: PdfPageSize; label: string; hint: string }[] = [
  { id: 'a4', label: 'A4', hint: '210 × 297 mm' },
  { id: 'letter', label: 'Letter', hint: '8.5 × 11 in' },
  { id: 'legal', label: 'Legal', hint: '8.5 × 14 in' },
  { id: 'auto', label: 'Auto-Fit', hint: 'Match scan' },
];

const ORIENTATIONS: { id: PdfOrientation; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'portrait', label: 'Portrait' },
  { id: 'landscape', label: 'Landscape' },
];

const MARGINS: { id: PdfMargin; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'small', label: 'Small' },
  { id: 'normal', label: 'Normal' },
];

const QUALITIES: { id: PdfQuality; label: string; sub: string }[] = [
  { id: 'high', label: 'High', sub: 'Print-ready' },
  { id: 'balanced', label: 'Balanced', sub: 'Everyday' },
  { id: 'compact', label: 'Compact', sub: 'Small email' },
];

export const ExportPdfSheet: React.FC<ExportPdfSheetProps> = ({
  doc,
  initialOptions,
  onOptionsChange,
  onClose,
  onNotify,
}) => {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [options, setOptions] = useState<PdfExportOptions>(initialOptions);
  const [busyAction, setBusyAction] = useState<'save' | 'share' | 'print' | null>(null);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [readyPdf, setReadyPdf] = useState<{
    blob: Blob;
    url: string;
    filename: string;
    size: number;
    pageCount: number;
    notice: string;
  } | null>(null);

  useEffect(() => {
    if (readyPdf && sheetRef.current) {
      sheetRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [readyPdf]);

  useEffect(() => {
    return () => {
      if (readyPdf?.url) {
        URL.revokeObjectURL(readyPdf.url);
      }
    };
  }, [readyPdf?.url]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busyAction === null) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busyAction, onClose]);

  const updateOptions = (patch: Partial<PdfExportOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    onOptionsChange(next);
  };

  const estimatedBytes = useMemo(
    () => estimatePdfSizeBytes(doc.pages, options),
    [doc.pages, options]
  );
  const filename = sanitizePdfFilename(doc.title);

  const runExport = async (mode: 'save' | 'share' | 'print') => {
    setExportError(null);
    setBusyAction(mode);
    setProgress({ current: 0, total: doc.pages.length });
    try {
      const { blob, filename: outName, pageCount } = await generatePdfBlob(
        doc,
        options,
        (current, total) => setProgress({ current, total })
      );

      if (readyPdf?.url) {
        URL.revokeObjectURL(readyPdf.url);
      }
      const persistentUrl = URL.createObjectURL(blob);

      if (mode === 'save') {
        const result = await savePdfToDevice(blob, outName);
        if (result === 'saved') {
          onNotify(`Saved ${outName}`);
          URL.revokeObjectURL(persistentUrl);
          onClose();
          return;
        }
        setReadyPdf({
          blob,
          url: persistentUrl,
          filename: outName,
          size: blob.size,
          pageCount,
          notice:
            'Download started! If your tablet did not save it automatically, tap Download PDF or Open PDF below.',
        });
      } else if (mode === 'share') {
        try {
          const result = await sharePdfFile(blob, outName, doc.title);
          if (result === 'shared') {
            onNotify(`Shared ${outName}`);
            URL.revokeObjectURL(persistentUrl);
            onClose();
            return;
          }
          setReadyPdf({
            blob,
            url: persistentUrl,
            filename: outName,
            size: blob.size,
            pageCount,
            notice:
              'Direct sharing is unavailable in this browser. Tap Download PDF or Open PDF below to save your file.',
          });
        } catch (shareErr) {
          if (shareErr instanceof DOMException && shareErr.name === 'AbortError') {
            URL.revokeObjectURL(persistentUrl);
            return;
          }
          // Most common on Android/iPad when user gesture expired during PDF generation
          setReadyPdf({
            blob,
            url: persistentUrl,
            filename: outName,
            size: blob.size,
            pageCount,
            notice: 'PDF built! Tap Share PDF Now, Download PDF, or Open PDF below.',
          });
        }
      } else {
        printPdfBlob(blob);
        setReadyPdf({
          blob,
          url: persistentUrl,
          filename: outName,
          size: blob.size,
          pageCount,
          notice:
            'Prepared for printing. If the print dialog did not appear, tap Open PDF below and choose Print.',
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const message = err instanceof Error ? err.message : 'PDF export failed';
      setExportError(message);
      onNotify(message);
    } finally {
      setBusyAction(null);
      setProgress(null);
    }
  };

  const handleFreshShare = async () => {
    if (!readyPdf) return;
    try {
      const result = await sharePdfFile(readyPdf.blob, readyPdf.filename, doc.title);
      if (result === 'shared') {
        onNotify(`Shared ${readyPdf.filename}`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      onNotify('Direct sharing blocked here — tap Download PDF or Open PDF');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export PDF"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        className="w-full max-w-[540px] max-h-[92vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] p-5 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl animate-m3-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden w-10 h-1.5 rounded-full bg-[var(--md-outline-variant)] mx-auto mb-3" />

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export sheet"
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-full hover:bg-[var(--md-surface-container-high)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-xl font-bold tracking-tight">Export PDF</h2>
            <p className="mt-0.5 text-xs text-[var(--md-on-surface-variant)] truncate tabular-nums">
              {filename} · {doc.pages.length} {doc.pages.length === 1 ? 'page' : 'pages'} · Est.{' '}
              {formatBytes(estimatedBytes)}
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-5">
          {readyPdf && (
            <div className="rounded-2xl bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">
                    PDF Ready
                  </div>
                  <div className="text-sm font-bold truncate">
                    {readyPdf.filename} · {formatBytes(readyPdf.size)}
                  </div>
                  <p className="text-xs opacity-90 mt-0.5 leading-relaxed">
                    {readyPdf.notice}
                  </p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <a
                  href={readyPdf.url}
                  download={readyPdf.filename}
                  className="flex-1 min-h-[44px] px-4 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-92 transition whitespace-nowrap"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Download PDF</span>
                </a>
                <a
                  href={readyPdf.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-h-[44px] px-4 rounded-full bg-[var(--md-surface-container-lowest)] text-[var(--md-on-surface)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-92 transition whitespace-nowrap"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>Open PDF</span>
                </a>
                <button
                  type="button"
                  onClick={handleFreshShare}
                  className="flex-1 min-h-[44px] px-4 rounded-full bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-92 transition cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4 shrink-0" />
                  <span>Share Now</span>
                </button>
              </div>
            </div>
          )}

          {/* Quality */}
          <div>
            <span className="text-xs font-semibold text-[var(--md-on-surface-variant)] block mb-2">
              Quality & Compression
            </span>
            <div className="grid grid-cols-3 gap-2">
              {QUALITIES.map((q) => {
                const active = options.quality === q.id;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => updateOptions({ quality: q.id })}
                    aria-pressed={active}
                    className={`rounded-2xl px-3 py-3 text-left transition cursor-pointer min-h-[60px] ${
                      active
                        ? 'bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)]'
                        : 'bg-[var(--md-surface-container)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-high)]'
                    }`}
                  >
                    <div className="text-sm font-semibold">{q.label}</div>
                    <div className="text-[11px] opacity-80">{q.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Page Size */}
          <div>
            <span className="text-xs font-semibold text-[var(--md-on-surface-variant)] block mb-2">
              Page Size
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PAGE_SIZES.map((s) => {
                const active = options.pageSize === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => updateOptions({ pageSize: s.id })}
                    aria-pressed={active}
                    className={`rounded-2xl px-3 py-2.5 text-center transition cursor-pointer min-h-[54px] ${
                      active
                        ? 'bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)]'
                        : 'bg-[var(--md-surface-container)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-high)]'
                    }`}
                  >
                    <div className="text-sm font-semibold whitespace-nowrap">{s.label}</div>
                    <div className="text-[11px] opacity-75 whitespace-nowrap">{s.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Orientation & Margins */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <span className="text-xs font-semibold text-[var(--md-on-surface-variant)] block mb-2">
                Orientation
              </span>
              <div className="flex rounded-full bg-[var(--md-surface-container)] p-1 gap-1">
                {ORIENTATIONS.map((o) => {
                  const active = options.orientation === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => updateOptions({ orientation: o.id })}
                      aria-pressed={active}
                      className={`flex-1 min-h-[38px] rounded-full text-xs font-semibold transition cursor-pointer whitespace-nowrap px-2 ${
                        active
                          ? 'bg-[var(--md-surface-container-lowest)] text-[var(--md-on-surface)] shadow-sm'
                          : 'text-[var(--md-on-surface-variant)]'
                      }`}
                    >
                      {o.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="text-xs font-semibold text-[var(--md-on-surface-variant)] block mb-2">
                Page Margins
              </span>
              <div className="flex rounded-full bg-[var(--md-surface-container)] p-1 gap-1">
                {MARGINS.map((m) => {
                  const active = options.margin === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => updateOptions({ margin: m.id })}
                      aria-pressed={active}
                      className={`flex-1 min-h-[38px] rounded-full text-xs font-semibold transition cursor-pointer whitespace-nowrap px-2 ${
                        active
                          ? 'bg-[var(--md-surface-container-lowest)] text-[var(--md-on-surface)] shadow-sm'
                          : 'text-[var(--md-on-surface-variant)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Page numbers switch */}
          <button
            type="button"
            role="switch"
            aria-checked={options.showPageNumbers}
            onClick={() => updateOptions({ showPageNumbers: !options.showPageNumbers })}
            className="w-full flex items-center justify-between gap-4 rounded-2xl bg-[var(--md-surface-container)] px-4 py-3.5 hover:bg-[var(--md-surface-container-high)] transition cursor-pointer"
          >
            <div className="text-left">
              <div className="text-sm font-semibold">Show page numbers</div>
              <div className="text-xs text-[var(--md-on-surface-variant)]">
                Adds subtle “1 / {doc.pages.length}” footer on every page
              </div>
            </div>
            <span
              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                options.showPageNumbers ? 'bg-[var(--md-primary)]' : 'bg-[var(--md-outline-variant)]'
              }`}
            >
              <span
                className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  options.showPageNumbers ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </span>
          </button>

          {progress && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-medium text-[var(--md-on-surface-variant)] tabular-nums">
                <span>Building {QUALITY_CONFIG[options.quality].label} PDF…</span>
                <span>
                  {progress.current} / {progress.total}
                </span>
              </div>
              <div className="h-2 rounded-full bg-[var(--md-surface-container-highest)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--md-primary)] transition-all duration-150"
                  style={{
                    width: `${progress.total ? (progress.current / progress.total) * 100 : 0}%`,
                  }}
                />
              </div>
            </div>
          )}

          {exportError && (
            <div className="rounded-2xl bg-[var(--md-error-container)] text-[var(--md-on-error-container)] px-4 py-3 text-xs font-medium">
              {exportError}
            </div>
          )}

          {/* Action buttons */}
          <div className="pt-1 flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runExport('save')}
              className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold hover:opacity-92 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer whitespace-nowrap px-5"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{busyAction === 'save' ? 'Building PDF…' : readyPdf ? 'Rebuild & Save' : 'Save PDF'}</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runExport('share')}
              className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] text-sm font-semibold hover:opacity-92 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer whitespace-nowrap px-5"
            >
              <Share2 className="w-4 h-4 shrink-0" />
              <span>{busyAction === 'share' ? 'Preparing…' : 'Share PDF'}</span>
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => runExport('print')}
              aria-label="Print PDF"
              className="min-h-[48px] min-w-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-[var(--md-surface-container-high)] text-[var(--md-on-surface)] text-sm font-semibold hover:opacity-90 transition disabled:opacity-60 cursor-pointer px-4"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span className="sm:hidden">Print</span>
            </button>
          </div>

          <p className="flex items-center justify-center gap-1.5 text-[11px] text-[var(--md-on-surface-variant)]">
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Processed privately on your device · Zero cloud uploads</span>
          </p>
        </div>
      </div>
    </div>
  );
};
