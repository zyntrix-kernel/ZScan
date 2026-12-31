import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  Camera,
  CheckSquare,
  ChevronDown,
  FileDown,
  FileText,
  FolderOpen,
  Grid2x2,
  ImagePlus,
  Layers,
  List,
  Moon,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  DocCategory,
  PdfExportOptions,
  ScanDocument,
  ScannedPage,
} from './types';
import { CATEGORY_LABELS, DEFAULT_ADJUSTMENTS, FULL_FRAME_QUAD } from './types';
import {
  estimateDocumentBytes,
  filterAndSortDocuments,
  formatBytes,
  formatRelativeDate,
  generateId,
  mergeDocuments,
  type SortOrder,
} from './utils/documentLogic';
import {
  clearAllDocuments,
  deleteDocumentById,
  hasSeededLibrary,
  loadAllDocuments,
  loadSettings,
  markLibrarySeeded,
  saveDocument,
  saveSettings,
} from './utils/storage';
import { detectDocumentQuad } from './utils/documentDetector';
import { fileToNormalizedDataUrl, loadImageElement, renderProcessedPage } from './utils/perspectiveWarp';
import { createSeedDocuments, createSingleDemoPage } from './utils/sampleGenerator';
import { CameraScannerModal } from './components/CameraScannerModal';
import { DocumentStudio } from './components/DocumentStudio';
import { ExportPdfSheet } from './components/ExportPdfSheet';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PageEditorModal } from './components/PageEditorModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView } from './components/SettingsView';
import { Snackbar, type SnackbarState } from './components/Snackbar';
import { ZScanLogo } from './components/ZScanLogo';

type ActiveTab = 'library' | 'starred' | 'settings';

const CATEGORY_TABS: DocCategory[] = [
  'all',
  'invoices',
  'receipts',
  'contracts',
  'notes',
  'id_cards',
];

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [documents, setDocuments] = useState<ScanDocument[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<ActiveTab>('library');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [editingPageIdx, setEditingPageIdx] = useState<number | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<DocCategory>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('recent');

  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [showCamera, setShowCamera] = useState(false);
  const [cameraTargetDocId, setCameraTargetDocId] = useState<string | null>(null);
  const [exportDocId, setExportDocId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [snackbar, setSnackbar] = useState<SnackbarState | null>(null);

  const snackTimerRef = useRef<number | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Sync Material You theme seed and dark mode class onto <html>
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.themeSeed);
    root.classList.toggle('dark', settings.darkMode);
    saveSettings(settings);

    const themeColors = {
      sage: settings.darkMode ? '#0f1512' : '#1e5f4b',
      cobalt: settings.darkMode ? '#10141a' : '#1a5696',
      terracotta: settings.darkMode ? '#18120f' : '#8f4324',
      indigo: settings.darkMode ? '#111319' : '#3b4b8c',
    };
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', themeColors[settings.themeSeed]);

    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
      StatusBar.setBackgroundColor({ color: themeColors[settings.themeSeed] }).catch(() => {});
    }
  }, [settings]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      SplashScreen.hide().catch(() => {});
    }
  }, []);

  const notify = useCallback((message: string, onUndo?: () => void) => {
    if (snackTimerRef.current) window.clearTimeout(snackTimerRef.current);
    setSnackbar(
      onUndo ? { message, actionLabel: 'Undo', onAction: onUndo } : { message }
    );
    snackTimerRef.current = window.setTimeout(() => {
      setSnackbar(null);
    }, 4500);
  }, []);

  // Load persisted IndexedDB library (and seed crisp demo scans on first ever load)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        let docs = await loadAllDocuments();
        if (docs.length === 0 && !hasSeededLibrary()) {
          docs = await createSeedDocuments();
          for (const d of docs) {
            await saveDocument(d);
          }
          markLibrarySeeded();
        }
        if (active) setDocuments(docs);
      } catch {
        if (active) notify('Could not load saved scans');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [notify]);

  const upsertDocument = useCallback(async (doc: ScanDocument) => {
    setDocuments((prev) => {
      const exists = prev.some((d) => d.id === doc.id);
      const next = exists ? prev.map((d) => (d.id === doc.id ? doc : d)) : [doc, ...prev];
      return next.sort((a, b) => b.updatedAt - a.updatedAt);
    });
    await saveDocument(doc);
  }, []);

  const handleDeleteDocument = useCallback(
    async (doc: ScanDocument) => {
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      if (selectedDocId === doc.id) {
        setSelectedDocId(null);
        setEditingPageIdx(null);
      }
      await deleteDocumentById(doc.id);
      notify(`Deleted "${doc.title}"`, () => {
        upsertDocument(doc);
      });
    },
    [notify, selectedDocId, upsertDocument]
  );

  const importFilesToPages = useCallback(
    async (files: File[]): Promise<ScannedPage[]> => {
      const imageFiles = files.filter((f) => f.type.startsWith('image/'));
      const pages: ScannedPage[] = [];
      for (const file of imageFiles) {
        const normalized = await fileToNormalizedDataUrl(file, 2000);
        const quad = settings.autoCrop
          ? detectDocumentQuad(await loadImageElement(normalized.dataUrl))
          : FULL_FRAME_QUAD;
        const adjustments = { ...DEFAULT_ADJUSTMENTS, filter: settings.defaultFilter };
        const rendered = await renderProcessedPage(normalized.dataUrl, quad, adjustments, {
          maxDimension: 1400,
          jpegQuality: 0.88,
        });
        pages.push({
          id: generateId('page'),
          originalDataUrl: normalized.dataUrl,
          originalWidth: normalized.width,
          originalHeight: normalized.height,
          quad,
          adjustments,
          processedDataUrl: rendered.dataUrl,
          processedWidth: rendered.width,
          processedHeight: rendered.height,
          createdAt: Date.now(),
        });
      }
      return pages;
    },
    [settings.autoCrop, settings.defaultFilter]
  );

  const handleAddPages = useCallback(
    async (pages: ScannedPage[], targetDocId: string | null) => {
      if (pages.length === 0) return;
      const now = Date.now();
      if (targetDocId) {
        const existing = documents.find((d) => d.id === targetDocId);
        if (existing) {
          const updated: ScanDocument = {
            ...existing,
            pages: [...existing.pages, ...pages],
            updatedAt: now,
          };
          await upsertDocument(updated);
          notify(`Added ${pages.length} ${pages.length === 1 ? 'page' : 'pages'} to "${existing.title}"`);
          return;
        }
      }

      const defaultTitle = `Scan ${new Date(now).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      })} · ${new Date(now).toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      })}`;
      const newDoc: ScanDocument = {
        id: generateId('doc'),
        title: defaultTitle,
        category: 'notes',
        starred: false,
        pages,
        createdAt: now,
        updatedAt: now,
      };
      await upsertDocument(newDoc);
      setActiveTab('library');
      setSelectedDocId(newDoc.id);
      notify(`Created "${newDoc.title}" with ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}`);
    },
    [documents, notify, upsertDocument]
  );

  const handleImportFiles = useCallback(
    async (files: File[], targetDocId: string | null) => {
      try {
        const pages = await importFilesToPages(files);
        if (pages.length === 0) {
          notify('Please choose JPG, PNG, or WebP images');
          return;
        }
        await handleAddPages(pages, targetDocId);
      } catch {
        notify('Could not process selected images');
      }
    },
    [handleAddPages, importFilesToPages, notify]
  );

  const handleSaveEditedPage = useCallback(
    async (updatedPage: ScannedPage, applyAdjustmentsToAll: boolean) => {
      if (!selectedDocId || editingPageIdx === null) return;
      const doc = documents.find((d) => d.id === selectedDocId);
      if (!doc) return;

      let nextPages = doc.pages.map((p, idx) => (idx === editingPageIdx ? updatedPage : p));

      if (applyAdjustmentsToAll && doc.pages.length > 1) {
        const sharedFilter = updatedPage.adjustments;
        nextPages = await Promise.all(
          nextPages.map(async (p, idx) => {
            if (idx === editingPageIdx) return p;
            const adj = { ...p.adjustments, filter: sharedFilter.filter, brightness: sharedFilter.brightness, contrast: sharedFilter.contrast, sharpness: sharedFilter.sharpness };
            const rendered = await renderProcessedPage(p.originalDataUrl, p.quad, adj, {
              maxDimension: 1400,
              jpegQuality: 0.88,
              signatureDataUrl: p.signatureDataUrl,
              signatureBox: p.signatureBox,
            });
            return {
              ...p,
              adjustments: adj,
              processedDataUrl: rendered.dataUrl,
              processedWidth: rendered.width,
              processedHeight: rendered.height,
            };
          })
        );
      }

      await upsertDocument({ ...doc, pages: nextPages, updatedAt: Date.now() });
      setEditingPageIdx(null);
      notify(applyAdjustmentsToAll ? 'Updated all pages' : 'Saved page edits');
    },
    [documents, editingPageIdx, notify, selectedDocId, upsertDocument]
  );

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleMergeSelected = async () => {
    const selectedDocs = documents.filter((d) => selectedIds.has(d.id));
    if (selectedDocs.length < 2) return;
    const merged = mergeDocuments(
      selectedDocs,
      `${selectedDocs[0].title} + ${selectedDocs.length - 1} more`
    );
    await upsertDocument(merged);
    setSelectedIds(new Set());
    setSelectMode(false);
    setSelectedDocId(merged.id);
    notify(`Merged ${selectedDocs.length} documents (${merged.pages.length} pages)`);
  };

  const handleDeleteSelected = async () => {
    const toDelete = documents.filter((d) => selectedIds.has(d.id));
    for (const d of toDelete) {
      await deleteDocumentById(d.id);
    }
    setDocuments((prev) => prev.filter((d) => !selectedIds.has(d.id)));
    setSelectedIds(new Set());
    setSelectMode(false);
    notify(`Deleted ${toDelete.length} documents`, async () => {
      for (const d of toDelete) await upsertDocument(d);
    });
  };

  const handleQuickDemoScan = async () => {
    const page = await createSingleDemoPage('invoice');
    await handleAddPages([page], null);
  };

  const handleRestoreSamples = async () => {
    const seeds = await createSeedDocuments();
    const fresh = seeds.map((d) => ({ ...d, id: generateId('doc'), createdAt: Date.now(), updatedAt: Date.now() }));
    for (const d of fresh) await saveDocument(d);
    setDocuments((prev) => [...fresh, ...prev]);
    notify('Added 3 sample documents');
  };

  const handleClearAll = async () => {
    await clearAllDocuments();
    markLibrarySeeded();
    setDocuments([]);
    setSelectedDocId(null);
    notify('Cleared all saved documents');
  };

  const visibleDocuments = useMemo(
    () =>
      filterAndSortDocuments(documents, {
        query: searchQuery,
        category: categoryFilter,
        starredOnly: activeTab === 'starred',
        sort: sortOrder,
      }),
    [documents, searchQuery, categoryFilter, activeTab, sortOrder]
  );

  const selectedDoc = useMemo(
    () => documents.find((d) => d.id === selectedDocId) ?? null,
    [documents, selectedDocId]
  );
  const exportDoc = useMemo(
    () => documents.find((d) => d.id === exportDocId) ?? null,
    [documents, exportDocId]
  );
  const totalPages = useMemo(
    () => documents.reduce((sum, d) => sum + d.pages.length, 0),
    [documents]
  );

  return (
    <div
      className="min-h-screen flex bg-[var(--md-surface)] text-[var(--md-on-surface)]"
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragActive) setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        const files = Array.from(e.dataTransfer.files ?? []);
        if (files.length > 0) handleImportFiles(files, selectedDocId);
      }}
    >
      {/* Hidden global photo import input */}
      <input
        ref={importInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length > 0) handleImportFiles(files, null);
          e.target.value = '';
        }}
      />

      {/* Adaptive HIG Navigation: Portrait Tablet Rail (md: 80px) -> Landscape Tablet & Desktop Sidebar (lg: 236px) */}
      <aside className="hidden md:flex w-[80px] lg:w-[236px] shrink-0 flex-col items-center lg:items-stretch py-5 lg:px-3.5 gap-3 bg-[var(--md-surface-container-low)] border-r border-[var(--md-outline-variant)]/40 sticky top-0 h-screen overflow-y-auto scrollbar-none">
        <button
          type="button"
          onClick={() => {
            setSelectedDocId(null);
            setActiveTab('library');
          }}
          aria-label="ZScan Home"
          className="flex items-center justify-center lg:justify-start gap-2.5 lg:px-1.5 cursor-pointer group"
        >
          <span className="w-11 h-11 rounded-2xl bg-[var(--md-primary)] text-[var(--md-on-primary)] flex items-center justify-center shadow-sm group-hover:opacity-92 transition shrink-0">
            <ZScanLogo className="w-7 h-7" />
          </span>
          <span className="hidden lg:block font-display text-lg font-extrabold tracking-tight text-[var(--md-on-surface)] truncate">
            ZScan
          </span>
        </button>

        {/* Primary Scan Button (Compact FAB on md Rail, Full Sidebar CTA on lg+) */}
        <button
          type="button"
          onClick={() => {
            setCameraTargetDocId(null);
            setShowCamera(true);
          }}
          aria-label="Scan new document"
          className="mt-1.5 w-14 h-14 lg:w-full lg:h-12 rounded-[18px] lg:rounded-full bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] flex items-center justify-center lg:gap-2 shadow-sm hover:shadow-md hover:opacity-95 active:scale-[0.98] transition cursor-pointer"
        >
          <Camera className="w-6 h-6 lg:w-5 lg:h-5 shrink-0" />
          <span className="hidden lg:inline font-display text-sm font-bold whitespace-nowrap">
            Scan Document
          </span>
        </button>

        <nav className="mt-2 flex flex-col items-center lg:items-stretch gap-2 lg:gap-1 w-full px-2 lg:px-0" aria-label="Primary navigation">
          {[
            { id: 'library' as const, label: 'Scans', icon: FolderOpen, count: documents.length },
            { id: 'starred' as const, label: 'Starred', icon: Star, count: documents.filter((d) => d.starred).length },
            { id: 'settings' as const, label: 'Settings', icon: Settings, count: null as number | null },
          ].map(({ id, label, icon: Icon, count }) => {
            const active = activeTab === id && !selectedDoc;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSelectedDocId(null);
                  setActiveTab(id);
                }}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex flex-col lg:flex-row items-center lg:justify-between gap-1 lg:gap-2.5 py-1 lg:py-0 lg:min-h-[44px] lg:px-3 lg:rounded-full cursor-pointer group transition-colors ${
                  active ? 'lg:bg-[var(--md-secondary-container)] lg:text-[var(--md-on-secondary-container)]' : 'lg:hover:bg-[var(--md-surface-container-high)] lg:text-[var(--md-on-surface-variant)]'
                }`}
              >
                <span className="flex flex-col lg:flex-row items-center gap-1 lg:gap-3 min-w-0">
                  <span
                    className={`w-14 h-8 lg:w-auto lg:h-auto rounded-full flex items-center justify-center transition-colors ${
                      active
                        ? 'bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)] lg:bg-transparent'
                        : 'text-[var(--md-on-surface-variant)] group-hover:bg-[var(--md-surface-container-high)] lg:group-hover:bg-transparent'
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                  </span>
                  <span
                    className={`text-[11px] lg:text-sm font-semibold truncate ${
                      active ? 'text-[var(--md-on-surface)] lg:text-inherit' : 'text-[var(--md-on-surface-variant)] lg:text-inherit'
                    }`}
                  >
                    {label}
                  </span>
                </span>
                {count !== null && (
                  <span className="hidden lg:inline text-xs font-semibold tabular-nums opacity-75">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Tablet Landscape & Desktop Quick Categories Section (HIG Sidebar) */}
        <div className="hidden lg:flex flex-col gap-1 mt-3 pt-4 border-t border-[var(--md-outline-variant)]/40">
          <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-[var(--md-on-surface-variant)]/80">
            Categories
          </div>
          {CATEGORY_TABS.map((cat) => {
            const active = activeTab === 'library' && !selectedDoc && categoryFilter === cat;
            const count =
              cat === 'all'
                ? documents.length
                : documents.filter((d) => d.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedDocId(null);
                  setActiveTab('library');
                  setCategoryFilter(cat);
                }}
                aria-pressed={active}
                className={`w-full min-h-[40px] px-3 rounded-full text-sm font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] font-semibold'
                    : 'text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)]'
                }`}
              >
                <span className="truncate">{CATEGORY_LABELS[cat]}</span>
                <span className="text-xs tabular-nums opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-auto pt-3 flex flex-col lg:flex-row items-center lg:justify-between gap-2 lg:px-2">
          <span className="hidden lg:inline text-xs font-medium text-[var(--md-on-surface-variant)]">
            {settings.darkMode ? 'Dark Mode' : 'Light Mode'}
          </span>
          <button
            type="button"
            onClick={() => setSettings((s) => ({ ...s, darkMode: !s.darkMode }))}
            aria-label={settings.darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[var(--md-surface-container-high)] text-[var(--md-on-surface-variant)] flex items-center justify-center cursor-pointer transition"
          >
            {settings.darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Top App Bar (compact 56px, phones < md) */}
        {!selectedDoc && (
          <header className="md:hidden sticky top-0 z-30 h-14 pt-safe px-4 bg-[var(--md-surface)]/92 backdrop-blur-md border-b border-[var(--md-outline-variant)]/40 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 shrink-0">
              <span className="w-8 h-8 rounded-xl bg-[var(--md-primary)] text-[var(--md-on-primary)] flex items-center justify-center shadow-sm shrink-0">
                <ZScanLogo className="w-5 h-5" />
              </span>
              <span className="font-display text-lg font-extrabold tracking-tight whitespace-nowrap">
                ZScan
              </span>
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <PWAInstallButton variant="compact" />
              <button
                type="button"
                onClick={() => setSettings((s) => ({ ...s, darkMode: !s.darkMode }))}
                aria-label={settings.darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                className="min-w-[44px] min-h-[44px] rounded-full hover:bg-[var(--md-surface-container-high)] flex items-center justify-center cursor-pointer"
              >
                {settings.darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
            </div>
          </header>
        )}

        <main className="flex-1 min-w-0">
          {selectedDoc ? (
            <DocumentStudio
              doc={selectedDoc}
              onBack={() => setSelectedDocId(null)}
              onUpdateDoc={upsertDocument}
              onDeleteDoc={handleDeleteDocument}
              onOpenCamera={() => {
                setCameraTargetDocId(selectedDoc.id);
                setShowCamera(true);
              }}
              onImportFiles={(files) => handleImportFiles(files, selectedDoc.id)}
              onEditPage={(idx) => setEditingPageIdx(idx)}
              onOpenExport={() => setExportDocId(selectedDoc.id)}
              onNotify={notify}
            />
          ) : activeTab === 'settings' ? (
            <SettingsView
              settings={settings}
              documentCount={documents.length}
              totalPages={totalPages}
              onUpdateSettings={setSettings}
              onClearAll={handleClearAll}
              onRestoreSamples={handleRestoreSamples}
              onNotify={notify}
            />
          ) : (
            <div className="px-4 sm:px-6 lg:px-8 py-4 md:py-6 lg:py-8 pb-28 md:pb-12 max-w-7xl w-full mx-auto space-y-4 sm:space-y-5 lg:space-y-6 animate-m3-enter">
              {/* Page Header */}
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 md:gap-4">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
                    {activeTab === 'starred' ? 'Starred Scans' : 'Your Scans'}
                  </h1>
                  <p className="mt-0.5 sm:mt-1 text-xs sm:text-sm text-[var(--md-on-surface-variant)] tabular-nums">
                    {documents.length} {documents.length === 1 ? 'document' : 'documents'} ·{' '}
                    {totalPages} {totalPages === 1 ? 'page' : 'pages'} · Stored offline
                  </p>
                </div>

                <div className="hidden md:flex items-center gap-2.5 flex-wrap">
                  <PWAInstallButton variant="compact" />
                  <button
                    type="button"
                    onClick={() => importInputRef.current?.click()}
                    className="min-h-[44px] px-4 rounded-full bg-[var(--md-surface-container-high)] text-[var(--md-on-surface)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 active:scale-[0.98] transition cursor-pointer whitespace-nowrap"
                  >
                    <ImagePlus className="w-4 h-4" />
                    <span>Import Photos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCameraTargetDocId(null);
                      setShowCamera(true);
                    }}
                    className="min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-92 active:scale-[0.98] transition cursor-pointer whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Scan Document</span>
                  </button>
                </div>
              </div>

              {/* Search Bar + Sort + View Switcher */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[var(--md-on-surface-variant)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search scans…"
                    aria-label="Search scans"
                    className="w-full h-12 rounded-full bg-[var(--md-surface-container-high)] text-[var(--md-on-surface)] placeholder:text-[var(--md-on-surface-variant)] pl-11 pr-10 text-sm outline-none focus:ring-2 focus:ring-[var(--md-primary)] transition"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] rounded-full hover:bg-[var(--md-surface-container-highest)] flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative">
                    <select
                      value={sortOrder}
                      onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                      aria-label="Sort documents"
                      className="appearance-none h-11 min-h-[44px] rounded-full bg-[var(--md-surface-container-low)] text-xs font-semibold pl-4 pr-9 outline-none focus:ring-2 focus:ring-[var(--md-primary)] cursor-pointer"
                    >
                      <option value="recent">Sort: Recent</option>
                      <option value="name">Sort: Name</option>
                      <option value="pages">Sort: Most Pages</option>
                    </select>
                    <ChevronDown className="pointer-events-none w-4 h-4 text-[var(--md-on-surface-variant)] absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectMode((m) => !m);
                      setSelectedIds(new Set());
                    }}
                    aria-pressed={selectMode}
                    aria-label="Toggle multi-select mode"
                    className={`min-h-[44px] px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                      selectMode
                        ? 'bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)]'
                        : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)]'
                    }`}
                  >
                    <CheckSquare className="w-4 h-4" />
                    <span className="hidden sm:inline">Select</span>
                  </button>

                  <div className="flex rounded-full bg-[var(--md-surface-container-low)] p-1">
                    <button
                      type="button"
                      onClick={() => setSettings((s) => ({ ...s, viewMode: 'grid' }))}
                      aria-label="Grid view"
                      aria-pressed={settings.viewMode === 'grid'}
                      className={`min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center transition cursor-pointer ${
                        settings.viewMode === 'grid'
                          ? 'bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)]'
                          : 'text-[var(--md-on-surface-variant)]'
                      }`}
                    >
                      <Grid2x2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSettings((s) => ({ ...s, viewMode: 'list' }))}
                      aria-label="List view"
                      aria-pressed={settings.viewMode === 'list'}
                      className={`min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center transition cursor-pointer ${
                        settings.viewMode === 'list'
                          ? 'bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)]'
                          : 'text-[var(--md-on-surface-variant)]'
                      }`}
                    >
                      <List className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Category Segmented Filter Bar (shown on phone & portrait tablet; desktop/landscape tablet uses sidebar categories) */}
              <div className="lg:hidden flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5">
                {CATEGORY_TABS.map((cat) => {
                  const active = categoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      aria-pressed={active}
                      className={`min-h-[44px] px-4 rounded-full text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)]'
                          : 'bg-[var(--md-surface-container-low)] text-[var(--md-on-surface-variant)] hover:bg-[var(--md-surface-container-high)]'
                      }`}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  );
                })}
              </div>

              {/* Multi-Select Merge / Delete Action Bar */}
              {selectMode && (
                <div className="rounded-2xl bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] px-4 py-3 flex items-center justify-between gap-3 flex-wrap animate-m3-enter">
                  <span className="text-sm font-semibold tabular-nums">
                    {selectedIds.size} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={selectedIds.size < 2}
                      onClick={handleMergeSelected}
                      className="min-h-[38px] px-4 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>Merge to PDF</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedIds.size === 0}
                      onClick={handleDeleteSelected}
                      className="min-h-[38px] px-4 rounded-full bg-[var(--md-error-container)] text-[var(--md-on-error-container)] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Library Content */}
              {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-80 rounded-3xl bg-[var(--md-surface-container-low)] animate-pulse"
                    />
                  ))}
                </div>
              ) : visibleDocuments.length === 0 ? (
                <div className="rounded-[28px] bg-[var(--md-surface-container-low)] px-6 py-16 text-center max-w-xl mx-auto">
                  <div className="w-16 h-16 rounded-3xl bg-[var(--md-primary-container)] text-[var(--md-on-primary-container)] flex items-center justify-center mx-auto mb-4">
                    <FileText className="w-8 h-8" />
                  </div>
                  <h2 className="font-display text-lg font-bold">
                    {searchQuery || categoryFilter !== 'all' || activeTab === 'starred'
                      ? 'No matching scans found'
                      : 'Scan your first document'}
                  </h2>
                  <p className="mt-1.5 text-sm text-[var(--md-on-surface-variant)] max-w-sm mx-auto">
                    {searchQuery || categoryFilter !== 'all' || activeTab === 'starred'
                      ? 'Try clearing your search or category filter to see all saved documents.'
                      : 'Capture a page with your camera, drag & drop photos here, or load a sample invoice.'}
                  </p>
                  <div className="mt-6 flex items-center justify-center gap-2.5 flex-wrap">
                    {searchQuery || categoryFilter !== 'all' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setCategoryFilter('all');
                        }}
                        className="min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold cursor-pointer"
                      >
                        Clear Filters
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setCameraTargetDocId(null);
                            setShowCamera(true);
                          }}
                          className="min-h-[44px] px-5 rounded-full bg-[var(--md-primary)] text-[var(--md-on-primary)] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Camera className="w-4 h-4" />
                          <span>Open Scanner</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleQuickDemoScan}
                          className="min-h-[44px] px-5 rounded-full bg-[var(--md-surface-container-high)] text-[var(--md-on-surface)] text-sm font-semibold cursor-pointer"
                        >
                          Try Sample Scan
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : settings.viewMode === 'grid' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                  {visibleDocuments.map((doc) => {
                    const cover = doc.pages[0]?.processedDataUrl;
                    const estBytes = estimateDocumentBytes(doc);
                    const checked = selectedIds.has(doc.id);
                    return (
                      <article
                        key={doc.id}
                        className={`rounded-[24px] bg-[var(--md-surface-container-low)] hover:bg-[var(--md-surface-container)] transition flex flex-col overflow-hidden ${
                          checked ? 'ring-2 ring-[var(--md-primary)]' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            selectMode ? handleToggleSelect(doc.id) : setSelectedDocId(doc.id)
                          }
                          aria-label={selectMode ? `Select ${doc.title}` : `Open ${doc.title}`}
                          className="relative aspect-[4/4.6] w-full bg-[var(--md-surface-container)] p-5 flex items-center justify-center group cursor-pointer overflow-hidden"
                        >
                          {cover ? (
                            <img
                              src={cover}
                              alt={`Preview of ${doc.title}`}
                              className="max-h-full max-w-full object-contain rounded-lg shadow-md bg-white transition-transform duration-200 group-hover:scale-[1.025]"
                            />
                          ) : (
                            <FileText className="w-12 h-12 text-[var(--md-on-surface-variant)] opacity-40" />
                          )}
                          {selectMode && (
                            <span
                              className={`absolute top-3 left-3 w-7 h-7 rounded-full flex items-center justify-center border-2 transition ${
                                checked
                                  ? 'bg-[var(--md-primary)] border-[var(--md-primary)] text-[var(--md-on-primary)]'
                                  : 'bg-black/25 border-white'
                              }`}
                            >
                              {checked && <span className="w-2.5 h-2.5 rounded-full bg-white" />}
                            </span>
                          )}
                        </button>

                        <div className="px-4 py-3.5 flex flex-col gap-2">
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                selectMode ? handleToggleSelect(doc.id) : setSelectedDocId(doc.id)
                              }
                              className="text-left min-w-0 flex-1 cursor-pointer"
                            >
                              <h2 className="font-display text-[15px] font-bold leading-snug truncate hover:text-[var(--md-primary)] transition">
                                {doc.title}
                              </h2>
                              <p className="mt-1 text-xs text-[var(--md-on-surface-variant)] tabular-nums truncate">
                                {doc.pages.length} {doc.pages.length === 1 ? 'page' : 'pages'} ·{' '}
                                {CATEGORY_LABELS[doc.category]} · {formatRelativeDate(doc.updatedAt)}
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                upsertDocument({ ...doc, starred: !doc.starred, updatedAt: Date.now() })
                              }
                              aria-label={doc.starred ? `Unstar ${doc.title}` : `Star ${doc.title}`}
                              aria-pressed={doc.starred}
                              className="min-w-[36px] min-h-[36px] -mr-1.5 rounded-full hover:bg-[var(--md-surface-container-high)] flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Star
                                className={`w-4 h-4 ${
                                  doc.starred
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-[var(--md-on-surface-variant)]'
                                }`}
                              />
                            </button>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-[var(--md-outline-variant)]/35">
                            <span className="text-[11px] font-medium text-[var(--md-on-surface-variant)] tabular-nums">
                              {formatBytes(estBytes)}
                            </span>
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => setExportDocId(doc.id)}
                                aria-label={`Export ${doc.title} as PDF`}
                                className="min-h-[34px] px-3 rounded-full bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer whitespace-nowrap"
                              >
                                <FileDown className="w-3.5 h-3.5" />
                                <span>PDF</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteDocument(doc)}
                                aria-label={`Delete ${doc.title}`}
                                className="min-w-[34px] min-h-[34px] rounded-full hover:bg-[var(--md-error-container)] hover:text-[var(--md-on-error-container)] text-[var(--md-on-surface-variant)] flex items-center justify-center cursor-pointer transition"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}

                  {/* Quick-Start New Scan Slot balancing desktop grid */}
                  {!selectMode && !searchQuery && categoryFilter === 'all' && activeTab === 'library' && (
                    <button
                      type="button"
                      onClick={() => {
                        setCameraTargetDocId(null);
                        setShowCamera(true);
                      }}
                      className="hidden xl:flex min-h-[300px] rounded-[24px] border-2 border-dashed border-[var(--md-outline-variant)] hover:border-[var(--md-primary)] hover:bg-[var(--md-surface-container-low)] transition flex-col items-center justify-center gap-3 p-6 text-[var(--md-on-surface-variant)] hover:text-[var(--md-primary)] cursor-pointer"
                    >
                      <span className="w-14 h-14 rounded-2xl bg-[var(--md-surface-container)] flex items-center justify-center">
                        <Camera className="w-6 h-6" />
                      </span>
                      <div className="text-center">
                        <div className="font-display text-sm font-bold">Scan or drop a page</div>
                        <div className="text-xs opacity-75 mt-1">Camera, JPG, PNG, or WebP</div>
                      </div>
                    </button>
                  )}
                </div>
              ) : (
                <div className="rounded-3xl bg-[var(--md-surface-container-low)] overflow-hidden divide-y divide-[var(--md-outline-variant)]/40">
                  {visibleDocuments.map((doc) => {
                    const cover = doc.pages[0]?.processedDataUrl;
                    const estBytes = estimateDocumentBytes(doc);
                    const checked = selectedIds.has(doc.id);
                    return (
                      <div
                        key={doc.id}
                        className={`flex items-center gap-3.5 px-4 py-3 hover:bg-[var(--md-surface-container)] transition ${
                          checked ? 'bg-[var(--md-primary-container)]/35' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            selectMode ? handleToggleSelect(doc.id) : setSelectedDocId(doc.id)
                          }
                          aria-label={selectMode ? `Select ${doc.title}` : `Open ${doc.title}`}
                          className="flex items-center gap-3.5 flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="w-12 h-16 rounded-xl bg-white shadow-sm overflow-hidden shrink-0 flex items-center justify-center">
                            {cover ? (
                              <img
                                src={cover}
                                alt={`Thumbnail of ${doc.title}`}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <FileText className="w-5 h-5 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <h2 className="font-display text-sm sm:text-base font-bold truncate">
                              {doc.title}
                            </h2>
                            <p className="mt-0.5 text-xs text-[var(--md-on-surface-variant)] tabular-nums truncate">
                              {doc.pages.length} {doc.pages.length === 1 ? 'page' : 'pages'} ·{' '}
                              {CATEGORY_LABELS[doc.category]} · {formatBytes(estBytes)} ·{' '}
                              {formatRelativeDate(doc.updatedAt)}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              upsertDocument({ ...doc, starred: !doc.starred, updatedAt: Date.now() })
                            }
                            aria-label={doc.starred ? `Unstar ${doc.title}` : `Star ${doc.title}`}
                            className="min-w-[40px] min-h-[40px] rounded-full hover:bg-[var(--md-surface-container-high)] flex items-center justify-center cursor-pointer"
                          >
                            <Star
                              className={`w-4 h-4 ${
                                doc.starred
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-[var(--md-on-surface-variant)]'
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => setExportDocId(doc.id)}
                            aria-label={`Export ${doc.title} as PDF`}
                            className="min-h-[38px] px-3.5 rounded-full bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <FileDown className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDocument(doc)}
                            aria-label={`Delete ${doc.title}`}
                            className="min-w-[40px] min-h-[40px] rounded-full hover:bg-[var(--md-error-container)] hover:text-[var(--md-on-error-container)] text-[var(--md-on-surface-variant)] flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </main>

        {/* Phone Floating Action Button (phones < md) */}
        {!selectedDoc && activeTab !== 'settings' && (
          <button
            type="button"
            onClick={() => {
              setCameraTargetDocId(null);
              setShowCamera(true);
            }}
            aria-label="Scan new page"
            className="md:hidden fixed right-4 bottom-20 z-30 h-14 px-5 rounded-[18px] bg-[var(--md-primary)] text-[var(--md-on-primary)] shadow-lg shadow-black/20 inline-flex items-center gap-2 font-display text-sm font-bold active:scale-[0.96] transition cursor-pointer"
          >
            <Camera className="w-5 h-5" />
            <span>Scan</span>
          </button>
        )}

        {/* Phone Bottom Navigation Bar (64px, phones < md) */}
        {!selectedDoc && (
          <nav
            aria-label="Mobile navigation"
            className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 pb-safe bg-[var(--md-surface-container-low)]/95 backdrop-blur-md border-t border-[var(--md-outline-variant)]/40 grid grid-cols-4 items-center"
          >
            {[
              { id: 'library' as const, label: 'Scans', icon: FolderOpen },
              { id: 'starred' as const, label: 'Starred', icon: Star },
              { id: 'import' as const, label: 'Import', icon: ImagePlus },
              { id: 'settings' as const, label: 'Settings', icon: Settings },
            ].map(({ id, label, icon: Icon }) => {
              const active = id !== 'import' && activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (id === 'import') {
                      importInputRef.current?.click();
                    } else {
                      setActiveTab(id);
                    }
                  }}
                  aria-current={active ? 'page' : undefined}
                  className="flex flex-col items-center justify-center gap-0.5 h-full cursor-pointer"
                >
                  <span
                    className={`w-14 h-7 rounded-full flex items-center justify-center transition-colors ${
                      active
                        ? 'bg-[var(--md-secondary-container)] text-[var(--md-on-secondary-container)]'
                        : 'text-[var(--md-on-surface-variant)]'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span
                    className={`text-[10px] font-semibold ${
                      active ? 'text-[var(--md-on-surface)]' : 'text-[var(--md-on-surface-variant)]'
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {/* Full-window drag & drop overlay */}
      {dragActive && (
        <div className="pointer-events-none fixed inset-0 z-[95] bg-[var(--md-primary)]/18 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="rounded-[32px] border-2 border-dashed border-[var(--md-primary)] bg-[var(--md-surface)]/95 px-10 py-8 text-center shadow-2xl">
            <UploadCloud className="w-12 h-12 mx-auto text-[var(--md-primary)] mb-3" />
            <div className="font-display text-lg font-bold">Drop images to scan</div>
            <p className="text-sm text-[var(--md-on-surface-variant)] mt-1">
              {selectedDoc ? `Will add pages to "${selectedDoc.title}"` : 'Will create a new PDF document'}
            </p>
          </div>
        </div>
      )}

      {/* Modals & Sheets */}
      {showCamera && (
        <CameraScannerModal
          defaultFilter={settings.defaultFilter}
          autoCrop={settings.autoCrop}
          autoCapture={settings.autoCapture}
          onAutoCropChange={(autoCrop) =>
            setSettings((s) => ({
              ...s,
              autoCrop,
              autoCapture: autoCrop ? s.autoCapture : false,
            }))
          }
          onAutoCaptureChange={(autoCapture) =>
            setSettings((s) => ({
              ...s,
              autoCapture,
              autoCrop: autoCapture ? true : s.autoCrop,
            }))
          }
          onClose={() => {
            setShowCamera(false);
            setCameraTargetDocId(null);
          }}
          onFinish={(pages) => {
            setShowCamera(false);
            handleAddPages(pages, cameraTargetDocId);
            setCameraTargetDocId(null);
          }}
          onNotify={notify}
        />
      )}

      {selectedDoc && editingPageIdx !== null && selectedDoc.pages[editingPageIdx] && (
        <PageEditorModal
          page={selectedDoc.pages[editingPageIdx]}
          pageNumber={editingPageIdx + 1}
          totalPages={selectedDoc.pages.length}
          onClose={() => setEditingPageIdx(null)}
          onSave={handleSaveEditedPage}
        />
      )}

      {exportDoc && (
        <ExportPdfSheet
          doc={exportDoc}
          initialOptions={settings.defaultPdfOptions}
          onOptionsChange={(defaultPdfOptions: PdfExportOptions) =>
            setSettings((s) => ({ ...s, defaultPdfOptions }))
          }
          onClose={() => setExportDocId(null)}
          onNotify={(msg) => notify(msg)}
        />
      )}

      <OfflineIndicator />
      <Snackbar snackbar={snackbar} onDismiss={() => setSnackbar(null)} />
    </div>
  );
}
