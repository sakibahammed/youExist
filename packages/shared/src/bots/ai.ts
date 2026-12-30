import { CONFIG } from '../config';
import { rankFraction } from '../items';
import { angleDelta, clamp, lerp } from '../math';
import { nextFloat, nextRange } from '../rng';
import { inArena } from '../egg';
import { halfWidthAt } from '../track/query';
import { IDLE_INPUT, type Brain, type MatchState, type Persona, type PlayerInput, type Swimmer } from '../types';
import { clearAhead, getNavFields, navCost, navTerrain, pickDirection, type NavField } from './nav';

interface Traits {
  /** How far it hunts (0 = never starts a fight). */
  attackRange: number;
  /** Dashes per second at a target in reach. */
  dashRate: number;
  /** Runs from dashers inside this radius (0 = never). */
  flee: number;
  /** How far it will detour for a bubble. */
  pickupRange: number;
  /** Tucks in behind swimmers ahead, then betrays them. */
  drafts: boolean;
  /** Dashes along clear water just to go faster. */
  dashRuns: boolean;
  /** Seconds before it uses a freshly picked item (min, max). */
  itemReaction: [number, number];
}

const TRAITS: Record<Persona, Traits> = {
  bully: { attackRange: 380, dashRate: 1.4, flee: 0, pickupRange: 190, drafts: false, dashRuns: false, itemReaction: [0.4, 1.4] },
  drafter: { attackRange: 140, dashRate: 0.9, flee: 0, pickupRange: 190, drafts: true, dashRuns: false, itemReaction: [0.5, 1.6] },
  speedrunner: { attackRange: 0, dashRate: 0, flee: 0, pickupRange: 150, drafts: false, dashRuns: true, itemReaction: [0.2, 0.8] },
  coward: { attackRange: 0, dashRate: 0, flee: 190, pickupRange: 320, drafts: false, dashRuns: false, itemReaction: [0.3, 1.0] },
  chaos: { attackRange: 300, dashRate: 2.4, flee: 0, pickupRange: 170, drafts: false, dashRuns: false, itemReaction: [0.05, 0.4] },
};

/** Something a bot can go after: a swimmer, or a decoy it mistakes for one. */
interface Prey {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}
const prey: Prey = { id: -1, x: 0, y: 0, vx: 0, vy: 0 };

const free = (s: Swimmer): boolean => s.alive && s.heldBy < 0;

function isLast(state: MatchState, s: Swimmer): boolean {
  for (const o of state.swimmers) if (o.alive && o !== s && o.y > s.y) return false;
  return true;
}

function botsOn(state: MatchState, victim: number, except: number): number {
  let n = 0;
  for (const b of state.brains) if (b && b.target === victim && state.swimmers[state.brains.indexOf(b)]!.id !== except) n++;
  return n;
}

/** Look up what `brain.target` points at. Returns null if it is gone. */
function preyOf(state: MatchState, target: number): Prey | null {
  if (target >= 0) {
    const s = state.swimmers[target];
    if (!s || !free(s)) return null;
    prey.id = s.id;
    prey.x = s.x;
    prey.y = s.y;
    prey.vx = s.vx;
    prey.vy = s.vy;
    return prey;
  }
  if (target <= -2) {
    const d = state.decoys[-2 - target];
    if (!d) return null;
    prey.id = target;
    prey.x = d.x;
    prey.y = d.y;
    prey.vx = d.vx;
    prey.vy = d.vy;
    return prey;
  }
  return null;
}

/** Choose who to hunt and which bubble to chase. Runs a few times a second. */
function refresh(state: MatchState, bot: Swimmer, brain: Brain, t: Traits, field: NavField): void {
  const cfg = CONFIG.bots;

  // Target: the nearest swimmer (or decoy) in range, with fairness rules for humans.
  brain.target = -1;
  const betrayTarget = brain.persona === 'drafter' && brain.betray ? bot.draftOf : -1;
  if (brain.persona === 'drafter') {
    if (betrayTarget >= 0) brain.target = betrayTarget;
  } else if (t.attackRange > 0) {
    let best = t.attackRange * t.attackRange;
    for (const s of state.swimmers) {
      if (s === bot || !free(s) || s.invulnTime > 0) continue;
      const d2 = (s.x - bot.x) ** 2 + (s.y - bot.y) ** 2;
      if (d2 >= best) continue;
      if (!s.isBot && (isLast(state, s) || botsOn(state, s.id, bot.id) >= cfg.maxBotsOnOneHuman)) continue;
      best = d2;
      brain.target = s.id;
    }
    // A decoy looks just like a swimmer: bots fall for it.
    state.decoys.forEach((d, i) => {
      if (d.owner === bot.id) return;
      const d2 = (d.x - bot.x) ** 2 + (d.y - bot.y) ** 2;
      if (d2 < best) {
        best = d2;
        brain.target = -2 - i;
      }
    });
  }

  // At the egg, fighters go after whoever is closest to winning.
  if (state.phase === 'racing' && inArena(state, bot) && t.attackRange > 0 && brain.persona !== 'drafter') {
    let top = Math.max(1, bot.eggHits);
    for (const s of state.swimmers) {
      if (s === bot || !free(s) || s.eggHits <= top || s.eggHits < 2) continue;
      if (Math.hypot(s.x - state.egg.x, s.y - state.egg.y) > 320) continue;
      if (!s.isBot && (isLast(state, s) || botsOn(state, s.id, bot.id) >= cfg.maxBotsOnOneHuman)) continue;
      top = s.eggHits;
      brain.target = s.id;
    }
  }

  // Bubble: the nearest useful one that is not behind us and not in a bad spot.
  brain.pickup = -1;
  let bestD2 = t.pickupRange * t.pickupRange;
  const spawns = state.track.pickups;
  for (let i = 0; i < spawns.length; i++) {
    const p = spawns[i]!;
    if (!state.pickups[i]!.active || p.y > bot.y + 50 || Math.abs(p.y - bot.y) > t.pickupRange) continue;
    if (p.kind === 'vitamin' ? bot.health >= CONFIG.swimmer.maxHealth : bot.item !== null) continue;
    const d2 = (p.x - bot.x) ** 2 + (p.y - bot.y) ** 2;
    if (d2 >= bestD2 || navTerrain(field, p.x, p.y) > 2.2) continue;
    bestD2 = d2;
    brain.pickup = i;
  }
}

/** Is the straight line between two points open water? */
function lineClear(field: NavField, x0: number, y0: number, x1: number, y1: number): boolean {
  const d = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.ceil(d / 20);
  for (let i = 1; i <= steps; i++) {
    const f = i / steps;
    if (navTerrain(field, x0 + (x1 - x0) * f, y0 + (y1 - y0) * f) > 2.2) return false;
  }
  return true;
}

/** What the bot wants to do with its item right now. */
function wantsItem(state: MatchState, bot: Swimmer, brain: Brain, tideGap: number): boolean {
  const kind = bot.item;
  if (!kind) return false;
  const held = brain.itemAge;
  const near = (r: number) => {
    let n = 0;
    for (const s of state.swimmers) if (s !== bot && free(s) && (s.x - bot.x) ** 2 + (s.y - bot.y) ** 2 < r * r) n++;
    return n;
  };
  let nearestCell = Infinity;
  for (const c of state.cells) nearestCell = Math.min(nearestCell, Math.hypot(c.x - bot.x, c.y - bot.y));
  const threatened = state.swimmers.some(
    (s) => s !== bot && free(s) && s.dashTime > 0 && (s.x - bot.x) ** 2 + (s.y - bot.y) ** 2 < 200 * 200,
  );
  const aggressive = brain.persona === 'bully' || brain.persona === 'chaos';

  switch (kind) {
    case 'sugar':
      return brain.persona === 'speedrunner' || tideGap < 700 || rankFraction(state, bot) > 0.4 || held > 5;
    case 'shield':
      return threatened || bot.health < 50 || tideGap < 260 || nearestCell < 170 || held > 9;
    case 'shockwave':
      return near(150) >= (aggressive ? 1 : 2) || held > 14;
    case 'blob': {
      for (const s of state.swimmers) {
        if (s === bot || !free(s)) continue;
        const dx = s.x - bot.x;
        const dy = s.y - bot.y;
        const d = Math.hypot(dx, dy);
        if (d < 380 && d > 30 && Math.abs(angleDelta(bot.angle, Math.atan2(dy, dx))) < 0.4) return true;
      }
      return held > 12;
    }
    case 'decoy':
      return nearestCell < 330 || threatened || held > 10;
    case 'magnet':
      return state.cells.length > 0 && rankFraction(state, bot) > 0.15;
  }
}

/**
 * One tick of bot thinking. The bot follows the navigation map toward the egg
 * and bends that path with its personality: bubbles it fancies, swimmers it
 * hunts or runs from, white blood cells it dodges, plus occasional mistakes.
 */
export function botInput(state: MatchState, bot: Swimmer, dt: number): PlayerInput {
  const brain = state.brains[bot.id];
  if (!brain || !bot.alive || bot.heldBy >= 0) return IDLE_INPUT;

  const cfg = CONFIG.bots;
  const t = TRAITS[brain.persona];
  const track = state.track;
  const fields = getNavFields(track);
  const field = (brain.misled ? fields.misled() : null) ?? fields.truth;
  const skill = brain.skill;

  brain.think -= dt;
  brain.nextMistake -= dt;
  brain.mistake = Math.max(0, brain.mistake - dt);
  brain.escape = Math.max(0, brain.escape - dt);
  brain.itemRetry -= dt;
  brain.stuckClock += dt;

  // A misled bot learns the truth when it bumps into the dead end.
  if (brain.misled && bot.y < track.fork.top + 340 && Math.sign(bot.x) === -track.fork.correct) brain.misled = false;

  if (brain.think <= 0) {
    brain.think = lerp(cfg.thinkSlow, cfg.thinkFast, skill);
    refresh(state, bot, brain, t, field);
  }

  // Which way is the egg?
  brain.heading = pickDirection(field, bot.x, bot.y, brain.heading);
  let vx = Math.cos(brain.heading);
  let vy = Math.sin(brain.heading);
  const pathAngle = brain.heading;
  const tideGap = state.tide.y - bot.y;

  // White blood cells: give them room (careless bots less so).
  const caution = 0.4 + 0.6 * skill;
  for (const c of state.cells) {
    if (c.holding >= 0 && c.holding !== bot.id) continue;
    const dx = bot.x - c.x;
    const dy = bot.y - c.y;
    const d = Math.hypot(dx, dy);
    const reach = CONFIG.cell.radius + 130;
    if (d < reach && d > 1) {
      const w = (1 - d / reach) * (c.target === bot.id ? 3.2 : 2.2) * caution;
      vx += (dx / d) * w;
      vy += (dy / d) * w;
    }
  }

  // Bubble it fancies.
  if (brain.pickup >= 0) {
    const p = track.pickups[brain.pickup]!;
    if (state.pickups[brain.pickup]!.active && lineClear(field, bot.x, bot.y, p.x, p.y)) {
      const d = Math.hypot(p.x - bot.x, p.y - bot.y);
      if (d > 4) {
        const w = clamp(1.6 - d / t.pickupRange, 0.3, 1.4);
        vx += ((p.x - bot.x) / d) * w;
        vy += ((p.y - bot.y) / d) * w;
      }
    } else brain.pickup = -1;
  }

  // Drafter: tuck in behind someone ahead, and betray them later.
  if (t.drafts) {
    let lead: Swimmer | undefined;
    let leadD = 260;
    for (const o of state.swimmers) {
      if (o === bot || !free(o) || o.y > bot.y - 10) continue;
      const d = Math.hypot(o.x - bot.x, o.y - bot.y);
      const speed = Math.hypot(o.vx, o.vy);
      if (d < leadD && d > 30 && speed > 100 && Math.abs(angleDelta(pathAngle, Math.atan2(o.y - bot.y, o.x - bot.x))) < 0.9) {
        lead = o;
        leadD = d;
      }
    }
    if (lead) {
      vx += ((lead.x - bot.x) / leadD) * 1.1;
      vy += ((lead.y - bot.y) / leadD) * 1.1;
    }
    if (!brain.betray && bot.draftOf >= 0 && bot.draft > 0.8) {
      const stage = track.sections.find((s) => bot.y <= s.bottom && bot.y >= s.top)?.stage ?? 0;
      const rate = stage >= 4 ? 2 : stage >= 2 ? 0.15 : 0;
      if (rate > 0 && nextFloat(brain.rng) < 1 - Math.exp(-rate * dt)) brain.betray = true;
    }
  }

  // Hunt a target.
  let dash = false;
  let dashAngle = NaN;
  const quarry = preyOf(state, brain.target);
  if (quarry && (t.attackRange > 0 || brain.betray)) {
    const dx = quarry.x - bot.x;
    const dy = quarry.y - bot.y;
    const d = Math.hypot(dx, dy) || 1;
    vx += (dx / d) * 1.8;
    vy += (dy / d) * 1.8;
    if (d < 200 && bot.dashCooldown <= 0 && bot.dashTime <= 0 && bot.knockTime <= 0) {
      const rate = t.dashRate * (0.4 + 0.8 * skill) * (brain.betray ? 6 : 1);
      if (nextFloat(brain.rng) < 1 - Math.exp(-rate * dt)) {
        dash = true;
        // Aim where the quarry will be, better with skill.
        const lead = 0.18 * skill;
        dashAngle = Math.atan2(quarry.y + quarry.vy * lead - bot.y, quarry.x + quarry.vx * lead - bot.x);
        brain.betray = false;
      }
    }
  }

  // In the arena everyone has the same idea: hit the egg.
  if (!dash && state.phase === 'racing' && inArena(state, bot) && bot.dashCooldown <= 0 && bot.dashTime <= 0 && bot.knockTime <= 0) {
    const egg = state.egg;
    const ex = egg.x - bot.x;
    const ey = egg.y - bot.y;
    if (Math.hypot(ex, ey) < egg.r + 190 && nextFloat(brain.rng) < 1 - Math.exp(-3 * (0.4 + skill) * dt)) {
      dash = true;
      dashAngle = Math.atan2(ey, ex);
    }
  }

  // Cowards run from anyone dashing at them.
  if (t.flee > 0) {
    let threat = false;
    for (const s of state.swimmers) {
      if (s === bot || !free(s)) continue;
      const dx = bot.x - s.x;
      const dy = bot.y - s.y;
      const d = Math.hypot(dx, dy);
      if (d >= t.flee || d < 1) continue;
      if (s.dashTime > 0 || d < 90) {
        const w = (1 - d / t.flee) * 3;
        vx += (dx / d) * w;
        vy += (dy / d) * w;
        if (s.dashTime > 0 && d < 130) threat = true;
      }
    }
    if (threat && bot.dashCooldown <= 0 && bot.dashTime <= 0 && bot.knockTime <= 0 && nextFloat(brain.rng) < 0.35) {
      dash = true;
      dashAngle = Math.atan2(vy, vx);
    }
  }

  let angle = Math.atan2(vy, vx);

  // Dash-runs: use clear water to go faster. Everyone does it when the tide is close.
  const panic = tideGap < 220;
  if (!dash && bot.dashCooldown <= 0 && bot.dashTime <= 0 && bot.knockTime <= 0) {
    const runner = t.dashRuns || panic || (brain.persona === 'chaos' && nextFloat(brain.rng) < 0.3 * dt);
    if (runner && clearAhead(field, bot.x, bot.y, pathAngle, 220, 1.3) && nextFloat(brain.rng) < 1 - Math.exp(-3 * dt)) {
      dash = true;
      dashAngle = pathAngle;
    }
  }

  // Mistakes: low-skill bots wander or freeze now and then.
  if (brain.nextMistake <= 0) {
    const mean = lerp(cfg.mistakeEveryLow, cfg.mistakeEveryHigh, skill);
    brain.nextMistake = mean * nextRange(brain.rng, 0.6, 1.4);
    brain.mistake = nextRange(brain.rng, 0.35, 0.85);
    brain.mistakeAngle = nextFloat(brain.rng) < 0.3 ? 0 : (nextFloat(brain.rng) < 0.5 ? -1 : 1) * nextRange(brain.rng, 0.7, 1.3);
  }
  let throttle = lerp(cfg.throttleLow, 1, skill);
  if (brain.persona === 'speedrunner') throttle = 1;
  if (panic) throttle = 1;
  if (brain.mistake > 0) {
    if (brain.mistakeAngle === 0) throttle = 0.15;
    else angle += brain.mistakeAngle;
  }

  // Stuck? Thrash free.
  if (brain.stuckClock >= 2) {
    brain.stuckClock = 0;
    const atGoal = navCost(field, bot.x, bot.y) < 150;
    if (!atGoal && bot.knockTime <= 0 && Math.abs(bot.y - brain.stuckY) < 35) {
      brain.escape = 0.8;
      brain.escapeAngle = nextRange(brain.rng, -Math.PI, Math.PI);
    }
    brain.stuckY = bot.y;
  }
  if (brain.escape > 0) {
    angle = brain.escapeAngle;
    throttle = 1;
  }

  // Keep inside the walls even when the steering says otherwise.
  const room = halfWidthAt(track, bot.y) - Math.abs(bot.x);
  if (room < CONFIG.swimmer.radius + 10 && Math.sign(Math.cos(angle)) === Math.sign(bot.x)) angle = Math.atan2(Math.sin(angle), -Math.cos(angle) * 0.5);

  // Item use.
  let useItem = false;
  if (bot.item) {
    if (brain.itemAge === 0) brain.itemDelay = nextRange(brain.rng, t.itemReaction[0], t.itemReaction[1]);
    brain.itemAge += dt;
    if (brain.itemAge >= brain.itemDelay && wantsItem(state, bot, brain, tideGap)) {
      if (bot.item !== 'magnet' || brain.itemRetry <= 0) {
        useItem = true;
        brain.itemRetry = 1.2;
      }
    }
  } else brain.itemAge = 0;

  return {
    seq: 0,
    angle: dash ? dashAngle : angle,
    throttle: dash ? 1 : throttle,
    dash,
    useItem,
    emote: -1,
  };
}
