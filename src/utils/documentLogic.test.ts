import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterAndSortDocuments,
  formatBytes,
  mergeDocuments,
  reorderPages,
} from './documentLogic';
import type { ScanDocument } from '../types';

const makeDoc = (id: string, title: string, category: ScanDocument['category'], pageCount: number, updatedAt: number, starred = false): ScanDocument => ({
  id,
  title,
  category,
  starred,
  updatedAt,
  createdAt: updatedAt,
  pages: Array.from({ length: pageCount }, (_, i) => ({
    id: `${id}_p${i}`,
    originalDataUrl: '',
    originalWidth: 100,
    originalHeight: 100,
    quad: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
    adjustments: {
      filter: 'magic',
      brightness: 0,
      contrast: 0,
      sharpness: 10,
      rotation: 0,
      straighten: 0,
    },
    processedDataUrl: '',
    processedWidth: 100,
    processedHeight: 100,
    createdAt: updatedAt,
  })),
});

test('filterAndSortDocuments filters by query, category, starred and sorts accurately', () => {
  const docs = [
    makeDoc('1', 'Beta Receipt', 'receipts', 1, 100, false),
    makeDoc('2', 'Alpha Invoice', 'invoices', 4, 200, true),
    makeDoc('3', 'Gamma Invoice', 'invoices', 2, 300, false),
  ];

  const byQuery = filterAndSortDocuments(docs, { query: 'alpha', category: 'all', sort: 'recent' });
  assert.deepEqual(byQuery.map((d) => d.id), ['2']);

  const byPages = filterAndSortDocuments(docs, { query: '', category: 'invoices', sort: 'pages' });
  assert.deepEqual(byPages.map((d) => d.id), ['2', '3']);

  const starred = filterAndSortDocuments(docs, { query: '', category: 'all', starredOnly: true, sort: 'name' });
  assert.deepEqual(starred.map((d) => d.id), ['2']);
});

test('reorderPages moves an item without mutating source array', () => {
  const src = ['a', 'b', 'c', 'd'];
  const moved = reorderPages(src, 0, 2);
  assert.deepEqual(moved, ['b', 'c', 'a', 'd']);
  assert.deepEqual(src, ['a', 'b', 'c', 'd']);
});

test('mergeDocuments combines all pages into a single document', () => {
  const d1 = makeDoc('1', 'One', 'invoices', 2, 100);
  const d2 = makeDoc('2', 'Two', 'receipts', 3, 200, true);
  const merged = mergeDocuments([d1, d2], 'Combined Packet', 500, 'merged_1');
  assert.equal(merged.pages.length, 5);
  assert.equal(merged.starred, true);
  assert.equal(merged.title, 'Combined Packet');
});

test('formatBytes outputs readable units', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2 KB');
  assert.equal(formatBytes(2.5 * 1024 * 1024), '2.5 MB');
});
