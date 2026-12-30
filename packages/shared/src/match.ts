import { checkWallSlam, resolveDashes, separate } from './combat';
import { CONFIG } from './config';
import { applySwim, integrate, tickTimers, tryDash } from './movement';
import { createRng, nextRange } from './rng';
import { sparringBotInput } from './sparringBots';
import { IDLE_INPUT, type InputMap, type MatchState, type PlayerInput, type Swimmer } from './types';

/** Start-line layout until the real track arrives in milestone 1.4. */
const START = {
  columns: 6,
  spacing: 48,
  jitter: 8,
} as const;

export interface MatchOptions {
  /** Swimmer ids controlled by people; everyone else is a bot. */
  humanIds?: readonly number[];
  /** 'idle' bots never act (handy for tests). */
  bots?: 'sparring' | 'idle';
}

export function createSwimmer(id: number, isBot: boolean, x: number, y: number): Swimmer {
  return {
    id,
    isBot,
    x,
    y,
    vx: 0,
    vy: 0,
    angle: -Math.PI / 2,
    health: CONFIG.swimmer.maxHealth,
    alive: true,
    dashTime: 0,
    dashCooldown: 0,
    dashBuffer: 0,
    dodgeAwarded: false,
    knockTime: 0,
    invulnTime: 0,
    wallSlammed: false,
    lastHitBy: -1,
    lastHitTime: -Infinity,
    knockedOutBy: -1,
  };
}

export function createMatch(seed: number, options: MatchOptions = {}): MatchState {
  const humanIds = options.humanIds ?? [0];
  const rng = createRng(seed);
  const swimmers: Swimmer[] = [];
  const { columns, spacing, jitter } = START;
  const rowWidth = (columns - 1) * spacing;

  for (let id = 0; id < CONFIG.match.swimmers; id++) {
    const col = id % columns;
    const row = Math.floor(id / columns);
    swimmers.push(
      createSwimmer(
        id,
        !humanIds.includes(id),
        col * spacing - rowWidth / 2 + nextRange(rng, -jitter, jitter),
        row * spacing + nextRange(rng, -jitter, jitter),
      ),
    );
  }

  return { seed, tick: 0, time: 0, rng, swimmers, events: [], bots: options.bots ?? 'sparring' };
}

/**
 * Advance the match by one fixed tick. Mutates `state` in place to avoid
 * per-tick allocations; callers that need the previous frame (render
 * interpolation, reconciliation) copy what they need before stepping.
 * Inputs must already be sanitised (see `sanitizeInput`).
 */
export function step(state: MatchState, inputs: InputMap, dt: number): void {
  state.events.length = 0;

  for (const s of state.swimmers) {
    tickTimers(s, dt);
    const input = s.alive ? inputFor(state, s, inputs, dt) : IDLE_INPUT;
    if (tryDash(s, input)) state.events.push({ type: 'dash', id: s.id });
    applySwim(s, input, dt);
  }

  // Contacts are checked along this tick's paths, before anyone moves.
  resolveDashes(state, dt);

  for (const s of state.swimmers) {
    const impact = integrate(s, dt);
    if (impact > 0) checkWallSlam(state, s, impact);
  }
  separate(state);

  state.tick += 1;
  state.time = state.tick * dt;
}

function inputFor(state: MatchState, s: Swimmer, inputs: InputMap, dt: number): PlayerInput {
  if (!s.isBot) return inputs.get(s.id) ?? IDLE_INPUT;
  return state.bots === 'sparring' ? sparringBotInput(state, s, dt) : IDLE_INPUT;
}
