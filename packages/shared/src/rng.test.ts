import { describe, expect, it } from 'vitest';
import { createRng, deriveSeed, nextFloat, nextInt, nextRange, pick } from './rng';

describe('rng', () => {
  it('produces the same sequence for the same seed', () => {
    const a = createRng(1234);
    const b = createRng(1234);
    for (let i = 0; i < 100; i++) expect(nextFloat(a)).toBe(nextFloat(b));
  });

  it('produces different sequences for different seeds', () => {
    const a = createRng(1);
    const b = createRng(2);
    const seqA = Array.from({ length: 10 }, () => nextFloat(a));
    const seqB = Array.from({ length: 10 }, () => nextFloat(b));
    expect(seqA).not.toEqual(seqB);
  });

  it('resumes identically from a cloned state', () => {
    const a = createRng(99);
    nextFloat(a);
    const b = structuredClone(a);
    expect(nextFloat(a)).toBe(nextFloat(b));
  });

  it('keeps floats in [0, 1) and ranges in bounds', () => {
    const rng = createRng(7);
    for (let i = 0; i < 10_000; i++) {
      const f = nextFloat(rng);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);

      const r = nextRange(rng, -5, 5);
      expect(r).toBeGreaterThanOrEqual(-5);
      expect(r).toBeLessThan(5);

      const n = nextInt(rng, 1, 6);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(6);
    }
  });

  it('hits every integer in a small range', () => {
    const rng = createRng(42);
    const seen = new Set<number>();
    for (let i = 0; i < 1000; i++) seen.add(nextInt(rng, 0, 4));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it('picks from a list and rejects empty lists', () => {
    const rng = createRng(3);
    expect(['a', 'b', 'c']).toContain(pick(rng, ['a', 'b', 'c']));
    expect(() => pick(rng, [])).toThrow();
  });

  it('derives stable, distinct seeds', () => {
    expect(deriveSeed(10, 1)).toBe(deriveSeed(10, 1));
    expect(deriveSeed(10, 1)).not.toBe(deriveSeed(10, 2));
    expect(deriveSeed(10, 1)).not.toBe(deriveSeed(11, 1));
  });
});
