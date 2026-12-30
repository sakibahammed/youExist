import { absorbWithShield } from './bounty';
import { creditFor, damage } from './combat';
import { CONFIG } from './config';
import { nextFloat } from './rng';
import { halfWidthAt } from './track/query';
import type { Track } from './track/types';
import type { Cell, MatchState, Swimmer } from './types';

export function createCells(track: Track): Cell[] {
  return track.cellSpawns.map((p, id) => ({
    id,
    x: p.x,
    y: p.y,
    vx: 0,
    vy: 0,
    homeX: p.x,
    homeY: p.y,
    holding: -1,
    holdTime: 0,
    ignoreId: -1,
    ignoreTime: 0,
    target: -1,
    forceTarget: -1,
    forceTime: 0,
  }));
}

/**
 * White blood cells: slower than a swimmer, so you can outswim one, but
 * relentless inside their patch. Touching one means getting swallowed.
 */
export function updateCells(state: MatchState, dt: number): void {
  const c = CONFIG.cell;
  const k = 1 - Math.exp(-c.response * dt);

  for (const cell of state.cells) {
    cell.ignoreTime = Math.max(0, cell.ignoreTime - dt);
    cell.forceTime = Math.max(0, cell.forceTime - dt);

    if (cell.holding >= 0) {
      const victim = state.swimmers[cell.holding]!;
      cell.vx -= cell.vx * k;
      cell.vy -= cell.vy * k;
      move(cell, state.track, dt);
      cell.holdTime -= dt;
      if (!victim.alive) release(cell, victim);
      else if (cell.holdTime <= 0) spit(state, cell, victim);
      else {
        victim.x = cell.x;
        victim.y = cell.y;
        victim.vx = cell.vx;
        victim.vy = cell.vy;
      }
      continue;
    }

    const target = findTarget(state, cell);
    cell.target = target.id;
    const speed = c.speed * (cell.forceTime > 0 ? CONFIG.items.magnet.cellSpeedMult : 1);
    let gx = 0;
    let gy = 0;
    if (target.id !== -1) {
      const d = Math.hypot(target.x - cell.x, target.y - cell.y) || 1;
      gx = ((target.x - cell.x) / d) * speed;
      gy = ((target.y - cell.y) / d) * speed;
    } else {
      const d = Math.hypot(cell.homeX - cell.x, cell.homeY - cell.y);
      if (d > 30) {
        gx = ((cell.homeX - cell.x) / d) * c.speed * 0.6;
        gy = ((cell.homeY - cell.y) / d) * c.speed * 0.6;
      }
    }
    cell.vx += (gx - cell.vx) * k;
    cell.vy += (gy - cell.vy) * k;
    move(cell, state.track, dt);

    // A decoy that gets caught pops.
    for (let i = state.decoys.length - 1; i >= 0; i--) {
      const d = state.decoys[i]!;
      const reach = c.radius + CONFIG.swimmer.radius;
      if ((d.x - cell.x) ** 2 + (d.y - cell.y) ** 2 <= reach * reach) {
        state.events.push({ type: 'decoyPop', x: d.x, y: d.y });
        state.decoys.splice(i, 1);
      }
    }

    for (const s of state.swimmers) {
      if (!canSwallow(cell, s)) continue;
      const reach = c.radius + CONFIG.swimmer.radius;
      if ((s.x - cell.x) ** 2 + (s.y - cell.y) ** 2 <= reach * reach) {
        swallow(state, cell, s);
        break;
      }
    }
  }
}

function canSwallow(cell: Cell, s: Swimmer): boolean {
  return s.alive && s.heldBy < 0 && s.invulnTime <= 0 && !(s.id === cell.ignoreId && cell.ignoreTime > 0);
}

interface Target {
  /** Swimmer id, -2 for a decoy, -1 for nothing. */
  id: number;
  x: number;
  y: number;
}
const scratchTarget: Target = { id: -1, x: 0, y: 0 };

/**
 * What the cell is after: a Cell Magnet target from any distance, otherwise the
 * nearest swimmer or decoy it can see, as long as chasing doesn't drag it off its patch.
 */
function findTarget(state: MatchState, cell: Cell): Target {
  const c = CONFIG.cell;
  scratchTarget.id = -1;

  if (cell.forceTime > 0) {
    const s = state.swimmers[cell.forceTarget];
    if (s && canSwallow(cell, s)) {
      scratchTarget.id = s.id;
      scratchTarget.x = s.x;
      scratchTarget.y = s.y;
      return scratchTarget;
    }
  }

  let bestD2 = c.aggroRange * c.aggroRange;
  const consider = (id: number, x: number, y: number): void => {
    const d2 = (x - cell.x) ** 2 + (y - cell.y) ** 2;
    if (d2 >= bestD2) return;
    if ((x - cell.homeX) ** 2 + (y - cell.homeY) ** 2 > c.leash * c.leash) return;
    scratchTarget.id = id;
    scratchTarget.x = x;
    scratchTarget.y = y;
    bestD2 = d2;
  };
  for (const s of state.swimmers) if (canSwallow(cell, s)) consider(s.id, s.x, s.y);
  for (const d of state.decoys) consider(-2, d.x, d.y);
  return scratchTarget;
}

function move(cell: Cell, track: Track, dt: number): void {
  const r = CONFIG.cell.radius;
  cell.x += cell.vx * dt;
  cell.y += cell.vy * dt;
  const limit = Math.max(0, halfWidthAt(track, cell.y) - r);
  cell.x = Math.max(-limit, Math.min(limit, cell.x));
  cell.y = Math.max(track.top + r, Math.min(track.bottom - r, cell.y));
}

function swallow(state: MatchState, cell: Cell, s: Swimmer): void {
  if (absorbWithShield(state, s, -1, 'cell')) {
    // The bubble pops and the cell backs off for a moment.
    cell.ignoreId = s.id;
    cell.ignoreTime = CONFIG.cell.ignoreSeconds;
    s.invulnTime = CONFIG.cell.invulnAfterSpit;
    return;
  }
  cell.holding = s.id;
  cell.holdTime = CONFIG.cell.holdSeconds;
  s.heldBy = cell.id;
  s.x = cell.x;
  s.y = cell.y;
  s.dashTime = 0;
  s.knockTime = 0;
  s.vx = 0;
  s.vy = 0;
  state.events.push({ type: 'swallow', cell: cell.id, victim: s.id, x: s.x, y: s.y });
  damage(state, s, CONFIG.cell.damage, -1, 'cell');
}

function spit(state: MatchState, cell: Cell, s: Swimmer): void {
  const c = CONFIG.cell;
  const angle = nextFloat(state.rng) * Math.PI * 2;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  release(cell, s);
  s.x = cell.x + dx * (c.radius + CONFIG.swimmer.radius + 2);
  s.y = cell.y + dy * (c.radius + CONFIG.swimmer.radius + 2);
  s.vx = dx * c.spitSpeed;
  s.vy = dy * c.spitSpeed;
  s.knockTime = c.spitKnockSeconds;
  s.invulnTime = c.invulnAfterSpit;
  // Getting spat into a wall only counts as a slam if a player sent you in.
  s.wallSlammed = creditFor(state, s) < 0;
  cell.ignoreId = s.id;
  cell.ignoreTime = c.ignoreSeconds;
  state.events.push({ type: 'spit', cell: cell.id, victim: s.id });
}

function release(cell: Cell, s: Swimmer): void {
  cell.holding = -1;
  s.heldBy = -1;
}
