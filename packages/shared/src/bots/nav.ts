import { CONFIG } from '../config';
import { angleDelta } from '../math';
import { halfWidthAt, solidContact } from '../track/query';
import type { Solid, Track } from '../track/types';

/**
 * A grid of "cost to reach the egg". Bots steer downhill. Cells that can't be
 * swum through are Infinity; hazards just make a cell cost more, so a bot will
 * cut through a sliver of mucus before it takes a long detour, but not acid.
 */
export interface NavField {
  cell: number;
  x0: number;
  y0: number;
  cols: number;
  rows: number;
  /** Cost to the goal; Infinity where blocked or unreachable. */
  cost: Float32Array;
  /** Per-cell terrain multiplier (1 = open water), for "is the way ahead clear?" checks. */
  terrain: Float32Array;
}

export interface NavFields {
  /** What is really there. */
  truth: NavField;
  /** What a misled bot believes: the Fork's dead end looks open and the real lane looks capped. Built on first use. */
  misled(): NavField | null;
}

const BLOCKED = Infinity;

export function buildNavField(track: Track, solids: readonly Solid[]): NavField {
  const cell = CONFIG.bots.navCell;
  const r = CONFIG.swimmer.radius;
  let maxHalf = 0;
  for (const h of track.wallHalf) maxHalf = Math.max(maxHalf, h);
  maxHalf += cell;
  const x0 = -maxHalf;
  const y0 = track.top - cell;
  const cols = Math.ceil((maxHalf * 2) / cell) + 1;
  const rows = Math.ceil((track.bottom - y0) / cell) + 1;
  const terrain = new Float32Array(cols * rows).fill(1);
  const cx = (c: number) => x0 + (c + 0.5) * cell;
  const cy = (rw: number) => y0 + (rw + 0.5) * cell;

  // Walls, with a soft margin so bots don't hug them (and get slammed into them).
  for (let rw = 0; rw < rows; rw++) {
    const y = cy(rw);
    const half = halfWidthAt(track, y);
    const outside = y > track.bottom - r - 2 || y < track.top + r + 2;
    for (let c = 0; c < cols; c++) {
      const margin = half - Math.abs(cx(c));
      const i = rw * cols + c;
      if (outside || margin < r + 4) terrain[i] = BLOCKED;
      else if (margin < r + 30) terrain[i] = 1 + ((r + 30 - margin) / 26) * 1.2;
    }
  }

  const forCells = (xMin: number, xMax: number, yMin: number, yMax: number, fn: (i: number, x: number, y: number) => void) => {
    const c0 = Math.max(0, Math.floor((xMin - x0) / cell));
    const c1 = Math.min(cols - 1, Math.floor((xMax - x0) / cell));
    const r0 = Math.max(0, Math.floor((yMin - y0) / cell));
    const r1 = Math.min(rows - 1, Math.floor((yMax - y0) / cell));
    for (let rw = r0; rw <= r1; rw++) for (let c = c0; c <= c1; c++) fn(rw * cols + c, cx(c), cy(rw));
  };
  const raise = (i: number, m: number) => {
    if (terrain[i] !== BLOCKED) terrain[i] = Math.max(terrain[i]!, m);
  };

  for (const s of solids) {
    const ext = (s.kind === 'block' ? Math.max(s.w / 2, s.h / 2) : s.r) + r + 30;
    forCells(s.x - ext, s.x + ext, s.y - ext, s.y + ext, (i, x, y) => {
      if (s.kind === 'bounce') {
        if (solidContact(s, x, y, r + 16)) raise(i, 8);
        return;
      }
      if (solidContact(s, x, y, r + 8)) terrain[i] = BLOCKED;
      else if (solidContact(s, x, y, r + 26)) raise(i, 1.8);
    });
  }

  // Zones: first the slow stuff, then fast lanes that undo it.
  for (const z of track.zones) {
    if (z.kind === 'acid') {
      forCells(z.x - z.r - 20, z.x + z.r + 20, z.y - z.r - 20, z.y + z.r + 20, (i, x, y) => {
        if ((x - z.x) ** 2 + (y - z.y) ** 2 <= (z.r + 14) ** 2) raise(i, 12);
      });
    } else if (z.kind === 'mucus') {
      forCells(z.x - z.w / 2, z.x + z.w / 2, z.y - z.h / 2, z.y + z.h / 2, (i) => raise(i, 2.2));
    } else if (z.kind === 'current') {
      const mag = Math.hypot(z.fx, z.fy);
      const against = z.fy > 0 ? 1 + mag / 160 : z.fy < 0 ? 0.7 : 1.3;
      forCells(z.x - z.w / 2, z.x + z.w / 2, z.y - z.h / 2, z.y + z.h / 2, (i) => {
        if (terrain[i] === BLOCKED) return;
        terrain[i] = against < 1 ? Math.min(terrain[i]!, against) : Math.max(terrain[i]!, against);
      });
    }
  }
  for (const z of track.zones) {
    if (z.kind !== 'channel') continue;
    forCells(z.x - z.w / 2, z.x + z.w / 2, z.y - z.h / 2, z.y + z.h / 2, (i) => {
      if (terrain[i] !== BLOCKED) terrain[i] = 0.75;
    });
  }
  // White blood cells roam near their nests: steer wide of them.
  for (const c of track.cellSpawns) {
    forCells(c.x - 170, c.x + 170, c.y - 170, c.y + 170, (i, x, y) => {
      if ((x - c.x) ** 2 + (y - c.y) ** 2 <= 170 * 170) raise(i, 2.5);
    });
  }

  const cost = dijkstra(terrain, cols, rows, cell, seedCell(track, x0, y0, cell, cols, rows, terrain));
  return { cell, x0, y0, cols, rows, cost, terrain };
}

/** The open cell nearest the goal (the arena centre). */
function seedCell(track: Track, x0: number, y0: number, cell: number, cols: number, rows: number, terrain: Float32Array): number {
  const gy = Math.min(track.bottom - 40, Math.max(track.top + 40, track.arena.y));
  const c0 = Math.floor((0 - x0) / cell);
  const r0 = Math.floor((gy - y0) / cell);
  let best = -1;
  let bestD = Infinity;
  for (let dr = -6; dr <= 6; dr++) {
    for (let dc = -6; dc <= 6; dc++) {
      const c = c0 + dc;
      const rw = r0 + dr;
      if (c < 0 || c >= cols || rw < 0 || rw >= rows) continue;
      const i = rw * cols + c;
      if (terrain[i] === BLOCKED) continue;
      const d = dc * dc + dr * dr;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  }
  return best;
}

const NEIGHBOURS: readonly [number, number, number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, -1, Math.SQRT2],
];

/** A binary min-heap of (key, id) pairs. */
export class MinHeap {
  private keys: number[] = [];
  private ids: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  push(key: number, id: number): void {
    const keys = this.keys;
    const ids = this.ids;
    let i = keys.length;
    keys.push(key);
    ids.push(id);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent]! <= key) break;
      keys[i] = keys[parent]!;
      ids[i] = ids[parent]!;
      i = parent;
    }
    keys[i] = key;
    ids[i] = id;
  }

  /** Key and id of the entry most recently removed by `pop()`. */
  popKey = 0;
  popId = 0;

  /** Remove the smallest entry (read it from `popKey` / `popId`). Call only when `size > 0`. */
  pop(): void {
    const keys = this.keys;
    const ids = this.ids;
    this.popKey = keys[0]!;
    this.popId = ids[0]!;
    const lastKey = keys.pop()!;
    const lastId = ids.pop()!;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1]! < keys[child]!) child++;
        if (keys[child]! >= lastKey) break;
        keys[i] = keys[child]!;
        ids[i] = ids[child]!;
        i = child;
      }
      keys[i] = lastKey;
      ids[i] = lastId;
    }
  }
}

/** Lowest-cost paths from `seed` over the terrain grid. */
function dijkstra(terrain: Float32Array, cols: number, rows: number, cell: number, seed: number): Float32Array {
  // Work in float64: float32 rounding makes "is this entry stale?" comparisons unreliable.
  const best = new Float64Array(cols * rows).fill(Infinity);
  if (seed >= 0) {
    const heap = new MinHeap();
    best[seed] = 0;
    heap.push(0, seed);
    while (heap.size > 0) {
      heap.pop();
      const key = heap.popKey;
      const i = heap.popId;
      if (key > best[i]!) continue; // stale entry
      const c = i % cols;
      const rw = (i / cols) | 0;
      const mi = terrain[i]!;
      for (const [dc, dr, len] of NEIGHBOURS) {
        const nc = c + dc;
        const nr = rw + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const j = nr * cols + nc;
        const mj = terrain[j]!;
        if (mj === BLOCKED) continue;
        // Don't cut a corner between two blocked cells.
        if (dc !== 0 && dr !== 0 && (terrain[rw * cols + nc] === BLOCKED || terrain[nr * cols + c] === BLOCKED)) continue;
        const next = key + len * cell * (mi + mj) * 0.5;
        if (next < best[j]!) {
          best[j] = next;
          heap.push(next, j);
        }
      }
    }
  }
  return Float32Array.from(best);
}

const cache = new WeakMap<Track, NavFields>();

/** Fields for a track, built once and shared by every bot in the match. */
export function getNavFields(track: Track): NavFields {
  const hit = cache.get(track);
  if (hit) return hit;
  let misled: NavField | null | undefined;
  const fields: NavFields = {
    truth: buildNavField(track, track.solids),
    misled() {
      if (misled !== undefined) return misled;
      misled = null;
      const capIndex = track.fork.capIndex;
      const cap = capIndex >= 0 ? track.solids[capIndex] : undefined;
      if (cap && cap.kind === 'block') {
        // Swap the dead-end cap to the other lane: the dead end now looks like the way on.
        const swapped = track.solids.map((sol, i) => (i === capIndex ? { ...cap, x: -cap.x } : sol));
        misled = buildNavField(track, swapped);
      }
      return misled;
    },
  };
  cache.set(track, fields);
  return fields;
}

export function navCost(f: NavField, x: number, y: number): number {
  const c = Math.floor((x - f.x0) / f.cell);
  const r = Math.floor((y - f.y0) / f.cell);
  if (c < 0 || c >= f.cols || r < 0 || r >= f.rows) return Infinity;
  return f.cost[r * f.cols + c]!;
}

export function navTerrain(f: NavField, x: number, y: number): number {
  const c = Math.floor((x - f.x0) / f.cell);
  const r = Math.floor((y - f.y0) / f.cell);
  if (c < 0 || c >= f.cols || r < 0 || r >= f.rows) return Infinity;
  return f.terrain[r * f.cols + c]!;
}

const DIRECTIONS = 16;
const LOOK = [20, 40, 60] as const;
const TURN_COST = 25;

/**
 * The best heading from (x, y): the direction whose far end is cheapest, with
 * a small penalty for turning so paths stay smooth. Rays must stay in open
 * water, so a bot can't "see through" a thin block.
 */
export function pickDirection(f: NavField, x: number, y: number, heading: number): number {
  let best = heading;
  let bestScore = Infinity;
  for (const strict of [true, false]) {
    for (let k = 0; k < DIRECTIONS; k++) {
      const a = (k / DIRECTIONS) * Math.PI * 2 - Math.PI;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      let clear = true;
      if (strict) {
        for (const d of LOOK) {
          if (navCost(f, x + ca * d, y + sa * d) === Infinity) {
            clear = false;
            break;
          }
        }
        if (!clear) continue;
      }
      const end = navCost(f, x + ca * 60, y + sa * 60);
      if (end === Infinity) continue;
      const score = end + TURN_COST * Math.abs(angleDelta(heading, a));
      if (score < bestScore) {
        bestScore = score;
        best = a;
      }
    }
    if (bestScore < Infinity) break; // only relax the ray rule when nothing was clear
  }
  return best;
}

/** Is open, easy water ahead of (x, y) along `angle` for `distance` px? */
export function clearAhead(f: NavField, x: number, y: number, angle: number, distance: number, maxTerrain = 1.6): boolean {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  for (let d = 24; d <= distance; d += 24) {
    if (navTerrain(f, x + ca * d, y + sa * d) > maxTerrain) return false;
  }
  return true;
}
