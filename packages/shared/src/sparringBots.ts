import { CONFIG } from './config';
import { nextFloat } from './rng';
import { IDLE_INPUT, type MatchState, type PlayerInput, type Swimmer } from './types';

/**
 * Placeholder bots for milestone 1.3: loosely follow the nearest human and
 * dash at anyone close by, so there is something to fight. Replaced by real
 * bots with personalities in milestone 1.6.
 */
export function sparringBotInput(state: MatchState, bot: Swimmer, dt: number): PlayerInput {
  const cfg = CONFIG.sparringBots;
  let human: Swimmer | undefined;
  let humanD2 = Infinity;
  let target: Swimmer | undefined;
  let targetD2 = cfg.engageRange * cfg.engageRange;

  for (const s of state.swimmers) {
    if (s === bot || !s.alive) continue;
    const d2 = (s.x - bot.x) ** 2 + (s.y - bot.y) ** 2;
    if (!s.isBot && d2 < humanD2) {
      human = s;
      humanD2 = d2;
    }
    if (d2 < targetD2) {
      target = s;
      targetD2 = d2;
    }
  }

  // Use a held item now and then, so bots throw blobs and shockwaves around.
  if (bot.item && nextFloat(state.rng) < 0.35 * dt) {
    return { ...IDLE_INPUT, angle: bot.angle, throttle: 0.5, useItem: true };
  }

  if (target && bot.dashCooldown <= 0) {
    const chance = target.isBot ? cfg.dashAtBotPerSecond : cfg.dashAtHumanPerSecond;
    if (nextFloat(state.rng) < chance * dt) {
      // Aim where the target will be in a moment.
      const lead = 0.15;
      const angle = Math.atan2(target.y + target.vy * lead - bot.y, target.x + target.vx * lead - bot.x);
      return { ...IDLE_INPUT, angle, throttle: 1, dash: true };
    }
  }

  if (!human) return { ...IDLE_INPUT, angle: -Math.PI / 2, throttle: 0.3 };

  // Each bot keeps its own spot around the human so they surround rather than stack.
  const spot = bot.id * 2.399; // golden angle spreads spots evenly
  const gx = human.x + Math.cos(spot) * cfg.followRadius;
  const gy = human.y + Math.sin(spot) * cfg.followRadius;
  const dist = Math.hypot(gx - bot.x, gy - bot.y);
  return {
    ...IDLE_INPUT,
    angle: Math.atan2(gy - bot.y, gx - bot.x),
    throttle: dist < 40 ? 0 : Math.min(cfg.followThrottle, dist / 200),
  };
}
