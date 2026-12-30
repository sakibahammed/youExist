import { absorbWithShield } from './bounty';
import { closestApproach2, launch } from './combat';
import { CONFIG } from './config';
import type { Track } from './track/types';
import type { Egg, MatchState, Swimmer } from './types';

export function createEgg(track: Track): Egg {
  return { x: track.arena.x, y: track.arena.y, r: CONFIG.egg.radius, pulseTimer: CONFIG.egg.pulseSeconds };
}

const inPlay = (s: Swimmer): boolean => s.alive && s.heldBy < 0;

/** Is the swimmer inside the egg arena (where dashes recharge fast)? */
export function inArena(state: MatchState, s: Swimmer): boolean {
  return s.y < state.track.tideStopY;
}

/** Close enough to the egg that a bump costs progress. */
export function nearEgg(state: MatchState, s: Swimmer): boolean {
  const e = state.egg;
  return Math.hypot(s.x - e.x, s.y - e.y) <= e.r + CONFIG.swimmer.radius + CONFIG.egg.guardRadius;
}

/** Dash-hits on the egg, checked along this tick's paths. The fifth hit wins. */
export function resolveEgg(state: MatchState, dt: number): void {
  const cfg = CONFIG.egg;
  const e = state.egg;
  const contact = e.r + CONFIG.swimmer.radius * cfg.reach;

  for (const s of state.swimmers) {
    if (!inPlay(s) || s.dashTime <= 0) continue;
    const speed = Math.hypot(s.vx, s.vy);
    const dx = e.x - s.x;
    const dy = e.y - s.y;
    const d = Math.hypot(dx, dy);
    if (speed < 1 || d < 1 || (s.vx * dx + s.vy * dy) / (speed * d) < 0.3) continue; // not heading at it
    if (closestApproach2(s.x - e.x, s.y - e.y, s.vx * dt, s.vy * dt) > contact * contact) continue;

    s.eggHits++;
    s.dashTime = 0;
    launch(s, -dx / d, -dy / d, cfg.bounceSpeed, cfg.bounceSeconds);
    state.events.push({ type: 'eggHit', id: s.id, x: e.x - (dx / d) * e.r, y: e.y - (dy / d) * e.r, hits: s.eggHits });
    if (s.eggHits >= cfg.hitsToWin) {
      finish(state, s.id, 'egg');
      return;
    }
  }
}

/** The egg shoves everyone nearby every few seconds: time your hits between pulses. */
export function updateEgg(state: MatchState, dt: number): void {
  const cfg = CONFIG.egg;
  const e = state.egg;
  e.pulseTimer -= dt;
  if (e.pulseTimer > 0) return;
  e.pulseTimer += cfg.pulseSeconds;
  shove(state, cfg.pulseRadius, cfg.pulseSpeed, cfg.pulseKnockSeconds, true);
}

function shove(state: MatchState, radius: number, speed: number, knockSeconds: number, shieldable: boolean): void {
  const e = state.egg;
  state.events.push({ type: 'eggPulse', x: e.x, y: e.y, radius });
  for (const s of state.swimmers) {
    if (!inPlay(s)) continue;
    const dx = s.x - e.x;
    const dy = s.y - e.y;
    const d = Math.hypot(dx, dy);
    if (d > radius) continue;
    if (shieldable && absorbWithShield(state, s, -1, 'shockwave')) continue;
    launch(s, d > 1e-6 ? dx / d : 1, d > 1e-6 ? dy / d : 0, speed * (1.1 - 0.4 * (d / radius)), knockSeconds);
    s.dashTime = 0;
    s.wallSlammed = true; // the egg's shove isn't a slam
  }
}

/** End the match: the egg seals in a ripple that pushes everyone away. */
export function finish(state: MatchState, winner: number, reason: 'egg' | 'time'): void {
  if (state.phase === 'finished') return;
  state.phase = 'finished';
  state.winner = winner;
  state.endReason = reason;
  state.finishedAt = state.time;
  state.events.push({ type: 'win', id: winner, reason });
  shove(state, CONFIG.egg.winRippleRadius, CONFIG.egg.winRippleSpeed, 0.8, false);
  for (const s of state.swimmers) s.wallSlammed = true;
}

/** Final order, best first: the winner, then by egg progress and distance, then by who lasted longest. */
export function placings(state: MatchState): number[] {
  const rank = (s: Swimmer): number[] => [
    s.id === state.winner ? 0 : 1,
    s.alive ? 0 : 1,
    s.alive ? -s.eggHits : -s.diedAt,
    s.alive ? s.y : 0,
    s.id,
  ];
  return [...state.swimmers]
    .sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i]! - rb[i]!;
      return 0;
    })
    .map((s) => s.id);
}

/** Time's up: most egg progress wins, then whoever is furthest ahead. */
export function checkTimeLimit(state: MatchState): void {
  if (state.phase !== 'racing') return;
  const alive = state.swimmers.some((s) => s.alive);
  if (state.time < CONFIG.match.hardCapSeconds && alive) return;
  const best = placings(state)[0]!;
  finish(state, best, 'time');
}
