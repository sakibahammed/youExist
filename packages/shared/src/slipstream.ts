import { CONFIG } from './config';
import type { MatchState, Swimmer } from './types';

const free = (s: Swimmer): boolean => s.alive && s.heldBy < 0;

/**
 * Swimming close behind someone who is heading the same way gives a speed
 * bonus. Groups form trains, then betray each other with a dash. The bonus
 * builds and fades smoothly (`draft` 0..1) and applies to everyone, bots too.
 */
export function updateSlipstream(state: MatchState, dt: number): void {
  const c = CONFIG.slipstream;
  const list = state.swimmers;

  for (const s of list) {
    let leader = -1;
    if (free(s) && s.knockTime <= 0) {
      const speed = Math.hypot(s.vx, s.vy);
      if (speed >= c.minSpeed) {
        const hx = Math.cos(s.angle);
        const hy = Math.sin(s.angle);
        let best = c.range * c.range;
        for (const o of list) {
          if (o === s || !free(o)) continue;
          const dx = o.x - s.x;
          const dy = o.y - s.y;
          const d2 = dx * dx + dy * dy;
          if (d2 >= best || d2 < 1) continue;
          const d = Math.sqrt(d2);
          if ((dx * hx + dy * hy) / d < c.cone) continue; // not directly ahead
          const ls = Math.hypot(o.vx, o.vy);
          if (ls < c.minLeaderSpeed || (o.vx * hx + o.vy * hy) / ls < c.alignment) continue;
          best = d2;
          leader = o.id;
        }
      }
    }
    s.draftOf = leader;
    s.draft = leader >= 0 ? Math.min(1, s.draft + c.rise * dt) : Math.max(0, s.draft - c.fall * dt);
    if (leader >= 0) s.draftSeconds += dt;
  }
}
