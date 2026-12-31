import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileDown,
  ImagePlus,
  RotateCw,
  SlidersHorizontal,
  Star,
  Trash2,
} from 'lucide-react';
import type { DocCategory, ScanDocument, ScannedPage } from '../types';
import { CATEGORY_LABELS, FILTER_LABELS } from '../types';
import { estimateDocumentBytes, formatBytes, formatRelativeDate, generateId, reorderPages } from '../utils/documentLogic';
import { triggerHaptic } from '../utils/haptics';
import { downloadImageDataUrl } from '../utils/pdfExporter';
import { renderProcessedPage } from '../utils/perspectiveWarp';

interface DocumentStudioProps {
  doc: ScanDocument;
  onBack: () => void;
  onUpdateDoc: (updated: ScanDocument) => void;
  onDeleteDoc: (doc: ScanDocument) => void;
  onOpenCamera: () => void;
  onImportFiles: (files: File[]) => void;
  onEditPage: (pageIndex: number) => void;
  onOpenExport: () => void;
  onNotify: (msg: string, undo?: () => void) => void;
}

const CATEGORIES: Exclude<DocCategory, 'all'>[] = [
  'invoices',
  'receipts',
  'contracts',
  'notes',
  'id_cards',
];

export const DocumentStudio: React.FC<DocumentStudioProps> = ({
  doc,
  onBack,
  onUpdateDoc,
  onDeleteDoc,
  onOpenCamera,
  onImportFiles,
  onEditPage,
  onOpenExport,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelEditRef = useRef(false);
  const [titleDraft, setTitleDraft] = useState(doc.title);
  const [editingTitle, setEditingTitle] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [rotatingId, setRotatingId] = useState<string | null>(null);

  useEffect(() => {
    if (!editingTitle) setTitleDraft(doc.title);
  }, [doc.title, editingTitle]);

  useEffect(() => {
    if (editingTitle) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Never leave DocumentStudio while a modal/dialog (Editor, Export, Camera) is open
      if (document.querySelector('[role="dialog"]')) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      onBack();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingTitle, onBack]);

  const commitTitle = () => {
    if (cancelEditRef.current) {
      cancelEditRef.current = false;
      setTitleDraft(doc.title);
      setEditingTitle(false);
      return;
    }
    setEditingTitle(false);
    const cleaned = titleDraft.trim();
    if (cleaned && cleaned !== doc.title) {
      onUpdateDoc({ ...doc, title: cleaned, updatedAt: Date.now() });
    } else {
      setTitleDraft(doc.title);
    }
  };

  const handleQuickRotate = async (page: ScannedPage) => {
    triggerHaptic('light');
    setRotatingId(page.id);
    try {
      const nextRot = (((page.adjustments.rotation + 90) % 360) as 0 | 90 | 180 | 270);
      const nextAdj = { ...page.adjustments, rotation: nextRot };
      const rendered = await renderProcessedPage(page.originalDataUrl, page.quad, nextAdj, {
        maxDimension: 1400,
        jpegQuality: 0.88,
        signatureDataUrl: page.signatureDataUrl,
        signatureBox: page.signatureBox,
      });
      const pages = doc.pages.map((p) =>
        p.id === page.id
          ? {
              ...p,
              adjustments: nextAdj,
              processedDataUrl: rendered.dataUrl,
              processedWidth: rendered.width,
              processedHeight: rendered.height,
            }
          : p
      );
      onUpdateDoc({ ...doc, pages, updatedAt: Date.now() });
    } finally {
      setRotatingId(null);
    }
  };

  const handleDuplicatePage = (index: number) => {
    triggerHaptic('light');
    const source = doc.pages[index];
    const clone: ScannedPage = { ...source, id: generateId('page'), createdAt: Date.now() };
    const nextPages = [...doc.pages];
    nextPages.splice(index + 1, 0, clone);
    onUpdateDoc({ ...doc, pages: nextPages, updatedAt: Date.now() });
    onNotify(`Duplicated page ${index + 1}`);
  };

  const handleDeletePage = (index: number) => {
    triggerHaptic('medium');
    if (doc.pages.length === 1) {
      onDeleteDoc(doc);
      return;
    }
    const previousPages = doc.pages;
    const nextPages = doc.pages.filter((_, i) => i !== index);
    onUpdateDoc({ ...doc, pages: nextPages, updatedAt: Date.now() });
    onNotify(`Removed page ${index + 1}`, () => {
      onUpdateDoc({ ...doc, pages: previousPages, updatedAt: Date.now() });
    });
  };

  const handleMovePage = (from: number, to: number) => {
    if (to < 0 || to >= doc.pages.length || from === to) return;
    triggerHaptic('light');
    onUpdateDoc({ ...doc, pages: reorderPages(doc.pages, from, to), updatedAt: Date.now() });
  };

  const estSize = estimateDocumentBytes(doc);

  return (
    <div className="min-h-full flex flex-col animate-m3-enter">
      {/* Studio Top Bar */}
      <div className="sticky top-0 z-20 pt-safe bg-[var(--md-surface)]/92 backdrop-blur-md border-b border-[var(--md-outline-variant)]/50 px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to library"
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[var(--md-surface-container-high)] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="min-w-0 flex-1">
            {editingTitle ? (
              <input
                type="text"
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitTitle();
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    cancelEditRef.current = true;
                    setTitleDraft(doc.title);
                    setEditingTitle(false);
                  }
                }}
                aria-label="Document title"
                className="w-full max-w-md bg-[var(--md-surface-container)] text-[var(--md-on-surface)] font-display text-base sm:text-lg font-bold px-3 py-1 rounded-xl outline-none focus:ring-2 focus:ring-[var(--md-primary)]"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(doc.title);
                  setEditingTitle(true);
                }}
                title="Tap to rename document"
                className="font-display text-base sm:text-xl font-bold truncate max-w-full block text-left hover:text-[var(--md-primary)] transition cursor-pointer"
              >
                {doc.title}
              </button>
            )}
            <p className="text-[11px] sm:text-xs text-[var(--md-on-surface-variant)] tabular-nums truncate">
              {doc.pages.length} {doc.pages.length === 1 ? 'page' : 'pages'} · {formatBytes(estSize)} ·{' '}
              {formatRelativeDate(doc.updatedAt)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onUpdateDoc({ ...doc, starred: !doc.starred, updatedAt: Date.now() });
            }}
            aria-label={doc.starred ? 'Remove from starred' : 'Star document'}
            aria-pressed={doc.starred}
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[var(--md-surface-container-high)] flex items-center justify-center cursor-pointer"
          >
            <Star
              className={`w-5 h-5 ${
                doc.starred
                  ? 'fill-amber-400 text-amber-400'
                  : 'text-[var(--md-on-surface-variant)]'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => onDeleteDoc(doc)}
            aria-label="Delete document"
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[var(--md-error-container)] hover:text-[var(--md-on-error-container)] text-[var(--md-on-surface-variant)] flex items-center justify-center cursor-pointer transition"
          >
            <Trash2 className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            className="hidden md:inline-flex min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold items-center gap-2 hover:opacity-92 active:scale-[0.98] transition cursor-pointer whitespace-nowrap"
          >
            <FileDown className="w-4 h-4 shrink-0" />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Category & Tablet/Desktop Actions Toolbar */}
      <div className="px-4 sm:px-6 lg:px-8 py-3 sm:py-4 flex flex-wrap items-center justify-between gap-3 max-w-7xl w-full mx-auto">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5 max-w-full">
          {CATEGORIES.map((cat) => {
            const active = doc.category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => onUpdateDoc({ ...doc, category: cat, updatedAt: Date.now() })}
                aria-pressed={active}
                className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)]'
                    : 'bg-[var(--md-surface-container)] text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)]'
                }`}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            );
          })}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length) onImportFiles(files);
            e.target.value = '';
          }}
        />

        <div className="hidden md:flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[40px] px-4 rounded-full bg-[var(--md-surface-container)] text-[var(--md-on-surface)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--md-surface-container-high)] cursor-pointer whitespace-nowrap"
          >
            <ImagePlus className="w-4 h-4" />
            <span>Add Photos</span>
          </button>
          <button
            type="button"
            onClick={onOpenCamera}
            className="min-h-[40px] px-4 rounded-full bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-4 h-4" />
            <span>Scan Page</span>
          </button>
        </div>
      </div>

      {/* Pages Grid */}
      <div className="px-4 sm:px-6 lg:px-8 pb-28 md:pb-12 max-w-7xl w-full mx-auto">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
          {doc.pages.map((page, index) => (
            <article
              key={page.id}
              draggable
              onDragStart={() => setDragIdx(index)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragIdx !== null && dragIdx !== index) {
                  handleMovePage(dragIdx, index);
                }
                setDragIdx(null);
              }}
              onDragEnd={() => setDragIdx(null)}
              className={`rounded-3xl bg-[var(--md-surface-container-low)] overflow-hidden flex flex-col transition-transform ${
                dragIdx === index ? 'scale-[0.97] opacity-70' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => onEditPage(index)}
                aria-label={`Edit page ${index + 1}`}
                className="relative aspect-[3/4] w-full bg-[var(--md-surface-container)] p-4 flex items-center justify-center group cursor-pointer overflow-hidden"
              >
                <img
                  src={page.processedDataUrl}
                  alt={`Page ${index + 1} of ${doc.title}`}
                  className={`max-h-full max-w-full object-contain rounded-md shadow-md bg-white transition-transform duration-200 group-hover:scale-[1.02] ${
                    rotatingId === page.id ? 'opacity-50' : ''
                  }`}
                />
              </button>

              <div className="px-3.5 py-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold tabular-nums truncate">
                    Page {index + 1}
                    <span className="text-xs font-normal text-[var(--md-on-surface-variant)] ml-1.5">
                      · {FILTER_LABELS[page.adjustments.filter]}
                    </span>
                  </span>

                  {/* Touch-friendly HIG 44pt reorder controls for phones & tablets */}
                  {doc.pages.length > 1 && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => handleMovePage(index, index - 1)}
                        aria-label={`Move page ${index + 1} left`}
                        className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[var(--md-surface-container-high)] disabled:opacity-25 flex items-center justify-center cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={index === doc.pages.length - 1}
                        onClick={() => handleMovePage(index, index + 1)}
                        aria-label={`Move page ${index + 1} right`}
                        className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[var(--md-surface-container-high)] disabled:opacity-25 flex items-center justify-center cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-[var(--md-outline-variant)]/40">
                  <button
                    type="button"
                    onClick={() => onEditPage(index)}
                    className="min-h-[40px] px-3.5 rounded-full bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>

                  <div className="flex items-center">
                    <button
                      type="button"
                      onClick={() => handleQuickRotate(page)}
                      aria-label={`Rotate page ${index + 1}`}
                      className="min-w-[40px] min-h-[40px] rounded-full hover:bg-[var(--md-surface-container-high)] flex items-center justify-center cursor-pointer text-[var(--md-on-surface-variant)]"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicatePage(index)}
                      aria-label={`Duplicate page ${index + 1}`}
                      className="min-w-[40px] min-h-[40px] rounded-full hover:bg-[var(--md-surface-container-high)] flex items-center justify-center cursor-pointer text-[var(--md-on-surface-variant)]"
                    >
                      <Copy className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadImageDataUrl(
                          page.processedDataUrl,
                          `${doc.title.replace(/\s+/g, '-')}-p${index + 1}.jpg`
                        )
                      }
                      aria-label={`Download page ${index + 1} as JPG`}
                      className="min-w-[40px] min-h-[40px] rounded-full hover:bg-[var(--md-surface-container-high)] flex items-center justify-center cursor-pointer text-[var(--md-on-surface-variant)]"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePage(index)}
                      aria-label={`Delete page ${index + 1}`}
                      className="min-w-[40px] min-h-[40px] rounded-full hover:bg-[var(--md-error-container)] hover:text-[var(--md-on-error-container)] flex items-center justify-center cursor-pointer text-[var(--md-on-surface-variant)]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}

          {/* Add Page Card */}
          <button
            type="button"
            onClick={onOpenCamera}
            className="hidden sm:flex min-h-[260px] rounded-3xl border-2 border-dashed border-[var(--md-outline-variant)] hover:border-[var(--md-primary)] hover:bg-[var(--md-surface-container-low)] transition flex-col items-center justify-center gap-3 p-6 text-[var(--md-on-surface-variant)] hover:text-[var(--md-primary)] cursor-pointer"
          >
            <span className="w-14 h-14 rounded-2xl bg-[var(--md-surface-container)] flex items-center justify-center">
              <Camera className="w-6 h-6" />
            </span>
            <div className="text-center">
              <div className="text-sm font-semibold">Add another page</div>
              <div className="text-xs opacity-75 mt-0.5">Scan or import photo</div>
            </div>
          </button>
        </div>
      </div>

      {/* Pinned Phone Thumb-Zone Bottom Action Bar */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--md-surface-container-low)]/95 backdrop-blur-md border-t border-[var(--md-outline-variant)]/45 px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Add photos"
          className="min-w-[48px] min-h-[48px] rounded-2xl bg-[var(--md-surface-container-high)] text-[var(--md-on-surface)] flex items-center justify-center cursor-pointer shrink-0"
        >
          <ImagePlus className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={onOpenCamera}
          className="flex-1 min-h-[48px] rounded-full bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer whitespace-nowrap"
        >
          <Camera className="w-4 h-4 shrink-0" />
          <span>Add Page</span>
        </button>
        <button
          type="button"
          onClick={onOpenExport}
          className="flex-1 min-h-[48px] rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition cursor-pointer whitespace-nowrap"
        >
          <FileDown className="w-4 h-4 shrink-0" />
          <span>Export PDF</span>
        </button>
      </div>
    </div>
  );
};
