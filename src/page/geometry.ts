import type { Point, Rect } from '../types';

/** Tight bounding box around a stroke. This is what all DOM lookups use. */
export function boundsOf(path: Point[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of path) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Ramer–Douglas–Peucker. A raw pointer trace carries hundreds of points that
 * are visually identical to a handful; dropping them keeps the stored path
 * small and makes the smoothing pass behave.
 */
export function simplify(path: Point[], epsilon = 2): Point[] {
  if (path.length < 3) return path.slice();

  let maxDist = 0;
  let index = 0;
  const first = path[0];
  const last = path[path.length - 1];

  for (let i = 1; i < path.length - 1; i++) {
    const dist = perpendicularDistance(path[i], first, last);
    if (dist > maxDist) {
      maxDist = dist;
      index = i;
    }
  }

  if (maxDist <= epsilon) return [first, last];

  const left = simplify(path.slice(0, index + 1), epsilon);
  const right = simplify(path.slice(index), epsilon);
  return left.slice(0, -1).concat(right);
}

function perpendicularDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq;
  const clamped = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + clamped * dx), p.y - (a.y + clamped * dy));
}

/**
 * Renders a closed, smoothed SVG path through the points using a Catmull-Rom
 * spline converted to cubic beziers. Closing the loop is deliberate: a hand
 * drawn circle almost never meets itself, and an open squiggle does not read
 * as "this area" (PRD: auto-close decision).
 */
export function toSmoothClosedPath(path: Point[]): string {
  if (path.length === 0) return '';
  if (path.length === 1) {
    const p = path[0];
    return `M ${p.x} ${p.y}`;
  }
  if (path.length === 2) {
    return `M ${path[0].x} ${path[0].y} L ${path[1].x} ${path[1].y} Z`;
  }

  const n = path.length;
  const at = (i: number) => path[(i + n) % n];
  let d = `M ${path[0].x} ${path[0].y}`;

  for (let i = 0; i < n; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);

    // Catmull-Rom (tension 0.5) expressed as a cubic bezier segment.
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }

  return `${d} Z`;
}

/** Moves every point by a delta. Used when dragging a whole annotation. */
export function translatePath(path: Point[], dx: number, dy: number): Point[] {
  return path.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

/** Scales a path so its bounds become `target`. Used by the resize handles. */
export function scalePathToBounds(path: Point[], from: Rect, target: Rect): Point[] {
  const sx = from.width === 0 ? 1 : target.width / from.width;
  const sy = from.height === 0 ? 1 : target.height / from.height;
  return path.map((p) => ({
    x: target.x + (p.x - from.x) * sx,
    y: target.y + (p.y - from.y) * sy,
  }));
}
