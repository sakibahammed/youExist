import { describe, expect, it } from 'vitest';
import { resolveDashes } from './combat';
import { CONFIG, SIM_DT } from './config';
import { createSwimmer, step } from './match';
import { createStraightTrack } from './track/query';
import { createTide } from './world';
import { createRng } from './rng';
import { IDLE_INPUT, type MatchEvent, type MatchState, type PlayerInput, type Swimmer } from './types';

const R = CONFIG.swimmer.radius;
const WALL = 320 - R;

function arena(...swimmers: Swimmer[]): MatchState {
  return {
    seed: 1, tick: 0, time: 0, rng: createRng(1), track: createStraightTrack(320), tide: createTide(),
    cells: [], swimmers, events: [], bots: 'idle',
  };
}

function at(id: number, x: number, y: number, overrides: Partial<Swimmer> = {}): Swimmer {
  return { ...createSwimmer(id, false, x, y), ...overrides };
}

const toward = (angle: number, dash = false): PlayerInput => ({ ...IDLE_INPUT, angle, throttle: 1, dash });

/** Step until an event of `type` appears (or give up); returns all events seen. */
function runUntil(state: MatchState, inputs: Map<number, PlayerInput>, type: MatchEvent['type'], maxTicks = 30): MatchEvent[] {
  const seen: MatchEvent[] = [];
  for (let t = 0; t < maxTicks; t++) {
    step(state, inputs, SIM_DT);
    seen.push(...state.events);
    // Dash is a one-shot press: only the first tick carries it.
    for (const [id, inp] of inputs) inputs.set(id, { ...inp, dash: false });
    if (seen.some((e) => e.type === type)) break;
  }
  return seen;
}

const speed = (s: Swimmer) => Math.hypot(s.vx, s.vy);

describe('dash', () => {
  it('doubles speed briefly, then returns to normal', () => {
    const s = at(0, 0, 0);
    const state = arena(s);
    const inputs = new Map([[0, toward(-Math.PI / 2, true)]]);
    runUntil(state, inputs, 'knockout', Math.round(0.4 * CONFIG.sim.hz));
    expect(speed(s)).toBeGreaterThan(CONFIG.swim.maxSpeed * 1.7);
    runUntil(state, inputs, 'knockout', Math.round(1.2 * CONFIG.sim.hz));
    expect(s.dashTime).toBe(0);
    expect(speed(s)).toBeLessThan(CONFIG.swim.maxSpeed * 1.05);
  });

  it('snaps the heading to where the player aims', () => {
    const s = at(0, 0, 0, { angle: -Math.PI / 2 });
    step(arena(s), new Map([[0, toward(0, true)]]), SIM_DT);
    expect(s.angle).toBeCloseTo(0, 6);
    expect(s.vx).toBeGreaterThan(CONFIG.swim.maxSpeed);
  });

  it('respects the cooldown', () => {
    const s = at(0, 0, 0);
    const state = arena(s);
    const events = runUntil(state, new Map([[0, toward(0, true)]]), 'knockout', 5);
    expect(events.filter((e) => e.type === 'dash')).toHaveLength(1);
    step(state, new Map([[0, toward(0, true)]]), SIM_DT); // mash again during cooldown
    expect(state.events.some((e) => e.type === 'dash')).toBe(false);
  });

  it('buffers a press made just before the cooldown ends', () => {
    const s = at(0, 0, 0, { dashCooldown: CONFIG.dash.bufferSeconds * 0.6 });
    const state = arena(s);
    const events = runUntil(state, new Map([[0, toward(0, true)]]), 'dash', 10);
    expect(events.some((e) => e.type === 'dash')).toBe(true);
  });

  it('drops a press made too early', () => {
    const s = at(0, 0, 0, { dashCooldown: CONFIG.dash.bufferSeconds * 2 });
    const state = arena(s);
    const events = runUntil(state, new Map([[0, toward(0, true)]]), 'dash', 15);
    expect(events.some((e) => e.type === 'dash')).toBe(false);
  });
});

describe('bumping', () => {
  it('a dash hit deals damage, launches the victim, and ends the dash', () => {
    const a = at(0, 0, 0, { angle: 0 });
    const b = at(1, 70, 0);
    const state = arena(a, b);
    const events = runUntil(state, new Map([[0, toward(0, true)]]), 'hit');

    expect(events).toContainEqual(expect.objectContaining({ type: 'hit', attacker: 0, victim: 1, damage: 20 }));
    expect(b.health).toBe(CONFIG.swimmer.maxHealth - CONFIG.bump.damage);
    expect(b.vx).toBeGreaterThan(CONFIG.swim.maxSpeed); // launched forward, faster than anyone can swim
    expect(b.knockTime).toBeGreaterThan(0);
    expect(a.dashTime).toBe(0);
    expect(a.health).toBe(CONFIG.swimmer.maxHealth);
  });

  it('cannot hit the same victim twice in a row (brief immunity)', () => {
    const a = at(0, 0, 0, { angle: 0 });
    const b = at(1, 70, 0);
    const state = arena(a, b);
    runUntil(state, new Map([[0, toward(0, true)]]), 'hit');
    expect(b.invulnTime).toBeGreaterThan(0);
    b.vx = 0; // hold the victim still so contact depends only on immunity
    b.vy = 0;

    // A second dasher arrives right away, aimed straight at the victim.
    const c = at(2, b.x - 30, b.y, { angle: 0, dashTime: 0.5, vx: 500 });
    state.swimmers.push(c);
    state.events.length = 0;
    resolveDashes(state, SIM_DT);
    expect(state.events.some((e) => e.type === 'hit')).toBe(false);
    expect(b.health).toBe(CONFIG.swimmer.maxHealth - CONFIG.bump.damage);

    // Once immunity wears off, the same setup does land.
    b.invulnTime = 0;
    state.events.length = 0;
    resolveDashes(state, SIM_DT);
    expect(state.events).toContainEqual(expect.objectContaining({ type: 'hit', attacker: 2, victim: 1 }));
  });

  it('plain bumps without a dash do no damage and push swimmers apart', () => {
    const a = at(0, 0, 0);
    const b = at(1, 10, 0);
    const state = arena(a, b);
    runUntil(state, new Map([[0, toward(0)]]), 'hit', 20);
    expect(a.health).toBe(CONFIG.swimmer.maxHealth);
    expect(b.health).toBe(CONFIG.swimmer.maxHealth);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(2 * R - 1e-6);
  });

  it('a dasher moving away does not hurt someone who swims into its back', () => {
    const a = at(0, 0, 0, { angle: 0, dashTime: 0.5, vx: 300 });
    const b = at(1, -26, 0, { angle: 0, vx: 600 });
    const state = arena(a, b);
    resolveDashes(state, SIM_DT);
    expect(state.events).toEqual([]);
  });

  it('head-on dashes clash: no damage, both bounce apart', () => {
    const a = at(0, -60, 0, { angle: 0 });
    const b = at(1, 60, 0, { angle: Math.PI });
    const state = arena(a, b);
    const events = runUntil(state, new Map([[0, toward(0, true)], [1, toward(Math.PI, true)]]), 'clash');

    expect(events.some((e) => e.type === 'clash')).toBe(true);
    expect(events.some((e) => e.type === 'hit')).toBe(false);
    expect(a.health).toBe(CONFIG.swimmer.maxHealth);
    expect(b.health).toBe(CONFIG.swimmer.maxHealth);
    expect(a.vx).toBeLessThan(0);
    expect(b.vx).toBeGreaterThan(0);
  });

  it('catches fast swimmers that would pass through each other in one tick', () => {
    const a = at(0, -25, 0, { angle: 0, dashTime: 0.5, vx: 1500 });
    const b = at(1, 25, 0, { angle: Math.PI, dashTime: 0.5, vx: -1500 });
    const state = arena(a, b);
    step(state, new Map([[0, toward(0)], [1, toward(Math.PI)]]), SIM_DT);
    expect(state.events.some((e) => e.type === 'clash')).toBe(true);
  });

  it('a hit into a wall adds wall-slam damage, credited to the hitter', () => {
    const a = at(0, WALL - 110, 0, { angle: 0 });
    const b = at(1, WALL - 40, 0);
    const state = arena(a, b);
    const events = runUntil(state, new Map([[0, toward(0, true)]]), 'wallSlam');

    expect(events).toContainEqual(expect.objectContaining({ type: 'wallSlam', victim: 1, by: 0, damage: 10 }));
    expect(b.health).toBe(CONFIG.swimmer.maxHealth - CONFIG.bump.damage - CONFIG.bump.wallSlamBonus);
  });

  it('only counts one wall slam per knock', () => {
    const b = at(1, WALL, 0, { knockTime: 0.3, vx: 400, lastHitBy: 0, lastHitTime: 0 });
    const state = arena(at(0, -200, 0), b);
    step(state, new Map(), SIM_DT);
    b.vx = 400; // bounce back into the wall again during the same knock
    step(state, new Map(), SIM_DT);
    const total = CONFIG.swimmer.maxHealth - b.health;
    expect(total).toBe(CONFIG.bump.wallSlamBonus);
  });

  it('knocks out at 0 health and credits the attacker', () => {
    const a = at(0, 0, 0, { angle: 0 });
    const b = at(1, 70, 0, { health: CONFIG.bump.damage });
    const state = arena(a, b);
    const events = runUntil(state, new Map([[0, toward(0, true)]]), 'knockout');

    expect(events).toContainEqual({ type: 'knockout', victim: 1, by: 0, cause: 'hit' });
    expect(b.alive).toBe(false);
    expect(b.knockedOutBy).toBe(0);
    expect(b.health).toBe(0);
  });

  it('knocked-out swimmers ignore input and are not hit again', () => {
    const b = at(1, 0, 0, { alive: false, health: 0 });
    const a = at(0, -60, 0, { angle: 0 });
    const state = arena(a, b);
    const events = runUntil(state, new Map([[0, toward(0, true)], [1, toward(Math.PI, true)]]), 'hit', 20);
    expect(events.filter((e) => e.type === 'hit' || e.type === 'dash')).toEqual([{ type: 'dash', id: 0 }]);
  });
});

describe('perfect dodge', () => {
  // A dashes right, past B; B started its own dash a moment ago.
  // Their closest approach is ~32px: inside a near miss, outside contact.
  const setup = (bDashAge: number) => {
    const a = at(0, -30, 30, { angle: 0, dashTime: 0.4, vx: 600 });
    const b = at(1, 0, 0, { dashTime: CONFIG.dash.durationSeconds - bDashAge, dashCooldown: 2.5 });
    return { a, b, state: arena(a, b) };
  };

  it('refills the dash when a dasher just misses you right after you dashed', () => {
    const { b, state } = setup(0.05);
    resolveDashes(state, SIM_DT);
    expect(state.events).toEqual([{ type: 'dodge', id: 1, from: 0 }]);
    expect(b.dashCooldown).toBe(0);
  });

  it('does not count if you dashed too early', () => {
    const { b, state } = setup(CONFIG.dash.durationSeconds * 0.8);
    resolveDashes(state, SIM_DT);
    expect(state.events).toEqual([]);
    expect(b.dashCooldown).toBe(2.5);
  });

  it('is awarded once per dash', () => {
    const { state } = setup(0.05);
    resolveDashes(state, SIM_DT);
    resolveDashes(state, SIM_DT);
    expect(state.events.filter((e) => e.type === 'dodge')).toHaveLength(1);
  });
});
