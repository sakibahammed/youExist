import Phaser from 'phaser';
import { CONFIG, sectionAt, type Track } from '@youexist/shared';

/** Colour mood per stage: 0-3 are the four stages, 4 is the egg arena. */
export interface Mood {
  /** Water colour behind everything. */
  bg: number;
  /** Colour outside the walls. */
  rock: number;
  /** Glowing wall edge. */
  edge: number;
  /** Drifting motes. */
  motes: number;
  /** Colour of the living tissue walls (multiplies the greyscale photo). */
  tissue: number;
}

export const MOODS: readonly Mood[] = [
  { bg: 0x3a1418, rock: 0x1a0507, edge: 0xff9fb0, motes: 0xffb8c4, tissue: 0xf0a0a8 }, // Acid Bay: moist pink
  { bg: 0x3a1a14, rock: 0x1a0a06, edge: 0xffc0a0, motes: 0xffc8a8, tissue: 0xf0b09a }, // The Gate: warm blush
  { bg: 0x38141f, rock: 0x180509, edge: 0xff8ab8, motes: 0xffa0c8, tissue: 0xee98b8 }, // Great Chamber: rose
  { bg: 0x35121a, rock: 0x160408, edge: 0xff8a9a, motes: 0xff9aa8, tissue: 0xe08898 }, // The Tunnel: deeper crimson
  { bg: 0x3a2012, rock: 0x1a0d05, edge: 0xffd36b, motes: 0xffd36b, tissue: 0xf0c0a0 }, // Egg arena: warm gold
];

const scratch = { r: 0, g: 0, b: 0 };

function mix(a: number, b: number, t: number): number {
  const ca = Phaser.Display.Color.IntegerToColor(a);
  const cb = Phaser.Display.Color.IntegerToColor(b);
  const out = Phaser.Display.Color.Interpolate.ColorWithColor(ca, cb, 100, Math.round(t * 100));
  scratch.r = out.r;
  scratch.g = out.g;
  scratch.b = out.b;
  return Phaser.Display.Color.GetColor(out.r, out.g, out.b);
}

/** The mood at a world y, blending into the next stage across the wall transition. */
export function moodAt(track: Track, y: number, out: Mood = { ...MOODS[0]! }): Mood {
  const section = sectionAt(track, y);
  const here = MOODS[section.stage]!;
  const next = MOODS[Math.min(MOODS.length - 1, section.stage + 1)]!;
  const blend = CONFIG.track.transition * 1.5;
  // Distance up to the section's top; start blending toward the next mood just before it.
  const t = Math.min(1, Math.max(0, (blend - (y - section.top)) / blend));
  out.bg = mix(here.bg, next.bg, t);
  out.rock = mix(here.rock, next.rock, t);
  out.edge = mix(here.edge, next.edge, t);
  out.motes = mix(here.motes, next.motes, t);
  out.tissue = mix(here.tissue, next.tissue, t);
  return out;
}
