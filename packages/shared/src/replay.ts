import { SIM_DT } from './config';
import { createMatch, step } from './match';
import { sanitizeInput } from './input';
import { IDLE_INPUT, type MatchState, type PlayerInput } from './types';

/** [tick, angle, throttle, flags]; flags: 1 = dash, 2 = use item. Only changes are stored. */
export type ReplayEntry = [number, number, number, number];

/**
 * A whole match is its seed plus the human's inputs: bots, hazards and items
 * are all deterministic, so replaying these reproduces the match exactly.
 */
export interface ReplayLog {
  version: 1;
  seed: number;
  skill: number;
  humanId: number;
  /** Ticks the match ran for. */
  ticks: number;
  entries: ReplayEntry[];
}

/** Round an input so what the sim sees is exactly what the log stores. */
export function quantizeInput(input: PlayerInput): PlayerInput {
  return {
    ...input,
    angle: Math.round(input.angle * 1e4) / 1e4,
    throttle: Math.round(input.throttle * 1e3) / 1e3,
  };
}

const flagsOf = (i: PlayerInput): number => (i.dash ? 1 : 0) | (i.useItem ? 2 : 0);

export function createReplayLog(seed: number, skill: number, humanId = 0): ReplayLog {
  return { version: 1, seed, skill, humanId, ticks: 0, entries: [] };
}

/** Record the input used at `tick` (already quantized). */
export function recordInput(log: ReplayLog, tick: number, input: PlayerInput): void {
  const flags = flagsOf(input);
  const last = log.entries[log.entries.length - 1];
  if (!last || last[1] !== input.angle || last[2] !== input.throttle || last[3] !== flags) {
    log.entries.push([tick, input.angle, input.throttle, flags]);
  }
  log.ticks = tick + 1;
}

/** Reads inputs back tick by tick. Ticks must be asked for in order. */
export class ReplayReader {
  private cursor = 0;
  private current: PlayerInput = IDLE_INPUT;

  constructor(private readonly log: ReplayLog) {}

  inputAt(tick: number): PlayerInput {
    const entries = this.log.entries;
    while (this.cursor < entries.length && entries[this.cursor]![0] <= tick) {
      const [, angle, throttle, flags] = entries[this.cursor]!;
      this.current = sanitizeInput({ angle, throttle, dash: (flags & 1) !== 0, useItem: (flags & 2) !== 0 });
      this.cursor++;
    }
    return this.current;
  }
}

/** Re-run a recorded match from the start, optionally stopping at `untilTick`. */
export function replayMatch(log: ReplayLog, untilTick = log.ticks): MatchState {
  const state = createMatch(log.seed, { humanIds: [log.humanId], skill: log.skill });
  const reader = new ReplayReader(log);
  const inputs = new Map<number, PlayerInput>();
  for (let t = 0; t < untilTick; t++) {
    inputs.set(log.humanId, reader.inputAt(t));
    step(state, inputs, SIM_DT);
  }
  return state;
}
