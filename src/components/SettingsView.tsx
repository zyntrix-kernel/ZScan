import React, { useEffect, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  Copy,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import type { AppSettings, FilterMode, PdfPageSize, PdfQuality, ThemeSeed } from '../types';
import { FILTER_LABELS } from '../types';
import {
  getCameraPermissionState,
  probeCameraPermission,
  type CameraPermissionState,
} from '../utils/cameraPermission';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  settings: AppSettings;
  documentCount: number;
  totalPages: number;
  onUpdateSettings: (next: AppSettings) => void;
  onClearAll: () => void;
  onRestoreSamples: () => void;
  onNotify: (msg: string) => void;
}

const THEME_SEEDS: { id: ThemeSeed; label: string; swatch: string; container: string }[] = [
  { id: 'sage', label: 'Botanical Sage', swatch: '#1e5f4b', container: '#b9ebd4' },
  { id: 'cobalt', label: 'Ocean Cobalt', swatch: '#1a5696', container: '#cfe4ff' },
  { id: 'terracotta', label: 'Terracotta Sand', swatch: '#8f4324', container: '#ffdbcd' },
  { id: 'indigo', label: 'Slate Indigo', swatch: '#3b4b8c', container: '#dde1ff' },
];

const CAPACITOR_SNIPPET = `npm install && npm run build
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android && npx cap sync android
cd android && ./gradlew assembleDebug`;

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  documentCount,
  totalPages,
  onUpdateSettings,
  onClearAll,
  onRestoreSamples,
  onNotify,
}) => {
  const [copied, setCopied] = useState(false);
  const [camPerm, setCamPerm] = useState<CameraPermissionState>('prompt');
  const [camHint, setCamHint] = useState<string | null>(null);
  const [checkingCam, setCheckingCam] = useState(false);

  useEffect(() => {
    getCameraPermissionState().then(setCamPerm);
  }, []);

  const handleRequestCamera = async () => {
    setCheckingCam(true);
    setCamHint(null);
    const result = await probeCameraPermission();
    if (result.ok) {
      setCamPerm('granted');
      setCamHint(null);
      onNotify('Camera permission granted');
    } else {
      const state = await getCameraPermissionState();
      setCamPerm(
        result.diagnosis.code === 'blocked-iframe'
          ? 'blocked-iframe'
          : result.diagnosis.code === 'insecure-context'
            ? 'insecure-context'
            : result.diagnosis.code === 'denied'
              ? 'denied'
              : state
      );
      setCamHint(result.diagnosis.message);
      onNotify(result.diagnosis.title);
    }
    setCheckingCam(false);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(CAPACITOR_SNIPPET);
      setCopied(true);
      onNotify('Copied APK build commands');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify('Could not copy automatically');
    }
  };

  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6 pb-28 lg:pb-12 max-w-4xl w-full mx-auto space-y-6 animate-m3-enter">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-[var(--md-on-surface-variant)]">
          Personalize your Material You color palette, scan defaults, and mobile installation.
        </p>
      </div>

      {/* Appearance */}
      <section className="rounded-3xl bg-[var(--md-surface-container-low)] p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold">Material You Theme</h2>
            <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
              Choose a dynamic tonal palette that recolors every surface and control.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, darkMode: !settings.darkMode })}
            aria-label={settings.darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-h-[44px] px-4 rounded-full bg-[var(--md-surface-container-high)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 cursor-pointer shrink-0 whitespace-nowrap"
          >
            {settings.darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{settings.darkMode ? 'Light' : 'Dark'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {THEME_SEEDS.map((seed) => {
            const active = settings.themeSeed === seed.id;
            return (
              <button
                key={seed.id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdateSettings({ ...settings, themeSeed: seed.id })}
                className={`rounded-2xl p-3 text-left transition cursor-pointer ${
                  active
                    ? 'bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] ring-2 ring-[var(--md-primary)]'
                    : 'bg-[var(--md-surface-container)] hover:bg-[var(--md-surface-container-high)]'
                }`}
              >
                <div className="flex items-center gap-2 mb-2.5">
                  <span
                    className="w-7 h-7 rounded-full shrink-0 flex items-center justify-center"
                    style={{ backgroundColor: seed.swatch }}
                  >
                    {active && <Check className="w-4 h-4 text-white" />}
                  </span>
                  <span
                    className="w-5 h-5 rounded-full shrink-0"
                    style={{ backgroundColor: seed.container }}
                  />
                </div>
                <span className="text-xs font-semibold block truncate">{seed.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Scan & Export Defaults */}
      <section className="rounded-3xl bg-[var(--md-surface-container-low)] p-5 sm:p-6 space-y-5">
        <h2 className="font-display text-base font-bold">Scan & PDF Defaults</h2>

        <div className="space-y-4">
          {/* Live Camera Smart Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoCrop}
              onClick={() => {
                const next = !settings.autoCrop;
                onUpdateSettings({
                  ...settings,
                  autoCrop: next,
                  autoCapture: next ? settings.autoCapture : false,
                });
              }}
              className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--md-surface-container)] px-4 py-3.5 text-left hover:bg-[var(--md-surface-container-high)] transition cursor-pointer"
            >
              <div>
                <div className="text-sm font-semibold">Auto-Crop</div>
                <div className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                  Detect & straighten document edges automatically
                </div>
              </div>
              <span
                className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                  settings.autoCrop ? 'bg-[var(--md-primary)]' : 'bg-[var(--md-outline-variant)]'
                }`}
              >
                <span
                  className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.autoCrop ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={settings.autoCapture}
              onClick={() => {
                const next = !settings.autoCapture;
                onUpdateSettings({
                  ...settings,
                  autoCapture: next,
                  autoCrop: next ? true : settings.autoCrop,
                });
              }}
              className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--md-surface-container)] px-4 py-3.5 text-left hover:bg-[var(--md-surface-container-high)] transition cursor-pointer"
            >
              <div>
                <div className="text-sm font-semibold">Auto-Click Picture</div>
                <div className="text-xs text-[var(--md-on-surface-variant)] mt-0.5">
                  Capture automatically when page is clearly visible
                </div>
              </div>
              <span
                className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                  settings.autoCapture ? 'bg-[var(--md-primary)]' : 'bg-[var(--md-outline-variant)]'
                }`}
              >
                <span
                  className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                    settings.autoCapture ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>
          </div>

          <div>
            <label className="text-xs font-semibold text-[var(--md-on-surface-variant)] block mb-2">
              Default Filter for New Scans
            </label>
            <div className="flex flex-wrap gap-2">
              {(['magic', 'document', 'bw', 'grayscale', 'original'] as FilterMode[]).map((f) => {
                const active = settings.defaultFilter === f;
                return (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateSettings({ ...settings, defaultFilter: f })}
                    className={`min-h-[40px] px-4 rounded-full text-xs font-semibold transition cursor-pointer ${
                      active
                        ? 'bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)]'
                        : 'bg-[var(--md-surface-container)] text-[var(--md-on-surface)] hover:bg-[var(--md-surface-container-high)]'
                    }`}
                  >
                    {FILTER_LABELS[f]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="default-pdf-size"
                className="text-xs font-semibold text-[var(--md-on-surface-variant)] block mb-2"
              >
                Default Page Size
              </label>
              <div className="relative">
                <select
                  id="default-pdf-size"
                  value={settings.defaultPdfOptions.pageSize}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      defaultPdfOptions: {
                        ...settings.defaultPdfOptions,
                        pageSize: e.target.value as PdfPageSize,
                      },
                    })
                  }
                  className="w-full min-h-[44px] appearance-none rounded-2xl bg-[var(--md-surface-container)] pl-4 pr-10 text-sm font-medium outline-none focus:ring-2 focus:ring-[var(--md-primary)] cursor-pointer"
                >
                  <option value="a4">A4 (210 × 297 mm)</option>
                  <option value="letter">US Letter (8.5 × 11 in)</option>
                  <option value="legal">Legal (8.5 × 14 in)</option>
                  <option value="auto">Auto-Fit to Scan</option>
                </select>
                <ChevronDown className="w-4 h-4 text-[var(--md-on-surface-variant)] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            <div>
              <label
                htmlFor="default-pdf-quality"
                className="text-xs font-semibold text-[var(--md-on-surface-variant)] block mb-2"
              >
                Default PDF Quality
              </label>
              <div className="relative">
                <select
                  id="default-pdf-quality"
                  value={settings.defaultPdfOptions.quality}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      defaultPdfOptions: {
                        ...settings.defaultPdfOptions,
                        quality: e.target.value as PdfQuality,
                      },
                    })
                  }
                  className="w-full min-h-[44px] appearance-none rounded-2xl bg-[var(--md-surface-container)] pl-4 pr-10 text-sm font-medium outline-none focus:ring-2 focus:ring-[var(--md-primary)] cursor-pointer"
                >
                  <option value="high">High (Print-Ready)</option>
                  <option value="balanced">Balanced (Everyday)</option>
                  <option value="compact">Compact (Email)</option>
                </select>
                <ChevronDown className="w-4 h-4 text-[var(--md-on-surface-variant)] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Camera Permission Control */}
      <section className="rounded-3xl bg-[var(--md-surface-container-low)] p-5 sm:p-6 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="w-11 h-11 rounded-2xl bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)] flex items-center justify-center shrink-0">
              {camPerm === 'granted' ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <Camera className="w-5 h-5" />
              )}
            </span>
            <div>
              <h2 className="font-display text-base font-bold">Camera Permission</h2>
              <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5 leading-relaxed">
                Status:{' '}
                <strong className="text-[var(--md-on-surface)]">
                  {camPerm === 'granted'
                    ? 'Allowed'
                    : camPerm === 'denied'
                      ? 'Blocked in browser or tablet settings'
                      : camPerm === 'blocked-iframe'
                        ? 'Blocked by embedded preview window'
                        : camPerm === 'insecure-context'
                          ? 'Requires HTTPS'
                          : camPerm === 'unsupported'
                            ? 'Live camera unsupported'
                            : 'Not asked yet'}
                </strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRequestCamera}
            disabled={checkingCam}
            className="min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-92 disabled:opacity-55 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span>
              {checkingCam
                ? 'Requesting…'
                : camPerm === 'granted'
                  ? 'Test Camera'
                  : 'Allow Camera'}
            </span>
          </button>
        </div>

        {(camHint || camPerm === 'denied' || camPerm === 'blocked-iframe') && (
          <p className="text-xs text-[var(--md-on-surface-variant)] leading-relaxed rounded-2xl bg-[var(--md-surface-container)] px-4 py-3">
            {camHint ??
              (camPerm === 'blocked-iframe'
                ? 'This embedded preview prevents browser permission popups. Open ZScan directly in Chrome or Safari to enable live scanning, or use Take Photo with Device Camera inside the scanner.'
                : 'To turn Camera back on, tap the lock/settings icon in your browser address bar or go to Tablet Settings → Apps → Browser → Permissions → Camera → Allow.')}
          </p>
        )}
      </section>

      {/* Install PWA & Android APK */}
      <section className="rounded-3xl bg-[var(--md-surface-container-low)] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <span className="w-11 h-11 rounded-2xl bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold">Web App & Android APK</h2>
              <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5 leading-relaxed">
                Install ZScan right now as an offline PWA on Android or desktop, or compile a
                native <span className="font-mono font-medium">.apk</span> with the included Capacitor
                config (<span className="font-mono font-medium">capacitor.config.ts</span>).
              </p>
            </div>
          </div>
          <PWAInstallButton variant="card" />
        </div>

        <div className="rounded-2xl bg-[var(--md-surface-container)] p-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-[var(--md-on-surface-variant)]">
              Build Android APK (Capacitor CLI)
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="min-h-[34px] px-3 rounded-full bg-[var(--md-surface-container-high)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="text-xs font-mono leading-relaxed text-[var(--md-on-surface)] overflow-x-auto">
            {CAPACITOR_SNIPPET}
          </pre>
        </div>
        <p className="text-xs text-[var(--md-on-surface-variant)]">
          Prefer no-code packaging? Deploy this app to HTTPS and wrap it into an .apk with{' '}
          <strong>PWABuilder</strong>. Full instructions live in{' '}
          <span className="font-mono">ANDROID_APK_GUIDE.md</span>.
        </p>
      </section>

      {/* Local Privacy & Storage */}
      <section className="rounded-3xl bg-[var(--md-surface-container-low)] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-bold">On-Device Storage</h2>
          <p className="text-xs text-[var(--md-on-surface-variant)] mt-0.5 tabular-nums">
            {documentCount} {documentCount === 1 ? 'document' : 'documents'} · {totalPages}{' '}
            {totalPages === 1 ? 'page' : 'pages'} stored offline in IndexedDB
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onRestoreSamples}
            className="min-h-[42px] px-4 rounded-full bg-[var(--md-surface-container-high)] text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            Add Sample Scans
          </button>
          <button
            type="button"
            onClick={onClearAll}
            disabled={documentCount === 0}
            className="min-h-[42px] px-4 rounded-full bg-[var(--md-error-container)] text-[var(--md-on-error-container)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 hover:opacity-90 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
            <span>Clear Library</span>
          </button>
        </div>
      </section>
    </div>
  );
};
