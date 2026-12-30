import { describe, expect, it } from 'vitest';
import { resolveDashes } from './combat';
import { CONFIG, SIM_DT } from './config';
import { rankFraction, rollItem, updateLeader, updatePickups, useItem } from './items';
import { createMatch, step } from './match';
import { createRng } from './rng';
import { testArena, swimmerAt } from './testing';
import { generateTrack } from './track/generate';
import { createStraightTrack, halfWidthAt, solidContact } from './track/query';
import type { Track } from './track/types';
import { IDLE_INPUT, type ItemKind, type MatchState, type PlayerInput, type Swimmer } from './types';

const base = (): Track => createStraightTrack(400);
const withBubbles = (...p: Track['pickups']): Track => ({ ...base(), pickups: p });
const use: PlayerInput = { ...IDLE_INPUT, useItem: true };
const swim = (angle: number): PlayerInput => ({ ...IDLE_INPUT, angle, throttle: 1 });
const run = (state: MatchState, ticks: number, inputs = new Map<number, PlayerInput>()): void => {
  for (let i = 0; i < ticks; i++) step(state, inputs, SIM_DT);
};

describe('pickup placement', () => {
  it('is deterministic, never inside walls, obstacles or acid', () => {
    for (const seed of [1, 2, 3, 50]) {
      const t = generateTrack(seed);
      expect(generateTrack(seed).pickups).toEqual(t.pickups);
      expect(t.pickups.length).toBeGreaterThan(40);
      for (const p of t.pickups) {
        expect(Math.abs(p.x)).toBeLessThan(halfWidthAt(t, p.y));
        if (p.rare) continue;
        for (const s of t.solids) expect(solidContact(s, p.x, p.y, 20), `seed ${seed} bubble in solid`).toBeNull();
        for (const z of t.zones) if (z.kind === 'acid') expect(Math.hypot(p.x - z.x, p.y - z.y)).toBeGreaterThan(z.r);
      }
    }
  });

  it('has an opening row, both bubble kinds, and rare caches in the dead end', () => {
    const t = generateTrack(4);
    expect(t.pickups.filter((p) => p.y === CONFIG.items.startRowY).length).toBeGreaterThanOrEqual(4);
    expect(t.pickups.some((p) => p.kind === 'vitamin')).toBe(true);
    expect(t.pickups.some((p) => p.kind === 'item' && !p.rare)).toBe(true);
    const rare = t.pickups.filter((p) => p.rare);
    expect(rare.length).toBe(t.caches.length * 2);
    for (const r of rare) expect(Math.sign(r.x)).toBe(-t.fork.correct);
  });
});

describe('collecting', () => {
  it('a vitamin heals instantly, capped at max, and is left for someone who needs it', () => {
    const t = withBubbles({ x: 0, y: 0, kind: 'vitamin', rare: false });
    const hurt = swimmerAt(0, 0, 0, { health: 50 });
    const state = testArena(t, hurt);
    updatePickups(state, SIM_DT);
    expect(hurt.health).toBe(50 + CONFIG.items.vitaminHeal);
    expect(state.pickups[0]!.active).toBe(false);

    const full = swimmerAt(0, 0, 0);
    const state2 = testArena(t, full);
    updatePickups(state2, SIM_DT);
    expect(state2.pickups[0]!.active).toBe(true);
    expect(full.health).toBe(CONFIG.swimmer.maxHealth);
  });

  it('a mystery bubble fills the item slot; a full slot leaves the bubble alone', () => {
    const t = withBubbles({ x: 0, y: 0, kind: 'item', rare: false });
    const s = swimmerAt(0, 0, 0);
    const state = testArena(t, s);
    updatePickups(state, SIM_DT);
    expect(s.item).not.toBeNull();
    expect(state.events).toContainEqual(expect.objectContaining({ type: 'pickup', id: 0, kind: s.item }));

    const full = swimmerAt(0, 0, 0, { item: 'shield' });
    const state2 = testArena(t, full);
    updatePickups(state2, SIM_DT);
    expect(full.item).toBe('shield');
    expect(state2.pickups[0]!.active).toBe(true);
  });

  it('bubbles behind the pack come back sooner than bubbles up front', () => {
    const t = withBubbles({ x: 0, y: 300, kind: 'item', rare: false }, { x: 0, y: -300, kind: 'item', rare: false });
    const state = testArena(t, swimmerAt(0, 0, 300), swimmerAt(1, 200, 0), swimmerAt(2, 200, 50), swimmerAt(3, 0, -300));
    state.swimmers[3]!.item = 'shield'; // leader can't take the front bubble
    state.swimmers[0]!.item = null;
    updatePickups(state, SIM_DT);
    // Swimmer 0 (in the back) took the back bubble.
    expect(state.pickups[0]!.timer).toBe(CONFIG.items.respawnBack);
    const leaderState = testArena(t, swimmerAt(0, 0, -300), swimmerAt(1, 200, 0), swimmerAt(2, 200, 50), swimmerAt(3, 0, 300));
    updatePickups(leaderState, SIM_DT);
    expect(leaderState.pickups[1]!.timer).toBe(CONFIG.items.respawnFront);
    for (let i = 0; i < 30 * CONFIG.items.respawnBack + 2; i++) updatePickups(state, SIM_DT);
    expect(state.pickups[0]!.active).toBe(true);
  });
});

describe('catch-up item rolls', () => {
  const tally = (rank: number, rare = false): Record<ItemKind, number> => {
    const state = testArena(base());
    state.rng = createRng(123);
    const out: Record<ItemKind, number> = { sugar: 0, shield: 0, shockwave: 0, blob: 0, decoy: 0, magnet: 0 };
    for (let i = 0; i < 6000; i++) out[rollItem(state, rank, rare)]++;
    return out;
  };

  it('leaders mostly get shields and never the magnet; the back gets strong items', () => {
    const front = tally(0);
    const back = tally(1);
    expect(front.shield).toBeGreaterThan(front.sugar * 2.5);
    expect(front.magnet).toBe(0);
    expect(back.magnet).toBeGreaterThan(front.magnet);
    expect(back.shockwave + back.magnet).toBeGreaterThan(front.shockwave + front.magnet);
    expect(back.shield).toBeLessThan(front.shield / 2);
  });

  it('rare caches favour the strong items', () => {
    const r = tally(0.5, true);
    expect(r.magnet + r.shockwave + r.decoy).toBeGreaterThan(r.sugar + r.shield + r.blob);
  });

  it('computes rank from position among the living', () => {
    const state = testArena(base(), swimmerAt(0, 0, -100), swimmerAt(1, 0, 0), swimmerAt(2, 0, 100), swimmerAt(3, 0, 200, { alive: false }));
    expect(rankFraction(state, state.swimmers[0]!)).toBe(0);
    expect(rankFraction(state, state.swimmers[1]!)).toBe(0.5);
    expect(rankFraction(state, state.swimmers[2]!)).toBe(1);
  });
});

describe('items', () => {
  it('Sugar Rush speeds you up by 40% for 4 seconds, then ends', () => {
    const s = swimmerAt(0, 0, 0, { item: 'sugar' });
    const plain = swimmerAt(1, 100, 0);
    const state = testArena(base(), s, plain);
    run(state, 1, new Map([[0, { ...use, angle: -Math.PI / 2, throttle: 1 }]]));
    expect(s.item).toBeNull();
    expect(s.rushTime).toBeGreaterThan(CONFIG.items.sugar.seconds - 0.1);
    run(state, 60, new Map([[0, swim(-Math.PI / 2)], [1, swim(-Math.PI / 2)]]));
    const sp = Math.hypot(s.vx, s.vy);
    expect(sp / Math.hypot(plain.vx, plain.vy)).toBeCloseTo(CONFIG.items.sugar.boost, 1);
    run(state, 30 * 3, new Map([[0, swim(-Math.PI / 2)]]));
    expect(s.rushTime).toBe(0);
    expect(Math.hypot(s.vx, s.vy)).toBeLessThan(CONFIG.swim.maxSpeed * 1.02);
  });

  it('Bubble Shield blocks the next bump completely, then is gone', () => {
    const a = swimmerAt(0, 0, 0, { angle: 0, dashTime: 0.4, vx: 520 });
    const b = swimmerAt(1, 30, 0, { shield: true, shieldBudget: 3 });
    const state = testArena(base(), a, b);
    resolveDashes(state, SIM_DT);
    expect(b.health).toBe(CONFIG.swimmer.maxHealth);
    expect(b.shield).toBe(false);
    expect(b.knockTime).toBe(0);
    expect(state.events).toContainEqual(expect.objectContaining({ type: 'shieldBreak', id: 1, by: 0, reason: 'bump' }));
    expect(state.events.some((e) => e.type === 'hit')).toBe(false);
  });

  it('Bubble Shield soaks about 3 seconds of acid, then pops and acid hurts again', () => {
    const track: Track = { ...base(), zones: [{ kind: 'acid', x: 0, y: 0, r: 100 }] };
    const s = swimmerAt(0, 0, 0, { shield: true, shieldBudget: CONFIG.items.shield.hazardSeconds });
    const state = testArena(track, s);
    run(state, 30 * 2);
    expect(s.health).toBe(CONFIG.swimmer.maxHealth);
    expect(s.shield).toBe(true);
    run(state, 30 * 2);
    expect(s.shield).toBe(false);
    expect(state.events.some((e) => e.type === 'shieldBreak' && e.reason === 'hazard') || s.health < 100).toBe(true);
    expect(s.health).toBeLessThan(CONFIG.swimmer.maxHealth);
  });

  it('Shockwave throws nearby swimmers outward (harder when closer), but not far ones, and credits the user', () => {
    const user = swimmerAt(0, 0, 0, { item: 'shockwave' });
    const near = swimmerAt(1, 60, 0);
    const mid = swimmerAt(2, -140, 0);
    const far = swimmerAt(3, 0, 400);
    const state = testArena(base(), user, near, mid, far);
    expect(useItem(state, user)).toBe(true);
    expect(near.vx).toBeGreaterThan(0);
    expect(mid.vx).toBeLessThan(0);
    expect(Math.abs(near.vx)).toBeGreaterThan(Math.abs(mid.vx));
    expect(far.vy).toBe(0);
    expect(near.lastHitBy).toBe(0);
    expect(near.knockTime).toBeGreaterThan(0);
    expect(user.vx).toBe(0);
    expect(user.item).toBeNull();
  });

  it('Shockwave is absorbed by a shield', () => {
    const user = swimmerAt(0, 0, 0, { item: 'shockwave' });
    const guarded = swimmerAt(1, 60, 0, { shield: true });
    const state = testArena(base(), user, guarded);
    useItem(state, user);
    expect(guarded.vx).toBe(0);
    expect(guarded.shield).toBe(false);
  });

  it('Mucus Blob flies forward and slows the first swimmer it hits for 3 seconds', () => {
    const user = swimmerAt(0, 0, 0, { item: 'blob', angle: -Math.PI / 2 });
    const target = swimmerAt(1, 0, -200);
    const bystander = swimmerAt(2, 150, -100);
    const state = testArena(base(), user, target, bystander);
    run(state, 1, new Map([[0, { ...use, angle: -Math.PI / 2 }]]));
    expect(state.blobs).toHaveLength(1);
    run(state, 30);
    expect(state.blobs).toHaveLength(0);
    expect(target.slowTime).toBeGreaterThan(CONFIG.items.blob.slowSeconds - 1);
    expect(bystander.slowTime).toBe(0);
    expect(user.slowTime).toBe(0);
    run(state, 30);
    const sp = (s: Swimmer) => Math.hypot(s.vx, s.vy);
    const inputs = new Map([[1, swim(-Math.PI / 2)], [2, swim(-Math.PI / 2)]]);
    run(state, 40, inputs);
    expect(sp(target)).toBeLessThan(sp(bystander) * 0.75);
  });

  it('a blob stops at obstacles and is absorbed by a shield', () => {
    const wall: Track = { ...base(), solids: [{ kind: 'block', x: 0, y: -80, w: 100, h: 20 }] };
    const user = swimmerAt(0, 0, 0, { item: 'blob', angle: -Math.PI / 2 });
    const behind = swimmerAt(1, 0, -200);
    const state = testArena(wall, user, behind);
    run(state, 1, new Map([[0, { ...use, angle: -Math.PI / 2 }]]));
    run(state, 30);
    expect(behind.slowTime).toBe(0);
    expect(state.blobs).toHaveLength(0);

    const shielded = swimmerAt(1, 0, -150, { shield: true });
    const state2 = testArena(base(), swimmerAt(0, 0, 0, { item: 'blob', angle: -Math.PI / 2 }), shielded);
    run(state2, 1, new Map([[0, { ...use, angle: -Math.PI / 2 }]]));
    run(state2, 30);
    expect(shielded.slowTime).toBe(0);
    expect(shielded.shield).toBe(false);
  });

  it('Decoy drifts ahead for 4 seconds, and a white blood cell chases it instead of you', () => {
    const track: Track = { ...base(), cellSpawns: [{ x: 0, y: -300 }] };
    const user = swimmerAt(0, 0, -180, { item: 'decoy', angle: -Math.PI / 2 });
    const state = testArena(track, user);
    run(state, 1, new Map([[0, { ...use, angle: -Math.PI / 2 }]]));
    expect(state.decoys).toHaveLength(1);
    run(state, 3);
    // The decoy is nearer to the cell than the user, so it wins.
    expect(state.cells[0]!.target).toBe(-2);
  });

  it('a cell that catches a decoy pops it and leaves you alone; unused decoys expire', () => {
    const track: Track = { ...base(), cellSpawns: [{ x: 0, y: -120 }] };
    const user = swimmerAt(0, 300, 200, { item: 'decoy' });
    const state = testArena(track, user);
    state.decoys.push({ owner: 0, x: 0, y: -120, vx: 0, vy: 0, angle: 0, life: 4 });
    run(state, 2);
    expect(state.events.some((e) => e.type === 'decoyPop') || state.decoys.length === 0).toBe(true);
    expect(user.heldBy).toBe(-1);

    const lone = testArena(base(), swimmerAt(0, 0, 0));
    lone.decoys.push({ owner: 0, x: 0, y: 0, vx: 0, vy: -100, angle: -Math.PI / 2, life: 4 });
    run(lone, 30 * 4 + 2);
    expect(lone.decoys).toHaveLength(0);
  });

  it('Cell Magnet sends the nearest cell after the closest swimmer ahead, from far away', () => {
    const track: Track = { ...base(), cellSpawns: [{ x: 0, y: -50 }] };
    const user = swimmerAt(0, 0, 0, { item: 'magnet' });
    const ahead = swimmerAt(1, 300, -900);
    const behind = swimmerAt(2, 0, 100);
    const state = testArena(track, user, ahead, behind);
    expect(useItem(state, user)).toBe(true);
    const cell = state.cells[0]!;
    expect(cell.forceTarget).toBe(1);
    run(state, 3);
    expect(cell.target).toBe(1); // normally out of its sight and leash
    expect(cell.forceTime).toBeGreaterThan(0);
    run(state, 30 * 6);
    expect(cell.forceTime).toBe(0);
  });

  it('Cell Magnet fizzles and keeps the item with nobody ahead or no cell', () => {
    const track: Track = { ...base(), cellSpawns: [{ x: 0, y: -50 }] };
    const leader = swimmerAt(0, 0, -500, { item: 'magnet' });
    const state = testArena(track, leader, swimmerAt(1, 0, 0));
    expect(useItem(state, leader)).toBe(false);
    expect(leader.item).toBe('magnet');

    const noCell = swimmerAt(0, 0, 0, { item: 'magnet' });
    const state2 = testArena(base(), noCell, swimmerAt(1, 0, -300));
    expect(useItem(state2, noCell)).toBe(false);
    expect(noCell.item).toBe('magnet');
  });

  it('only fires on a use press while carrying something', () => {
    const s = swimmerAt(0, 0, 0);
    const state = testArena(base(), s);
    run(state, 2, new Map([[0, use]]));
    expect(state.events.some((e) => e.type === 'itemUsed')).toBe(false);
    s.item = 'shield';
    run(state, 1, new Map([[0, use]]));
    expect(s.shield).toBe(true);
    expect(s.item).toBeNull();
  });
});

describe('crown and bounty', () => {
  it('goes to the front-runner, and a challenger must be clearly ahead to take it', () => {
    const a = swimmerAt(0, 0, 0);
    const b = swimmerAt(1, 50, 5);
    const state = testArena(base(), a, b);
    updateLeader(state);
    expect(state.leader).toBe(0);
    b.y = -10; // ahead, but inside the margin
    updateLeader(state);
    expect(state.leader).toBe(0);
    b.y = -CONFIG.crown.takeoverMargin - 10;
    updateLeader(state);
    expect(state.leader).toBe(1);
    expect(state.events.filter((e) => e.type === 'crown').map((e) => e.type === 'crown' && e.id)).toEqual([0, 1]);
  });

  it('passes on if the leader is knocked out', () => {
    const a = swimmerAt(0, 0, -100);
    const b = swimmerAt(1, 0, 0);
    const state = testArena(base(), a, b);
    updateLeader(state);
    a.alive = false;
    updateLeader(state);
    expect(state.leader).toBe(1);
  });

  it('knocking out the crown holder gives a Sugar Rush and coins', () => {
    const hunter = swimmerAt(0, 0, 80, { angle: -Math.PI / 2, dashTime: 0.5, vy: -520 });
    const king = swimmerAt(1, 0, 40, { health: 10 });
    const state = testArena(base(), hunter, king);
    state.leader = 1;
    resolveDashes(state, SIM_DT);
    expect(king.alive).toBe(false);
    expect(hunter.rushTime).toBe(CONFIG.crown.bountyRushSeconds);
    expect(hunter.coins).toBe(CONFIG.crown.koCoins);
    expect(state.events).toContainEqual({ type: 'bounty', id: 0, victim: 1, coins: CONFIG.crown.koCoins });
  });

  it('wall-slamming the crown holder pays a smaller bounty; hitting anyone else pays nothing', () => {
    const edge = 400 - CONFIG.swimmer.radius;
    const hunter = swimmerAt(0, edge - 120, 0, { angle: 0, dashTime: 0.5, vx: 520 });
    const king = swimmerAt(1, edge - 40, 0);
    const state = testArena(base(), hunter, king);
    state.leader = 1;
    for (let i = 0; i < 12; i++) {
      step(state, new Map([[0, { ...swim(0), dash: i === 0 }]]), SIM_DT);
    }
    expect(king.health).toBeLessThan(CONFIG.swimmer.maxHealth - CONFIG.bump.damage);
    expect(hunter.coins).toBe(CONFIG.crown.slamCoins);
    expect(hunter.rushTime).toBeGreaterThan(0);

    const hunter2 = swimmerAt(0, 0, 80, { angle: -Math.PI / 2, dashTime: 0.5, vy: -520 });
    const pawn = swimmerAt(1, 0, 40, { health: 10 });
    const state2 = testArena(base(), hunter2, pawn);
    state2.leader = 5;
    resolveDashes(state2, SIM_DT);
    expect(pawn.alive).toBe(false);
    expect(hunter2.coins).toBe(0);
  });

  it('does not pay a bounty for environmental deaths with no hitter', () => {
    const king = swimmerAt(1, 0, 0, { health: 1 });
    const other = swimmerAt(0, 100, 100);
    const track: Track = { ...base(), zones: [{ kind: 'acid', x: 0, y: 0, r: 60 }] };
    const state = testArena(track, other, king);
    state.leader = 1;
    run(state, 20);
    expect(king.alive).toBe(false);
    expect(other.coins).toBe(0);
  });
});

describe('a whole match with items', () => {
  it('stays deterministic with bots picking up and using items', () => {
    const play = (): MatchState => {
      const state = createMatch(2024, { humanIds: [0] });
      for (let t = 0; t < 30 * 40; t++) {
        step(state, new Map([[0, { ...IDLE_INPUT, angle: -Math.PI / 2, throttle: 1, useItem: t % 90 === 0, dash: t % 50 === 0 }]]), SIM_DT);
      }
      return state;
    };
    const a = play();
    expect(a).toEqual(play());
    expect(a.swimmers.some((s) => s.item !== null || s.coins > 0 || s.rushTime > 0) || a.pickups.some((p) => !p.active)).toBe(true);
  }, 60_000);
});
