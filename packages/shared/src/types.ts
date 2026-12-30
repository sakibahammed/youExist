import type { Rng } from './rng';

/** The only thing a client ever sends. */
export interface PlayerInput {
  seq: number;
  /** Swim direction in radians. */
  angle: number;
  /** 0..1, how hard to swim. */
  throttle: number;
  dash: boolean;
  useItem: boolean;
  /** Preset emote index, or -1 for none. */
  emote: number;
}

export interface Swimmer {
  id: number;
  isBot: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  health: number;
}

export interface MatchState {
  seed: number;
  tick: number;
  /** Seconds since the match started. */
  time: number;
  rng: Rng;
  swimmers: Swimmer[];
}

/** Inputs for one tick, keyed by swimmer id. Missing ids mean "no input". */
export type InputMap = ReadonlyMap<number, PlayerInput>;

export const IDLE_INPUT: Readonly<PlayerInput> = Object.freeze({
  seq: 0,
  angle: 0,
  throttle: 0,
  dash: false,
  useItem: false,
  emote: -1,
});
