import type { DocCategory, ScanDocument, ScannedPage } from '../types';

export type SortOrder = 'recent' | 'name' | 'pages';

export function filterAndSortDocuments(
  documents: ScanDocument[],
  options: {
    query: string;
    category: DocCategory;
    starredOnly?: boolean;
    sort: SortOrder;
  }
): ScanDocument[] {
  const q = options.query.trim().toLowerCase();
  const filtered = documents.filter((doc) => {
    if (options.starredOnly && !doc.starred) return false;
    if (options.category !== 'all' && doc.category !== options.category) return false;
    if (!q) return true;
    return (
      doc.title.toLowerCase().includes(q) ||
      doc.category.replace('_', ' ').toLowerCase().includes(q)
    );
  });

  return [...filtered].sort((a, b) => {
    if (options.sort === 'name') {
      return a.title.localeCompare(b.title);
    }
    if (options.sort === 'pages') {
      return b.pages.length - a.pages.length || b.updatedAt - a.updatedAt;
    }
    return b.updatedAt - a.updatedAt;
  });
}

export function reorderPages<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function mergeDocuments(
  docs: ScanDocument[],
  title: string,
  now = Date.now(),
  id = `doc_${now}`
): ScanDocument {
  const pages: ScannedPage[] = docs.flatMap((d) =>
    d.pages.map((p, idx) => ({
      ...p,
      id: `${p.id}_m_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    }))
  );
  return {
    id,
    title: title.trim() || `Merged Scan (${docs.length} docs)`,
    category: docs[0]?.category ?? 'notes',
    starred: docs.some((d) => d.starred),
    pages,
    createdAt: now,
    updatedAt: now,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function estimateDocumentBytes(doc: ScanDocument): number {
  return doc.pages.reduce((sum, page) => {
    const len = page.processedDataUrl?.length ?? 0;
    return sum + Math.round((len * 3) / 4);
  }, 0);
}

export function formatRelativeDate(timestamp: number, now = Date.now()): string {
  const diffMs = Math.max(0, now - timestamp);
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
