import { CONFIG } from '../config';
import { clamp } from '../math';
import { createRng, deriveSeed, nextFloat, nextRange } from '../rng';
import type { Brain, Persona, Swimmer } from '../types';

const PERSONAS: readonly Persona[] = ['bully', 'drafter', 'speedrunner', 'coward', 'chaos'];

/** Skill by how many matches the player has played: gentle bots at first, then tougher. */
export function skillFor(matchesPlayed: number): number {
  const b = CONFIG.bots;
  if (matchesPlayed < b.gentleMatches) return b.gentleSkill;
  const t = clamp((matchesPlayed - b.gentleMatches) / (b.fullSkillMatches - b.gentleMatches), 0, 1);
  return b.gentleSkill + (b.fullSkill - b.gentleSkill) * t;
}

/** Spread personalities across the bots in the configured mix, shuffled by the seed. */
function personaList(count: number, seed: number): Persona[] {
  const mix = CONFIG.bots.mix;
  const total = PERSONAS.reduce((n, p) => n + mix[p], 0);
  const list: Persona[] = [];
  for (const p of PERSONAS) {
    const n = Math.round((mix[p] / total) * count);
    for (let i = 0; i < n; i++) list.push(p);
  }
  while (list.length < count) list.push(PERSONAS[list.length % PERSONAS.length]!);
  list.length = count;
  const rng = createRng(deriveSeed(seed, 0xb07));
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(nextFloat(rng) * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

export function createBrain(seed: number, id: number, persona: Persona, baseSkill: number): Brain {
  const b = CONFIG.bots;
  const rng = createRng(deriveSeed(seed, 0xb100 + id));
  const skill = clamp(baseSkill + nextRange(rng, -b.skillSpread, b.skillSpread), 0.05, 1);
  const misledChance = b.misledLow + (b.misledHigh - b.misledLow) * skill;
  return {
    persona,
    skill,
    rng,
    misled: nextFloat(rng) < misledChance,
    think: nextRange(rng, 0, 0.3),
    heading: -Math.PI / 2,
    target: -1,
    pickup: -1,
    mistake: 0,
    mistakeAngle: 0,
    nextMistake: nextRange(rng, 1, b.mistakeEveryLow + (b.mistakeEveryHigh - b.mistakeEveryLow) * skill),
    stuckClock: 0,
    stuckY: 0,
    escape: 0,
    escapeAngle: 0,
    itemAge: 0,
    itemDelay: 0,
    itemRetry: 0,
    betray: false,
  };
}

/** One brain per bot (null for humans), indexed by swimmer id. */
export function createBrains(seed: number, swimmers: readonly Swimmer[], skill: number): (Brain | null)[] {
  const bots = swimmers.filter((s) => s.isBot);
  const personas = personaList(bots.length, seed);
  let n = 0;
  return swimmers.map((s) => (s.isBot ? createBrain(seed, s.id, personas[n++]!, skill) : null));
}
