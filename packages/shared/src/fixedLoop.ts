/**
 * Turns variable frame times into a whole number of fixed sim steps plus an
 * interpolation factor for rendering between the last two sim states.
 */
export interface FixedLoop {
  dt: number;
  maxSteps: number;
  accumulator: number;
}

export interface FrameAdvance {
  /** Sim steps to run this frame. */
  steps: number;
  /** 0..1 blend from the previous sim state to the current one. */
  alpha: number;
}

export function createFixedLoop(dt: number, maxSteps: number): FixedLoop {
  return { dt, maxSteps, accumulator: 0 };
}

export function advanceFrame(loop: FixedLoop, frameSeconds: number): FrameAdvance {
  loop.accumulator += Math.max(0, frameSeconds);
  let steps = Math.floor(loop.accumulator / loop.dt);
  if (steps > loop.maxSteps) {
    // Too far behind (tab was hidden, long GC): drop the backlog instead of spiralling.
    steps = loop.maxSteps;
    loop.accumulator = 0;
  } else {
    loop.accumulator -= steps * loop.dt;
  }
  return { steps, alpha: loop.accumulator / loop.dt };
}
