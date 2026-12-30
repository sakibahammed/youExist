import { absorbWithShield } from './bounty';
import { launch } from './combat';
import { CONFIG } from './config';
import { nextFloat } from './rng';
import { halfWidthAt, solidContact } from './track/query';
import type { Blob, Decoy, ItemKind, MatchState, Swimmer } from './types';

const ITEM_KINDS: readonly ItemKind[] = ['sugar', 'shield', 'shockwave', 'blob', 'decoy', 'magnet'];

/** Free and in play. */
const inPlay = (s: Swimmer): boolean => s.alive && s.heldBy < 0;

/** 0 for the leader, 1 for last place, among swimmers still alive. */
export function rankFraction(state: MatchState, s: Swimmer): number {
  let ahead = 0;
  let alive = 0;
  for (const o of state.swimmers) {
    if (!o.alive) continue;
    alive++;
    if (o.y < s.y || (o.y === s.y && o.id < s.id)) ahead++;
  }
  return alive <= 1 ? 0 : ahead / (alive - 1);
}

/** Pick an item. Leaders mostly get defence; the back of the pack gets the strong stuff. */
export function rollItem(state: MatchState, rank: number, rare: boolean): ItemKind {
  const w = CONFIG.items.weights;
  const weight = (k: ItemKind): number => (rare ? w.rare[k] : w.front[k] + (w.back[k] - w.front[k]) * rank);
  let total = 0;
  for (const k of ITEM_KINDS) total += weight(k);
  let roll = nextFloat(state.rng) * total;
  for (const k of ITEM_KINDS) {
    roll -= weight(k);
    if (roll < 0) return k;
  }
  return 'shield';
}

export function createPickups(state: { track: MatchState['track'] }): MatchState['pickups'] {
  return state.track.pickups.map(() => ({ active: true, timer: 0 }));
}

/** Median y of the swimmers still alive: bubbles behind it respawn faster. */
function packMedianY(state: MatchState): number {
  const ys: number[] = [];
  for (const s of state.swimmers) if (s.alive) ys.push(s.y);
  if (ys.length === 0) return 0;
  ys.sort((a, b) => a - b);
  return ys[ys.length >> 1]!;
}

/** Swimmers collect bubbles; taken bubbles come back after a delay. */
export function updatePickups(state: MatchState, dt: number): void {
  const cfg = CONFIG.items;
  const reach = cfg.pickupRadius + CONFIG.swimmer.radius;
  const spawns = state.track.pickups;
  let median: number | undefined;

  for (let i = 0; i < spawns.length; i++) {
    const p = state.pickups[i]!;
    if (!p.active) {
      p.timer -= dt;
      if (p.timer <= 0) p.active = true;
      continue;
    }
    const spawn = spawns[i]!;
    for (const s of state.swimmers) {
      if (!inPlay(s) || Math.abs(s.y - spawn.y) > reach || Math.abs(s.x - spawn.x) > reach) continue;
      if ((s.x - spawn.x) ** 2 + (s.y - spawn.y) ** 2 > reach * reach) continue;

      if (spawn.kind === 'vitamin') {
        if (s.health >= CONFIG.swimmer.maxHealth) continue; // keep it for someone who needs it
        s.health = Math.min(CONFIG.swimmer.maxHealth, s.health + cfg.vitaminHeal);
        state.events.push({ type: 'pickup', id: s.id, kind: 'vitamin', x: spawn.x, y: spawn.y });
      } else {
        if (s.item) continue; // slot full: leave it
        s.item = rollItem(state, rankFraction(state, s), spawn.rare);
        state.events.push({ type: 'pickup', id: s.id, kind: s.item, x: spawn.x, y: spawn.y });
      }
      median ??= packMedianY(state);
      const behind = spawn.y > median;
      p.active = false;
      p.timer = (behind ? cfg.respawnBack : cfg.respawnFront) * (spawn.rare ? cfg.rareRespawnMult : 1);
      break;
    }
  }
}

/** Use the carried item. Returns true if it was used up (a fizzle keeps it). */
export function useItem(state: MatchState, s: Swimmer): boolean {
  const kind = s.item;
  if (!kind || !inPlay(s)) return false;
  const cfg = CONFIG.items;
  let used = true;

  switch (kind) {
    case 'sugar':
      s.rushTime = Math.max(s.rushTime, cfg.sugar.seconds);
      break;
    case 'shield':
      s.shield = true;
      s.shieldBudget = cfg.shield.hazardSeconds;
      break;
    case 'shockwave':
      shockwave(state, s);
      break;
    case 'blob':
      state.blobs.push({
        owner: s.id,
        x: s.x + Math.cos(s.angle) * (CONFIG.swimmer.radius + 6),
        y: s.y + Math.sin(s.angle) * (CONFIG.swimmer.radius + 6),
        vx: Math.cos(s.angle) * cfg.blob.speed + s.vx * 0.3,
        vy: Math.sin(s.angle) * cfg.blob.speed + s.vy * 0.3,
        life: cfg.blob.seconds,
      });
      break;
    case 'decoy':
      state.decoys.push({
        owner: s.id,
        x: s.x,
        y: s.y,
        vx: Math.cos(s.angle) * cfg.decoy.speed,
        vy: Math.sin(s.angle) * cfg.decoy.speed,
        angle: s.angle,
        life: cfg.decoy.seconds,
      });
      break;
    case 'magnet':
      used = magnet(state, s);
      break;
  }
  if (used) {
    s.item = null;
    state.events.push({ type: 'itemUsed', id: s.id, kind });
  }
  return used;
}

function shockwave(state: MatchState, user: Swimmer): void {
  const cfg = CONFIG.items.shockwave;
  state.events.push({ type: 'shockwave', id: user.id, x: user.x, y: user.y, radius: cfg.radius });
  for (const o of state.swimmers) {
    if (o === user || !inPlay(o)) continue;
    const dx = o.x - user.x;
    const dy = o.y - user.y;
    const d = Math.hypot(dx, dy);
    if (d > cfg.radius) continue;
    if (absorbWithShield(state, o, user.id, 'shockwave')) continue;
    const nx = d > 1e-6 ? dx / d : 1;
    const ny = d > 1e-6 ? dy / d : 0;
    // Closer swimmers are thrown harder. Credit the user so wall slams and acid count for them.
    launch(o, nx, ny, cfg.speed * (1.15 - 0.5 * (d / cfg.radius)), cfg.knockSeconds);
    o.dashTime = 0;
    o.lastHitBy = user.id;
    o.lastHitTime = state.time;
  }
}

/** Sends the nearest white blood cell after the closest swimmer ahead of you. */
function magnet(state: MatchState, user: Swimmer): boolean {
  const cfg = CONFIG.items.magnet;
  let target: Swimmer | undefined;
  let targetD2 = Infinity;
  for (const o of state.swimmers) {
    if (o === user || !inPlay(o) || o.y >= user.y - 20) continue; // only swimmers ahead
    const d2 = (o.x - user.x) ** 2 + (o.y - user.y) ** 2;
    if (d2 < targetD2) {
      target = o;
      targetD2 = d2;
    }
  }
  let cell: (typeof state.cells)[number] | undefined;
  let cellD2 = cfg.range * cfg.range;
  for (const c of state.cells) {
    const d2 = (c.x - user.x) ** 2 + (c.y - user.y) ** 2;
    if (d2 < cellD2) {
      cell = c;
      cellD2 = d2;
    }
  }
  if (!target || !cell) return false;
  cell.forceTarget = target.id;
  cell.forceTime = cfg.seconds;
  return true;
}

/** Fly blobs forward; the first swimmer they touch is slowed. */
export function updateBlobs(state: MatchState, dt: number): void {
  const cfg = CONFIG.items.blob;
  const reach = cfg.radius + CONFIG.swimmer.radius;
  for (let i = state.blobs.length - 1; i >= 0; i--) {
    const b: Blob = state.blobs[i]!;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
    let gone = b.life <= 0 || Math.abs(b.x) > halfWidthAt(state.track, b.y);
    if (!gone) {
      for (const s of state.track.solids) {
        if (solidContact(s, b.x, b.y, cfg.radius * 0.5)) {
          gone = true;
          break;
        }
      }
    }
    if (!gone) {
      for (const s of state.swimmers) {
        if (s.id === b.owner || !inPlay(s)) continue;
        if ((s.x - b.x) ** 2 + (s.y - b.y) ** 2 > reach * reach) continue;
        if (!absorbWithShield(state, s, b.owner, 'blob')) {
          s.slowTime = cfg.slowSeconds;
          state.events.push({ type: 'blobHit', victim: s.id, x: b.x, y: b.y });
        }
        gone = true;
        break;
      }
    }
    if (gone) state.blobs.splice(i, 1);
  }
}

/** Decoys drift forward and expire (or get popped by a white blood cell). */
export function updateDecoys(state: MatchState, dt: number): void {
  for (let i = state.decoys.length - 1; i >= 0; i--) {
    const d: Decoy = state.decoys[i]!;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.life -= dt;
    const outside = Math.abs(d.x) > halfWidthAt(state.track, d.y) - CONFIG.swimmer.radius;
    if (d.life <= 0 || outside) state.decoys.splice(i, 1);
  }
}

/** The leader wears the crown; a challenger must be clearly ahead to take it. */
export function updateLeader(state: MatchState): void {
  let best: Swimmer | undefined;
  for (const s of state.swimmers) {
    if (!s.alive) continue;
    if (!best || s.y < best.y) best = s;
  }
  if (!best) return;
  const current = state.swimmers[state.leader];
  const hold = current?.alive && best.y > current.y - CONFIG.crown.takeoverMargin;
  if (hold || best.id === state.leader) return;
  state.leader = best.id;
  state.events.push({ type: 'crown', id: best.id });
}
