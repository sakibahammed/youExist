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
  { bg: 0x2e1614, rock: 0x0d0505, edge: 0xff9a8a, motes: 0xffb09a, tissue: 0xd86a5a }, // Acid Bay: raw pink-red flesh
  { bg: 0x2e1a0c, rock: 0x0b0603, edge: 0xffc457, motes: 0xe8aa50, tissue: 0xe89a50 }, // The Gate: amber / honey
  { bg: 0x2e1224, rock: 0x0b0308, edge: 0xff8ab8, motes: 0xe070a0, tissue: 0xe0607f }, // Great Chamber: rose
  { bg: 0x2c1214, rock: 0x0a0304, edge: 0xff7a6a, motes: 0xff8a70, tissue: 0xc84a4a }, // The Tunnel: deep red, gold glow
  { bg: 0x2a1e08, rock: 0x0a0702, edge: 0xffd36b, motes: 0xffd36b, tissue: 0xe8b060 }, // Egg arena: warm gold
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
