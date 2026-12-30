import type { Circle, Rect, Section, Solid, Track } from './types';

/** Wall half-width at world y (interpolated along the profile). */
export function halfWidthAt(track: Track, y: number): number {
  const ys = track.wallY;
  const hs = track.wallHalf;
  const n = ys.length;
  if (n === 0) return 0;
  if (y >= ys[0]!) return hs[0]!;
  if (y <= ys[n - 1]!) return hs[n - 1]!;
  // wallY decreases with index; find i with ys[i] >= y > ys[i + 1].
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ys[mid]! >= y) lo = mid;
    else hi = mid;
  }
  const y0 = ys[lo]!;
  const y1 = ys[hi]!;
  const t = y0 === y1 ? 0 : (y0 - y) / (y0 - y1);
  return hs[lo]! + (hs[hi]! - hs[lo]!) * t;
}

export function inCircle(c: Circle, x: number, y: number): boolean {
  const dx = x - c.x;
  const dy = y - c.y;
  return dx * dx + dy * dy <= c.r * c.r;
}

export function inRect(r: Rect, x: number, y: number): boolean {
  return Math.abs(x - r.x) <= r.w / 2 && Math.abs(y - r.y) <= r.h / 2;
}

/** The section containing y. Positions outside every section map to the nearest one. */
export function sectionAt(track: Track, y: number): Section {
  let best = track.sections[0]!;
  let bestGap = Infinity;
  for (const s of track.sections) {
    if (y <= s.bottom && y >= s.top) return s;
    const gap = y > s.bottom ? y - s.bottom : s.top - y;
    if (gap < bestGap) {
      bestGap = gap;
      best = s;
    }
  }
  return best;
}

export interface SolidContact {
  /** Push-out normal (unit) pointing away from the solid. */
  nx: number;
  ny: number;
  /** How far the circle overlaps the solid. */
  depth: number;
}

/** Overlap of a circle (x, y, radius) with a solid, or null. */
export function solidContact(s: Solid, x: number, y: number, radius: number): SolidContact | null {
  if (s.kind === 'block') {
    const cx = Math.max(s.x - s.w / 2, Math.min(x, s.x + s.w / 2));
    const cy = Math.max(s.y - s.h / 2, Math.min(y, s.y + s.h / 2));
    let dx = x - cx;
    let dy = y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 > radius * radius) return null;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      return { nx: dx / d, ny: dy / d, depth: radius - d };
    }
    // Centre is inside the block: push out through the nearest face.
    const left = x - (s.x - s.w / 2);
    const right = s.x + s.w / 2 - x;
    const top = y - (s.y - s.h / 2);
    const bottom = s.y + s.h / 2 - y;
    const m = Math.min(left, right, top, bottom);
    dx = m === left ? -1 : m === right ? 1 : 0;
    dy = m === top ? -1 : m === bottom ? 1 : 0;
    if (dx !== 0) dy = 0;
    return { nx: dx, ny: dy, depth: m + radius };
  }
  const dx = x - s.x;
  const dy = y - s.y;
  const d2 = dx * dx + dy * dy;
  const reach = s.r + radius;
  if (d2 > reach * reach) return null;
  const d = Math.sqrt(d2);
  return d > 1e-9 ? { nx: dx / d, ny: dy / d, depth: reach - d } : { nx: 0, ny: 1, depth: reach };
}

/** A plain straight track, for tests and tools. */
export function createStraightTrack(halfWidth: number, length = 10_000, bottom = 400): Track {
  return {
    bottom,
    top: -length,
    wallY: [bottom, -length],
    wallHalf: [halfWidth, halfWidth],
    solids: [],
    zones: [],
    cellSpawns: [],
    caches: [],
    pickups: [],
    sections: [{ stage: 0, name: 'Test', bottom, top: -length }],
    fork: { bottom: -length, top: -length, correct: 1, scent: { x: 0, y: -length }, capIndex: -1 },
    arena: { x: 0, y: -length, r: 0 },
    tideStopY: -length,
  };
}
