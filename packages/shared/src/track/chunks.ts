/**
 * Hand-made track pieces. Coordinates are chunk-local: x across the track
 * (0 = centre), y UP from the bottom of the chunk. Rects are centred. The
 * generator picks, orders and randomly mirrors these per match.
 */
export type Feature =
  | { t: 'acid'; x: number; y: number; r: number }
  | { t: 'mucus'; x: number; y: number; w: number; h: number; channels?: { x: number; w: number }[] }
  | { t: 'current'; x: number; y: number; w: number; h: number; fx: number; fy: number }
  | { t: 'block'; x: number; y: number; w: number; h: number }
  | { t: 'pillar'; x: number; y: number; r: number }
  | { t: 'bounce'; x: number; y: number; r: number }
  | { t: 'cell'; x: number; y: number };

export interface Chunk {
  id: string;
  height: number;
  /** Optional half-width profile as [y, half] from bottom to top; defaults to the stage width. */
  widths?: [number, number][];
  features: Feature[];
}

/** Stage 1, The Acid Bay (half-width 380): acid pools to weave around. */
const ACID_BAY: Chunk[] = [
  {
    id: 'bay-pools',
    height: 1000,
    features: [
      { t: 'acid', x: -200, y: 250, r: 60 },
      { t: 'acid', x: 150, y: 450, r: 60 },
      { t: 'acid', x: -60, y: 750, r: 60 },
      { t: 'pillar', x: 230, y: 820, r: 40 },
    ],
  },
  {
    id: 'bay-lake',
    height: 1000,
    features: [
      // Two big pools with a narrow gap in the middle: a natural shoving spot.
      { t: 'acid', x: -180, y: 500, r: 115 },
      { t: 'acid', x: 180, y: 500, r: 115 },
      { t: 'acid', x: 0, y: 860, r: 40 },
    ],
  },
  {
    id: 'bay-slalom',
    height: 1100,
    features: [
      { t: 'acid', x: -180, y: 200, r: 75 },
      { t: 'acid', x: 180, y: 450, r: 75 },
      { t: 'acid', x: -180, y: 700, r: 75 },
      { t: 'acid', x: 180, y: 950, r: 75 },
    ],
  },
  {
    id: 'bay-blocks',
    height: 1000,
    features: [
      { t: 'block', x: 0, y: 500, w: 240, h: 60 },
      { t: 'acid', x: -250, y: 300, r: 55 },
      { t: 'acid', x: 250, y: 700, r: 55 },
      { t: 'pillar', x: -150, y: 860, r: 35 },
      { t: 'pillar', x: 150, y: 860, r: 35 },
    ],
  },
  {
    id: 'bay-bubbles',
    height: 1000,
    features: [
      { t: 'acid', x: -250, y: 150, r: 38 },
      { t: 'acid', x: -50, y: 280, r: 38 },
      { t: 'acid', x: 200, y: 200, r: 38 },
      { t: 'acid', x: 100, y: 520, r: 38 },
      { t: 'acid', x: -200, y: 600, r: 38 },
      { t: 'acid', x: 260, y: 780, r: 38 },
      { t: 'acid', x: -60, y: 880, r: 38 },
    ],
  },
];

/** Stage 2, The Gate (half-width 330): a bottleneck, then mucus with fast channels. */
const GATE_ENTRANCE: Chunk = {
  id: 'gate-bottleneck',
  height: 720,
  widths: [
    [0, 330],
    [220, 150],
    [500, 150],
    [720, 330],
  ],
  features: [{ t: 'mucus', x: 0, y: 360, w: 300, h: 280, channels: [{ x: 0, w: 64 }] }],
};

const GATE: Chunk[] = [
  {
    id: 'gate-wall',
    height: 900,
    features: [{ t: 'mucus', x: 0, y: 450, w: 660, h: 320, channels: [{ x: -180, w: 70 }, { x: 150, w: 70 }] }],
  },
  {
    id: 'gate-staggered',
    height: 1000,
    features: [
      { t: 'mucus', x: -150, y: 300, w: 360, h: 220, channels: [{ x: -80, w: 64 }] },
      { t: 'mucus', x: 150, y: 700, w: 360, h: 220, channels: [{ x: 220, w: 64 }] },
    ],
  },
  {
    id: 'gate-pillars',
    height: 1000,
    features: [
      { t: 'pillar', x: -160, y: 300, r: 45 },
      { t: 'pillar', x: 160, y: 300, r: 45 },
      { t: 'pillar', x: 0, y: 580, r: 45 },
      { t: 'mucus', x: 0, y: 850, w: 660, h: 170, channels: [{ x: 0, w: 80 }] },
    ],
  },
  {
    id: 'gate-zigzag',
    height: 1000,
    features: [
      { t: 'block', x: -140, y: 300, w: 420, h: 50 },
      { t: 'block', x: 140, y: 650, w: 420, h: 50 },
      { t: 'mucus', x: 190, y: 470, w: 240, h: 160 },
      { t: 'mucus', x: -190, y: 830, w: 240, h: 160 },
    ],
  },
];

/** Stage 3, The Great Chamber (half-width 460): open brawl space with cells, currents, bounce pads. */
const CHAMBER: Chunk[] = [
  {
    id: 'chamber-patrol',
    height: 1000,
    features: [
      { t: 'cell', x: 0, y: 520 },
      { t: 'bounce', x: -280, y: 300, r: 45 },
      { t: 'bounce', x: 280, y: 720, r: 45 },
    ],
  },
  {
    id: 'chamber-crosswind',
    height: 1000,
    features: [
      // Sideways push toward a wall: prime wall-slam territory.
      { t: 'current', x: 0, y: 450, w: 920, h: 320, fx: 380, fy: 0 },
      { t: 'bounce', x: 300, y: 820, r: 50 },
      { t: 'pillar', x: -300, y: 820, r: 40 },
    ],
  },
  {
    id: 'chamber-two-cells',
    height: 1100,
    features: [
      { t: 'cell', x: -250, y: 350 },
      { t: 'cell', x: 250, y: 780 },
      { t: 'pillar', x: 0, y: 560, r: 50 },
    ],
  },
  {
    id: 'chamber-pinball',
    height: 1000,
    features: [
      { t: 'bounce', x: -250, y: 250, r: 40 },
      { t: 'bounce', x: 0, y: 400, r: 40 },
      { t: 'bounce', x: 250, y: 250, r: 40 },
      { t: 'bounce', x: -150, y: 650, r: 40 },
      { t: 'bounce', x: 150, y: 650, r: 40 },
      { t: 'bounce', x: 0, y: 900, r: 40 },
    ],
  },
  {
    id: 'chamber-river',
    height: 1000,
    features: [
      // A fast lane up one side, a drag lane down the other, a cell guarding the middle.
      { t: 'current', x: -250, y: 500, w: 300, h: 900, fx: 0, fy: -350 },
      { t: 'current', x: 250, y: 500, w: 300, h: 900, fx: 0, fy: 260 },
      { t: 'cell', x: 0, y: 760 },
    ],
  },
];

/** Stage 4, The Tunnel (half-width 240): narrow, with cilia currents pushing back. */
const TUNNEL: Chunk[] = [
  {
    id: 'tunnel-cilia',
    height: 900,
    features: [{ t: 'current', x: 0, y: 450, w: 480, h: 860, fx: 0, fy: 320 }],
  },
  {
    id: 'tunnel-pillars',
    height: 900,
    features: [
      { t: 'current', x: 0, y: 450, w: 480, h: 800, fx: 0, fy: 280 },
      { t: 'pillar', x: -90, y: 330, r: 35 },
      { t: 'pillar', x: 90, y: 640, r: 35 },
    ],
  },
  {
    id: 'tunnel-drips',
    height: 950,
    features: [
      { t: 'acid', x: -120, y: 300, r: 45 },
      { t: 'acid', x: 120, y: 600, r: 45 },
      { t: 'acid', x: -60, y: 860, r: 40 },
      { t: 'current', x: 0, y: 600, w: 480, h: 400, fx: 0, fy: 250 },
    ],
  },
  {
    id: 'tunnel-kink',
    height: 850,
    widths: [
      [0, 240],
      [300, 240],
      [500, 200],
      [700, 240],
      [850, 240],
    ],
    features: [
      { t: 'block', x: -110, y: 430, w: 140, h: 40 },
      { t: 'block', x: 110, y: 640, w: 140, h: 40 },
      { t: 'current', x: 0, y: 220, w: 480, h: 300, fx: 0, fy: 300 },
    ],
  },
];

/** Chunk libraries per stage, and the chunk each stage must open with (if any). */
export const STAGE_CHUNKS: readonly { opener?: Chunk; pool: readonly Chunk[] }[] = [
  { pool: ACID_BAY },
  { opener: GATE_ENTRANCE, pool: GATE },
  { pool: CHAMBER },
  { pool: TUNNEL },
];
