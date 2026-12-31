import type { Point, Quad } from '../types';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function clampPoint(p: Point): Point {
  return {
    x: clamp(p.x, 0, 1),
    y: clamp(p.y, 0, 1),
  };
}

export function distance(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Orders 4 arbitrary points clockwise starting from top-left:
 * [topLeft, topRight, bottomRight, bottomLeft].
 */
export function orderQuadClockwise(points: Point[]): Quad {
  if (points.length !== 4) {
    throw new Error('Quad requires exactly 4 points');
  }
  const bySum = [...points].sort((a, b) => a.x + a.y - (b.x + b.y));
  const topLeft = bySum[0];
  const bottomRight = bySum[3];
  const rest = [bySum[1], bySum[2]].sort((a, b) => b.x - b.y - (a.x - a.y));
  const topRight = rest[0];
  const bottomLeft = rest[1];
  return [
    clampPoint(topLeft),
    clampPoint(topRight),
    clampPoint(bottomRight),
    clampPoint(bottomLeft),
  ];
}

/**
 * Estimates the unwarped pixel dimensions from a normalized quad and source image dimensions.
 */
export function estimateOutputSize(
  quad: Quad,
  srcWidth: number,
  srcHeight: number,
  maxDimension = 1800
): { width: number; height: number } {
  const toPx = (p: Point) => ({ x: p.x * srcWidth, y: p.y * srcHeight });
  const [tl, tr, br, bl] = quad.map(toPx);
  const topW = distance(tl, tr);
  const botW = distance(bl, br);
  const leftH = distance(tl, bl);
  const rightH = distance(tr, br);

  let width = Math.max(120, Math.round(Math.max(topW, botW)));
  let height = Math.max(120, Math.round(Math.max(leftH, rightH)));

  const largest = Math.max(width, height);
  if (largest > maxDimension) {
    const scale = maxDimension / largest;
    width = Math.max(120, Math.round(width * scale));
    height = Math.max(120, Math.round(height * scale));
  }
  return { width, height };
}

/** Checks whether a quad is convex and non-degenerate. */
export function isValidQuad(quad: Quad): boolean {
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const area2 =
    quad[0].x * quad[1].y - quad[1].x * quad[0].y +
    quad[1].x * quad[2].y - quad[2].x * quad[1].y +
    quad[2].x * quad[3].y - quad[3].x * quad[2].y +
    quad[3].x * quad[0].y - quad[0].x * quad[3].y;

  if (Math.abs(area2) < 0.01) return false;

  const signs = [
    cross(quad[0], quad[1], quad[2]),
    cross(quad[1], quad[2], quad[3]),
    cross(quad[2], quad[3], quad[0]),
    cross(quad[3], quad[0], quad[1]),
  ];

  const allPos = signs.every((s) => s > 0);
  const allNeg = signs.every((s) => s < 0);
  return allPos || allNeg;
}

/** Solves an 8x8 linear system Ax = b via Gaussian elimination with partial pivoting. */
function solve8x8(matrix: number[][], vector: number[]): number[] {
  const n = 8;
  const a = matrix.map((row, i) => [...row, vector[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(a[col][col]);
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r][col]) > maxVal) {
        maxVal = Math.abs(a[r][col]);
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) {
      throw new Error('Degenerate homography matrix');
    }
    if (pivotRow !== col) {
      const tmp = a[col];
      a[col] = a[pivotRow];
      a[pivotRow] = tmp;
    }
    const pivot = a[col][col];
    for (let j = col; j <= n; j++) {
      a[col][j] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      for (let j = col; j <= n; j++) {
        a[r][j] -= factor * a[col][j];
      }
    }
  }
  return a.map((row) => row[n]);
}

/**
 * Computes a 3x3 homography matrix H mapping dst points (rectangle) back to src points (quad).
 * H is returned as a flat 9-element row-major array [h0..h7, 1].
 */
export function computeHomography(
  src: [Point, Point, Point, Point],
  dst: [Point, Point, Point, Point]
): number[] {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;

    A.push([dx, dy, 1, 0, 0, 0, -sx * dx, -sx * dy]);
    b.push(sx);
    A.push([0, 0, 0, dx, dy, 1, -sy * dx, -sy * dy]);
    b.push(sy);
  }

  const h = solve8x8(A, b);
  return [...h, 1];
}

/** Applies a 3x3 homography matrix to a 2D point. */
export function applyHomography(H: number[], x: number, y: number): Point {
  const denom = H[6] * x + H[7] * y + H[8];
  return {
    x: (H[0] * x + H[1] * y + H[2]) / denom,
    y: (H[3] * x + H[4] * y + H[5]) / denom,
  };
}

/** Checks if the quad is essentially the entire frame. */
export function isFullFrameQuad(quad: Quad, epsilon = 0.004): boolean {
  const targets: Quad = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  return quad.every((p, i) => distance(p, targets[i]) < epsilon);
}
