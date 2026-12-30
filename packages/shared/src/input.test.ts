import { describe, expect, it } from 'vitest';
import { sanitizeInput } from './input';

describe('sanitizeInput', () => {
  it('passes valid input through', () => {
    const input = { seq: 4, angle: 1.2, throttle: 0.5, dash: true, useItem: false, emote: 3 };
    expect(sanitizeInput(input)).toEqual(input);
  });

  it('fills defaults for missing input', () => {
    expect(sanitizeInput(undefined)).toEqual({
      seq: 0, angle: 0, throttle: 0, dash: false, useItem: false, emote: -1,
    });
  });

  it('clamps throttle and stops on a broken angle', () => {
    expect(sanitizeInput({ angle: 0, throttle: 7 }).throttle).toBe(1);
    expect(sanitizeInput({ angle: 0, throttle: -2 }).throttle).toBe(0);
    expect(sanitizeInput({ angle: Number.NaN, throttle: 1 })).toMatchObject({ angle: 0, throttle: 0 });
    expect(sanitizeInput({ angle: Infinity, throttle: 1 }).throttle).toBe(0);
  });

  it('rejects junk types and out-of-range values', () => {
    const junk = { seq: -3, angle: '1' as unknown as number, dash: 'yes' as unknown as boolean, emote: 99 };
    expect(sanitizeInput(junk)).toEqual({
      seq: 0, angle: 0, throttle: 0, dash: false, useItem: false, emote: -1,
    });
  });
});
