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
    /** Fraction of speed kept (and reversed) when hitting a wall or block. */
    wallBounce: 0.3,
    /** Start area below y = 0, where the grid sits. */
    startDepth: 400,
    /** Walls ease between stage widths over this distance. */
    transition: 260,
    stages: [
      { name: 'The Acid Bay', halfWidth: 380, chunks: 5 },
      { name: 'The Gate', halfWidth: 330, chunks: 5 },
      { name: 'The Great Chamber', halfWidth: 460, chunks: 5 },
      { name: 'The Tunnel', halfWidth: 240, chunks: 4 },
    ],
    fork: {
      height: 1300,
      /** Half-width once the tunnel opens up around the divider. */
      halfWidth: 420,
      dividerWidth: 120,
    },
    arena: {
      name: 'The Egg Arena',
      radius: 520,
    },
  },
  hazards: {
    acidDps: 14,
    /** Speed multipliers. */
    mucusSpeed: 0.45,
    channelSpeed: 1.3,
    /** Current strength at the side edges of its area, relative to the middle. */
    currentEdge: 0.35,
    bounceSpeed: 600,
    bounceKnockSeconds: 0.25,
  },
  tide: {
    /** Starts this far below the start line, so the grid is safe at first. */
    startY: 460,
    graceSeconds: 10,
    startSpeed: 95,
    /** px/s gained per second, so the pressure keeps building. */
    accel: 1,
    maxSpeed: 230,
    dps: 15,
    slow: 0.7,
  },
  cell: {
    radius: 34,
    speed: 150,
    /** How quickly it turns its velocity toward its target (1/s). */
    response: 2.5,
    aggroRange: 420,
    /** Never strays further than this from its home. */
    leash: 650,
    damage: 30,
    holdSeconds: 1,
    spitSpeed: 560,
    spitKnockSeconds: 0.45,
    /** Ignores the swimmer it just spat out for this long. */
    ignoreSeconds: 1.5,
    invulnAfterSpit: 0.6,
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
  items: {
    pickupRadius: 26,
    vitaminHeal: 35,
    /** Respawn delay (s) by where the bubble is relative to the pack. */
    respawnFront: 18,
    respawnBack: 7,
    rareRespawnMult: 3,
    /** Spacing between bubble rows along the track (px) and the opening row. */
    rowSpacing: 360,
    startRowY: -240,
    vitaminShare: 0.35,
    sugar: { boost: 1.4, seconds: 4 },
    shield: { hazardSeconds: 3 },
    shockwave: { radius: 170, speed: 520, knockSeconds: 0.35 },
    blob: { speed: 520, seconds: 0.8, radius: 16, slowSeconds: 3, slow: 0.5 },
    decoy: { seconds: 4, speed: 150 },
    magnet: { seconds: 5, range: 1600, cellSpeedMult: 1.5 },
    /**
     * Roll weights by rank: leader (front) to last (back), blended linearly.
     * Leaders mostly get defence; the back of the pack gets the strong stuff.
     */
    weights: {
      front: { sugar: 10, shield: 40, shockwave: 10, blob: 10, decoy: 5, magnet: 0 },
      back: { sugar: 25, shield: 10, shockwave: 20, blob: 5, decoy: 10, magnet: 20 },
      rare: { sugar: 5, shield: 5, shockwave: 30, blob: 0, decoy: 25, magnet: 35 },
    },
  },
  crown: {
    /** Knocking out or wall-slamming the crown holder grants this Sugar Rush. */
    bountyRushSeconds: 3,
    koCoins: 25,
    slamCoins: 10,
    /** A challenger must be this far ahead to take the crown, so it doesn't flicker. */
    takeoverMargin: 30,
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
