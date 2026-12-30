import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Enforces the spec's architecture rules for the shared simulation.
const SRC = import.meta.dirname;
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .map((f) => ({ file: f, code: stripComments(readFileSync(join(SRC, f), 'utf8')) }));

function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

describe('shared architecture rules', () => {
  it('has source files to check', () => {
    expect(sources.length).toBeGreaterThan(0);
  });

  it.each(sources)('$file does not use Math.random()', ({ code }) => {
    expect(code).not.toMatch(/Math\.random\s*\(/);
  });

  it.each(sources)('$file does not import Phaser, Colyseus or Node', ({ code }) => {
    expect(code).not.toMatch(/from\s+['"](phaser|colyseus|@colyseus\/[^'"]*|node:[^'"]*)['"]/);
  });
});
