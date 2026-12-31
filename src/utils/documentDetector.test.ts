import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateStability,
  quadArea,
  quadDifference,
  smoothQuad,
} from './documentDetector';
import type { Quad } from '../types';

const BASE_QUAD: Quad = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.1 },
  { x: 0.9, y: 0.9 },
  { x: 0.1, y: 0.9 },
];

test('quadArea computes normalized rectangle area accurately', () => {
  const area = quadArea(BASE_QUAD);
  assert.ok(Math.abs(area - 0.64) < 1e-6);
});

test('quadDifference returns maximum corner displacement', () => {
  const shifted: Quad = [
    { x: 0.11, y: 0.1 },
    { x: 0.9, y: 0.1 },
    { x: 0.9, y: 0.93 },
    { x: 0.1, y: 0.9 },
  ];
  const diff = quadDifference(BASE_QUAD, shifted);
  assert.ok(Math.abs(diff - 0.03) < 1e-6);
});

test('smoothQuad interpolates cleanly between previous and next quad', () => {
  const next: Quad = [
    { x: 0.2, y: 0.1 },
    { x: 0.9, y: 0.1 },
    { x: 0.9, y: 0.9 },
    { x: 0.1, y: 0.9 },
  ];
  const smoothed = smoothQuad(BASE_QUAD, next, 0.5);
  assert.ok(Math.abs(smoothed[0].x - 0.15) < 1e-6);
});

test('evaluateStability reaches stable after holding a steady visible quad', () => {
  const history = [
    { quad: BASE_QUAD, isClearlyVisible: true, timestamp: 1000 },
    { quad: BASE_QUAD, isClearlyVisible: true, timestamp: 1400 },
    { quad: BASE_QUAD, isClearlyVisible: true, timestamp: 1800 },
    { quad: BASE_QUAD, isClearlyVisible: true, timestamp: 2200 },
  ];
  const res = evaluateStability(history, { holdDurationMs: 1100, minFrames: 3 });
  assert.equal(res.stable, true);
  assert.equal(res.progress, 1);
  assert.ok(res.smoothedQuad !== null);
});

test('evaluateStability resets progress when frame is not clearly visible or moves', () => {
  const movedQuad: Quad = [
    { x: 0.25, y: 0.1 },
    { x: 0.9, y: 0.1 },
    { x: 0.9, y: 0.9 },
    { x: 0.1, y: 0.9 },
  ];
  const unstable = [
    { quad: movedQuad, isClearlyVisible: true, timestamp: 1000 },
    { quad: BASE_QUAD, isClearlyVisible: true, timestamp: 1500 },
  ];
  const res1 = evaluateStability(unstable, { holdDurationMs: 1000, maxCornerJitter: 0.04 });
  assert.equal(res1.stable, false);
  assert.equal(res1.progress, 0);

  const lost = [
    { quad: BASE_QUAD, isClearlyVisible: true, timestamp: 1000 },
    { quad: BASE_QUAD, isClearlyVisible: false, timestamp: 1500 },
  ];
  const res2 = evaluateStability(lost, { holdDurationMs: 1000 });
  assert.equal(res2.stable, false);
  assert.equal(res2.progress, 0);
});
