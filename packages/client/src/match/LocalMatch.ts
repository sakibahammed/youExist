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
  type MatchEvent,
  type MatchOptions,
  type MatchState,
  type PlayerInput,
  getNavFields,
  ReplayReader,
  createReplayLog,
  quantizeInput,
  recordInput,
  type ReplayLog,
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
  /**
   * Latest input from the controls; used for every tick until replaced.
   * `dash` and `useItem` are one-shot presses: each is held until a tick consumes it.
   */
  setInput(input: InputDraft): void;
  /** Events since the last call, oldest first. */
  drainEvents(): MatchEvent[];
  /** Advance by real frame time. Returns the 0..1 render interpolation alpha. */
  update(frameSeconds: number): number;
  /** Swimmer pose blended between the previous and current tick. */
  pose(id: number, alpha: number, out: Pose): Pose;
  /** White blood cell position blended between ticks. */
  cellPose(id: number, alpha: number, out: Pose): Pose;
  /** Tide front (world y) blended between ticks. */
  tideY(alpha: number): number;
}

const POSE_FIELDS = 3;

/** Runs the shared simulation in the browser for single player. */
export class LocalMatch implements MatchConnection {
  readonly playerId = 0;
  readonly state: MatchState;
  private readonly loop: FixedLoop;
  private readonly previous: Float64Array;
  private readonly previousCells: Float64Array;
  private previousTide = 0;
  private readonly inputs = new Map<number, PlayerInput>();
  private draft: InputDraft = IDLE_INPUT;
  private dashPending = false;
  private itemPending = false;
  private seq = 0;
  private events: MatchEvent[] = [];

  /** Everything needed to replay this match exactly: the seed and the player's inputs. */
  readonly log: ReplayLog;
  private readonly reader: ReplayReader | null;

  /** Pass `replay` to watch a recorded match instead of playing one. */
  constructor(seed: number, bots: MatchOptions['bots'] = 'ai', skill?: number, replay?: ReplayLog) {
    const useSeed = replay ? replay.seed : seed;
    const useSkill = replay ? replay.skill : skill;
    this.reader = replay ? new ReplayReader(replay) : null;
    this.log = replay ?? createReplayLog(seed, useSkill ?? CONFIG.bots.defaultSkill, this.playerId);
    this.state = createMatch(useSeed, { humanIds: [this.playerId], bots, ...(useSkill === undefined ? {} : { skill: useSkill }) });
    // Build the bots' navigation maps now, not in the middle of the first frame.
    const fields = getNavFields(this.state.track);
    if (this.state.brains.some((b) => b?.misled)) fields.misled();
    this.loop = createFixedLoop(SIM_DT, CONFIG.sim.maxStepsPerFrame);
    this.previous = new Float64Array(this.state.swimmers.length * POSE_FIELDS);
    this.previousCells = new Float64Array(this.state.cells.length * 2);
    this.snapshot();
  }

  setInput(input: InputDraft): void {
    this.draft = input;
    if (input.dash) this.dashPending = true;
    if (input.useItem) this.itemPending = true;
  }

  drainEvents(): MatchEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  update(frameSeconds: number): number {
    const { steps, alpha } = advanceFrame(this.loop, frameSeconds);
    for (let i = 0; i < steps; i++) {
      this.snapshot();
      let input: PlayerInput;
      if (this.reader) {
        input = this.reader.inputAt(this.state.tick);
      } else {
        input = quantizeInput(sanitizeInput({ ...this.draft, dash: this.dashPending, useItem: this.itemPending, seq: ++this.seq }));
        // Stop recording once the match is over; the log is exactly what the sim saw.
        if (this.state.phase === 'racing') recordInput(this.log, this.state.tick, input);
      }
      this.inputs.set(this.playerId, input);
      this.dashPending = false;
      this.itemPending = false;
      step(this.state, this.inputs, SIM_DT);
      this.events.push(...this.state.events);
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

  cellPose(id: number, alpha: number, out: Pose): Pose {
    const c = this.state.cells[id];
    if (!c) throw new Error(`No cell ${id}`);
    out.x = lerp(this.previousCells[id * 2]!, c.x, alpha);
    out.y = lerp(this.previousCells[id * 2 + 1]!, c.y, alpha);
    out.angle = 0;
    return out;
  }

  tideY(alpha: number): number {
    return lerp(this.previousTide, this.state.tide.y, alpha);
  }

  private snapshot(): void {
    this.state.cells.forEach((c, id) => {
      this.previousCells[id * 2] = c.x;
      this.previousCells[id * 2 + 1] = c.y;
    });
    this.previousTide = this.state.tide.y;
    const prev = this.previous;
    this.state.swimmers.forEach((s, id) => {
      const i = id * POSE_FIELDS;
      prev[i] = s.x;
      prev[i + 1] = s.y;
      prev[i + 2] = s.angle;
    });
  }
}
