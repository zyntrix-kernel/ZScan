import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Maximize2,
  PenLine,
  RotateCcw,
  RotateCw,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { FilterMode, PageAdjustments, Point, Quad, ScannedPage } from '../types';
import { FILTER_LABELS, FULL_FRAME_QUAD } from '../types';
import { clampPoint } from '../utils/geometry';
import { detectDocumentQuad } from '../utils/documentDetector';
import { triggerHaptic } from '../utils/haptics';
import { loadImageElement, renderProcessedPage } from '../utils/perspectiveWarp';
import { SignatureModal } from './SignatureModal';

interface PageEditorModalProps {
  page: ScannedPage;
  pageNumber: number;
  totalPages: number;
  onClose: () => void;
  onSave: (updated: ScannedPage, applyAdjustmentsToAll: boolean) => void;
}

const FILTER_ORDER: FilterMode[] = ['original', 'magic', 'document', 'bw', 'grayscale'];

export const PageEditorModal: React.FC<PageEditorModalProps> = ({
  page,
  pageNumber,
  totalPages,
  onClose,
  onSave,
}) => {
  const [tab, setTab] = useState<'enhance' | 'crop'>('enhance');
  const [quad, setQuad] = useState<Quad>(page.quad);
  const [adjustments, setAdjustments] = useState<PageAdjustments>(page.adjustments);
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | undefined>(
    page.signatureDataUrl
  );
  const [signatureBox] = useState(
    page.signatureBox ?? { x: 0.54, y: 0.78, width: 0.34, height: 0.12 }
  );
  const [previewUrl, setPreviewUrl] = useState<string>(page.processedDataUrl);
  const [rendering, setRendering] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [applyAll, setApplyAll] = useState(false);
  const [showSignaturePad, setShowSignaturePad] = useState(false);
  const [saving, setSaving] = useState(false);

  // Interactive 4-corner drag state for perspective cropper
  const cropImgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageBox, setStageBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [draggingCorner, setDraggingCorner] = useState<number | null>(null);
  const [loupePos, setLoupePos] = useState<Point | null>(null);
  const renderTimerRef = useRef<number | null>(null);
  const [filterThumbs, setFilterThumbs] = useState<Partial<Record<FilterMode, string>>>({});

  // Measure the dark canvas stage so crop handles always fit cleanly inside phones & tablets
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const style = window.getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      setStageBox({
        w: Math.max(0, el.clientWidth - padX),
        h: Math.max(0, el.clientHeight - padY),
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (showSignaturePad) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !saving) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving, showSignaturePad]);

  // Generate crisp filter preview thumbnails once for the filter strip
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const thumbs: Partial<Record<FilterMode, string>> = {};
      for (const mode of FILTER_ORDER) {
        try {
          const res = await renderProcessedPage(
            page.originalDataUrl,
            quad,
            { ...adjustments, filter: mode, brightness: 0, contrast: 0, sharpness: 10 },
            { maxDimension: 180, jpegQuality: 0.72 }
          );
          thumbs[mode] = res.dataUrl;
        } catch {
          // Ignore preview failure
        }
      }
      if (!cancelled) setFilterThumbs(thumbs);
    })();
    return () => {
      cancelled = true;
    };
    // Only refresh thumbnails when crop/rotation changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page.originalDataUrl, quad, adjustments.rotation]);

  // Debounced live preview render in Enhance tab
  useEffect(() => {
    if (tab !== 'enhance') return;
    if (renderTimerRef.current) window.clearTimeout(renderTimerRef.current);

    setRendering(true);
    renderTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await renderProcessedPage(page.originalDataUrl, quad, adjustments, {
          maxDimension: 1100,
          jpegQuality: 0.85,
          signatureDataUrl,
          signatureBox,
        });
        setPreviewUrl(res.dataUrl);
      } finally {
        setRendering(false);
      }
    }, 90);

    return () => {
      if (renderTimerRef.current) window.clearTimeout(renderTimerRef.current);
    };
  }, [tab, page.originalDataUrl, quad, adjustments, signatureDataUrl, signatureBox]);

  const updateCornerFromPointer = useCallback((clientX: number, clientY: number, index: number) => {
    const imgEl = cropImgRef.current;
    if (!imgEl) return;
    const rect = imgEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    const nextPt = clampPoint({ x: nx, y: ny });

    setQuad((prev) => {
      const copy: Quad = [...prev] as Quad;
      copy[index] = nextPt;
      return copy;
    });
    setLoupePos(nextPt);
  }, []);

  const handleCornerPointerDown = (index: number, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingCorner(index);
    updateCornerFromPointer(e.clientX, e.clientY, index);
  };

  const handleCornerPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (draggingCorner === null) return;
    updateCornerFromPointer(e.clientX, e.clientY, draggingCorner);
  };

  const handleCornerPointerUp = () => {
    setDraggingCorner(null);
    setLoupePos(null);
  };

  const handleAutoDetect = async () => {
    triggerHaptic('light');
    try {
      const img = await loadImageElement(page.originalDataUrl);
      setQuad(detectDocumentQuad(img));
    } catch {
      // Keep current quad
    }
  };

  const handleRotate = (delta: -90 | 90) => {
    triggerHaptic('light');
    setAdjustments((prev) => ({
      ...prev,
      rotation: (((prev.rotation + delta) % 360) + 360) % 360 as 0 | 90 | 180 | 270,
    }));
  };

  const handleCommit = async () => {
    triggerHaptic('medium');
    setSaving(true);
    try {
      const rendered = await renderProcessedPage(page.originalDataUrl, quad, adjustments, {
        maxDimension: 1600,
        jpegQuality: 0.9,
        signatureDataUrl,
        signatureBox,
      });
      onSave(
        {
          ...page,
          quad,
          adjustments,
          signatureDataUrl,
          signatureBox,
          processedDataUrl: rendered.dataUrl,
          processedWidth: rendered.width,
          processedHeight: rendered.height,
        },
        applyAll
      );
    } finally {
      setSaving(false);
    }
  };

  const quadSvgPoints = quad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ');

  // Fit crop image tightly inside the measured stage while reserving breathing room for corner handles
  const cropFitStyle: React.CSSProperties | undefined = (() => {
    if (stageBox.w <= 0 || stageBox.h <= 0) return undefined;
    const availW = Math.max(120, stageBox.w - 20);
    const availH = Math.max(120, stageBox.h - 20);
    const natW = Math.max(1, page.originalWidth || 3);
    const natH = Math.max(1, page.originalHeight || 4);
    const scale = Math.min(availW / natW, availH / natH);
    return {
      width: `${Math.floor(natW * scale)}px`,
      height: `${Math.floor(natH * scale)}px`,
    };
  })();

  return (
    <div
      className="fixed inset-0 z-[78] flex flex-col bg-[var(--md-surface)] text-[var(--md-on-surface)]"
      role="dialog"
      aria-modal="true"
      aria-label={`Edit page ${pageNumber}`}
    >
      {/* Top App Bar */}
      <header className="pt-safe h-14 sm:h-16 px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-3 border-b border-[var(--md-outline-variant)]/60 bg-[var(--md-surface-container-low)] shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Cancel editing"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-[var(--md-surface-container-high)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold truncate">Edit Page {pageNumber}</h2>
            <p className="text-[11px] text-[var(--md-on-surface-variant)] tabular-nums">
              {pageNumber} of {totalPages}
            </p>
          </div>
        </div>

        {/* Mode Switcher (tablet/desktop header) */}
        <div className="hidden sm:flex items-center rounded-full bg-[var(--md-surface-container-highest)] p-1 gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setTab('enhance');
            }}
            aria-pressed={tab === 'enhance'}
            className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
              tab === 'enhance'
                ? 'bg-[var(--md-surface-container-lowest)] text-[var(--md-on-surface)] shadow-sm'
                : 'text-[var(--md-on-surface-variant)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Enhance</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setTab('crop');
            }}
            aria-pressed={tab === 'crop'}
            className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
              tab === 'crop'
                ? 'bg-[var(--md-surface-container-lowest)] text-[var(--md-on-surface)] shadow-sm'
                : 'text-[var(--md-on-surface-variant)]'
            }`}
          >
            <Crop className="w-3.5 h-3.5" />
            <span>Crop</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleCommit}
          disabled={saving}
          className="min-h-[40px] sm:min-h-[42px] px-4 sm:px-5 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-92 disabled:opacity-50 transition cursor-pointer whitespace-nowrap shrink-0"
        >
          <Check className="w-4 h-4" />
          <span>{saving ? 'Saving…' : 'Done'}</span>
        </button>
      </header>

      {/* Compact Phone Mode Switcher Bar */}
      <div className="sm:hidden px-4 py-2 bg-[var(--md-surface-container-low)] border-b border-[var(--md-outline-variant)]/40 shrink-0">
        <div className="flex items-center rounded-full bg-[var(--md-surface-container-highest)] p-1 gap-1">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setTab('enhance');
            }}
            aria-pressed={tab === 'enhance'}
            className={`flex-1 min-h-[38px] rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
              tab === 'enhance'
                ? 'bg-[var(--md-surface-container-lowest)] text-[var(--md-on-surface)] shadow-sm'
                : 'text-[var(--md-on-surface-variant)]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Enhance</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setTab('crop');
            }}
            aria-pressed={tab === 'crop'}
            className={`flex-1 min-h-[38px] rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
              tab === 'crop'
                ? 'bg-[var(--md-surface-container-lowest)] text-[var(--md-on-surface)] shadow-sm'
                : 'text-[var(--md-on-surface-variant)]'
            }`}
          >
            <Crop className="w-3.5 h-3.5" />
            <span>Crop</span>
          </button>
        </div>
      </div>

      {/* Main Split Workspace (side-by-side on tablets md: and desktop lg:) */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row">
        {/* Preview / Crop Canvas Area */}
        <div
          ref={stageRef}
          className="flex-1 min-h-0 bg-[#121614] dark:bg-[#090d0b] relative flex items-center justify-center p-3 sm:p-6 lg:p-8 overflow-hidden select-none"
        >
          {tab === 'enhance' ? (
            <div className="w-full h-full min-h-0 flex flex-col items-center justify-center gap-2.5">
              <div className="flex-1 min-h-0 w-full flex items-center justify-center relative">
                <img
                  src={showOriginal ? page.originalDataUrl : previewUrl}
                  alt={`Page ${pageNumber} preview`}
                  className="max-h-full max-w-full w-auto h-auto rounded-lg shadow-2xl object-contain bg-white"
                />
                {rendering && (
                  <div className="absolute top-2.5 right-2.5 px-3 py-1 rounded-full bg-black/65 text-white text-[11px] font-medium backdrop-blur-md">
                    Updating…
                  </div>
                )}
              </div>
              <button
                type="button"
                onPointerDown={() => setShowOriginal(true)}
                onPointerUp={() => setShowOriginal(false)}
                onPointerLeave={() => setShowOriginal(false)}
                onPointerCancel={() => setShowOriginal(false)}
                className="shrink-0 min-h-[36px] px-4 py-1.5 rounded-full bg-white/14 text-white text-xs font-medium backdrop-blur-md hover:bg-white/24 transition cursor-pointer whitespace-nowrap"
              >
                {showOriginal ? 'Showing Original' : 'Hold to Compare Original'}
              </button>
            </div>
          ) : (
            <div className="relative touch-none shrink-0" style={cropFitStyle}>
              <img
                ref={cropImgRef}
                src={page.originalDataUrl}
                alt="Drag corners to crop document"
                draggable={false}
                className="w-full h-full block rounded-sm select-none object-fill"
              />

              {/* Perspective Overlay SVG */}
              <svg
                className="pointer-events-none absolute inset-0 w-full h-full"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
              >
                <polygon
                  points={quadSvgPoints}
                  fill="rgba(143, 212, 184, 0.16)"
                  stroke="#8fd4b8"
                  strokeWidth="0.7"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>

              {/* Draggable Corner Handles */}
              {quad.map((pt, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Drag corner ${idx + 1}`}
                  onPointerDown={(e) => handleCornerPointerDown(idx, e)}
                  onPointerMove={handleCornerPointerMove}
                  onPointerUp={handleCornerPointerUp}
                  onPointerCancel={handleCornerPointerUp}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-11 h-11 rounded-full flex items-center justify-center cursor-grab active:cursor-grabbing touch-none focus-visible:outline-none"
                  style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                >
                  <span
                    className={`w-6 h-6 rounded-full border-[3px] border-white shadow-lg transition-transform ${
                      draggingCorner === idx ? 'bg-[#1e5f4b] scale-125' : 'bg-[#8fd4b8]'
                    }`}
                  />
                </button>
              ))}

              {/* Zoomed Magnifier Loupe during corner drag */}
              {draggingCorner !== null && loupePos && (
                <div
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-[145%] w-24 h-24 rounded-full border-[3px] border-white shadow-2xl overflow-hidden bg-slate-900"
                  style={{
                    left: `${Math.min(86, Math.max(14, loupePos.x * 100))}%`,
                    top: `${Math.max(22, loupePos.y * 100)}%`,
                    backgroundImage: `url(${page.originalDataUrl})`,
                    backgroundSize: '420% 420%',
                    backgroundPosition: `${loupePos.x * 100}% ${loupePos.y * 100}%`,
                  }}
                >
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-4 h-px bg-[#8fd4b8]" />
                    <div className="absolute h-4 w-px bg-[#8fd4b8]" />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right (tablet/desktop) or Bottom (phone) Inspector Panel */}
        <aside className="max-h-[44vh] md:max-h-none md:w-[300px] lg:w-[360px] shrink-0 bg-[var(--md-surface-container-low)] border-t md:border-t-0 md:border-l border-[var(--md-outline-variant)]/60 overflow-y-auto p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-4 sm:space-y-5">
          {tab === 'crop' ? (
            <>
              <div>
                <h3 className="font-display text-sm font-bold">Perspective Crop</h3>
                <p className="text-xs text-[var(--md-on-surface-variant)] mt-1 leading-relaxed">
                  Drag the four corner handles onto your page corners. ZScan automatically
                  flattens tilted angles into a crisp rectangle.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleAutoDetect}
                  className="min-h-[48px] rounded-2xl bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 cursor-pointer px-3"
                >
                  <ScanLine className="w-4 h-4" />
                  <span>Auto-Detect</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQuad(FULL_FRAME_QUAD)}
                  className="min-h-[48px] rounded-2xl bg-[var(--md-surface-container)] text-[var(--md-on-surface)] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[var(--md-surface-container-high)] cursor-pointer px-3"
                >
                  <Maximize2 className="w-4 h-4" />
                  <span>Full Frame</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRotate(-90)}
                  className="min-h-[48px] rounded-2xl bg-[var(--md-surface-container)] text-[var(--md-on-surface)] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[var(--md-surface-container-high)] cursor-pointer px-3"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Rotate Left</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRotate(90)}
                  className="min-h-[48px] rounded-2xl bg-[var(--md-surface-container)] text-[var(--md-on-surface)] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[var(--md-surface-container-high)] cursor-pointer px-3"
                >
                  <RotateCw className="w-4 h-4" />
                  <span>Rotate Right</span>
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-semibold text-[var(--md-on-surface-variant)]">
                    Fine Straighten
                  </span>
                  <span className="font-semibold tabular-nums">
                    {adjustments.straighten > 0 ? `+${adjustments.straighten}°` : `${adjustments.straighten}°`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-15}
                  max={15}
                  step={0.5}
                  value={adjustments.straighten}
                  onChange={(e) =>
                    setAdjustments((prev) => ({ ...prev, straighten: Number(e.target.value) }))
                  }
                  aria-label="Fine straighten angle"
                  className="m3-slider w-full"
                />
              </div>

              <button
                type="button"
                onClick={() => setTab('enhance')}
                className="w-full min-h-[48px] rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-92 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Preview Flattened Page</span>
              </button>
            </>
          ) : (
            <>
              {/* Filter Carousel */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[var(--md-on-surface-variant)]">
                    Document Filter
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleRotate(-90)}
                      aria-label="Rotate left 90 degrees"
                      className="min-w-[36px] min-h-[36px] rounded-full hover:bg-[var(--md-surface-container-high)] flex items-center justify-center cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotate(90)}
                      aria-label="Rotate right 90 degrees"
                      className="min-w-[36px] min-h-[36px] rounded-full hover:bg-[var(--md-surface-container-high)] flex items-center justify-center cursor-pointer"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex md:grid md:grid-cols-3 gap-2.5 overflow-x-auto md:overflow-visible scrollbar-none pb-1 snap-x">
                  {FILTER_ORDER.map((mode) => {
                    const active = adjustments.filter === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setAdjustments((prev) => ({ ...prev, filter: mode }));
                        }}
                        aria-pressed={active}
                        className={`shrink-0 w-[76px] md:w-auto snap-start rounded-2xl p-1.5 text-center transition cursor-pointer ${
                          active
                            ? 'bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] ring-2 ring-[var(--md-primary)]'
                            : 'bg-[var(--md-surface-container)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-high)]'
                        }`}
                      >
                        <div className="aspect-[3/4] rounded-xl overflow-hidden bg-white mb-1">
                          {filterThumbs[mode] ? (
                            <img
                              src={filterThumbs[mode]}
                              alt=""
                              aria-hidden="true"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full bg-[var(--md-surface-container-highest)]" />
                          )}
                        </div>
                        <span className="text-[11px] font-semibold block truncate leading-tight">
                          {FILTER_LABELS[mode]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Adjustments */}
              <div className="space-y-4">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-[var(--md-on-surface-variant)]">Brightness</span>
                    <span className="font-semibold tabular-nums">{adjustments.brightness}</span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    value={adjustments.brightness}
                    onChange={(e) =>
                      setAdjustments((prev) => ({ ...prev, brightness: Number(e.target.value) }))
                    }
                    aria-label="Brightness"
                    className="m3-slider w-full"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-[var(--md-on-surface-variant)]">Contrast</span>
                    <span className="font-semibold tabular-nums">{adjustments.contrast}</span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={60}
                    value={adjustments.contrast}
                    onChange={(e) =>
                      setAdjustments((prev) => ({ ...prev, contrast: Number(e.target.value) }))
                    }
                    aria-label="Contrast"
                    className="m3-slider w-full"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-[var(--md-on-surface-variant)]">Sharpness</span>
                    <span className="font-semibold tabular-nums">{adjustments.sharpness}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={adjustments.sharpness}
                    onChange={(e) =>
                      setAdjustments((prev) => ({ ...prev, sharpness: Number(e.target.value) }))
                    }
                    aria-label="Sharpness"
                    className="m3-slider w-full"
                  />
                </div>
              </div>

              {/* Signature action */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSignaturePad(true)}
                  className="flex-1 min-h-[44px] rounded-2xl bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 cursor-pointer"
                >
                  <PenLine className="w-4 h-4" />
                  <span>{signatureDataUrl ? 'Replace Signature' : 'Add Signature'}</span>
                </button>
                {signatureDataUrl && (
                  <button
                    type="button"
                    onClick={() => setSignatureDataUrl(undefined)}
                    aria-label="Remove signature"
                    className="min-w-[44px] min-h-[44px] rounded-2xl bg-[var(--md-error-container)] text-[var(--md-on-error-container)] flex items-center justify-center hover:opacity-90 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Apply to all toggle */}
              {totalPages > 1 && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={applyAll}
                  onClick={() => setApplyAll((v) => !v)}
                  className="w-full flex items-center justify-between gap-3 rounded-2xl bg-[var(--md-surface-container)] px-4 py-3 text-left cursor-pointer"
                >
                  <span className="text-xs font-semibold">Apply filter & tone to all {totalPages} pages</span>
                  <span
                    className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                      applyAll ? 'bg-[var(--md-primary)]' : 'bg-[var(--md-outline-variant)]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        applyAll ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  setAdjustments({
                    filter: 'magic',
                    brightness: 0,
                    contrast: 0,
                    sharpness: 15,
                    rotation: 0,
                    straighten: 0,
                  })
                }
                className="w-full min-h-[40px] rounded-full text-xs font-semibold text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] cursor-pointer"
              >
                Reset Adjustments
              </button>
            </>
          )}
        </aside>
      </div>

      {showSignaturePad && (
        <SignatureModal
          onClose={() => setShowSignaturePad(false)}
          onSave={(sig) => {
            setSignatureDataUrl(sig);
            setShowSignaturePad(false);
          }}
        />
      )}
    </div>
  );
};
