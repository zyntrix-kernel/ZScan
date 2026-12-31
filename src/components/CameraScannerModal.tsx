import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Crop,
  Flashlight,
  Grid3x3,
  ImagePlus,
  RefreshCw,
  ScanLine,
  Sparkles,
  X,
} from 'lucide-react';
import type { FilterMode, Quad, ScannedPage } from '../types';
import { DEFAULT_ADJUSTMENTS, FULL_FRAME_QUAD } from '../types';
import {
  analyzeDocumentFrame,
  evaluateStability,
  quadDifference,
  smoothQuad,
  type StabilityFrame,
} from '../utils/documentDetector';
import { fileToNormalizedDataUrl, loadImageElement, renderProcessedPage } from '../utils/perspectiveWarp';
import { triggerHaptic } from '../utils/haptics';
import { createSingleDemoPage } from '../utils/sampleGenerator';
import { generateId, reorderPages } from '../utils/documentLogic';
import {
  diagnoseCameraError,
  requestCameraStreamWithFallback,
  type CameraDiagnosis,
} from '../utils/cameraPermission';
import { CameraReviewOverlay } from './CameraReviewOverlay';

interface CameraScannerModalProps {
  defaultFilter: FilterMode;
  autoCrop: boolean;
  autoCapture: boolean;
  onAutoCropChange: (enabled: boolean) => void;
  onAutoCaptureChange: (enabled: boolean) => void;
  onClose: () => void;
  onFinish: (pages: ScannedPage[]) => void;
  onNotify: (msg: string) => void;
}

interface OverlayBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Computes the rendered rect of an object-contain <video> inside its container. */
function computeVideoContentRect(video: HTMLVideoElement): OverlayBox | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const cw = video.clientWidth;
  const ch = video.clientHeight;
  if (!vw || !vh || !cw || !ch) return null;

  const videoRatio = vw / vh;
  const containerRatio = cw / ch;
  if (videoRatio > containerRatio) {
    const height = cw / videoRatio;
    return { left: 0, top: (ch - height) / 2, width: cw, height };
  }
  const width = ch * videoRatio;
  return { left: (cw - width) / 2, top: 0, width, height: ch };
}

export const CameraScannerModal: React.FC<CameraScannerModalProps> = ({
  defaultFilter,
  autoCrop,
  autoCapture,
  onAutoCropChange,
  onAutoCaptureChange,
  onClose,
  onFinish,
  onNotify,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCamInputRef = useRef<HTMLInputElement | null>(null);

  // Refs used by the live detection loop so toggles apply immediately without restarting interval
  const autoCropRef = useRef(autoCrop);
  const autoCaptureRef = useRef(autoCapture);
  const capturingRef = useRef(false);
  const smoothedQuadRef = useRef<Quad | null>(null);
  const historyRef = useRef<StabilityFrame[]>([]);
  const lastAutoShotTimeRef = useRef(0);
  const lastAutoShotQuadRef = useRef<Quad | null>(null);
  const waitingForChangeRef = useRef(false);

  autoCropRef.current = autoCrop;
  autoCaptureRef.current = autoCapture;

  const [cameraState, setCameraState] = useState<'loading' | 'active' | 'unavailable'>('loading');
  const [cameraDiagnosis, setCameraDiagnosis] = useState<CameraDiagnosis | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [showGrid, setShowGrid] = useState(true);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [captured, setCaptured] = useState<ScannedPage[]>([]);
  const [capturing, setCapturing] = useState(false);
  const [flashEffect, setFlashEffect] = useState(false);
  const [reviewIndex, setReviewIndex] = useState<number | null>(null);
  const [stripDragIdx, setStripDragIdx] = useState<number | null>(null);

  // Live detection HUD state
  const [liveQuad, setLiveQuad] = useState<Quad | null>(null);
  const [liveClearlyVisible, setLiveClearlyVisible] = useState(false);
  const [autoProgress, setAutoProgress] = useState(0);
  const [videoRect, setVideoRect] = useState<OverlayBox | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(async (mode: 'environment' | 'user') => {
    stopStream();
    setCameraState('loading');
    setCameraDiagnosis(null);
    setTorchOn(false);
    setTorchSupported(false);
    setLiveQuad(null);
    setAutoProgress(0);
    historyRef.current = [];
    smoothedQuadRef.current = null;

    try {
      const stream = await requestCameraStreamWithFallback(mode);
      streamRef.current = stream;

      const track = stream.getVideoTracks()[0];
      const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean };
      setTorchSupported(Boolean(caps.torch));

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraState('active');
    } catch (err) {
      setCameraDiagnosis(diagnoseCameraError(err));
      setCameraState('unavailable');
    }
  }, [stopStream]);

  useEffect(() => {
    startCamera(facingMode);
    return () => stopStream();
  }, [facingMode, startCamera, stopStream]);

  // Reset stability state whenever toggles change
  useEffect(() => {
    if (!autoCrop && !autoCapture) {
      setLiveQuad(null);
      setLiveClearlyVisible(false);
      smoothedQuadRef.current = null;
    }
    if (!autoCapture) {
      setAutoProgress(0);
      historyRef.current = [];
      waitingForChangeRef.current = false;
    }
  }, [autoCrop, autoCapture]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      onNotify('Flashlight unavailable on this device');
    }
  };

  const processNewImage = useCallback(
    async (
      dataUrl: string,
      width: number,
      height: number,
      overrideQuad?: Quad | null
    ): Promise<ScannedPage> => {
      let quad: Quad = FULL_FRAME_QUAD;
      if (autoCropRef.current) {
        if (overrideQuad) {
          quad = overrideQuad;
        } else {
          const img = await loadImageElement(dataUrl);
          quad = analyzeDocumentFrame(img).quad;
        }
      }
      const adjustments = { ...DEFAULT_ADJUSTMENTS, filter: defaultFilter };
      const rendered = await renderProcessedPage(dataUrl, quad, adjustments, {
        maxDimension: 1400,
        jpegQuality: 0.88,
      });
      return {
        id: generateId('page'),
        originalDataUrl: dataUrl,
        originalWidth: width,
        originalHeight: height,
        quad,
        adjustments,
        processedDataUrl: rendered.dataUrl,
        processedWidth: rendered.width,
        processedHeight: rendered.height,
        createdAt: Date.now(),
      };
    },
    [defaultFilter]
  );

  const captureFrame = useCallback(
    async (preferredQuad?: Quad | null, source: 'manual' | 'auto' = 'manual') => {
      const video = videoRef.current;
      if (!video || cameraState !== 'active' || capturingRef.current) return;
      capturingRef.current = true;
      setCapturing(true);
      setFlashEffect(true);
      setTimeout(() => setFlashEffect(false), 180);

      try {
        const vw = video.videoWidth || 1280;
        const vh = video.videoHeight || 720;
        const c = document.createElement('canvas');
        c.width = vw;
        c.height = vh;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(video, 0, 0, vw, vh);
        const rawUrl = c.toDataURL('image/jpeg', 0.92);
        const page = await processNewImage(rawUrl, vw, vh, preferredQuad ?? smoothedQuadRef.current);
        setCaptured((prev) => [...prev, page]);
        triggerHaptic(source === 'auto' ? 'success' : 'light');
        if (source === 'auto') {
          onNotify(autoCropRef.current ? 'Auto-captured & cropped page' : 'Auto-captured page');
        }
      } catch {
        onNotify('Could not capture frame. Try again.');
      } finally {
        capturingRef.current = false;
        setCapturing(false);
      }
    },
    [cameraState, onNotify, processNewImage]
  );

  // Real-time live document edge detection + auto-click stability loop (paused while previewing pages)
  useEffect(() => {
    if (cameraState !== 'active' || reviewIndex !== null) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2) return;

      setVideoRect(computeVideoContentRect(video));

      if (!autoCropRef.current && !autoCaptureRef.current) {
        return;
      }

      if (capturingRef.current) return;

      const analysis = analyzeDocumentFrame(video);
      const now = Date.now();

      if (analysis.detected) {
        const smoothed = smoothQuad(smoothedQuadRef.current, analysis.quad, 0.35);
        smoothedQuadRef.current = smoothed;
        setLiveQuad(smoothed);
        setLiveClearlyVisible(analysis.isClearlyVisible);
      } else {
        smoothedQuadRef.current = null;
        setLiveQuad(null);
        setLiveClearlyVisible(false);
      }

      if (!autoCaptureRef.current) {
        setAutoProgress(0);
        return;
      }

      // If we just auto-captured, wait until cooldown passes AND the user moves/replaces the page
      if (waitingForChangeRef.current) {
        const cooldownPassed = now - lastAutoShotTimeRef.current > 2200;
        const pageGone = !analysis.isClearlyVisible;
        const pageMoved =
          analysis.detected &&
          lastAutoShotQuadRef.current !== null &&
          quadDifference(analysis.quad, lastAutoShotQuadRef.current) > 0.14;

        if (cooldownPassed && (pageGone || pageMoved)) {
          waitingForChangeRef.current = false;
          historyRef.current = [];
        } else {
          setAutoProgress(0);
          return;
        }
      }

      const history = historyRef.current;
      history.push({
        quad: analysis.quad,
        isClearlyVisible: analysis.isClearlyVisible,
        timestamp: now,
      });
      // Keep last ~2.2 seconds of samples
      while (history.length > 0 && now - history[0].timestamp > 2200) {
        history.shift();
      }

      const stability = evaluateStability(history, {
        holdDurationMs: 1100,
        maxCornerJitter: 0.045,
        minFrames: 3,
      });

      setAutoProgress(stability.progress);

      if (stability.stable && stability.smoothedQuad) {
        lastAutoShotTimeRef.current = now;
        lastAutoShotQuadRef.current = stability.smoothedQuad;
        waitingForChangeRef.current = true;
        historyRef.current = [];
        setAutoProgress(0);
        captureFrame(stability.smoothedQuad, 'auto');
      }
    }, 150);

    return () => window.clearInterval(timer);
  }, [cameraState, captureFrame, reviewIndex]);

  // Keyboard shortcuts for tablets with keyboards / desktop (HIG parity: Space shutter, Esc close)
  useEffect(() => {
    if (reviewIndex !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        stopStream();
        onClose();
      } else if (e.key === ' ' && cameraState === 'active' && !capturingRef.current) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT') return;
        e.preventDefault();
        captureFrame(smoothedQuadRef.current, 'manual');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cameraState, captureFrame, onClose, reviewIndex, stopStream]);

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setCapturing(true);
    try {
      const imported: ScannedPage[] = [];
      for (const file of files) {
        const normalized = await fileToNormalizedDataUrl(file, 2000);
        const page = await processNewImage(normalized.dataUrl, normalized.width, normalized.height);
        imported.push(page);
      }
      setCaptured((prev) => [...prev, ...imported]);
      onNotify(`Added ${imported.length} ${imported.length === 1 ? 'page' : 'pages'}`);
    } catch {
      onNotify('Could not read one or more selected images');
    } finally {
      setCapturing(false);
      e.target.value = '';
    }
  };

  const handleAddSample = async (kind: 'invoice' | 'receipt' | 'notes') => {
    setCapturing(true);
    try {
      const page = await createSingleDemoPage(kind);
      setCaptured((prev) => [...prev, page]);
    } finally {
      setCapturing(false);
    }
  };

  const handleDone = () => {
    stopStream();
    if (captured.length > 0) {
      onFinish(captured);
    } else {
      onClose();
    }
  };

  const statusText = (() => {
    if (captured.length > 0 && autoProgress === 0 && !liveClearlyVisible) {
      return `${captured.length} ${captured.length === 1 ? 'page' : 'pages'} scanned`;
    }
    if (cameraState !== 'active') {
      return captured.length > 0
        ? `${captured.length} ${captured.length === 1 ? 'page' : 'pages'} ready`
        : 'Import or scan pages';
    }
    if (autoCapture && autoProgress > 0.05) {
      return autoProgress >= 0.85 ? 'Capturing…' : 'Hold steady — auto-clicking';
    }
    if (autoCrop && liveClearlyVisible) {
      return autoCapture ? 'Document locked — hold still' : 'Document detected — ready';
    }
    if (autoCrop) {
      return 'Place entire document in view';
    }
    return 'Full-frame mode';
  })();

  const quadSvgPoints = liveQuad
    ? liveQuad.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')
    : '';

  const ringRadius = 40;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - autoProgress);

  return (
    <div
      className="fixed inset-0 z-[75] flex flex-col bg-[#0d1210] text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Document scanner camera"
    >
      {/* Top Bar */}
      <div className="pt-safe px-4 h-16 flex items-center justify-between gap-3 bg-gradient-to-b from-black/75 to-transparent z-10 shrink-0">
        <button
          type="button"
          onClick={() => {
            stopStream();
            onClose();
          }}
          aria-label="Close scanner"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/12 hover:bg-white/20 backdrop-blur-md transition cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>

        <span
          role="status"
          aria-live="polite"
          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold tracking-tight whitespace-nowrap truncate max-w-[55vw] backdrop-blur-md transition-colors ${
            liveClearlyVisible && (autoCrop || autoCapture)
              ? 'bg-[#8fd4b8]/25 text-[#c7f5df] border border-[#8fd4b8]/45'
              : 'bg-white/12 text-white/95'
          }`}
        >
          {statusText}
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          {torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              aria-label="Toggle flash"
              aria-pressed={torchOn}
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full backdrop-blur-md transition cursor-pointer ${
                torchOn ? 'bg-amber-400 text-slate-950' : 'bg-white/12 hover:bg-white/20 text-white'
              }`}
            >
              <Flashlight className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            aria-label="Toggle alignment grid"
            aria-pressed={showGrid}
            className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full backdrop-blur-md transition cursor-pointer ${
              showGrid ? 'bg-white/25 text-white' : 'bg-white/10 text-white/75'
            }`}
          >
            <Grid3x3 className="w-4 h-4" />
          </button>
          {cameraState === 'active' && (
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              aria-label="Switch camera"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/12 hover:bg-white/20 backdrop-blur-md transition cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Viewfinder */}
      <div className="flex-1 relative overflow-hidden flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`w-full h-full object-contain transition-opacity ${
            cameraState === 'active' ? 'opacity-100' : 'opacity-0 pointer-events-none absolute'
          }`}
        />

        {/* Alignment grid */}
        {cameraState === 'active' && showGrid && (
          <div className="pointer-events-none absolute inset-6 sm:inset-12 border border-white/25 rounded-2xl">
            <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/15" />
            <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/15" />
            <div className="absolute top-1/3 left-0 right-0 h-px bg-white/15" />
            <div className="absolute top-2/3 left-0 right-0 h-px bg-white/15" />
          </div>
        )}

        {/* Live Auto-Crop Document Boundary Overlay */}
        {cameraState === 'active' && (autoCrop || autoCapture) && liveQuad && videoRect && (
          <div
            className="pointer-events-none absolute"
            style={{
              left: `${videoRect.left}px`,
              top: `${videoRect.top}px`,
              width: `${videoRect.width}px`,
              height: `${videoRect.height}px`,
            }}
          >
            <svg className="w-full h-full" viewBox="0 0 100 100" preserveAspectRatio="none">
              <polygon
                points={quadSvgPoints}
                fill={liveClearlyVisible ? 'rgba(143, 212, 184, 0.22)' : 'rgba(255, 255, 255, 0.08)'}
                stroke={liveClearlyVisible ? '#8fd4b8' : 'rgba(255, 255, 255, 0.7)'}
                strokeWidth="0.9"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {liveQuad.map((pt, idx) => (
              <span
                key={idx}
                className={`absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow-md transition-colors ${
                  liveClearlyVisible ? 'bg-[#8fd4b8]' : 'bg-white/70'
                }`}
                style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
              />
            ))}
          </div>
        )}

        {flashEffect && <div className="pointer-events-none absolute inset-0 bg-white/85 z-20" />}

        {cameraState === 'loading' && (
          <div className="text-center space-y-3">
            <Camera className="w-10 h-10 mx-auto text-[#9be3c3] animate-pulse" />
            <p className="text-sm text-white/80">Opening camera viewfinder…</p>
          </div>
        )}

        {cameraState === 'unavailable' && (
          <div className="w-full max-w-md rounded-3xl bg-[#1a221f] p-6 sm:p-7 text-center space-y-4 mx-4">
            <div className="w-14 h-14 rounded-2xl bg-[#0b4a38] text-[#b9ebd4] flex items-center justify-center mx-auto">
              <Camera className="w-7 h-7" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold">
                {cameraDiagnosis?.title ?? 'Camera unavailable here'}
              </h3>
              <p className="mt-1.5 text-sm text-white/75 leading-relaxed">
                {cameraDiagnosis?.message ??
                  'Use your device camera app or import photos from your gallery.'}
              </p>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => nativeCamInputRef.current?.click()}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-full bg-[#8fd4b8] text-[#00382a] text-sm font-semibold hover:opacity-92 transition cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Take Photo with Device Camera</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-white/12 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold transition cursor-pointer px-3"
                >
                  <ImagePlus className="w-4 h-4 shrink-0" />
                  <span>Choose Photos</span>
                </button>
                {cameraDiagnosis?.canRetry !== false && (
                  <button
                    type="button"
                    onClick={() => startCamera(facingMode)}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full bg-white/12 hover:bg-white/20 text-white text-xs sm:text-sm font-semibold transition cursor-pointer px-3"
                  >
                    <RefreshCw className="w-4 h-4 shrink-0" />
                    <span>Retry Camera</span>
                  </button>
                )}
              </div>

              <div className="pt-1 flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={capturing}
                  onClick={() => handleAddSample('invoice')}
                  className="min-h-[40px] px-3.5 rounded-full bg-white/8 hover:bg-white/16 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Sample Invoice</span>
                </button>
                <button
                  type="button"
                  disabled={capturing}
                  onClick={() => handleAddSample('receipt')}
                  className="min-h-[40px] px-3.5 rounded-full bg-white/8 hover:bg-white/16 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Sample Receipt</span>
                </button>
                <button
                  type="button"
                  disabled={capturing}
                  onClick={() => handleAddSample('notes')}
                  className="min-h-[40px] px-3.5 rounded-full bg-white/8 hover:bg-white/16 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Sample Notes</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Controls: Auto-Crop / Auto-Click Toggles + Shutter & Batch Tray */}
      <div className="px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-black/95 via-black/80 to-transparent shrink-0">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleFileImport}
        />
        <input
          ref={nativeCamInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handleFileImport}
        />

        {/* Auto-Crop & Auto-Click Live Toggles */}
        <div className="flex items-center justify-center gap-2.5 mb-4">
          <button
            type="button"
            role="switch"
            aria-checked={autoCrop}
            onClick={() => {
              const next = !autoCrop;
              onAutoCropChange(next);
              if (!next && autoCapture) {
                onAutoCaptureChange(false);
              }
            }}
            className={`min-h-[40px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
              autoCrop
                ? 'bg-[#8fd4b8] text-[#00382a] shadow-sm'
                : 'bg-white/12 text-white/85 hover:bg-white/20'
            }`}
          >
            <Crop className="w-3.5 h-3.5 shrink-0" />
            <span>Auto-Crop: {autoCrop ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={autoCapture}
            onClick={() => {
              const next = !autoCapture;
              onAutoCaptureChange(next);
              if (next && !autoCrop) {
                onAutoCropChange(true);
              }
            }}
            className={`min-h-[40px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
              autoCapture
                ? 'bg-[#8fd4b8] text-[#00382a] shadow-sm'
                : 'bg-white/12 text-white/85 hover:bg-white/20'
            }`}
          >
            <ScanLine className="w-3.5 h-3.5 shrink-0" />
            <span>Auto-Click: {autoCapture ? 'On' : 'Off'}</span>
          </button>
        </div>

        {captured.length > 0 && (
          <div className="mb-4 space-y-1.5">
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setReviewIndex(captured.length - 1);
                }}
                className="text-[11px] font-semibold text-[#b9ebd4] hover:underline cursor-pointer"
              >
                {captured.length === 1
                  ? 'Tap thumbnail to preview'
                  : 'Tap to preview or drag to reorder'}
              </button>
            </div>
            <div className="flex items-center gap-2.5 overflow-x-auto scrollbar-none pb-1 justify-center">
              {captured.map((page, idx) => (
                <div
                  key={page.id}
                  draggable
                  onDragStart={() => setStripDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (stripDragIdx !== null && stripDragIdx !== idx) {
                      triggerHaptic('light');
                      setCaptured((prev) => reorderPages(prev, stripDragIdx, idx));
                    }
                    setStripDragIdx(null);
                  }}
                  onDragEnd={() => setStripDragIdx(null)}
                  className={`relative shrink-0 w-14 h-[74px] rounded-xl overflow-hidden bg-white shadow-md ring-2 transition ${
                    stripDragIdx === idx
                      ? 'ring-[#8fd4b8] opacity-60 scale-95'
                      : 'ring-white/25 hover:ring-[#8fd4b8]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setReviewIndex(idx);
                    }}
                    aria-label={`Preview captured page ${idx + 1}`}
                    className="w-full h-full block cursor-pointer"
                  >
                    <img
                      src={page.processedDataUrl}
                      alt={`Captured page ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic('light');
                      setCaptured((prev) => prev.filter((p) => p.id !== page.id));
                    }}
                    aria-label={`Remove captured page ${idx + 1}`}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-red-600 transition cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                  <span className="pointer-events-none absolute bottom-1 left-1 px-1.5 py-0.5 rounded-md bg-black/75 text-[10px] font-semibold tabular-nums">
                    {idx + 1}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="max-w-xl mx-auto flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Import photos"
            className="min-w-[52px] min-h-[52px] rounded-2xl bg-white/14 hover:bg-white/22 flex items-center justify-center transition cursor-pointer"
          >
            <ImagePlus className="w-6 h-6" />
          </button>

          {/* Shutter button with animated Auto-Click stability countdown ring */}
          <div className="relative w-[88px] h-[88px] flex items-center justify-center">
            <svg
              className="pointer-events-none absolute inset-0 w-full h-full -rotate-90"
              viewBox="0 0 88 88"
            >
              <circle
                cx="44"
                cy="44"
                r={ringRadius}
                fill="none"
                stroke="rgba(255,255,255,0.22)"
                strokeWidth="4"
              />
              {autoCapture && autoProgress > 0 && (
                <circle
                  cx="44"
                  cy="44"
                  r={ringRadius}
                  fill="none"
                  stroke="#8fd4b8"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-[stroke-dashoffset] duration-150 ease-linear"
                />
              )}
            </svg>

            <button
              type="button"
              onClick={() => captureFrame(smoothedQuadRef.current, 'manual')}
              disabled={cameraState !== 'active' || capturing}
              aria-label="Capture page"
              className="w-[70px] h-[70px] rounded-full bg-white p-1.5 flex items-center justify-center active:scale-95 transition disabled:opacity-40 cursor-pointer shadow-lg"
            >
              <span className="w-full h-full rounded-full border-2 border-[#0d1210]/15 flex items-center justify-center">
                {capturing && (
                  <span className="w-6 h-6 rounded-full border-2 border-[#1e5f4b] border-t-transparent animate-spin" />
                )}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleDone}
            disabled={captured.length === 0 || capturing}
            aria-label={captured.length > 0 ? `Save ${captured.length} scanned pages` : 'No pages captured yet'}
            className="min-w-[52px] min-h-[52px] px-4 rounded-2xl bg-[#8fd4b8] text-[#00382a] font-semibold text-sm inline-flex items-center justify-center gap-1.5 disabled:opacity-35 transition cursor-pointer whitespace-nowrap"
          >
            <Check className="w-5 h-5" />
            <span>{captured.length > 0 ? captured.length : 'Done'}</span>
          </button>
        </div>
      </div>

      {/* Live In-Camera Preview & Reorder Sheet (keeps camera stream alive underneath) */}
      {reviewIndex !== null && captured.length > 0 && (
        <CameraReviewOverlay
          pages={captured}
          initialIndex={reviewIndex}
          onChangePages={setCaptured}
          onClose={() => setReviewIndex(null)}
          onDone={handleDone}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
