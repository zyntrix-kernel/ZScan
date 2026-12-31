import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyHomography,
  computeHomography,
  estimateOutputSize,
  isFullFrameQuad,
  isValidQuad,
  orderQuadClockwise,
} from './geometry';
import type { Point, Quad } from '../types';

test('orderQuadClockwise sorts shuffled corners properly', () => {
  const shuffled: Point[] = [
    { x: 0.9, y: 0.85 },
    { x: 0.1, y: 0.12 },
    { x: 0.08, y: 0.88 },
    { x: 0.88, y: 0.1 },
  ];
  const ordered = orderQuadClockwise(shuffled);
  assert.deepEqual(ordered[0], { x: 0.1, y: 0.12 }); // TL
  assert.deepEqual(ordered[1], { x: 0.88, y: 0.1 }); // TR
  assert.deepEqual(ordered[2], { x: 0.9, y: 0.85 }); // BR
  assert.deepEqual(ordered[3], { x: 0.08, y: 0.88 }); // BL
});

test('computeHomography maps destination rectangle corners accurately to source quad', () => {
  const src: Quad = [
    { x: 100, y: 80 },
    { x: 620, y: 120 },
    { x: 660, y: 920 },
    { x: 60, y: 880 },
  ];
  const dst: Quad = [
    { x: 0, y: 0 },
    { x: 500, y: 0 },
    { x: 500, y: 700 },
    { x: 0, y: 700 },
  ];

  const H = computeHomography(src, dst);
  for (let i = 0; i < 4; i++) {
    const mapped = applyHomography(H, dst[i].x, dst[i].y);
    assert.ok(Math.abs(mapped.x - src[i].x) < 1e-4, `corner ${i} x mismatch`);
    assert.ok(Math.abs(mapped.y - src[i].y) < 1e-4, `corner ${i} y mismatch`);
  }
});

test('estimateOutputSize respects aspect ratio and maxDimension cap', () => {
  const quad: Quad = [
    { x: 0.1, y: 0.1 },
    { x: 0.9, y: 0.1 },
    { x: 0.9, y: 0.9 },
    { x: 0.1, y: 0.9 },
  ];
  const res = estimateOutputSize(quad, 2000, 3000, 1500);
  assert.equal(res.height, 1500);
  assert.equal(res.width, 1000);
});

test('isValidQuad rejects collapsed/bow-tie quads and accepts convex quads', () => {
  assert.equal(
    isValidQuad([
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.9, y: 0.9 },
      { x: 0.1, y: 0.9 },
    ]),
    true
  );
  // Bow-tie crossed quad
  assert.equal(
    isValidQuad([
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.9 },
      { x: 0.9, y: 0.1 },
      { x: 0.1, y: 0.9 },
    ]),
    false
  );
});

test('isFullFrameQuad detects full-frame corners accurately', () => {
  assert.equal(
    isFullFrameQuad([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ]),
    true
  );
  assert.equal(
    isFullFrameQuad([
      { x: 0.05, y: 0.05 },
      { x: 0.95, y: 0.05 },
      { x: 0.95, y: 0.95 },
      { x: 0.05, y: 0.95 },
    ]),
    false
  );
});
