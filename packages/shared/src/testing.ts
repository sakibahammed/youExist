import { createCells } from './cells';
import { createEgg } from './egg';
import { createPickups } from './items';
import { createSwimmer } from './match';
import { createRng } from './rng';
import { createStraightTrack } from './track/query';
import type { Track } from './track/types';
import type { MatchState, Swimmer } from './types';
import { createTide } from './world';

/** A minimal match around hand-placed swimmers, for tests. */
export function testArena(track: Track = createStraightTrack(320), ...swimmers: Swimmer[]): MatchState {
  return {
    seed: 1,
    tick: 0,
    time: 0,
    rng: createRng(1),
    track,
    tide: createTide(),
    cells: createCells(track),
    pickups: createPickups({ track }),
    blobs: [],
    decoys: [],
    leader: -1,
    egg: createEgg(track),
    phase: 'racing',
    winner: -1,
    endReason: null,
    finishedAt: -1,
    secondWind: false,
    swimmers,
    events: [],
    brains: [],
    bots: 'idle',
  };
}

export function swimmerAt(id: number, x: number, y: number, overrides: Partial<Swimmer> = {}): Swimmer {
  return { ...createSwimmer(id, false, x, y), ...overrides };
}
