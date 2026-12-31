import React, { useEffect, useRef, useState } from 'react';
import { Check, Eraser, X } from 'lucide-react';

interface SignatureModalProps {
  onClose: () => void;
  onSave: (signatureDataUrl: string) => void;
}

const INK_COLORS = [
  { id: 'charcoal', label: 'Charcoal', value: '#15191c' },
  { id: 'ink-blue', label: 'Pen Blue', value: '#123e85' },
  { id: 'emerald', label: 'Deep Green', value: '#185340' },
];

export const SignatureModal: React.FC<SignatureModalProps> = ({ onClose, onSave }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);
  const [inkColor, setInkColor] = useState(INK_COLORS[0].value);
  const [hasStroke, setHasStroke] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPosRef.current = getPos(e);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPosRef.current || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const pos = getPos(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPosRef.current.x, lastPosRef.current.y);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    lastPosRef.current = pos;
    if (!hasStroke) setHasStroke(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPosRef.current = null;
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  };

  const handleSave = () => {
    if (!canvasRef.current || !hasStroke) return;
    onSave(canvasRef.current.toDataURL('image/png'));
  };

  return (
    <div
      className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add signature"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl bg-[var(--md-surface-container-low)] text-[var(--md-on-surface)] p-5 sm:p-6 shadow-2xl animate-m3-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold">Add Signature</h3>
            <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
              Sign below to stamp on the bottom right corner of this page.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close signature pad"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-[var(--md-surface-container-high)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl bg-white border border-[var(--md-outline-variant)] overflow-hidden touch-none relative">
          <canvas
            ref={canvasRef}
            width={640}
            height={220}
            data-testid="signature-canvas"
            className="w-full h-44 cursor-crosshair block"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
          />
          <div className="pointer-events-none absolute left-6 right-6 bottom-7 border-b border-dashed border-slate-300" />
          {!hasStroke && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">
              Draw your signature here
            </span>
          )}
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            {INK_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setInkColor(c.value)}
                aria-label={`Ink color ${c.label}`}
                aria-pressed={inkColor === c.value}
                className={`min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center transition cursor-pointer ${
                  inkColor === c.value ? 'ring-2 ring-offset-2 ring-[var(--md-primary)]' : ''
                }`}
              >
                <span className="w-6 h-6 rounded-full" style={{ backgroundColor: c.value }} />
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-[var(--md-surface-container-high)] text-sm font-medium hover:opacity-90 cursor-pointer"
          >
            <Eraser className="w-4 h-4" />
            <span>Clear</span>
          </button>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-full text-sm font-semibold text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!hasStroke}
            className="inline-flex items-center gap-2 min-h-[44px] px-6 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold disabled:opacity-40 hover:opacity-92 transition cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>Apply Signature</span>
          </button>
        </div>
      </div>
    </div>
  );
};
