import { CONFIG } from '../config';
import { createRng, deriveSeed, nextFloat, nextInt, type Rng } from '../rng';
import { STAGE_CHUNKS, type Chunk, type Feature } from './chunks';
import type { Track } from './types';

/** Keeps the track's random stream separate from the match's. */
const TRACK_SALT = 0x7a3c;
const ARENA_WALL_POINTS = 24;

/** Builds a track bottom-up. `y` is the world y of the next piece's bottom. */
class Builder {
  y = 0;
  readonly track: Track;

  constructor(bottom: number) {
    this.track = {
      bottom,
      top: 0,
      wallY: [],
      wallHalf: [],
      solids: [],
      zones: [],
      cellSpawns: [],
      caches: [],
      sections: [],
      fork: { bottom: 0, top: 0, correct: 1, scent: { x: 0, y: 0 } },
      arena: { x: 0, y: 0, r: 0 },
      tideStopY: 0,
    };
  }

  wall(y: number, half: number): void {
    const { wallY, wallHalf } = this.track;
    const last = wallY.length - 1;
    if (last >= 0 && wallY[last] === y) {
      wallHalf[last] = half; // the newer piece's profile wins at a shared edge
      return;
    }
    wallY.push(y);
    wallHalf.push(half);
  }

  place(chunk: Chunk, mirror: 1 | -1, defaultHalf: number): void {
    const base = this.y;
    const widths = chunk.widths ?? [
      [0, defaultHalf],
      [chunk.height, defaultHalf],
    ];
    for (const [ly, half] of widths) this.wall(base - ly, half);
    for (const f of chunk.features) this.feature(f, base, mirror);
    this.y = base - chunk.height;
  }

  private feature(f: Feature, base: number, mirror: 1 | -1): void {
    const x = f.x * mirror;
    const y = base - f.y;
    const t = this.track;
    switch (f.t) {
      case 'acid':
        t.zones.push({ kind: 'acid', x, y, r: f.r });
        break;
      case 'mucus':
        t.zones.push({ kind: 'mucus', x, y, w: f.w, h: f.h });
        for (const c of f.channels ?? []) t.zones.push({ kind: 'channel', x: c.x * mirror, y, w: c.w, h: f.h });
        break;
      case 'current':
        t.zones.push({ kind: 'current', x, y, w: f.w, h: f.h, fx: f.fx * mirror, fy: f.fy });
        break;
      case 'block':
        t.solids.push({ kind: 'block', x, y, w: f.w, h: f.h });
        break;
      case 'pillar':
        t.solids.push({ kind: 'pillar', x, y, r: f.r });
        break;
      case 'bounce':
        t.solids.push({ kind: 'bounce', x, y, r: f.r });
        break;
      case 'cell':
        t.cellSpawns.push({ x, y });
        break;
    }
  }
}

/** Pick `count` chunks, never the same one twice in a row. */
function pickChunks(rng: Rng, pool: readonly Chunk[], count: number, opener?: Chunk): Chunk[] {
  const out: Chunk[] = opener ? [opener] : [];
  let last = -1;
  while (out.length < count) {
    let i = nextInt(rng, 0, pool.length - 1);
    if (i === last && pool.length > 1) i = (i + 1) % pool.length;
    out.push(pool[i]!);
    last = i;
  }
  return out;
}

/** The same seed always produces the same track. */
export function generateTrack(seed: number): Track {
  const rng = createRng(deriveSeed(seed, TRACK_SALT));
  const cfg = CONFIG.track;
  const b = new Builder(cfg.startDepth);
  const t = b.track;
  const stages = cfg.stages;

  // Start area: from the start wall up to y = 0.
  b.wall(cfg.startDepth, stages[0]!.halfWidth);
  b.wall(0, stages[0]!.halfWidth);

  stages.forEach((stage, index) => {
    if (index > 0) {
      // Ease the walls into the new stage's width.
      b.y -= cfg.transition;
      b.wall(b.y, stage.halfWidth);
    }
    const sectionBottom = b.y;
    const { opener, pool } = STAGE_CHUNKS[index]!;
    for (const chunk of pickChunks(rng, pool, stage.chunks, opener)) {
      b.place(chunk, nextFloat(rng) < 0.5 ? -1 : 1, stage.halfWidth);
    }
    if (index === stages.length - 1) buildFork(b, rng, stage.halfWidth);
    t.sections.push({ stage: index, name: stage.name, bottom: index === 0 ? cfg.startDepth : sectionBottom, top: b.y });
  });

  buildArena(b);
  return t;
}

/** Two lanes around a divider; the egg is up one of them, the other is capped. */
function buildFork(b: Builder, rng: Rng, tunnelHalf: number): void {
  const { height, halfWidth, dividerWidth } = CONFIG.track.fork;
  const t = b.track;
  const base = b.y;
  const correct: -1 | 1 = nextFloat(rng) < 0.5 ? -1 : 1;
  const wrong = -correct;
  const laneCentre = dividerWidth / 2 + (halfWidth - dividerWidth / 2) / 2;
  const laneWidth = halfWidth - dividerWidth / 2;
  const dividerStart = 380;

  b.wall(base, tunnelHalf);
  b.wall(base - 260, halfWidth);
  b.wall(base - height, halfWidth);

  const dividerH = height - dividerStart;
  t.solids.push({ kind: 'block', x: 0, y: base - dividerStart - dividerH / 2, w: dividerWidth, h: dividerH });
  // Dead-end cap across the wrong lane (overlapping the divider and wall so nothing slips past).
  t.solids.push({ kind: 'block', x: wrong * laneCentre, y: base - (height - 200), w: laneWidth + 40, h: 60 });
  t.caches.push({ x: wrong * laneCentre, y: base - (height - 330) });
  // Cilia push back in both lanes.
  for (const side of [-1, 1]) {
    t.zones.push({ kind: 'current', x: side * laneCentre, y: base - 820, w: laneWidth, h: 700, fx: 0, fy: 220 });
  }

  t.fork = {
    bottom: base,
    top: base - height,
    correct,
    scent: { x: correct * laneCentre, y: base - (height - 120) },
  };
  b.y = base - height;
}

/** A round room on top of the fork; the egg goes in the middle (milestone 1.6). */
function buildArena(b: Builder): void {
  const { radius, name } = CONFIG.track.arena;
  const t = b.track;
  const entranceHalf = CONFIG.track.fork.halfWidth;
  const entrance = b.y;
  // The circle meets the entrance where its width equals the entrance width.
  const below = Math.sqrt(radius * radius - entranceHalf * entranceHalf);
  const centreY = entrance - below;

  for (let i = 1; i <= ARENA_WALL_POINTS; i++) {
    const d = below - ((below + radius) * i) / ARENA_WALL_POINTS; // from `below` down to -radius
    b.wall(centreY + d, Math.sqrt(Math.max(0, radius * radius - d * d)));
  }

  t.arena = { x: 0, y: centreY, r: radius };
  t.tideStopY = entrance;
  t.top = centreY - radius;
  t.sections.push({ stage: 4, name, bottom: entrance, top: t.top });
}
