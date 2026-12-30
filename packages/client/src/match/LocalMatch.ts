import {
  CONFIG,
  IDLE_INPUT,
  SIM_DT,
  advanceFrame,
  createFixedLoop,
  createMatch,
  lerp,
  lerpAngle,
  sanitizeInput,
  step,
  type FixedLoop,
  type MatchState,
  type PlayerInput,
} from '@youexist/shared';

/** What the controls produce each frame; the connection adds `seq`. */
export type InputDraft = Omit<PlayerInput, 'seq'>;

export interface Pose {
  x: number;
  y: number;
  angle: number;
}

/**
 * What the game scene talks to. Solo uses LocalMatch; Phase 2 adds a
 * NetworkMatch with the same shape, so the scene never knows which it has.
 */
export interface MatchConnection {
  readonly playerId: number;
  readonly state: MatchState;
  /** Latest input from the controls; used for every tick until replaced. */
  setInput(input: InputDraft): void;
  /** Advance by real frame time. Returns the 0..1 render interpolation alpha. */
  update(frameSeconds: number): number;
  /** Swimmer pose blended between the previous and current tick. */
  pose(id: number, alpha: number, out: Pose): Pose;
}

const POSE_FIELDS = 3;

/** Runs the shared simulation in the browser for single player. */
export class LocalMatch implements MatchConnection {
  readonly playerId = 0;
  readonly state: MatchState;
  private readonly loop: FixedLoop;
  private readonly previous: Float64Array;
  private readonly inputs = new Map<number, PlayerInput>();
  private draft: InputDraft = IDLE_INPUT;
  private seq = 0;

  constructor(seed: number) {
    this.state = createMatch(seed, [this.playerId]);
    this.loop = createFixedLoop(SIM_DT, CONFIG.sim.maxStepsPerFrame);
    this.previous = new Float64Array(this.state.swimmers.length * POSE_FIELDS);
    this.snapshot();
  }

  setInput(input: InputDraft): void {
    this.draft = input;
  }

  update(frameSeconds: number): number {
    const { steps, alpha } = advanceFrame(this.loop, frameSeconds);
    for (let i = 0; i < steps; i++) {
      this.snapshot();
      this.inputs.set(this.playerId, sanitizeInput({ ...this.draft, seq: ++this.seq }));
      step(this.state, this.inputs, SIM_DT);
    }
    return alpha;
  }

  pose(id: number, alpha: number, out: Pose): Pose {
    const s = this.state.swimmers[id];
    if (!s) throw new Error(`No swimmer ${id}`);
    const i = id * POSE_FIELDS;
    out.x = lerp(this.previous[i]!, s.x, alpha);
    out.y = lerp(this.previous[i + 1]!, s.y, alpha);
    out.angle = lerpAngle(this.previous[i + 2]!, s.angle, alpha);
    return out;
  }

  private snapshot(): void {
    const prev = this.previous;
    this.state.swimmers.forEach((s, id) => {
      const i = id * POSE_FIELDS;
      prev[i] = s.x;
      prev[i + 1] = s.y;
      prev[i + 2] = s.angle;
    });
  }
}
