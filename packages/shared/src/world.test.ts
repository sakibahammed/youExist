import { describe, expect, it } from 'vitest';
import { createCells, updateCells } from './cells';
import { CONFIG, SIM_DT } from './config';
import { createMatch, createSwimmer, step } from './match';
import { testArena } from './testing';
import { generateTrack } from './track/generate';
import { createStraightTrack, halfWidthAt, sectionAt, solidContact as solidContactAt } from './track/query';
import type { Track } from './track/types';
import { IDLE_INPUT, type MatchState, type PlayerInput, type Swimmer } from './types';
import { collideWorld, createEnvSample, createTide, sampleEnv, updateTide } from './world';

const arena = (track: Track, ...swimmers: Swimmer[]): MatchState => testArena(track, ...swimmers);
const at = (id: number, x: number, y: number, o: Partial<Swimmer> = {}): Swimmer => ({ ...createSwimmer(id, false, x, y), ...o });
const swim = (angle: number): PlayerInput => ({ ...IDLE_INPUT, angle, throttle: 1 });

describe('track generation', () => {
  it('is deterministic per seed and differs between seeds', () => {
    expect(generateTrack(5)).toEqual(generateTrack(5));
    expect(generateTrack(5)).not.toEqual(generateTrack(6));
  });

  it('has all five sections in order, bottom to top, with sane length', () => {
    for (const seed of [1, 2, 3, 99, 12345]) {
      const t = generateTrack(seed);
      expect(t.sections.map((s) => s.stage)).toEqual([0, 1, 2, 3, 4]);
      for (const s of t.sections) expect(s.top).toBeLessThan(s.bottom);
      expect(t.top).toBeLessThan(-12_000);
      expect(t.top).toBeGreaterThan(-30_000);
      expect(t.wallY.every((y, i) => i === 0 || y <= t.wallY[i - 1]!)).toBe(true);
    }
  });

  it('is never blocked: every row has a clear gap a swimmer fits through', () => {
    const r = CONFIG.swimmer.radius;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const t = generateTrack(seed);
      for (let y = t.bottom - 20; y > t.arena.y + t.arena.r - 40; y -= 10) {
        const half = halfWidthAt(t, y) - r;
        const spans: [number, number][] = [];
        for (const s of t.solids) {
          if (s.kind === 'block') {
            if (Math.abs(y - s.y) <= s.h / 2 + r) spans.push([s.x - s.w / 2 - r, s.x + s.w / 2 + r]);
          } else if (Math.abs(y - s.y) <= s.r + r) {
            const w = Math.sqrt((s.r + r) ** 2 - (y - s.y) ** 2);
            spans.push([s.x - w, s.x + w]);
          }
        }
        spans.sort((a, b) => a[0] - b[0]);
        let cursor = -half;
        let free = false;
        for (const [a, b] of spans) {
          if (a - cursor >= r) free = true;
          cursor = Math.max(cursor, b);
        }
        if (half - cursor >= r) free = true;
        expect(free, `seed ${seed} blocked at y=${y}`).toBe(true);
      }
    }
  });

  it('puts the dead end under the wrong lane only, and the scent on the right one', () => {
    const t = generateTrack(7);
    const wrongSide = -t.fork.correct;
    const caps = t.solids.filter((s) => s.kind === 'block' && Math.sign(s.x) === wrongSide && s.w > 150 && s.w <= 400);
    expect(caps.length).toBeGreaterThan(0);
    expect(Math.sign(t.fork.scent.x)).toBe(t.fork.correct);
  });

  it('starts every swimmer inside the track', () => {
    const m = createMatch(3);
    for (const s of m.swimmers) {
      expect(s.y).toBeLessThan(m.track.bottom);
      expect(Math.abs(s.x)).toBeLessThan(halfWidthAt(m.track, s.y));
    }
  });
});

describe('wall profile', () => {
  it('interpolates between points and clamps outside', () => {
    const t = { ...createStraightTrack(300), wallY: [0, -100], wallHalf: [300, 100] };
    expect(halfWidthAt(t, 50)).toBe(300);
    expect(halfWidthAt(t, -50)).toBeCloseTo(200);
    expect(halfWidthAt(t, -500)).toBe(100);
  });

  it('finds the section for a y', () => {
    const t = generateTrack(1);
    expect(sectionAt(t, -100).stage).toBe(0);
    expect(sectionAt(t, t.top + 10).stage).toBe(4);
  });
});

describe('zones and obstacles', () => {
  const base = createStraightTrack(400);
  const env = createEnvSample();

  it('mucus slows, a channel inside it speeds up', () => {
    const track: Track = {
      ...base,
      zones: [{ kind: 'mucus', x: 0, y: 0, w: 300, h: 300 }, { kind: 'channel', x: 100, y: 0, w: 60, h: 300 }],
    };
    const s = at(0, -50, 0), c = at(1, 100, 0), out = at(2, 300, 0);
    const state = arena(track, s, c, out);
    expect(sampleEnv(state, s, env).speed).toBe(CONFIG.hazards.mucusSpeed);
    expect(sampleEnv(state, c, env).speed).toBe(CONFIG.hazards.channelSpeed);
    expect(sampleEnv(state, out, env).speed).toBe(1);
  });

  it('currents push, weaker toward the sides', () => {
    const track: Track = { ...base, zones: [{ kind: 'current', x: 0, y: 0, w: 200, h: 400, fx: 0, fy: 300 }] };
    const mid = at(0, 0, 0), edge = at(1, 95, 0);
    const state = arena(track, mid, edge);
    expect(sampleEnv(state, mid, env).fy).toBeCloseTo(300);
    const e = sampleEnv(state, edge, env).fy;
    expect(e).toBeGreaterThan(300 * CONFIG.hazards.currentEdge - 1);
    expect(e).toBeLessThan(150);
  });

  it('acid hurts over time and credits whoever shoved you in', () => {
    const track: Track = { ...base, zones: [{ kind: 'acid', x: 0, y: 0, r: 80 }] };
    const s = at(0, 0, 0, { health: 3, lastHitBy: 5, lastHitTime: 0 });
    const state = arena(track, s);
    const kos: string[] = [];
    for (let i = 0; i < 30 && s.alive; i++) {
      step(state, new Map(), SIM_DT);
      for (const e of state.events) if (e.type === 'knockout') kos.push(`${e.cause}:${e.by}`);
    }
    expect(s.alive).toBe(false);
    expect(kos).toEqual(['acid:5']);
  });

  it('bounce pads fling you away without costing health', () => {
    const track: Track = { ...base, solids: [{ kind: 'bounce', x: 0, y: -100, r: 40 }] };
    const s = at(0, 0, -20, { vy: -300 });
    const state = arena(track, s);
    let bounced = false;
    for (let i = 0; i < 10; i++) {
      step(state, new Map([[0, swim(-Math.PI / 2)]]), SIM_DT);
      if (state.events.some((e) => e.type === 'bounce')) bounced = true;
    }
    expect(bounced).toBe(true);
    expect(s.vy).toBeGreaterThan(0);
    expect(s.health).toBe(CONFIG.swimmer.maxHealth);
  });

  it('blocks stop swimmers', () => {
    const track: Track = { ...base, solids: [{ kind: 'block', x: 0, y: -100, w: 200, h: 40 }] };
    const s = at(0, 0, -20);
    const state = arena(track, s);
    for (let i = 0; i < 60; i++) step(state, new Map([[0, swim(-Math.PI / 2)]]), SIM_DT);
    expect(s.y).toBeGreaterThan(-100 + 20 + CONFIG.swimmer.radius - 2);
  });

  it('pushes a swimmer out of a pillar', () => {
    const track: Track = { ...base, solids: [{ kind: 'pillar', x: 0, y: 0, r: 40 }] };
    const s = at(0, 5, 5);
    collideWorld(arena(track, s), s);
    expect(Math.hypot(s.x, s.y)).toBeGreaterThanOrEqual(40 + CONFIG.swimmer.radius - 1e-6);
  });
});

describe('the acid tide', () => {
  it('waits during the grace period, rises faster over time, and stops at the arena', () => {
    const track = createStraightTrack(300, 5000);
    const tide = createTide();
    const start = tide.y;
    updateTide(tide, track, CONFIG.tide.graceSeconds - 1, 1);
    expect(tide.y).toBe(start);
    updateTide(tide, track, CONFIG.tide.graceSeconds + 1, 1);
    const first = start - tide.y;
    expect(first).toBeGreaterThan(0);
    updateTide(tide, track, CONFIG.tide.graceSeconds + 2, 1);
    expect(start - first - tide.y).toBeGreaterThan(first);
    for (let t = 0; t < 600; t++) updateTide(tide, track, 20 + t, 1);
    expect(tide.y).toBe(track.tideStopY);
  });

  it('reaches the arena entrance around the match target time', () => {
    const t = generateTrack(1);
    const tide = createTide();
    let time = 0;
    while (tide.y > t.tideStopY && time < 400) {
      time += SIM_DT;
      updateTide(tide, t, time, SIM_DT);
    }
    console.log(`tide reaches arena at ${time.toFixed(0)}s, track length ${Math.round(-t.top)}`);
    expect(time).toBeGreaterThan(110);
    expect(time).toBeLessThan(180);
  });

  it('damages and slows swimmers in it, and knocks them out', () => {
    const s = at(0, 0, 200);
    const state = arena(createStraightTrack(300), s);
    state.tide.y = 100;
    expect(sampleEnv(state, s, createEnvSample()).speed).toBe(CONFIG.tide.slow);
    for (let i = 0; i < 30 * 12 && s.alive; i++) {
      state.tide.y = 100;
      step(state, new Map(), SIM_DT);
    }
    expect(s.alive).toBe(false);
  });
});

describe('white blood cells', () => {
  const track = (): Track => ({ ...createStraightTrack(400), cellSpawns: [{ x: 0, y: 0 }] });

  it('chases a nearby swimmer, swallows it, then spits it out', () => {
    const s = at(0, 150, 0);
    const state = arena(track(), s);
    let swallowed = false, spat = false;
    for (let i = 0; i < 30 * 6 && !spat; i++) {
      step(state, new Map(), SIM_DT);
      for (const e of state.events) {
        if (e.type === 'swallow') swallowed = true;
        if (e.type === 'spit') spat = true;
      }
    }
    expect(swallowed).toBe(true);
    expect(spat).toBe(true);
    expect(s.health).toBe(CONFIG.swimmer.maxHealth - CONFIG.cell.damage);
  });

  it('holds a swimmer inside, then launches them away', () => {
    const s = at(0, 10, 0);
    const state = arena(track(), s);
    step(state, new Map(), SIM_DT);
    expect(s.heldBy).toBe(0);
    const cell = state.cells[0]!;
    expect(Math.hypot(s.x - cell.x, s.y - cell.y)).toBeLessThan(1);
    for (let i = 0; i < 30 * CONFIG.cell.holdSeconds + 2; i++) step(state, new Map(), SIM_DT);
    expect(s.heldBy).toBe(-1);
    expect(Math.hypot(s.vx, s.vy)).toBeGreaterThan(300);
  });

  it('is slower than a swimmer, so you can outswim it', () => {
    expect(CONFIG.cell.speed).toBeLessThan(CONFIG.swim.maxSpeed);
  });

  it('does not chase outside its leash', () => {
    const s = at(0, 0, 0);
    const state = arena({ ...track(), cellSpawns: [{ x: 0, y: -2000 }] }, s);
    updateCells(state, SIM_DT);
    expect(state.cells[0]!.target).toBe(-1);
  });
});

describe('track connectivity', () => {
  /** Flood-fill the walkable space (walls and solids inflated by the swimmer radius). */
  function reachable(t: Track, cell = 16): { arena: boolean } {
    const r = CONFIG.swimmer.radius;
    const maxHalf = Math.max(...t.wallHalf) + 20;
    const cols = Math.ceil((maxHalf * 2) / cell);
    const rows = Math.ceil((t.bottom - t.top) / cell);
    const px = (c: number) => -maxHalf + (c + 0.5) * cell;
    const py = (rw: number) => t.bottom - (rw + 0.5) * cell;
    // Bucket solids by the rows they touch, so each cell only checks its neighbours.
    const buckets: Track['solids'][] = Array.from({ length: rows }, () => []);
    for (const s of t.solids) {
      if (s.kind === 'bounce') continue; // bounce pads fling but can be passed around or through
      const extent = (s.kind === 'block' ? s.h / 2 : s.r) + r + cell;
      const from = Math.max(0, Math.floor((t.bottom - (s.y + extent)) / cell));
      const to = Math.min(rows - 1, Math.ceil((t.bottom - (s.y - extent)) / cell));
      for (let rw = from; rw <= to; rw++) buckets[rw]!.push(s);
    }
    const free = (c: number, rw: number): boolean => {
      const x = px(c), y = py(rw);
      if (Math.abs(x) > halfWidthAt(t, y) - r) return false;
      for (const s of buckets[rw]!) if (solidContactAt(s, x, y, r)) return false;
      return true;
    };
    const seen = new Uint8Array(cols * rows);
    const startC = Math.floor(maxHalf / cell);
    const queue: number[] = [startC];
    seen[startC] = 1;
    let reachedArena = false;
    while (queue.length) {
      const i = queue.pop()!;
      const c = i % cols, rw = (i / cols) | 0;
      if (py(rw) < t.arena.y) reachedArena = true;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nc = c + dc, nr = rw + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        const j = nr * cols + nc;
        if (seen[j] || !free(nc, nr)) continue;
        seen[j] = 1;
        queue.push(j);
      }
    }
    return { arena: reachedArena };
  }

  it('can be swum from the start line to the egg arena on many seeds', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 42, 777, 2026, 99999]) {
      expect(reachable(generateTrack(seed)).arena, `seed ${seed} has no route to the arena`).toBe(true);
    }
  });
});

describe('stage lookup covers the whole track', () => {
  it('maps every y to the right stage, with no gaps between stages and the arena only at the arena', () => {
    for (const seed of [1, 2, 3, 9]) {
      const t = generateTrack(seed);
      // Sections touch end to end.
      for (let i = 1; i < t.sections.length; i++) expect(t.sections[i]!.bottom, `seed ${seed} gap before section ${i}`).toBe(t.sections[i - 1]!.top);
      // Walking up the track, the stage never goes backwards and only reaches the arena at its entrance.
      let last = 0;
      for (let y = t.bottom - 1; y > t.top; y -= 25) {
        const stage = sectionAt(t, y).stage;
        expect(stage, `seed ${seed} y=${Math.round(y)}`).toBeGreaterThanOrEqual(last);
        if (stage === 4) expect(y).toBeLessThanOrEqual(t.tideStopY);
        last = stage;
      }
      expect(last).toBe(4);
    }
  });
});
