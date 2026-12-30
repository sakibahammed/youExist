import { createCells, updateCells } from './cells';
import { checkTimeLimit, createEgg, inArena, resolveEgg, updateEgg } from './egg';
import { resolveDashes, separate } from './combat';
import { createPickups, updateBlobs, updateDecoys, updateLeader, updatePickups, useItem } from './items';
import { CONFIG } from './config';
import { CALM_WATER, applySwim, integrate, tickTimers, tryDash } from './movement';
import { createRng, nextRange } from './rng';
import { botInput } from './bots/ai';
import { createBrains } from './bots/brains';
import { updateSlipstream } from './slipstream';
import { generateTrack } from './track/generate';
import type { Track } from './track/types';
import { IDLE_INPUT, type InputMap, type MatchState, type PlayerInput, type Swimmer } from './types';
import { applyEnvDamage, collideWorld, createEnvSample, createTide, sampleEnv, updateTide } from './world';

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
  bots?: 'ai' | 'idle';
  /** Bot skill 0..1 (gentle for new players). */
  skill?: number;
  /** Players get one free respawn early on. Default on. */
  secondWind?: boolean;
  /** Use this track instead of generating one from the seed (tests). */
  track?: Track;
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
    heldBy: -1,
    item: null,
    shield: false,
    shieldBudget: 0,
    rushTime: 0,
    slowTime: 0,
    coins: 0,
    draft: 0,
    draftOf: -1,
    draftSeconds: 0,
    eggHits: 0,
    secondWindUsed: false,
    diedAt: -1,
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

  const track = options.track ?? generateTrack(seed);
  return {
    seed,
    tick: 0,
    time: 0,
    rng,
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
    secondWind: options.secondWind ?? true,
    swimmers,
    events: [],
    brains: createBrains(seed, swimmers, options.skill ?? CONFIG.bots.defaultSkill),
    bots: options.bots ?? 'ai',
  };
}

/** Reused every tick to avoid allocating. */
const env = createEnvSample();

/**
 * Advance the match by one fixed tick. Mutates `state` in place to avoid
 * per-tick allocations; callers that need the previous frame (render
 * interpolation, reconciliation) copy what they need before stepping.
 * Inputs must already be sanitised (see `sanitizeInput`).
 */
export function step(state: MatchState, inputs: InputMap, dt: number): void {
  state.events.length = 0;
  if (state.phase === 'finished') {
    settle(state, dt);
    return;
  }
  updateSlipstream(state, dt);

  for (const s of state.swimmers) {
    tickTimers(s, dt);
    if (s.heldBy >= 0) continue; // inside a white blood cell: the cell moves it
    if (!s.alive) {
      applySwim(s, IDLE_INPUT, dt, CALM_WATER); // knocked out: drift to a stop
      continue;
    }
    const input = inputFor(state, s, inputs, dt);
    sampleEnv(state, s, env);
    if (s.draft > 0) env.speed *= 1 + CONFIG.slipstream.boost * s.draft;
    if (s.rushTime > 0) env.speed *= CONFIG.items.sugar.boost;
    if (s.slowTime > 0) env.speed *= CONFIG.items.blob.slow;
    if (tryDash(s, input, inArena(state, s))) state.events.push({ type: 'dash', id: s.id });
    if (input.useItem) useItem(state, s);
    applySwim(s, input, dt, env);
    applyEnvDamage(state, s, env, dt);
  }

  // Contacts are checked along this tick's paths, before anyone moves.
  resolveDashes(state, dt);
  resolveEgg(state, dt);

  for (const s of state.swimmers) {
    if (s.heldBy >= 0) continue;
    integrate(s, dt);
    collideWorld(state, s);
  }
  separate(state);
  updateCells(state, dt);
  updatePickups(state, dt);
  updateBlobs(state, dt);
  updateDecoys(state, dt);
  updateLeader(state);
  updateTide(state.tide, state.track, state.time, dt);
  updateEgg(state, dt);

  state.tick += 1;
  state.time = state.tick * dt;
  checkTimeLimit(state);
}

/** After the match ends: everything just drifts (so the finish ripple plays out), nothing counts. */
function settle(state: MatchState, dt: number): void {
  for (const s of state.swimmers) {
    tickTimers(s, dt);
    if (s.heldBy >= 0) {
      s.heldBy = -1;
    }
    applySwim(s, IDLE_INPUT, dt, CALM_WATER);
    integrate(s, dt);
    collideWorld(state, s);
  }
  separate(state);
  state.tick += 1;
  state.time = state.tick * dt;
}

function inputFor(state: MatchState, s: Swimmer, inputs: InputMap, dt: number): PlayerInput {
  if (!s.isBot) return inputs.get(s.id) ?? IDLE_INPUT;
  return state.bots === 'ai' ? botInput(state, s, dt) : IDLE_INPUT;
}
