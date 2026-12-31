import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFitRect,
  estimatePdfSizeBytes,
  resolvePdfPageDimensions,
  sanitizePdfFilename,
} from './pdfPlanner';
import { DEFAULT_ADJUSTMENTS } from '../types';

test('resolvePdfPageDimensions resolves A4 portrait and landscape cleanly', () => {
  const portrait = resolvePdfPageDimensions(800, 1200, {
    pageSize: 'a4',
    orientation: 'auto',
  });
  assert.equal(portrait.orientation, 'portrait');
  assert.equal(portrait.widthMm, 210);
  assert.equal(portrait.heightMm, 297);

  const landscape = resolvePdfPageDimensions(1600, 900, {
    pageSize: 'a4',
    orientation: 'auto',
  });
  assert.equal(landscape.orientation, 'landscape');
  assert.equal(landscape.widthMm, 297);
  assert.equal(landscape.heightMm, 210);
});

test('resolvePdfPageDimensions auto-fits custom aspect ratios', () => {
  const auto = resolvePdfPageDimensions(500, 1000, {
    pageSize: 'auto',
    orientation: 'auto',
  });
  assert.equal(auto.orientation, 'portrait');
  assert.equal(auto.heightMm, 297);
  assert.equal(auto.widthMm, 148.5);
});

test('computeFitRect preserves aspect ratio and honors margins + footer', () => {
  const rect = computeFitRect(1000, 1000, 210, 297, 'small', true);
  assert.equal(Math.round(rect.width), Math.round(rect.height));
  assert.ok(rect.x >= 6);
  assert.ok(rect.y >= 6);
  assert.ok(rect.y + rect.height <= 297 - 6 - 8 + 0.01);
});

test('sanitizePdfFilename removes invalid chars and guarantees .pdf extension', () => {
  assert.equal(sanitizePdfFilename('Tax Return: 2026 / Q1*'), 'Tax-Return-2026-Q1.pdf');
  assert.equal(sanitizePdfFilename('   '), 'ZScan-Document.pdf');
  assert.equal(sanitizePdfFilename('invoice.pdf'), 'invoice.pdf');
});

test('estimatePdfSizeBytes scales down with compact quality and bw filter', () => {
  const samplePage = {
    processedWidth: 1200,
    processedHeight: 1600,
    adjustments: { ...DEFAULT_ADJUSTMENTS, filter: 'magic' as const },
  };
  const bwPage = {
    ...samplePage,
    adjustments: { ...DEFAULT_ADJUSTMENTS, filter: 'bw' as const },
  };
  const highSize = estimatePdfSizeBytes([samplePage], {
    pageSize: 'a4',
    orientation: 'auto',
    quality: 'high',
    margin: 'small',
    showPageNumbers: true,
  });
  const compactSize = estimatePdfSizeBytes([bwPage], {
    pageSize: 'a4',
    orientation: 'auto',
    quality: 'compact',
    margin: 'small',
    showPageNumbers: true,
  });
  assert.ok(compactSize < highSize);
});
