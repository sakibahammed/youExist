import { checkWallSlam, damage } from './combat';
import { CONFIG } from './config';
import type { SwimEnv } from './movement';
import { halfWidthAt, inCircle, inRect, solidContact } from './track/query';
import type { Track } from './track/types';
import type { MatchState, Swimmer, Tide } from './types';

/** The water around a swimmer, plus what hurts there. */
export interface EnvSample extends SwimEnv {
  acidDps: number;
  inTide: boolean;
}

export function createEnvSample(): EnvSample {
  return { speed: 1, fx: 0, fy: 0, acidDps: 0, inTide: false };
}

/** Fill `out` with the effects of every zone at the swimmer's position. */
export function sampleEnv(state: MatchState, s: Swimmer, out: EnvSample): EnvSample {
  const h = CONFIG.hazards;
  out.speed = 1;
  out.fx = 0;
  out.fy = 0;
  out.acidDps = 0;
  out.inTide = false;
  let inMucus = false;
  let inChannel = false;

  for (const z of state.track.zones) {
    if (z.kind === 'acid') {
      if (Math.abs(s.y - z.y) <= z.r && inCircle(z, s.x, s.y)) out.acidDps = h.acidDps;
      continue;
    }
    if (Math.abs(s.y - z.y) > z.h / 2 || !inRect(z, s.x, s.y)) continue;
    if (z.kind === 'mucus') inMucus = true;
    else if (z.kind === 'channel') inChannel = true;
    else {
      // Strongest along the middle of the current, weaker toward its sides.
      const vertical = Math.abs(z.fy) >= Math.abs(z.fx);
      const u = vertical ? (s.x - z.x) / (z.w / 2) : (s.y - z.y) / (z.h / 2);
      const strength = h.currentEdge + (1 - h.currentEdge) * (1 - u * u);
      out.fx += z.fx * strength;
      out.fy += z.fy * strength;
    }
  }

  if (inChannel) out.speed *= h.channelSpeed;
  else if (inMucus) out.speed *= h.mucusSpeed;
  if (s.y > state.tide.y) {
    out.inTide = true;
    out.speed *= CONFIG.tide.slow;
  }
  return out;
}

/** Acid pools and the tide. Knockouts are credited to whoever shoved the victim in. */
export function applyEnvDamage(state: MatchState, s: Swimmer, env: EnvSample, dt: number): void {
  if (s.shield && (env.acidDps > 0 || env.inTide)) {
    // The Bubble Shield soaks hazard damage for a few seconds, then pops.
    s.shieldBudget -= dt;
    if (s.shieldBudget <= 0) {
      s.shield = false;
      state.events.push({ type: 'shieldBreak', id: s.id, by: -1, x: s.x, y: s.y, reason: 'hazard' });
    }
    return;
  }
  if (env.acidDps > 0) damage(state, s, env.acidDps * dt, -1, 'acid');
  if (env.inTide) damage(state, s, CONFIG.tide.dps * dt, -1, 'tide');
}

/**
 * Keep a swimmer inside the track and out of solid obstacles. Bounce pads
 * fling; hitting a wall or block hard while knocked counts as a wall slam.
 */
export function collideWorld(state: MatchState, s: Swimmer): void {
  const r = CONFIG.swimmer.radius;
  const t = state.track;
  const restitution = CONFIG.track.wallBounce;
  let impact = 0;

  if (s.y > t.bottom - r) {
    s.y = t.bottom - r;
    if (s.vy > 0) {
      impact = Math.max(impact, s.vy);
      s.vy = -s.vy * restitution;
    }
  } else if (s.y < t.top + r) {
    s.y = t.top + r;
    if (s.vy < 0) {
      impact = Math.max(impact, -s.vy);
      s.vy = -s.vy * restitution;
    }
  }

  const limit = Math.max(0, halfWidthAt(t, s.y) - r);
  if (s.x < -limit) {
    s.x = -limit;
    if (s.vx < 0) {
      impact = Math.max(impact, -s.vx);
      s.vx = -s.vx * restitution;
    }
  } else if (s.x > limit) {
    s.x = limit;
    if (s.vx > 0) {
      impact = Math.max(impact, s.vx);
      s.vx = -s.vx * restitution;
    }
  }

  for (const solid of t.solids) {
    const extent = solid.kind === 'block' ? solid.h / 2 : solid.r;
    if (Math.abs(s.y - solid.y) > extent + r) continue;
    const c = solidContact(solid, s.x, s.y, r);
    if (!c) continue;
    s.x += c.nx * c.depth;
    s.y += c.ny * c.depth;
    const vn = s.vx * c.nx + s.vy * c.ny; // negative = moving into the solid

    if (solid.kind === 'bounce') {
      const h = CONFIG.hazards;
      // Fling out along the normal, keeping some sideways motion.
      const tx = s.vx - vn * c.nx;
      const ty = s.vy - vn * c.ny;
      s.vx = tx * 0.6 + c.nx * h.bounceSpeed;
      s.vy = ty * 0.6 + c.ny * h.bounceSpeed;
      // A bounce on its own never sets up a wall slam; only a player's hit does.
      if (s.knockTime <= 0) s.wallSlammed = true;
      s.knockTime = Math.max(s.knockTime, h.bounceKnockSeconds);
      state.events.push({ type: 'bounce', id: s.id, x: s.x - c.nx * r, y: s.y - c.ny * r });
    } else if (vn < 0) {
      impact = Math.max(impact, -vn);
      s.vx -= (1 + restitution) * vn * c.nx;
      s.vy -= (1 + restitution) * vn * c.ny;
    }
  }

  // The egg is solid: swimmers bump off it (only a dash-hit counts as a hit).
  const egg = state.egg;
  const ex = s.x - egg.x;
  const ey = s.y - egg.y;
  const ed = Math.hypot(ex, ey);
  const reach = egg.r + r;
  if (ed < reach && egg.r > 0) {
    const nx = ed > 1e-6 ? ex / ed : 0;
    const ny = ed > 1e-6 ? ey / ed : 1;
    s.x += nx * (reach - ed);
    s.y += ny * (reach - ed);
    const vn = s.vx * nx + s.vy * ny;
    if (vn < 0) {
      impact = Math.max(impact, -vn);
      s.vx -= (1 + restitution) * vn * nx;
      s.vy -= (1 + restitution) * vn * ny;
    }
  }

  if (impact > 0) checkWallSlam(state, s, impact);
}

export function createTide(): Tide {
  return { y: CONFIG.tide.startY, speed: CONFIG.tide.startSpeed };
}

/** After the grace period the tide rises, faster and faster, until the arena entrance. */
export function updateTide(tide: Tide, track: Track, time: number, dt: number): void {
  const c = CONFIG.tide;
  if (time < c.graceSeconds) return;
  tide.speed = Math.min(c.maxSpeed, tide.speed + c.accel * dt);
  tide.y = Math.max(track.tideStopY, tide.y - tide.speed * dt);
}
