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
  alive: boolean;
  /** Seconds of dash left; > 0 means dashing. */
  dashTime: number;
  /** Seconds until the next dash is allowed. */
  dashCooldown: number;
  /** Seconds a buffered dash press stays valid. */
  dashBuffer: number;
  /** A perfect dodge was already awarded during the current dash. */
  dodgeAwarded: boolean;
  /** Seconds of reduced control after being hit. */
  knockTime: number;
  /** Seconds of immunity to further hits. */
  invulnTime: number;
  /** A wall slam was already counted for the current knock. */
  wallSlammed: boolean;
  /** Last swimmer to hit this one (-1 = none), for knockout credit. */
  lastHitBy: number;
  lastHitTime: number;
  knockedOutBy: number;
}

/** Things that happened during a tick, for effects, sounds and the KO feed. */
export type MatchEvent =
  | { type: 'dash'; id: number }
  | { type: 'hit'; attacker: number; victim: number; x: number; y: number; damage: number }
  | { type: 'clash'; a: number; b: number; x: number; y: number }
  | { type: 'dodge'; id: number; from: number }
  | { type: 'wallSlam'; victim: number; by: number; x: number; y: number; damage: number }
  | { type: 'knockout'; victim: number; by: number };

export interface MatchState {
  seed: number;
  tick: number;
  /** Seconds since the match started. */
  time: number;
  rng: Rng;
  swimmers: Swimmer[];
  /** Events from the most recent tick only. */
  events: MatchEvent[];
  bots: 'sparring' | 'idle';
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
