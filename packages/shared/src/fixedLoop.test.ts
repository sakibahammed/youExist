import { describe, expect, it } from 'vitest';
import { advanceFrame, createFixedLoop } from './fixedLoop';

const DT = 1 / 30;

describe('fixed loop', () => {
  it('runs about one step every other frame at 60 fps', () => {
    const loop = createFixedLoop(DT, 5);
    let steps = 0;
    for (let i = 0; i < 60; i++) steps += advanceFrame(loop, 1 / 60).steps;
    expect(steps).toBeGreaterThanOrEqual(29);
    expect(steps).toBeLessThanOrEqual(30);
  });

  it('runs several steps on a slow frame and reports the leftover as alpha', () => {
    const loop = createFixedLoop(DT, 5);
    const { steps, alpha } = advanceFrame(loop, DT * 2.5);
    expect(steps).toBe(2);
    expect(alpha).toBeCloseTo(0.5, 6);
  });

  it('caps steps after a long stall and drops the backlog', () => {
    const loop = createFixedLoop(DT, 5);
    expect(advanceFrame(loop, 10).steps).toBe(5);
    expect(loop.accumulator).toBe(0);
    expect(advanceFrame(loop, 0).steps).toBe(0);
  });

  it('ignores negative frame times', () => {
    const loop = createFixedLoop(DT, 5);
    expect(advanceFrame(loop, -1)).toEqual({ steps: 0, alpha: 0 });
  });
});
