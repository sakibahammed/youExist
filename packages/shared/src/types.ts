import type { Rng } from './rng';
import type { Track } from './track/types';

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
  /** White blood cell currently holding this swimmer (-1 = free). */
  heldBy: number;
  /** The one item being carried, if any. */
  item: ItemKind | null;
  shield: boolean;
  /** Seconds of hazard damage the shield can still absorb. */
  shieldBudget: number;
  /** Seconds of Sugar Rush left. */
  rushTime: number;
  /** Seconds of mucus-blob slow left. */
  slowTime: number;
  /** Earned this match; shown on the result screens later. */
  coins: number;
  /** Slipstream: 0 (none) to 1 (full), and who is being drafted. */
  draft: number;
  draftOf: number;
  /** Total seconds spent drafting, for life story tags. */
  draftSeconds: number;
  /** Dash-hits on the egg (the fifth wins). */
  eggHits: number;
  /** Second Wind has been used this match. */
  secondWindUsed: boolean;
  /** When this swimmer was knocked out (-1 while alive). */
  diedAt: number;
}

export interface Egg {
  x: number;
  y: number;
  r: number;
  /** Seconds until the next shove. */
  pulseTimer: number;
}

export type Persona = 'bully' | 'drafter' | 'speedrunner' | 'coward' | 'chaos';

/** A bot's private state. Plain data, so it can be cloned and replayed. */
export interface Brain {
  persona: Persona;
  skill: number;
  rng: Rng;
  /** Believes the wrong Fork lane is right, until it finds the dead end. */
  misled: boolean;
  /** Seconds until the next decision refresh. */
  think: number;
  /** Smoothed heading toward the goal. */
  heading: number;
  /** Swimmer being hunted: id >= 0, -2 - index for a decoy, -1 for none. */
  target: number;
  /** Bubble being chased (index into the track's pickups, -1 for none). */
  pickup: number;
  /** Mistake: seconds left, drift angle, and time until the next one. */
  mistake: number;
  mistakeAngle: number;
  nextMistake: number;
  /** Stuck detection. */
  stuckClock: number;
  stuckY: number;
  escape: number;
  escapeAngle: number;
  /** Seconds the held item has been carried, and the last try (for retries). */
  itemAge: number;
  itemDelay: number;
  itemRetry: number;
  /** Drafter: has decided to betray its draft partner. */
  betray: boolean;
}

export type ItemKind = 'sugar' | 'shield' | 'shockwave' | 'blob' | 'decoy' | 'magnet';

/** A bubble that spawns again after being taken. */
export interface PickupState {
  active: boolean;
  /** Seconds until it comes back. */
  timer: number;
}

/** A thrown mucus blob. */
export interface Blob {
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

/** A fake swimmer that cells chase. */
export interface Decoy {
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  life: number;
}

/** A white blood cell: chases the nearest swimmer, swallows, spits out. */
export interface Cell {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  homeX: number;
  homeY: number;
  /** Swimmer id being held, or -1. */
  holding: number;
  holdTime: number;
  /** Swimmer it just spat out and ignores for a moment. */
  ignoreId: number;
  ignoreTime: number;
  /** What it is chasing, for the eyes: a swimmer id, -2 for a decoy, -1 for nothing. */
  target: number;
  /** Cell Magnet: chase this swimmer from any distance for a while. */
  forceTarget: number;
  forceTime: number;
}

export interface Tide {
  /** World y of the acid front; everything below it (larger y) is in the tide. */
  y: number;
  speed: number;
}

export type KnockoutCause = 'hit' | 'wallSlam' | 'acid' | 'tide' | 'cell';

/** Things that happened during a tick, for effects, sounds and the KO feed. */
export type MatchEvent =
  | { type: 'dash'; id: number }
  | { type: 'hit'; attacker: number; victim: number; x: number; y: number; damage: number }
  | { type: 'clash'; a: number; b: number; x: number; y: number }
  | { type: 'dodge'; id: number; from: number }
  | { type: 'wallSlam'; victim: number; by: number; x: number; y: number; damage: number }
  | { type: 'bounce'; id: number; x: number; y: number }
  | { type: 'pickup'; id: number; kind: ItemKind | 'vitamin'; x: number; y: number }
  | { type: 'itemUsed'; id: number; kind: ItemKind }
  | { type: 'shockwave'; id: number; x: number; y: number; radius: number }
  | { type: 'blobHit'; victim: number; x: number; y: number }
  | { type: 'decoyPop'; x: number; y: number }
  | { type: 'shieldBreak'; id: number; by: number; x: number; y: number; reason: 'bump' | 'hazard' | 'shockwave' | 'blob' | 'cell' }
  | { type: 'crown'; id: number }
  | { type: 'eggHit'; id: number; x: number; y: number; hits: number }
  | { type: 'eggLoss'; id: number; hits: number }
  | { type: 'eggPulse'; x: number; y: number; radius: number }
  | { type: 'win'; id: number; reason: 'egg' | 'time' }
  | { type: 'secondWind'; id: number; x: number; y: number }
  | { type: 'bounty'; id: number; victim: number; coins: number }
  | { type: 'swallow'; cell: number; victim: number; x: number; y: number }
  | { type: 'spit'; cell: number; victim: number }
  | { type: 'knockout'; victim: number; by: number; cause: KnockoutCause };

export interface MatchState {
  seed: number;
  tick: number;
  /** Seconds since the match started. */
  time: number;
  rng: Rng;
  track: Track;
  tide: Tide;
  cells: Cell[];
  pickups: PickupState[];
  blobs: Blob[];
  decoys: Decoy[];
  /** Swimmer wearing the crown (-1 = nobody yet). */
  leader: number;
  egg: Egg;
  /** 'finished' once someone breaks the egg or the clock runs out. */
  phase: 'racing' | 'finished';
  winner: number;
  endReason: 'egg' | 'time' | null;
  finishedAt: number;
  /** Players get one free respawn early on (off in unit tests). */
  secondWind: boolean;
  swimmers: Swimmer[];
  /** Events from the most recent tick only. */
  events: MatchEvent[];
  /** Per-bot AI state, indexed by swimmer id (null for humans). */
  brains: (Brain | null)[];
  bots: 'ai' | 'idle';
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
