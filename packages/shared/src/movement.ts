import { CONFIG } from './config';
import { rotateTowards } from './math';
import type { PlayerInput, Swimmer } from './types';

/** Steer and accelerate one swimmer from its input. Does not move it. */
export function applySwim(s: Swimmer, input: PlayerInput, dt: number): void {
  const { maxSpeed, response, turnRate, minThrottle } = CONFIG.swim;
  const throttle = input.throttle >= minThrottle ? input.throttle : 0;

  if (throttle > 0) s.angle = rotateTowards(s.angle, input.angle, turnRate * dt);

  // Ease velocity toward the target: quick to respond, but with a little glide.
  const targetSpeed = maxSpeed * throttle;
  const k = 1 - Math.exp(-response * dt);
  s.vx += (Math.cos(s.angle) * targetSpeed - s.vx) * k;
  s.vy += (Math.sin(s.angle) * targetSpeed - s.vy) * k;
}

/** Move by velocity, then keep inside the track walls. */
export function integrate(s: Swimmer, dt: number): void {
  s.x += s.vx * dt;
  s.y += s.vy * dt;

  const limit = CONFIG.track.width / 2 - CONFIG.swimmer.radius;
  if (s.x < -limit) {
    s.x = -limit;
    if (s.vx < 0) s.vx = -s.vx * CONFIG.track.wallBounce;
  } else if (s.x > limit) {
    s.x = limit;
    if (s.vx > 0) s.vx = -s.vx * CONFIG.track.wallBounce;
  }
}
