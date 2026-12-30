import { describe, expect, it } from 'vitest';
import { angleDelta, clamp, lerp, lerpAngle, rotateTowards, wrapAngle } from './math';

const PI = Math.PI;

describe('math', () => {
  it('clamps and lerps', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
    expect(lerp(10, 20, 0.25)).toBe(12.5);
  });

  it('wraps angles to (-PI, PI]', () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(PI)).toBeCloseTo(PI);
    expect(wrapAngle(-PI)).toBeCloseTo(PI);
    expect(wrapAngle(3 * PI)).toBeCloseTo(PI);
    expect(wrapAngle(PI / 2 + 4 * PI)).toBeCloseTo(PI / 2);
    expect(wrapAngle(-PI / 2 - 2 * PI)).toBeCloseTo(-PI / 2);
  });

  it('finds the shortest turn across the +-PI seam', () => {
    expect(angleDelta(PI - 0.1, -PI + 0.1)).toBeCloseTo(0.2);
    expect(angleDelta(-PI + 0.1, PI - 0.1)).toBeCloseTo(-0.2);
    expect(angleDelta(0, PI / 2)).toBeCloseTo(PI / 2);
  });

  it('rotates toward a target by at most the step', () => {
    expect(rotateTowards(0, PI / 2, 0.1)).toBeCloseTo(0.1);
    expect(rotateTowards(0, -PI / 2, 0.1)).toBeCloseTo(-0.1);
    expect(rotateTowards(0, 0.05, 0.1)).toBeCloseTo(0.05);
    // Crossing the seam goes the short way.
    expect(rotateTowards(PI - 0.05, -PI + 0.05, 0.2)).toBeCloseTo(-PI + 0.05);
  });

  it('interpolates angles the short way', () => {
    expect(lerpAngle(PI - 0.1, -PI + 0.1, 0.5)).toBeCloseTo(PI);
    expect(lerpAngle(0, PI / 2, 0.5)).toBeCloseTo(PI / 4);
  });
});
