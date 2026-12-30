import { describe, expect, it } from 'vitest';
import { createCells } from './cells';
import { CONFIG, SIM_DT } from './config';
import { checkTimeLimit, createEgg, finish, nearEgg, placings, resolveEgg, updateEgg } from './egg';
import { resolveDashes } from './combat';
import { createMatch, step } from './match';
import { createReplayLog, quantizeInput, recordInput, replayMatch } from './replay';
import { sanitizeInput } from './input';
import { swimmerAt, testArena } from './testing';
import { createStraightTrack } from './track/query';
import type { Track } from './track/types';
import { IDLE_INPUT, type MatchState, type PlayerInput, type Swimmer } from './types';

/** A straight track whose arena starts at y = -600, egg at (0, -1000). */
const arenaTrack = (): Track => ({
  ...createStraightTrack(500, 3000),
  arena: { x: 0, y: -1000, r: 450 },
  tideStopY: -600,
});
const room = (...s: Swimmer[]): MatchState => testArena(arenaTrack(), ...s);
const EGG_Y = -1000;
const swim = (angle: number, dash = false): PlayerInput => ({ ...IDLE_INPUT, angle, throttle: 1, dash });
const run = (state: MatchState, ticks: number, inputs = new Map<number, PlayerInput>()) => {
  for (let i = 0; i < ticks; i++) step(state, inputs, SIM_DT);
};
/** Run and return every event seen along the way (a state only keeps its last tick's). */
const collect = (state: MatchState, ticks: number, inputs = new Map<number, PlayerInput>()) => {
  const seen: MatchState['events'] = [];
  for (let i = 0; i < ticks; i++) {
    step(state, inputs, SIM_DT);
    seen.push(...state.events);
  }
  return seen;
};
/** A swimmer mid-dash straight at the egg from below. */
const dasher = (id: number, dx = 0, dist = 160, extra: Partial<Swimmer> = {}) =>
  swimmerAt(id, dx, EGG_Y + dist, { angle: -Math.PI / 2, dashTime: 0.4, vy: -520, ...extra });

describe('the egg', () => {
  it('sits in the middle of the arena and is solid', () => {
    const state = room(swimmerAt(0, 0, EGG_Y + 120, { angle: -Math.PI / 2 }));
    expect(state.egg).toMatchObject({ x: 0, y: EGG_Y, r: CONFIG.egg.radius });
    run(state, 90, new Map([[0, swim(-Math.PI / 2)]]));
    expect(Math.hypot(state.swimmers[0]!.x, state.swimmers[0]!.y - EGG_Y)).toBeGreaterThanOrEqual(CONFIG.egg.radius + CONFIG.swimmer.radius - 1);
  });

  it('a dash-hit adds one to your progress, ends the dash and bounces you off', () => {
    const s = dasher(0);
    const state = room(s);
    const events = collect(state, 10);
    expect(s.eggHits).toBe(1);
    expect(s.dashTime).toBe(0);
    expect(s.vy).toBeGreaterThan(0); // bounced back down
    expect(events.some((e) => e.type === 'eggHit' && e.id === 0 && e.hits === 1)).toBe(true);
    expect(state.phase).toBe('racing');
  });

  it('plain bumping, or dashing away or past, does nothing', () => {
    const walker = swimmerAt(0, 0, EGG_Y + 70, { angle: -Math.PI / 2, vy: -200 });
    const away = swimmerAt(1, 200, EGG_Y + 100, { angle: Math.PI / 2, dashTime: 0.4, vy: 500 });
    const past = swimmerAt(2, -200, EGG_Y + 100, { angle: -Math.PI / 2, dashTime: 0.4, vy: -500 });
    const state = room(walker, away, past);
    run(state, 8);
    expect(state.swimmers.map((s) => s.eggHits)).toEqual([0, 0, 0]);
  });

  it('the fifth hit wins and ends the match, with a ripple that pushes everyone away', () => {
    const winner = dasher(0, 0, 160, { eggHits: CONFIG.egg.hitsToWin - 1 });
    const bystander = swimmerAt(1, 150, EGG_Y + 100);
    const state = room(winner, bystander);
    const events = collect(state, 10);
    expect(state.phase).toBe('finished');
    expect(state.winner).toBe(0);
    expect(state.endReason).toBe('egg');
    expect(events.some((e) => e.type === 'win' && e.id === 0 && e.reason === 'egg')).toBe(true);
    run(state, 8);
    expect(Math.hypot(bystander.x, bystander.y - EGG_Y)).toBeGreaterThan(300);
    expect(bystander.health).toBe(CONFIG.swimmer.maxHealth); // the ripple never hurts
  });

  it('after the finish nothing counts: no damage, no more hits, no events', () => {
    const state = room(dasher(0, 0, 160, { eggHits: 4 }), swimmerAt(1, 300, EGG_Y + 300, { health: 5 }));
    run(state, 10);
    expect(state.phase).toBe('finished');
    const before = state.swimmers.map((s) => [s.health, s.eggHits]);
    state.swimmers[1]!.dashTime = 0.5;
    state.swimmers[0]!.dashTime = 0.5;
    run(state, 60, new Map([[0, swim(-Math.PI / 2, true)]]));
    expect(state.swimmers.map((s) => [s.health, s.eggHits])).toEqual(before);
    expect(state.events).toEqual([]);
    expect(state.winner).toBe(0);
  });

  it('being bumped while at the egg costs a hit; far away it does not; a shield saves it', () => {
    const attacker = (y: number) => swimmerAt(0, 0, y + 30, { angle: -Math.PI / 2, dashTime: 0.4, vy: -520 });
    const near = room(attacker(EGG_Y + 120), swimmerAt(1, 0, EGG_Y + 120, { eggHits: 3 }));
    resolveDashes(near, SIM_DT);
    expect(near.swimmers[1]!.eggHits).toBe(2);
    expect(near.events.some((e) => e.type === 'eggLoss' && e.id === 1 && e.hits === 2)).toBe(true);

    const far = room(attacker(EGG_Y + 400), swimmerAt(1, 0, EGG_Y + 400, { eggHits: 3 }));
    resolveDashes(far, SIM_DT);
    expect(far.swimmers[1]!.eggHits).toBe(3);

    const shielded = room(attacker(EGG_Y + 120), swimmerAt(1, 0, EGG_Y + 120, { eggHits: 3, shield: true }));
    resolveDashes(shielded, SIM_DT);
    expect(shielded.swimmers[1]!.eggHits).toBe(3);

    const none = room(attacker(EGG_Y + 120), swimmerAt(1, 0, EGG_Y + 120, { eggHits: 0 }));
    resolveDashes(none, SIM_DT);
    expect(none.swimmers[1]!.eggHits).toBe(0);
  });

  it('defines "near the egg" by distance from its edge', () => {
    const state = room(swimmerAt(0, 0, EGG_Y + 100), swimmerAt(1, 0, EGG_Y + 300));
    expect(nearEgg(state, state.swimmers[0]!)).toBe(true);
    expect(nearEgg(state, state.swimmers[1]!)).toBe(false);
  });

  it('pulses every few seconds, shoving nearby swimmers outward but not far ones', () => {
    const near = swimmerAt(0, 0, EGG_Y + 120);
    const far = swimmerAt(1, 0, EGG_Y + 450);
    const state = room(near, far);
    state.egg.pulseTimer = 1;
    run(state, 29);
    expect(near.knockTime).toBe(0);
    run(state, 2);
    expect(state.events.some((e) => e.type === 'eggPulse')).toBe(true);
    expect(near.vy).toBeGreaterThan(200); // pushed away (down)
    expect(far.vy).toBe(0);
    expect(state.egg.pulseTimer).toBeGreaterThan(CONFIG.egg.pulseSeconds - 0.2);
  });

  it('a pulse pops a shield instead of shoving', () => {
    const guarded = swimmerAt(0, 0, EGG_Y + 120, { shield: true, shieldBudget: 3 });
    const state = room(guarded);
    state.egg.pulseTimer = 0.01;
    updateEgg(state, SIM_DT);
    expect(guarded.shield).toBe(false);
    expect(guarded.vy).toBe(0);
  });

  it('recharges dashes in 1.5 s inside the arena, 3 s outside', () => {
    const inside = swimmerAt(0, 0, EGG_Y + 300);
    const outside = swimmerAt(1, 0, 0);
    const state = room(inside, outside);
    run(state, 1, new Map([[0, swim(0, true)], [1, swim(0, true)]]));
    expect(inside.dashCooldown).toBeCloseTo(CONFIG.egg.arenaDashCooldown, 1);
    expect(outside.dashCooldown).toBeCloseTo(CONFIG.dash.cooldownSeconds, 1);
  });

  it('can be won in a few seconds of dash-hitting', () => {
    const s = swimmerAt(0, 0, EGG_Y + 200, { angle: -Math.PI / 2 });
    const state = room(s);
    let t = 0;
    while (state.phase === 'racing' && t < 30 * 40) {
      const dist = Math.hypot(s.x - state.egg.x, s.y - state.egg.y);
      const aim = Math.atan2(state.egg.y - s.y, state.egg.x - s.x);
      step(state, new Map([[0, { ...swim(aim), dash: dist < 200 && s.dashCooldown <= 0 }]]), SIM_DT);
      t++;
    }
    expect(state.winner).toBe(0);
    expect(state.time).toBeLessThan(20);
  });
});

describe('ending the match', () => {
  it('the time limit gives the win to the most egg progress, then the furthest ahead', () => {
    const a = swimmerAt(0, 0, -500, { eggHits: 2 });
    const b = swimmerAt(1, 0, -900, { eggHits: 1 });
    const c = swimmerAt(2, 100, -700, { eggHits: 2 });
    const state = room(a, b, c);
    state.tick = 30 * CONFIG.match.hardCapSeconds - 2;
    state.time = state.tick * SIM_DT;
    run(state, 3);
    expect(state.phase).toBe('finished');
    expect(state.endReason).toBe('time');
    expect(state.winner).toBe(2); // ties on hits (2) with swimmer 0, but further ahead
  });

  it('with nobody left alive the best survivor by order wins', () => {
    const a = swimmerAt(0, 0, 0, { alive: false, diedAt: 5 });
    const b = swimmerAt(1, 0, 0, { alive: false, diedAt: 9 });
    const state = room(a, b);
    checkTimeLimit(state);
    expect(state.phase).toBe('finished');
    expect(state.winner).toBe(1); // lasted longest
  });

  it('orders placings: winner, then egg progress and distance, then who lasted longest', () => {
    const winner = swimmerAt(0, 0, -300);
    const progress = swimmerAt(1, 0, -100, { eggHits: 3 });
    const ahead = swimmerAt(2, 0, -800);
    const behind = swimmerAt(3, 0, -200);
    const early = swimmerAt(4, 0, 0, { alive: false, diedAt: 20 });
    const late = swimmerAt(5, 0, 0, { alive: false, diedAt: 60 });
    const state = room(winner, progress, ahead, behind, early, late);
    finish(state, 0, 'egg');
    expect(placings(state)).toEqual([0, 1, 2, 3, 5, 4]);
  });

  it('finishing twice keeps the first result', () => {
    const state = room(swimmerAt(0, 0, 0), swimmerAt(1, 0, 0));
    finish(state, 0, 'egg');
    finish(state, 1, 'time');
    expect(state.winner).toBe(0);
    expect(state.endReason).toBe('egg');
  });

  it('knocked-out swimmers record when they died', () => {
    const s = swimmerAt(0, 0, 0, { health: 1 });
    const track: Track = { ...arenaTrack(), zones: [{ kind: 'acid', x: 0, y: 0, r: 80 }] };
    const state = testArena(track, s);
    run(state, 40);
    expect(s.alive).toBe(false);
    expect(s.diedAt).toBeGreaterThan(0);
  });
});

describe('Second Wind', () => {
  const early = (overrides: Partial<Swimmer> = {}) => {
    const track: Track = { ...arenaTrack(), zones: [{ kind: 'acid', x: 0, y: 0, r: 80 }] };
    const s = swimmerAt(0, 0, 0, { health: 1, ...overrides });
    const state = testArena(track, s);
    state.secondWind = true;
    return { s, state };
  };

  it('respawns an early-stage player at the tide edge with half health, once', () => {
    const { s, state } = early();
    state.tide.y = 300;
    run(state, 40);
    expect(s.alive).toBe(true);
    expect(s.secondWindUsed).toBe(true);
    expect(s.health).toBeGreaterThan(CONFIG.secondWind.health - 20);
    expect(s.y).toBeLessThanOrEqual(300);
    expect(state.events.concat().length >= 0).toBe(true);
    // Go back into the acid: the second knockout sticks.
    s.x = 0; s.y = 0; s.health = 1; s.invulnTime = 0;
    run(state, 60);
    expect(s.alive).toBe(false);
  });

  it('emits an event, gives brief invulnerability and ignores bots, late stages, and when disabled', () => {
    const { s, state } = early();
    let seen = false;
    for (let i = 0; i < 40 && !seen; i++) {
      step(state, new Map(), SIM_DT);
      seen = state.events.some((e) => e.type === 'secondWind' && e.id === 0);
    }
    expect(seen).toBe(true);
    expect(s.invulnTime).toBeGreaterThan(0);

    const bot = early({ isBot: true });
    run(bot.state, 40);
    expect(bot.s.alive).toBe(false);

    const off = early();
    off.state.secondWind = false;
    run(off.state, 40);
    expect(off.s.alive).toBe(false);

    // Late stage: far up the track (stage > 1).
    const real = createMatch(3, { bots: 'idle', secondWind: true });
    const p = real.swimmers[0]!;
    p.y = real.track.sections[2]!.bottom - 200;
    p.x = 0;
    real.tide.y = 1e6;
    p.health = 1;
    real.track.zones.push({ kind: 'acid', x: 0, y: p.y, r: 120 });
    run(real, 40);
    expect(p.alive).toBe(false);
  });

  it('frees a player who was being eaten when it happened', () => {
    const track: Track = { ...arenaTrack(), cellSpawns: [{ x: 0, y: 0 }] };
    const s = swimmerAt(0, 10, 0, { health: 20 });
    const state = testArena(track, s);
    state.secondWind = true;
    state.cells = createCells(track);
    state.tide.y = 400;
    run(state, 3);
    expect(s.heldBy).toBe(-1);
    expect(s.alive).toBe(true);
    expect(state.cells[0]!.holding).toBe(-1);
  });
});

describe('a full match with bots', () => {
  it('is won at the egg before the time limit, by someone with five hits', () => {
    for (const seed of [2, 5]) {
      const state = createMatch(seed, { humanIds: [], skill: 0.7 });
      let t = 0;
      while (state.phase === 'racing' && t < 30 * 190) {
        step(state, new Map(), SIM_DT);
        t++;
      }
      expect(state.phase, `seed ${seed}`).toBe('finished');
      expect(state.endReason).toBe('egg');
      expect(state.swimmers[state.winner]!.eggHits).toBeGreaterThanOrEqual(CONFIG.egg.hitsToWin);
      expect(state.finishedAt).toBeLessThan(CONFIG.match.hardCapSeconds);
      console.log(`seed ${seed}: egg broken at ${state.finishedAt.toFixed(0)}s by swimmer ${state.winner}`);
    }
  }, 120_000);
});

describe('replays', () => {
  const play = (seed: number, ticks: number) => {
    const log = createReplayLog(seed, 0.5);
    const state = createMatch(seed, { humanIds: [0], skill: 0.5 });
    const inputs = new Map<number, PlayerInput>();
    for (let t = 0; t < ticks; t++) {
      const raw = sanitizeInput({
        angle: -Math.PI / 2 + Math.sin(t * 0.07) * 0.9,
        throttle: 0.4 + 0.6 * Math.abs(Math.sin(t * 0.03)),
        dash: t % 75 === 10,
        useItem: t % 130 === 20,
      });
      const input = quantizeInput(raw);
      recordInput(log, t, input);
      inputs.set(0, input);
      step(state, inputs, SIM_DT);
    }
    return { log, state };
  };

  it('reproduces a match exactly from its seed and inputs, even after a JSON round trip', () => {
    const { log, state } = play(31, 30 * 25);
    const copy = JSON.parse(JSON.stringify(log));
    expect(replayMatch(copy)).toEqual(state);
  }, 60_000);

  it('can stop part-way, and stores only input changes', () => {
    const { log } = play(8, 30 * 10);
    const at = replayMatch(log, 100);
    expect(at.tick).toBe(100);
    expect(log.ticks).toBe(300);

    // Holding one input for a long time is a single entry.
    const steady = createReplayLog(1, 0.5);
    const hold = quantizeInput({ ...IDLE_INPUT, angle: -1.5, throttle: 1 });
    for (let t = 0; t < 300; t++) recordInput(steady, t, hold);
    expect(steady.entries).toHaveLength(1);
    expect(steady.ticks).toBe(300);
  }, 60_000);

  it('quantizing is stable', () => {
    const q = quantizeInput({ ...IDLE_INPUT, angle: 1.234567891, throttle: 0.123456 });
    expect(quantizeInput(q)).toEqual(q);
    expect(q.angle).toBe(1.2346);
    expect(q.throttle).toBe(0.123);
  });
});
