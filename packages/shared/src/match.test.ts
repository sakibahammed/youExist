import { describe, expect, it } from 'vitest';
import { CONFIG, SIM_DT } from './config';
import { createMatch, step } from './match';

describe('createMatch', () => {
  it('fills the match with swimmers, bots in every non-human slot', () => {
    const state = createMatch(1, [0]);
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

  it('moves swimmers by their velocity', () => {
    const state = createMatch(1);
    const s = state.swimmers[0]!;
    const startY = s.y;
    s.vy = -90;
    step(state, new Map(), SIM_DT);
    expect(s.y).toBeCloseTo(startY - 3, 10);
  });
});
