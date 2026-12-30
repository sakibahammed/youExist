import { CONFIG } from './config';
import { applySwim, integrate } from './movement';
import { createRng, nextRange } from './rng';
import { IDLE_INPUT, type InputMap, type MatchState, type Swimmer } from './types';

/** Start-line layout until the real track arrives in milestone 1.4. */
const START = {
  columns: 6,
  spacing: 48,
  jitter: 8,
} as const;

export function createMatch(seed: number, humanIds: readonly number[] = [0]): MatchState {
  const rng = createRng(seed);
  const swimmers: Swimmer[] = [];
  const { columns, spacing, jitter } = START;
  const rowWidth = (columns - 1) * spacing;

  for (let id = 0; id < CONFIG.match.swimmers; id++) {
    const col = id % columns;
    const row = Math.floor(id / columns);
    swimmers.push({
      id,
      isBot: !humanIds.includes(id),
      x: col * spacing - rowWidth / 2 + nextRange(rng, -jitter, jitter),
      y: row * spacing + nextRange(rng, -jitter, jitter),
      vx: 0,
      vy: 0,
      angle: -Math.PI / 2,
      health: CONFIG.swimmer.maxHealth,
    });
  }

  return { seed, tick: 0, time: 0, rng, swimmers };
}

/**
 * Advance the match by one fixed tick. Mutates `state` in place to avoid
 * per-tick allocations; callers that need the previous frame (render
 * interpolation, reconciliation) copy what they need before stepping.
 * Inputs must already be sanitised (see `sanitizeInput`).
 */
export function step(state: MatchState, inputs: InputMap, dt: number): void {
  for (const s of state.swimmers) {
    applySwim(s, inputs.get(s.id) ?? IDLE_INPUT, dt);
    integrate(s, dt);
  }
  state.tick += 1;
  state.time = state.tick * dt;
}
