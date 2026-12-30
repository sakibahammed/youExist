import { absorbWithShield, awardBounty } from './bounty';
import { CONFIG } from './config';
import { clamp } from './math';
import { dashAge, isDashing } from './movement';
import { nearEgg } from './egg';
import { sectionAt } from './track/query';
import type { KnockoutCause, MatchState, Swimmer } from './types';

/**
 * Closest approach of B relative to A during this tick, given B-A offset
 * (px, py) and B-A displacement (dx, dy). Swept, so fast dashers can't
 * tunnel through each other. Returns the squared distance.
 */
export function closestApproach2(px: number, py: number, dx: number, dy: number): number {
  const dd = dx * dx + dy * dy;
  const t = dd > 0 ? clamp(-(px * dx + py * dy) / dd, 0, 1) : 0;
  const cx = px + dx * t;
  const cy = py + dy * t;
  return cx * cx + cy * cy;
}

/** Is `a` moving toward `b` (within ~60 degrees)? */
function headingToward(a: Swimmer, b: Swimmer): boolean {
  const ox = b.x - a.x;
  const oy = b.y - a.y;
  const speed = Math.hypot(a.vx, a.vy);
  const dist = Math.hypot(ox, oy);
  if (speed === 0 || dist === 0) return false;
  return (a.vx * ox + a.vy * oy) / (speed * dist) > 0.5;
}

/** Unit vector from a to b, falling back to a's heading if they overlap exactly. */
function direction(a: Swimmer, b: Swimmer): { x: number; y: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  return d > 1e-6 ? { x: dx / d, y: dy / d } : { x: Math.cos(a.angle), y: Math.sin(a.angle) };
}

export function launch(s: Swimmer, dirX: number, dirY: number, speed: number, seconds: number): void {
  s.vx = dirX * speed;
  s.vy = dirY * speed;
  s.knockTime = seconds;
  s.wallSlammed = false;
}

/**
 * Second Wind: once per match, a player knocked out in the early stages
 * respawns at the tide edge with half health instead.
 */
function trySecondWind(state: MatchState, s: Swimmer): boolean {
  const c = CONFIG.secondWind;
  if (!state.secondWind || s.isBot || s.secondWindUsed || state.phase !== 'racing') return false;
  if (sectionAt(state.track, s.y).stage > c.maxStage) return false;
  s.secondWindUsed = true;
  s.health = c.health;
  s.y = Math.min(state.track.bottom - 40, state.tide.y - 90);
  s.vx = 0;
  s.vy = 0;
  s.dashTime = 0;
  s.knockTime = 0;
  s.invulnTime = c.invulnSeconds;
  if (s.heldBy >= 0) {
    for (const cell of state.cells) if (cell.holding === s.id) cell.holding = -1;
    s.heldBy = -1;
  }
  state.events.push({ type: 'secondWind', id: s.id, x: s.x, y: s.y });
  return true;
}

/** Who gets credit if this swimmer is knocked out now: their last hitter, if recent. */
export function creditFor(state: MatchState, victim: Swimmer): number {
  return state.time - victim.lastHitTime <= CONFIG.bump.creditSeconds ? victim.lastHitBy : -1;
}

/**
 * Apply damage and knock out at 0 health. `by` is a direct attacker (-1 for
 * the environment); environmental knockouts are credited to whoever shoved
 * the victim there, if it was recent.
 */
export function damage(state: MatchState, victim: Swimmer, amount: number, by: number, cause: KnockoutCause): void {
  if (!victim.alive) return;
  victim.health = Math.max(0, victim.health - amount);
  if (by >= 0) {
    victim.lastHitBy = by;
    victim.lastHitTime = state.time;
  }
  if (victim.health === 0) {
    if (trySecondWind(state, victim)) return;
    victim.alive = false;
    victim.diedAt = state.time;
    victim.dashTime = 0;
    const credited = creditFor(state, victim);
    victim.knockedOutBy = credited;
    state.events.push({ type: 'knockout', victim: victim.id, by: credited, cause });
    awardBounty(state, victim, credited, CONFIG.crown.koCoins);
  }
}

function hit(state: MatchState, attacker: Swimmer, victim: Swimmer): void {
  const b = CONFIG.bump;
  if (absorbWithShield(state, victim, attacker.id, 'bump')) {
    // The bubble takes the hit: no damage, no knockback, but the dash ends.
    victim.invulnTime = b.invulnSeconds;
    attacker.dashTime = 0;
    attacker.vx *= b.attackerRecoil;
    attacker.vy *= b.attackerRecoil;
    return;
  }
  const dir = direction(attacker, victim);
  // Knock along the line between them, blended with the attacker's heading,
  // so a hit sends the victim where the attacker was aiming.
  let kx = dir.x + Math.cos(attacker.angle);
  let ky = dir.y + Math.sin(attacker.angle);
  const k = Math.hypot(kx, ky) || 1;
  kx /= k;
  ky /= k;

  launch(victim, kx, ky, b.knockbackSpeed, b.knockSeconds);
  if (victim.eggHits > 0 && nearEgg(state, victim)) {
    victim.eggHits--;
    state.events.push({ type: 'eggLoss', id: victim.id, hits: victim.eggHits });
  }
  victim.invulnTime = b.invulnSeconds;
  victim.dashTime = 0;
  attacker.dashTime = 0;
  attacker.vx *= b.attackerRecoil;
  attacker.vy *= b.attackerRecoil;

  state.events.push({
    type: 'hit',
    attacker: attacker.id,
    victim: victim.id,
    x: (attacker.x + victim.x) / 2,
    y: (attacker.y + victim.y) / 2,
    damage: b.damage,
  });
  damage(state, victim, b.damage, attacker.id, 'hit');
}

function clash(state: MatchState, a: Swimmer, b: Swimmer): void {
  const { knockbackSpeed, knockSeconds } = CONFIG.clash;
  const dir = direction(a, b);
  a.dashTime = 0;
  b.dashTime = 0;
  launch(a, -dir.x, -dir.y, knockbackSpeed, knockSeconds);
  launch(b, dir.x, dir.y, knockbackSpeed, knockSeconds);
  state.events.push({ type: 'clash', a: a.id, b: b.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
}

/** `dodger` just started a dash and `attacker` dashed past without contact. */
function tryDodge(state: MatchState, dodger: Swimmer, attacker: Swimmer): void {
  if (!isDashing(dodger) || dodger.dodgeAwarded || dashAge(dodger) > CONFIG.dodge.windowSeconds) return;
  if (!isDashing(attacker) || !headingToward(attacker, dodger)) return;
  dodger.dodgeAwarded = true;
  dodger.dashCooldown = 0;
  state.events.push({ type: 'dodge', id: dodger.id, from: attacker.id });
}

/**
 * Resolve dash contacts for this tick, before anyone moves:
 * hits, clashes and perfect dodges. Pairs are visited in id order so the
 * result is deterministic.
 */
export function resolveDashes(state: MatchState, dt: number): void {
  const list = state.swimmers;
  const r = CONFIG.swimmer.radius;
  const contact = 2 * r * CONFIG.bump.hitReach;
  const nearMiss = r * CONFIG.dodge.nearMissRadii;

  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    if (!active(a)) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      if (!active(b)) continue;
      const aDash = isDashing(a);
      const bDash = isDashing(b);
      if (!aDash && !bDash) continue;

      const d2 = closestApproach2(b.x - a.x, b.y - a.y, (b.vx - a.vx) * dt, (b.vy - a.vy) * dt);

      if (d2 < contact * contact) {
        if (aDash && bDash) clash(state, a, b);
        else if (aDash && headingToward(a, b) && b.invulnTime <= 0) hit(state, a, b);
        else if (bDash && headingToward(b, a) && a.invulnTime <= 0) hit(state, b, a);
      } else if (d2 < nearMiss * nearMiss) {
        tryDodge(state, a, b);
        tryDodge(state, b, a);
      }
    }
  }
}

/** Knocked into a wall or block hard enough: bonus damage, credited to the last hitter. */
export function checkWallSlam(state: MatchState, s: Swimmer, impactSpeed: number): void {
  const b = CONFIG.bump;
  if (s.knockTime <= 0 || s.wallSlammed || impactSpeed < b.wallSlamMinSpeed || !s.alive) return;
  s.wallSlammed = true;
  state.events.push({ type: 'wallSlam', victim: s.id, by: creditFor(state, s), x: s.x, y: s.y, damage: b.wallSlamBonus });
  const by = creditFor(state, s);
  damage(state, s, b.wallSlamBonus, -1, 'wallSlam');
  if (s.alive) awardBounty(state, s, by, CONFIG.crown.slamCoins); // a knockout already paid its own
}

/** Free and in play: not knocked out and not inside a white blood cell. */
export function active(s: Swimmer): boolean {
  return s.alive && s.heldBy < 0;
}

/** Push overlapping live swimmers apart so nobody stacks. Positional only. */
export function separate(state: MatchState): void {
  const list = state.swimmers;
  const min = CONFIG.swimmer.radius * 2;
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    if (!active(a)) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      if (!active(b)) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      const nx = d > 1e-6 ? dx / d : 1;
      const ny = d > 1e-6 ? dy / d : 0;
      const push = (min - d) / 2;
      a.x -= nx * push;
      a.y -= ny * push;
      b.x += nx * push;
      b.y += ny * push;
    }
  }
}
