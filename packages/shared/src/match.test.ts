import { describe, expect, it } from 'vitest';
import { CONFIG, SIM_DT } from './config';
import { createMatch, step } from './match';
import { IDLE_INPUT } from './types';

describe('createMatch', () => {
  it('fills the match with swimmers, bots in every non-human slot', () => {
    const state = createMatch(1, { humanIds: [0] });
    expect(state.swimmers).toHaveLength(CONFIG.match.swimmers);
    expect(state.swimmers.filter((s) => !s.isBot).map((s) => s.id)).toEqual([0]);
    expect(state.swimmers.every((s) => s.health === CONFIG.swimmer.maxHealth)).toBe(true);
  });

  it('is deterministic for a seed', () => {
    expect(createMatch(5)).toEqual(createMatch(5));
    expect(createMatch(5)).not.toEqual(createMatch(6));
  });
});

describe('step', () => {
  it('advances tick and time at the fixed rate', () => {
    const state = createMatch(1);
    for (let i = 0; i < CONFIG.sim.hz; i++) step(state, new Map(), SIM_DT);
    expect(state.tick).toBe(CONFIG.sim.hz);
    expect(state.time).toBeCloseTo(1, 10);
  });

  it('coasts an idle swimmer forward while it slows down', () => {
    const state = createMatch(1, { bots: 'idle' });
    const s = state.swimmers[0]!;
    const startY = s.y;
    s.vy = -90;
    step(state, new Map(), SIM_DT);
    expect(s.y).toBeLessThan(startY);
    expect(s.vy).toBeGreaterThan(-90);
    expect(s.vy).toBeLessThan(0);
  });

  it('gives identical results for the same seed and inputs (bots included)', () => {
    const run = () => {
      const state = createMatch(77, { humanIds: [0, 1] });
      for (let t = 0; t < 300; t++) {
        const inputs = new Map([
          [0, { ...IDLE_INPUT, seq: t, angle: Math.sin(t * 0.05) * 3, throttle: 1 }],
          [1, { ...IDLE_INPUT, seq: t, angle: -Math.PI / 2, throttle: (t % 40) / 40 }],
        ]);
        step(state, inputs, SIM_DT);
      }
      return state;
    };
    expect(run()).toEqual(run());
  });
});
