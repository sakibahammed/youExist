/**
 * World coordinates: x is across the track (0 = centre), y runs DOWN the
 * screen, so swimming up the track means y decreasing. Rects are centred.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Circle {
  x: number;
  y: number;
  r: number;
}

/** Things you can't swim through. Bounce pads fling you off. */
export type Solid =
  | ({ kind: 'block' } & Rect)
  | ({ kind: 'pillar' } & Circle)
  | ({ kind: 'bounce' } & Circle);

/** Areas that change how you swim while inside them. */
export type Zone =
  | ({ kind: 'acid' } & Circle)
  | ({ kind: 'mucus' } & Rect)
  /** Fast lane through mucus. */
  | ({ kind: 'channel' } & Rect)
  /** Pushes with force (fx, fy) px/s^2, strongest along its middle. */
  | ({ kind: 'current'; fx: number; fy: number } & Rect);

export interface PickupSpawn {
  x: number;
  y: number;
  kind: 'item' | 'vitamin';
  rare: boolean;
}

export interface Section {
  /** 0-3 for the four stages, 4 for the egg arena. */
  stage: number;
  name: string;
  /** Larger y: where the section starts. */
  bottom: number;
  /** Smaller y: where it ends. */
  top: number;
}

export interface Track {
  /** The start wall (largest y) and the very top of the arena (smallest y). */
  bottom: number;
  top: number;
  /** Wall half-width profile, ordered from the bottom up (y decreasing). */
  wallY: number[];
  wallHalf: number[];
  solids: Solid[];
  zones: Zone[];
  cellSpawns: { x: number; y: number }[];
  /** Rare item caches in the Fork's dead end. */
  caches: { x: number; y: number }[];
  /** Bubble spawn points. Rare ones come from the caches. */
  pickups: PickupSpawn[];
  sections: Section[];
  fork: {
    bottom: number;
    top: number;
    /** -1 = the egg is up the left branch, 1 = right. */
    correct: -1 | 1;
    /** Where the scent trail leaks out of the correct branch. */
    scent: { x: number; y: number };
    /** Index in `solids` of the cap that closes the dead-end lane (-1 if none). */
    capIndex: number;
  };
  arena: Circle;
  /** The tide stops here: the arena entrance. */
  tideStopY: number;
}
