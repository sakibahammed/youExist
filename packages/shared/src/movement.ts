import { CONFIG } from './config';
import { rotateTowards } from './math';
import type { PlayerInput, Swimmer } from './types';

/** What the water around a swimmer is doing this tick (see `sampleEnv`). */
export interface SwimEnv {
  /** Top-speed multiplier: mucus, channels, tide. */
  speed: number;
  /** Current push, px/s^2. */
  fx: number;
  fy: number;
}

export const CALM_WATER: Readonly<SwimEnv> = Object.freeze({ speed: 1, fx: 0, fy: 0 });

/** Count down per-swimmer timers. */
export function tickTimers(s: Swimmer, dt: number): void {
  s.dashTime = Math.max(0, s.dashTime - dt);
  s.dashCooldown = Math.max(0, s.dashCooldown - dt);
  s.dashBuffer = Math.max(0, s.dashBuffer - dt);
  s.knockTime = Math.max(0, s.knockTime - dt);
  s.invulnTime = Math.max(0, s.invulnTime - dt);
  s.rushTime = Math.max(0, s.rushTime - dt);
  s.slowTime = Math.max(0, s.slowTime - dt);
}

export function isDashing(s: Swimmer): boolean {
  return s.dashTime > 0;
}

/** Seconds since the current dash started (only meaningful while dashing). */
export function dashAge(s: Swimmer): number {
  return CONFIG.dash.durationSeconds - s.dashTime;
}

/**
 * Start a dash if one is requested (or buffered) and allowed.
 * Returns true when a dash starts this tick.
 */
export function tryDash(s: Swimmer, input: PlayerInput, inArena = false): boolean {
  if (input.dash) s.dashBuffer = CONFIG.dash.bufferSeconds;
  if (s.dashBuffer <= 0 || s.dashCooldown > 0 || s.knockTime > 0 || !s.alive) return false;

  const { speedMultiplier, durationSeconds, cooldownSeconds, burst } = CONFIG.dash;
  // Aim instantly where the player points; dashing should never feel sluggish.
  if (input.throttle >= CONFIG.swim.minThrottle) s.angle = input.angle;
  s.dashTime = durationSeconds;
  s.dashCooldown = inArena ? CONFIG.egg.arenaDashCooldown : cooldownSeconds;
  s.dashBuffer = 0;
  s.dodgeAwarded = false;

  const burstSpeed = CONFIG.swim.maxSpeed * speedMultiplier * burst;
  const along = s.vx * Math.cos(s.angle) + s.vy * Math.sin(s.angle);
  if (along < burstSpeed) {
    s.vx += Math.cos(s.angle) * (burstSpeed - along);
    s.vy += Math.sin(s.angle) * (burstSpeed - along);
  }
  return true;
}

/** Steer and accelerate one swimmer from its input and surroundings. Does not move it. */
export function applySwim(s: Swimmer, input: PlayerInput, dt: number, env: Readonly<SwimEnv> = CALM_WATER): void {
  const { maxSpeed, response, turnRate, minThrottle } = CONFIG.swim;
  const dashing = isDashing(s);
  const knocked = s.knockTime > 0;

  let throttle = input.throttle >= minThrottle ? input.throttle : 0;
  if (dashing) throttle = CONFIG.dash.speedMultiplier; // a dash always goes full power

  const turn = turnRate * (dashing ? CONFIG.dash.turnFactor : 1) * (knocked ? CONFIG.bump.knockControl : 1);
  if (input.throttle >= minThrottle) s.angle = rotateTowards(s.angle, input.angle, turn * dt);

  // Ease velocity toward the target: quick to respond, but with a little glide.
  // While knocked, control is mostly gone so the knockback carries.
  const targetSpeed = maxSpeed * throttle * env.speed;
  const k = 1 - Math.exp(-response * (knocked ? CONFIG.bump.knockControl : 1) * dt);
  s.vx += (Math.cos(s.angle) * targetSpeed - s.vx) * k + env.fx * dt;
  s.vy += (Math.sin(s.angle) * targetSpeed - s.vy) * k + env.fy * dt;
}

/** Move by velocity. Walls and obstacles are handled by `collideWorld`. */
export function integrate(s: Swimmer, dt: number): void {
  s.x += s.vx * dt;
  s.y += s.vy * dt;
}
