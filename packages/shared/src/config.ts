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
  },
  dash: {
    speedMultiplier: 2,
    durationSeconds: 0.6,
    cooldownSeconds: 3,
  },
  bump: {
    damage: 20,
    wallSlamBonus: 10,
  },
  egg: {
    hitsToWin: 5,
  },
} as const;

export type Config = typeof CONFIG;

/** Fixed simulation timestep in seconds. */
export const SIM_DT = 1 / CONFIG.sim.hz;
