/**
 * Every tuning value lives here. Mutators (Big Heads, Low Gravity, ...) will be
 * partial overrides of this object, so keep it plain data.
 */
export const CONFIG = {
  sim: {
    /** Simulation ticks per second. */
    hz: 30,
    /** Max sim steps per rendered frame, so a long stall can't freeze the tab. */
    maxStepsPerFrame: 5,
  },
  match: {
    swimmers: 30,
    targetSeconds: 150,
    hardCapSeconds: 180,
  },
  swimmer: {
    maxHealth: 100,
    radius: 11,
  },
  swim: {
    /** Top speed at full throttle, px/s. */
    maxSpeed: 260,
    /** How fast velocity catches up to the target (1/s). Higher = snappier, lower = floatier. */
    response: 5,
    /** Max heading change, rad/s. Limits instant U-turns so momentum matters. */
    turnRate: 7,
    /** Below this throttle the swimmer coasts and keeps its heading. */
    minThrottle: 0.05,
  },
  track: {
    /** Temporary straight arena until the real track arrives in milestone 1.4. */
    width: 640,
    /** Fraction of sideways speed kept (and reversed) when hitting a wall. */
    wallBounce: 0.3,
  },
  dash: {
    speedMultiplier: 2,
    durationSeconds: 0.6,
    /** Counted from the start of the dash. */
    cooldownSeconds: 3,
    /** A press this early still dashes the moment the cooldown ends. */
    bufferSeconds: 0.15,
    /** Fraction of dash speed applied instantly on start, for punch. */
    burst: 0.85,
    /** Turn rate multiplier while dashing: a dash is a commitment. */
    turnFactor: 0.35,
  },
  bump: {
    damage: 20,
    wallSlamBonus: 10,
    /** Hit radius multiplier for dashers, so hits feel generous. */
    hitReach: 1.15,
    /** Victim's launch speed, px/s. Knockback is the real weapon. */
    knockbackSpeed: 560,
    /** How long a victim mostly loses control, so the knockback carries. */
    knockSeconds: 0.4,
    /** Fraction of normal steering response while knocked. */
    knockControl: 0.12,
    /** Victim can't be hit again for this long. */
    invulnSeconds: 0.35,
    /** Fraction of the attacker's speed kept after landing a hit. */
    attackerRecoil: 0.25,
    /** Minimum speed into a wall, while knocked, that counts as a wall slam. */
    wallSlamMinSpeed: 160,
    /** A knockout within this long of a hit is credited to the hitter. */
    creditSeconds: 4,
  },
  clash: {
    knockbackSpeed: 620,
    knockSeconds: 0.3,
  },
  dodge: {
    /** A dasher that just misses you within this long after you started dashing = perfect dodge. */
    windowSeconds: 0.25,
    /** "Just misses" means passing within this many swimmer radii. */
    nearMissRadii: 3.5,
  },
  /** Temporary sparring bots until real bots arrive in milestone 1.6. */
  sparringBots: {
    followThrottle: 0.55,
    engageRange: 220,
    /** Chance per second to dash at a nearby target. */
    dashAtHumanPerSecond: 0.25,
    dashAtBotPerSecond: 0.1,
    /** Bots spread out around the human they follow. */
    followRadius: 140,
  },
  egg: {
    hitsToWin: 5,
  },
} as const;

export type Config = typeof CONFIG;

/** Fixed simulation timestep in seconds. */
export const SIM_DT = 1 / CONFIG.sim.hz;
