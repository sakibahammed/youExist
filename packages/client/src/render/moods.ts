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
}

export const MOODS: readonly Mood[] = [
  { bg: 0x08140f, rock: 0x030906, edge: 0x7dff9b, motes: 0x5cd68a }, // Acid Bay: sour green / teal
  { bg: 0x161006, rock: 0x090603, edge: 0xffc457, motes: 0xe0a63c }, // The Gate: amber / honey
  { bg: 0x16081c, rock: 0x08030b, edge: 0xff7ad9, motes: 0xc069e0 }, // Great Chamber: rose / violet
  { bg: 0x050c1e, rock: 0x02040b, edge: 0x6aa7ff, motes: 0x5a8cf0 }, // The Tunnel: deep blue / gold glow
  { bg: 0x1a1204, rock: 0x0a0702, edge: 0xffd36b, motes: 0xffd36b }, // Egg arena: warm gold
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
  return out;
}
