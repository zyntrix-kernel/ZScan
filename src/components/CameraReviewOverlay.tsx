import React, { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type { ScannedPage } from '../types';
import { FILTER_LABELS } from '../types';
import { triggerHaptic } from '../utils/haptics';
import { renderProcessedPage } from '../utils/perspectiveWarp';

interface CameraReviewOverlayProps {
  pages: ScannedPage[];
  initialIndex: number;
  onChangePages: (next: ScannedPage[]) => void;
  onClose: () => void;
  onDone: () => void;
  onNotify: (msg: string) => void;
}

export const CameraReviewOverlay: React.FC<CameraReviewOverlayProps> = ({
  pages,
  initialIndex,
  onChangePages,
  onClose,
  onDone,
  onNotify,
}) => {
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.min(Math.max(0, initialIndex), Math.max(0, pages.length - 1))
  );
  const [showOriginal, setShowOriginal] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [rotating, setRotating] = useState(false);

  // Keep activeIndex valid if pages are removed externally or internally
  useEffect(() => {
    if (pages.length === 0) {
      onClose();
      return;
    }
    if (activeIndex >= pages.length) {
      setActiveIndex(pages.length - 1);
    }
  }, [pages.length, activeIndex, onClose]);

  // Keyboard navigation for tablet/desktop keyboards (HIG parity)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        setActiveIndex((idx) => Math.max(0, idx - 1));
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        setActiveIndex((idx) => Math.min(pages.length - 1, idx + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, pages.length]);

  const currentPage = pages[activeIndex];
  if (!currentPage) return null;

  const movePage = (from: number, to: number) => {
    if (to < 0 || to >= pages.length || from === to) return;
    triggerHaptic('light');
    const next = [...pages];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChangePages(next);
    setActiveIndex(to);
  };

  const handleRotate = async () => {
    if (rotating) return;
    triggerHaptic('light');
    setRotating(true);
    try {
      const nextRot = (((currentPage.adjustments.rotation + 90) % 360) as 0 | 90 | 180 | 270);
      const nextAdj = { ...currentPage.adjustments, rotation: nextRot };
      const rendered = await renderProcessedPage(
        currentPage.originalDataUrl,
        currentPage.quad,
        nextAdj,
        { maxDimension: 1400, jpegQuality: 0.88 }
      );
      const next = pages.map((p, i) =>
        i === activeIndex
          ? {
              ...p,
              adjustments: nextAdj,
              processedDataUrl: rendered.dataUrl,
              processedWidth: rendered.width,
              processedHeight: rendered.height,
            }
          : p
      );
      onChangePages(next);
    } catch {
      onNotify('Could not rotate this page');
    } finally {
      setRotating(false);
    }
  };

  const handleDelete = () => {
    triggerHaptic('medium');
    const next = pages.filter((_, i) => i !== activeIndex);
    onChangePages(next);
    if (next.length === 0) {
      onClose();
    } else {
      setActiveIndex(Math.min(activeIndex, next.length - 1));
    }
    onNotify(`Removed page ${activeIndex + 1}`);
  };

  return (
    <div
      className="fixed inset-0 z-[77] flex flex-col bg-[#0d1210] text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Preview and reorder captured pages"
    >
      {/* Top Bar — HIG Modal Sheet Anatomy (Leading Keep Scanning, Center Count, Trailing Done) */}
      <header className="pt-safe h-16 px-3 sm:px-5 flex items-center justify-between gap-2 bg-[#141b18] border-b border-white/10 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] px-3.5 rounded-full bg-white/10 hover:bg-white/18 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
        >
          <Camera className="w-4 h-4 shrink-0" />
          <span>Keep Scanning</span>
        </button>

        <div className="text-center min-w-0">
          <div className="font-display text-sm sm:text-base font-bold tabular-nums truncate">
            Page {activeIndex + 1} of {pages.length}
          </div>
          <div className="text-[11px] text-white/65 truncate hidden sm:block">
            {showOriginal ? 'Original photo' : FILTER_LABELS[currentPage.adjustments.filter]}
          </div>
        </div>

        <button
          type="button"
          onClick={onDone}
          className="min-h-[44px] px-4 sm:px-5 rounded-full bg-[#8fd4b8] text-[#00382a] text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-92 transition cursor-pointer whitespace-nowrap shrink-0"
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>Done ({pages.length})</span>
        </button>
      </header>

      {/* Main Adaptive Workspace: Phone vertical stack | Tablet/Desktop Split View */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row">
        {/* Tablet / Desktop Leading Sidebar: Reorderable Page Column */}
        <aside
          aria-label="Captured page order"
          className="hidden md:flex flex-col w-[228px] lg:w-[264px] shrink-0 bg-[#141b18] border-r border-white/10 overflow-y-auto p-3.5 gap-2.5"
        >
          <div className="px-1 pb-1 flex items-center justify-between">
            <span className="text-xs font-semibold text-white/70">Page Order</span>
            <span className="text-[11px] text-white/50 tabular-nums">Drag to reorder</span>
          </div>

          {pages.map((p, idx) => {
            const active = idx === activeIndex;
            return (
              <div
                key={p.id}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null && dragIdx !== idx) {
                    movePage(dragIdx, idx);
                  }
                  setDragIdx(null);
                }}
                onDragEnd={() => setDragIdx(null)}
                className={`rounded-2xl p-2 flex items-center gap-2.5 transition cursor-grab active:cursor-grabbing ${
                  active
                    ? 'bg-[#8fd4b8]/20 ring-2 ring-[#8fd4b8]'
                    : 'bg-white/6 hover:bg-white/10'
                } ${dragIdx === idx ? 'opacity-50' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-label={`Preview page ${idx + 1}`}
                  className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="w-11 h-14 rounded-lg overflow-hidden bg-white shrink-0 shadow">
                    <img
                      src={p.processedDataUrl}
                      alt={`Page ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold tabular-nums">Page {idx + 1}</div>
                    <div className="text-[11px] text-white/60 truncate">
                      {FILTER_LABELS[p.adjustments.filter]}
                    </div>
                  </div>
                </button>

                {pages.length > 1 && (
                  <div className="flex flex-col shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => movePage(idx, idx - 1)}
                      aria-label={`Move page ${idx + 1} earlier`}
                      className="min-w-[34px] min-h-[30px] rounded-lg hover:bg-white/15 disabled:opacity-25 flex items-center justify-center cursor-pointer"
                    >
                      <ChevronUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === pages.length - 1}
                      onClick={() => movePage(idx, idx + 1)}
                      aria-label={`Move page ${idx + 1} later`}
                      className="min-w-[34px] min-h-[30px] rounded-lg hover:bg-white/15 disabled:opacity-25 flex items-center justify-center cursor-pointer"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </aside>

        {/* Preview Stage (fits cleanly on phone & tablet with zero clipping) */}
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-3 sm:p-6 gap-3 overflow-hidden">
          <div className="flex-1 min-h-0 w-full flex items-center justify-center relative">
            <img
              src={showOriginal ? currentPage.originalDataUrl : currentPage.processedDataUrl}
              alt={`Captured page ${activeIndex + 1} preview`}
              className={`max-h-full max-w-full w-auto h-auto rounded-lg shadow-2xl object-contain bg-white transition-opacity ${
                rotating ? 'opacity-50' : ''
              }`}
            />

            {/* Quick Prev / Next overlay arrows on tablets & desktop */}
            {pages.length > 1 && activeIndex > 0 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveIndex((i) => Math.max(0, i - 1));
                }}
                aria-label="Previous captured page"
                className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] rounded-full bg-black/55 hover:bg-black/75 text-white items-center justify-center backdrop-blur-md transition cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            {pages.length > 1 && activeIndex < pages.length - 1 && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setActiveIndex((i) => Math.min(pages.length - 1, i + 1));
                }}
                aria-label="Next captured page"
                className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] rounded-full bg-black/55 hover:bg-black/75 text-white items-center justify-center backdrop-blur-md transition cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Floating Preview Action Bar (44px+ HIG touch targets) */}
          <div className="shrink-0 flex items-center justify-center gap-1.5 sm:gap-2 flex-wrap bg-[#19221e] rounded-full p-1.5 border border-white/10">
            {pages.length > 1 && (
              <button
                type="button"
                disabled={activeIndex === 0}
                onClick={() => movePage(activeIndex, activeIndex - 1)}
                aria-label={`Move page ${activeIndex + 1} left`}
                className="md:hidden min-w-[44px] min-h-[44px] rounded-full hover:bg-white/14 disabled:opacity-30 flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setShowOriginal((v) => !v);
              }}
              aria-pressed={showOriginal}
              className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                showOriginal
                  ? 'bg-[#8fd4b8] text-[#00382a]'
                  : 'bg-white/10 hover:bg-white/18 text-white'
              }`}
            >
              <Eye className="w-4 h-4 shrink-0" />
              <span>{showOriginal ? 'Original' : 'Processed'}</span>
            </button>

            <button
              type="button"
              onClick={handleRotate}
              disabled={rotating}
              aria-label="Rotate page 90 degrees"
              className="min-h-[44px] px-3.5 rounded-full bg-white/10 hover:bg-white/18 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <RotateCw className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Rotate</span>
            </button>

            <button
              type="button"
              onClick={handleDelete}
              aria-label={`Delete page ${activeIndex + 1}`}
              className="min-h-[44px] min-w-[44px] px-3 rounded-full bg-red-500/20 hover:bg-red-500/35 text-red-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Remove</span>
            </button>

            {pages.length > 1 && (
              <button
                type="button"
                disabled={activeIndex === pages.length - 1}
                onClick={() => movePage(activeIndex, activeIndex + 1)}
                aria-label={`Move page ${activeIndex + 1} right`}
                className="md:hidden min-w-[44px] min-h-[44px] rounded-full hover:bg-white/14 disabled:opacity-30 flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Phone Bottom Swipeable Thumbnail Filmstrip (drag or tap to switch & reorder) */}
      <div className="md:hidden bg-[#141b18] border-t border-white/10 px-3 pt-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] shrink-0">
        {pages.length > 1 && (
          <p className="text-[11px] text-white/60 text-center mb-2">
            Tap arrows to reorder · Page {activeIndex + 1} of {pages.length}
          </p>
        )}
        <div className="flex items-center gap-2.5 overflow-x-auto scrollbar-none justify-center pb-0.5">
          {pages.map((p, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={p.id}
                type="button"
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null && dragIdx !== idx) {
                    movePage(dragIdx, idx);
                  }
                  setDragIdx(null);
                }}
                onDragEnd={() => setDragIdx(null)}
                onClick={() => setActiveIndex(idx)}
                aria-label={`Select page ${idx + 1}`}
                aria-pressed={active}
                className={`relative shrink-0 w-12 h-16 rounded-xl overflow-hidden bg-white transition cursor-pointer ${
                  active ? 'ring-2 ring-[#8fd4b8] scale-105' : 'opacity-70 hover:opacity-100'
                }`}
              >
                <img
                  src={p.processedDataUrl}
                  alt={`Page ${idx + 1}`}
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-0.5 left-0.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-bold text-white tabular-nums">
                  {idx + 1}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
