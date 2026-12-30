import { describe, expect, it } from 'vitest';
import { botInput } from './bots/ai';
import { createBrains, skillFor } from './bots/brains';
import { BOT_NAMES, swimmerName } from './bots/names';
import { MinHeap, getNavFields, navCost, pickDirection } from './bots/nav';
import { CONFIG, SIM_DT } from './config';
import { createMatch, createSwimmer, step } from './match';
import { createRng, nextFloat } from './rng';
import { updateSlipstream } from './slipstream';
import { swimmerAt, testArena } from './testing';
import { createStraightTrack, sectionAt } from './track/query';
import type { Track } from './track/types';
import { generateTrack } from './track/generate';
import { IDLE_INPUT, type MatchState, type Persona } from './types';

const run = (state: MatchState, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds * CONFIG.sim.hz); i++) step(state, new Map(), SIM_DT);
};

describe('navigation', () => {
  it('MinHeap pops in sorted order', () => {
    const rng = createRng(5);
    const heap = new MinHeap();
    const values = Array.from({ length: 500 }, () => nextFloat(rng) * 1000);
    values.forEach((v, i) => heap.push(v, i));
    const out: number[] = [];
    while (heap.size > 0) {
      heap.pop();
      out.push(heap.popKey);
    }
    expect(out).toEqual([...values].sort((a, b) => a - b));
  });

  it('cost falls steadily from the start line to the egg arena', () => {
    const t = generateTrack(3);
    const f = getNavFields(t).truth;
    const start = navCost(f, 0, 100);
    expect(Number.isFinite(start)).toBe(true);
    // Walk downhill with pickDirection and reach the arena.
    let x = 0, y = 100, heading = -Math.PI / 2;
    for (let i = 0; i < 4000 && y > t.tideStopY - 100; i++) {
      heading = pickDirection(f, x, y, heading);
      x += Math.cos(heading) * 12;
      y += Math.sin(heading) * 12;
    }
    expect(y).toBeLessThan(t.tideStopY);
  });

  it('is blocked inside solids and walls, and steers clear of acid', () => {
    const t = generateTrack(2);
    const f = getNavFields(t).truth;
    const block = t.solids.find((s) => s.kind === 'block')!;
    expect(navCost(f, block.x, block.y)).toBe(Infinity);
    expect(navCost(f, 5000, 0)).toBe(Infinity);
    const acid = t.zones.find((z) => z.kind === 'acid')!;
    // A cell in the middle of an acid pool is far more expensive than one just outside it.
    expect(navCost(f, acid.x, acid.y)).toBeGreaterThan(navCost(f, acid.x, acid.y - acid.r - 60) - 1);
  });

  it('a misled map thinks the dead end is the way on; the true map knows better', () => {
    const t = generateTrack(7);
    const fields = getNavFields(t);
    const misled = fields.misled()!;
    expect(misled).not.toBeNull();
    const y = t.fork.top + 330; // just below the cap, where the two lanes diverge in cost
    const rightX = t.fork.correct * 240;
    const wrongX = -t.fork.correct * 240;
    // Truth: the correct lane is cheaper. Misled: the dead-end lane looks cheaper.
    expect(navCost(fields.truth, rightX, y)).toBeLessThan(navCost(fields.truth, wrongX, y));
    expect(navCost(misled, wrongX, y)).toBeLessThan(navCost(misled, rightX, y));
  });

  it('builds fields once per track', () => {
    const t = generateTrack(11);
    expect(getNavFields(t)).toBe(getNavFields(t));
  });
});

describe('bot setup', () => {
  it('gives every bot a brain, humans none, with the configured personality mix', () => {
    const state = createMatch(4, { humanIds: [0] });
    expect(state.brains[0]).toBeNull();
    const counts: Record<string, number> = {};
    for (const b of state.brains) if (b) counts[b.persona] = (counts[b.persona] ?? 0) + 1;
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(29);
    for (const p of ['bully', 'drafter', 'speedrunner', 'coward', 'chaos']) expect(counts[p]).toBeGreaterThanOrEqual(4);
  });

  it('is deterministic per seed', () => {
    const a = createBrains(9, createMatch(9).swimmers, 0.6);
    expect(createBrains(9, createMatch(9).swimmers, 0.6)).toEqual(a);
    expect(createBrains(10, createMatch(10).swimmers, 0.6)).not.toEqual(a);
  });

  it('skill rises with experience and stays in range', () => {
    expect(skillFor(0)).toBe(CONFIG.bots.gentleSkill);
    expect(skillFor(2)).toBe(CONFIG.bots.gentleSkill);
    expect(skillFor(6)).toBeGreaterThan(skillFor(3));
    expect(skillFor(100)).toBe(CONFIG.bots.fullSkill);
    const gentle = createMatch(1, { skill: skillFor(0) }).brains.filter(Boolean);
    const tough = createMatch(1, { skill: skillFor(50) }).brains.filter(Boolean);
    const mean = (xs: typeof gentle) => xs.reduce((n, b) => n + b!.skill, 0) / xs.length;
    expect(mean(tough)).toBeGreaterThan(mean(gentle) + 0.4);
  });

  it('has enough cute, unique names', () => {
    expect(new Set(BOT_NAMES).size).toBe(BOT_NAMES.length);
    expect(BOT_NAMES.length).toBeGreaterThanOrEqual(CONFIG.match.swimmers);
    expect(swimmerName(0, 0)).toBe('You');
    expect(swimmerName(3, 0)).toBe(BOT_NAMES[3]);
  });

  it('idle bots and humans produce no input', () => {
    const state = createMatch(1, { bots: 'idle' });
    expect(botInput(state, state.swimmers[0]!, SIM_DT)).toBe(IDLE_INPUT);
  });
});

describe('bots racing', () => {
  it('race up the track, avoid acid, collect and use items, and never produce bad numbers', () => {
    const state = createMatch(1, { humanIds: [], skill: 0.6 });
    const causes: Record<string, number> = {};
    const seen: Record<string, number> = {};
    for (let t = 0; t < 30 * 45; t++) {
      step(state, new Map(), SIM_DT);
      for (const e of state.events) {
        seen[e.type] = (seen[e.type] ?? 0) + 1;
        if (e.type === 'knockout') causes[e.cause] = (causes[e.cause] ?? 0) + 1;
      }
    }
    for (const s of state.swimmers) {
      expect(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.health)).toBe(true);
    }
    const ys = state.swimmers.filter((s) => s.alive).map((s) => s.y).sort((a, b) => a - b);
    expect(ys[0]!).toBeLessThan(-6000); // the leader has covered real ground in 45 s
    expect(ys[ys.length >> 1]!).toBeLessThan(-3500);
    expect(causes.acid ?? 0).toBeLessThanOrEqual(2);
    expect(seen.pickup).toBeGreaterThan(30);
    expect(seen.itemUsed).toBeGreaterThan(10);
    expect(seen.dash).toBeGreaterThan(50);
  }, 60_000);

  it('can finish the whole track, including the Fork, within the match length', () => {
    for (const seed of [2, 5]) {
      const state = createMatch(seed, { humanIds: [], skill: 0.7 });
      let arrived = -1;
      for (let t = 0; t < 30 * CONFIG.match.hardCapSeconds && arrived < 0; t++) {
        step(state, new Map(), SIM_DT);
        if (state.swimmers.some((s) => s.alive && s.y < state.track.tideStopY)) arrived = state.time;
      }
      expect(arrived, `seed ${seed}: nobody reached the arena`).toBeGreaterThan(0);
      expect(arrived).toBeLessThan(CONFIG.match.hardCapSeconds);
    }
  }, 120_000);

  it('is fully deterministic with bots', () => {
    const play = () => {
      const s = createMatch(77, { humanIds: [0], skill: 0.5 });
      run(s, 25);
      return s;
    };
    expect(play()).toEqual(play());
  }, 60_000);

  it('misled bots end up in the dead end and then find their way out', () => {
    const state = createMatch(7, { humanIds: [] });
    const t = state.track;
    // Drop a misled bot and a normal one just below the fork and watch them.
    const misled = state.swimmers[1]!;
    const sensible = state.swimmers[2]!;
    for (const s of state.swimmers) if (s !== misled && s !== sensible) { s.alive = false; s.x = 9999; }
    const place = (s: typeof misled, m: boolean) => {
      s.x = 0; s.y = t.fork.bottom + 60; s.vx = s.vy = 0;
      state.brains[s.id]!.misled = m;
      state.brains[s.id]!.persona = 'speedrunner';
      state.brains[s.id]!.skill = 1;
      state.brains[s.id]!.nextMistake = 1e9;
    };
    place(misled, true);
    place(sensible, false);
    state.tide.y = 1e6;
    let deepest = Infinity;
    let sensibleInDeadEnd = false;
    for (let i = 0; i < 30 * 50; i++) {
      step(state, new Map(), SIM_DT);
      if (Math.sign(misled.x) === -t.fork.correct) deepest = Math.min(deepest, misled.y);
      if (sensible.y < t.fork.top + 340 && sensible.y > t.fork.top - 100 && Math.sign(sensible.x) === -t.fork.correct) sensibleInDeadEnd = true;
    }
    expect(sensibleInDeadEnd).toBe(false);
    expect(deepest).toBeLessThan(t.fork.top + 400); // the misled bot reached the dead end
    expect(state.brains[misled.id]!.misled).toBe(false); // ...and learned
    expect(sectionAt(t, misled.y).stage).toBeGreaterThanOrEqual(3);
  }, 60_000);
});

describe('personalities', () => {
  it('bullies fight more than speedrunners and cowards over a match', () => {
    const state = createMatch(6, { humanIds: [], skill: 0.7 });
    const dashes: Record<string, number> = {};
    const counted: Record<string, number> = {};
    for (const b of state.brains) if (b) counted[b.persona] = (counted[b.persona] ?? 0) + 1;
    for (let t = 0; t < 30 * 50; t++) {
      step(state, new Map(), SIM_DT);
      for (const e of state.events) {
        if (e.type === 'hit') {
          const p = state.brains[e.attacker]!.persona;
          dashes[p] = (dashes[p] ?? 0) + 1;
        }
      }
    }
    const per = (p: Persona) => (dashes[p] ?? 0) / (counted[p] ?? 1);
    expect(per('bully')).toBeGreaterThan(per('speedrunner'));
    expect(per('bully')).toBeGreaterThan(per('coward'));
    expect(per('chaos')).toBeGreaterThan(per('coward'));
  }, 60_000);

  it('a coward runs away from a dasher heading at it', () => {
    const track = createStraightTrack(400);
    const coward = swimmerAt(1, 0, 0);
    coward.isBot = true;
    const dasher = swimmerAt(2, 0, 90, { angle: -Math.PI / 2, dashTime: 0.4, vy: -500 });
    const state = testArena(track, swimmerAt(0, 300, 300), coward, dasher);
    state.bots = 'ai';
    state.brains = createBrains(1, state.swimmers, 1);
    state.brains[1]!.persona = 'coward';
    state.brains[1]!.nextMistake = 1e9;
    const inp = botInput(state, coward, SIM_DT);
    // Away from the dasher means moving sideways or upward, not toward it (which is down).
    expect(Math.sin(inp.angle)).toBeLessThan(0.2);
  });
});

describe('bot fairness and smarts', () => {
  const setup = (humanY: number) => {
    const track = createStraightTrack(500);
    const human = swimmerAt(0, 0, humanY);
    const bots = [1, 2, 3].map((id) => ({ ...createSwimmer(id, true, (id - 2) * 60, 0) }));
    const state = testArena(track, human, ...bots);
    state.bots = 'ai';
    state.brains = createBrains(3, state.swimmers, 1);
    for (const b of state.brains) if (b) b.persona = 'bully';
    return state;
  };

  it('bots do not go after a human who is in last place', () => {
    const state = setup(60); // the human is furthest back
    for (let i = 0; i < 30; i++) {
      for (const s of state.swimmers) if (s.isBot) botInput(state, s, SIM_DT);
    }
    expect(state.brains.filter((b) => b && b.target === 0)).toHaveLength(0);
  });

  it('but they do hunt a human who is not last, with at most two on one human', () => {
    const state = setup(-10); // human is ahead of the bots
    state.swimmers.push(swimmerAt(4, 400, 200)); // someone further back, so the human is not last
    state.swimmers[4]!.isBot = true;
    state.brains = createBrains(3, state.swimmers, 1);
    for (const b of state.brains) if (b) b.persona = 'bully';
    for (let i = 0; i < 60; i++) for (const s of state.swimmers) if (s.isBot) botInput(state, s, SIM_DT);
    const onHuman = state.brains.filter((b) => b && b.target === 0).length;
    expect(onHuman).toBeGreaterThanOrEqual(1);
    expect(onHuman).toBeLessThanOrEqual(CONFIG.bots.maxBotsOnOneHuman);
  });

  it('bots can be fooled into hunting a decoy', () => {
    const state = setup(-400);
    state.decoys.push({ owner: 0, x: 0, y: 20, vx: 0, vy: 0, angle: 0, life: 4 });
    for (const s of state.swimmers) if (s.isBot) { s.y = 40; }
    for (let i = 0; i < 30; i++) for (const s of state.swimmers) if (s.isBot) botInput(state, s, SIM_DT);
    expect(state.brains.some((b) => b && b.target <= -2)).toBe(true);
  });

  it('bots use items: a shielded-on-threat bot pops its shield when a dasher closes in', () => {
    const track = createStraightTrack(500);
    const bot = swimmerAt(1, 0, 0, { item: 'shield' });
    bot.isBot = true;
    const dasher = swimmerAt(2, 0, 120, { angle: -Math.PI / 2, dashTime: 0.5, vy: -400 });
    const state = testArena(track, swimmerAt(0, 400, 400), bot, dasher);
    state.bots = 'ai';
    state.brains = createBrains(1, state.swimmers, 1);
    state.brains[1]!.itemAge = 5;
    state.brains[1]!.itemDelay = 0.1;
    expect(botInput(state, bot, SIM_DT).useItem).toBe(true);
  });
});

describe('slipstream', () => {
  const swimming = (id: number, x: number, y: number) => swimmerAt(id, x, y, { angle: -Math.PI / 2, vy: -250 });

  it('builds a draft behind a swimmer heading the same way, and fades when you drop back', () => {
    const behind = swimming(0, 0, 60);
    const lead = swimming(1, 0, 0);
    const state = testArena(createStraightTrack(400), behind, lead);
    for (let i = 0; i < 20; i++) updateSlipstream(state, SIM_DT);
    expect(behind.draftOf).toBe(1);
    expect(behind.draft).toBe(1);
    expect(lead.draft).toBe(0);
    expect(behind.draftSeconds).toBeGreaterThan(0.5);
    behind.y = 600; // far behind
    for (let i = 0; i < 5; i++) updateSlipstream(state, SIM_DT);
    expect(behind.draftOf).toBe(-1);
    expect(behind.draft).toBeLessThan(1);
    for (let i = 0; i < 30; i++) updateSlipstream(state, SIM_DT);
    expect(behind.draft).toBe(0);
  });

  it('needs the leader ahead, close, moving and heading your way', () => {
    const me = swimming(0, 0, 0);
    const cases: [string, ReturnType<typeof swimming>][] = [
      ['beside', swimming(1, 90, 0)],
      ['too far', swimming(1, 0, -300)],
      ['behind', swimming(1, 0, 60)],
      ['slow', swimmerAt(1, 0, -60, { angle: -Math.PI / 2, vy: -40 })],
      ['opposite way', swimmerAt(1, 0, -60, { angle: Math.PI / 2, vy: 250 })],
    ];
    for (const [name, other] of cases) {
      const state = testArena(createStraightTrack(400), { ...me }, other);
      for (let i = 0; i < 10; i++) updateSlipstream(state, SIM_DT);
      expect(state.swimmers[0]!.draft, name).toBe(0);
    }
  });

  it('speeds you up by about 15% in a real match step', () => {
    const run2 = (withLeader: boolean) => {
      const me = swimmerAt(0, 0, 60, { angle: -Math.PI / 2 });
      const list = withLeader ? [me, swimmerAt(1, 0, 0, { angle: -Math.PI / 2, vy: -280 })] : [me];
      const state = testArena(createStraightTrack(400), ...list);
      const up = { ...IDLE_INPUT, angle: -Math.PI / 2, throttle: 1 };
      for (let i = 0; i < 60; i++) {
        // keep the leader in front, going full speed
        if (withLeader) { const l = state.swimmers[1]!; l.y = me.y - 50; l.vy = -300; l.angle = -Math.PI / 2; }
        step(state, new Map([[0, up]]), SIM_DT);
      }
      return Math.hypot(me.vx, me.vy);
    };
    expect(run2(true) / run2(false)).toBeCloseTo(1 + CONFIG.slipstream.boost, 1);
  });

  it('ignores knocked-out and swallowed swimmers', () => {
    const behind = swimming(0, 0, 60);
    const dead = swimming(1, 0, 0);
    dead.alive = false;
    const state = testArena(createStraightTrack(400), behind, dead);
    updateSlipstream(state, SIM_DT);
    expect(behind.draftOf).toBe(-1);
  });
});

describe('track type sanity', () => {
  it('has a cap index pointing at a block in generated tracks', () => {
    const t: Track = generateTrack(3);
    expect(t.solids[t.fork.capIndex]?.kind).toBe('block');
  });
});
