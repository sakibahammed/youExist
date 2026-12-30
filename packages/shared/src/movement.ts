import { CONFIG } from './config';
import { rotateTowards } from './math';
import type { PlayerInput, Swimmer } from './types';

/** Count down per-swimmer timers. */
export function tickTimers(s: Swimmer, dt: number): void {
  s.dashTime = Math.max(0, s.dashTime - dt);
  s.dashCooldown = Math.max(0, s.dashCooldown - dt);
  s.dashBuffer = Math.max(0, s.dashBuffer - dt);
  s.knockTime = Math.max(0, s.knockTime - dt);
  s.invulnTime = Math.max(0, s.invulnTime - dt);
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
export function tryDash(s: Swimmer, input: PlayerInput): boolean {
  if (input.dash) s.dashBuffer = CONFIG.dash.bufferSeconds;
  if (s.dashBuffer <= 0 || s.dashCooldown > 0 || s.knockTime > 0 || !s.alive) return false;

  const { speedMultiplier, durationSeconds, cooldownSeconds, burst } = CONFIG.dash;
  // Aim instantly where the player points; dashing should never feel sluggish.
  if (input.throttle >= CONFIG.swim.minThrottle) s.angle = input.angle;
  s.dashTime = durationSeconds;
  s.dashCooldown = cooldownSeconds;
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

/** Steer and accelerate one swimmer from its input. Does not move it. */
export function applySwim(s: Swimmer, input: PlayerInput, dt: number): void {
  const { maxSpeed, response, turnRate, minThrottle } = CONFIG.swim;
  const dashing = isDashing(s);
  const knocked = s.knockTime > 0;

  let throttle = input.throttle >= minThrottle ? input.throttle : 0;
  if (dashing) throttle = CONFIG.dash.speedMultiplier; // a dash always goes full power

  const turn = turnRate * (dashing ? CONFIG.dash.turnFactor : 1) * (knocked ? CONFIG.bump.knockControl : 1);
  if (input.throttle >= minThrottle) s.angle = rotateTowards(s.angle, input.angle, turn * dt);

  // Ease velocity toward the target: quick to respond, but with a little glide.
  // While knocked, control is mostly gone so the knockback carries.
  const targetSpeed = maxSpeed * throttle;
  const k = 1 - Math.exp(-response * (knocked ? CONFIG.bump.knockControl : 1) * dt);
  s.vx += (Math.cos(s.angle) * targetSpeed - s.vx) * k;
  s.vy += (Math.sin(s.angle) * targetSpeed - s.vy) * k;
}

/**
 * Move by velocity, then keep inside the track walls.
 * Returns the speed of a wall impact this tick (0 if none).
 */
export function integrate(s: Swimmer, dt: number): number {
  s.x += s.vx * dt;
  s.y += s.vy * dt;

  const limit = CONFIG.track.width / 2 - CONFIG.swimmer.radius;
  let impact = 0;
  if (s.x < -limit) {
    s.x = -limit;
    if (s.vx < 0) {
      impact = -s.vx;
      s.vx = -s.vx * CONFIG.track.wallBounce;
    }
  } else if (s.x > limit) {
    s.x = limit;
    if (s.vx > 0) {
      impact = s.vx;
      s.vx = -s.vx * CONFIG.track.wallBounce;
    }
  }
  return impact;
}
