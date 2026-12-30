import { describe, expect, it } from 'vitest';
import { CONFIG, SIM_DT } from './config';
import { angleDelta } from './math';
import { createSwimmer } from './match';
import { applySwim, integrate } from './movement';
import { createStraightTrack } from './track/query';
import { IDLE_INPUT, type MatchState, type PlayerInput, type Swimmer } from './types';
import { collideWorld } from './world';

function swimmer(overrides: Partial<Swimmer> = {}): Swimmer {
  return { ...createSwimmer(0, false, 0, 0), ...overrides };
}

function input(angle: number, throttle = 1): PlayerInput {
  return { ...IDLE_INPUT, angle, throttle };
}

const speed = (s: Swimmer) => Math.hypot(s.vx, s.vy);

function run(s: Swimmer, inp: PlayerInput, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    applySwim(s, inp, SIM_DT);
    integrate(s, SIM_DT);
  }
}

describe('swimming', () => {
  it('accelerates toward max speed without exceeding it', () => {
    const s = swimmer();
    let last = 0;
    for (let i = 0; i < 90; i++) {
      run(s, input(-Math.PI / 2), 1);
      expect(speed(s)).toBeGreaterThanOrEqual(last);
      expect(speed(s)).toBeLessThanOrEqual(CONFIG.swim.maxSpeed + 1e-9);
      last = speed(s);
    }
    expect(speed(s)).toBeGreaterThan(CONFIG.swim.maxSpeed * 0.98);
    expect(s.y).toBeLessThan(0); // swam up the track
  });

  it('reaches most of top speed within half a second (feels responsive)', () => {
    const s = swimmer();
    run(s, input(-Math.PI / 2), Math.round(0.5 * CONFIG.sim.hz));
    expect(speed(s)).toBeGreaterThan(CONFIG.swim.maxSpeed * 0.85);
  });

  it('scales top speed with throttle', () => {
    const s = swimmer();
    run(s, input(-Math.PI / 2, 0.5), 120);
    expect(speed(s)).toBeCloseTo(CONFIG.swim.maxSpeed * 0.5, 0);
  });

  it('limits how fast the heading can turn', () => {
    const s = swimmer({ angle: -Math.PI / 2 });
    applySwim(s, input(Math.PI / 2), SIM_DT); // ask for a full U-turn
    const turned = Math.abs(angleDelta(-Math.PI / 2, s.angle));
    expect(turned).toBeCloseTo(CONFIG.swim.turnRate * SIM_DT, 6);
  });

  it('completes a U-turn in well under a second', () => {
    const s = swimmer({ angle: -Math.PI / 2 });
    run(s, input(Math.PI / 2), Math.round(0.6 * CONFIG.sim.hz));
    expect(Math.abs(angleDelta(s.angle, Math.PI / 2))).toBeLessThan(1e-9);
  });

  it('coasts to a stop and keeps its heading with no throttle', () => {
    const s = swimmer({ vy: -CONFIG.swim.maxSpeed, angle: -Math.PI / 2 });
    let last = speed(s);
    for (let i = 0; i < 60; i++) {
      run(s, input(0, 0), 1);
      expect(speed(s)).toBeLessThan(last);
      last = speed(s);
    }
    expect(speed(s)).toBeLessThan(5);
    expect(s.angle).toBeCloseTo(-Math.PI / 2);
  });

  it('ignores tiny throttle (drift from a resting thumb)', () => {
    const s = swimmer({ angle: -Math.PI / 2 });
    run(s, input(0, CONFIG.swim.minThrottle / 2), 10);
    expect(speed(s)).toBe(0);
    expect(s.angle).toBe(-Math.PI / 2);
  });

  it('keeps swimmers inside the walls and bounces them softly', () => {
    const limit = 320 - CONFIG.swimmer.radius;
    const state = { track: createStraightTrack(320), events: [], time: 0, egg: { x: 0, y: -1e6, r: 0, pulseTimer: 6 } } as unknown as MatchState;
    const s = swimmer({ x: limit - 1 });
    for (let i = 0; i < 60; i++) {
      applySwim(s, input(0), SIM_DT);
      integrate(s, SIM_DT);
      collideWorld(state, s);
    }
    expect(s.x).toBeLessThanOrEqual(limit);

    const t = swimmer({ x: -limit + 1, vx: -200 });
    integrate(t, SIM_DT);
    collideWorld(state, t);
    expect(t.x).toBe(-limit);
    expect(t.vx).toBeCloseTo(200 * CONFIG.track.wallBounce);
  });
});
